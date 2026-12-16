import { env } from '../../config/env.js'
import { pool } from '../../db/pool.js'
import { requestEmbeddingsWithRetry } from '../embeddings/embeddings.service.js'

export type SearchMode = 'hybrid' | 'semantic' | 'keyword'

export interface SearchFilters {
  q: string
  chatId?: number | null
  sender?: string | null
  hasLinks?: boolean
  limit?: number
  contextWindow?: number
  mode?: SearchMode
  rrfK?: number
}

export interface SearchCandidate {
  id: number
  chat_id: number
  chat_name: string
  seq_index: number
  sender: string | null
  message_text: string
  timestamp: string
  message_type: string
  urls: string[]
  score: number
}

export interface FusedSearchHit extends Omit<SearchCandidate, 'score'> {
  rank: number
  rrfScore: number
  keywordRank: number | null
  semanticRank: number | null
  semanticSimilarity: number | null
  matchedBy: 'both' | 'keyword' | 'semantic'
}

function buildFilterClauses(
  filters: SearchFilters,
  params: unknown[],
  alias = 'm',
): string[] {
  const conditions: string[] = [`${alias}.message_type <> 'system'`]

  if (filters.chatId && Number.isFinite(filters.chatId)) {
    params.push(filters.chatId)
    conditions.push(`${alias}.chat_id = $${params.length}`)
  }

  if (filters.sender && filters.sender.trim()) {
    params.push(`%${filters.sender.trim()}%`)
    conditions.push(`${alias}.sender ILIKE $${params.length}`)
  }

  if (filters.hasLinks) {
    conditions.push(`cardinality(${alias}.urls) > 0`)
  }

  return conditions
}

export async function runKeywordSearch(
  filters: SearchFilters,
  fetchLimit: number,
): Promise<SearchCandidate[]> {
  const queryText = filters.q.trim()
  const params: unknown[] = []
  const conditions = buildFilterClauses(filters, params, 'm')
  let rankExpr = '1.0'

  if (queryText) {
    params.push(queryText)
    const qIdx = params.length
    params.push(`%${queryText}%`)
    const likeIdx = params.length

    conditions.push(
      `(m.search_vector @@ websearch_to_tsquery('english', $${qIdx}) OR m.message_text ILIKE $${likeIdx} OR COALESCE(m.sender, '') ILIKE $${likeIdx})`,
    )
    rankExpr = `ts_rank(m.search_vector, websearch_to_tsquery('english', $${qIdx})) + CASE WHEN m.message_text ILIKE $${likeIdx} THEN 0.25 ELSE 0 END`
  }

  params.push(fetchLimit)
  const limitIdx = params.length

  const sql = `
    SELECT
      m.id::int,
      m.chat_id::int,
      c.chat_name,
      m.seq_index,
      m.sender,
      m.message_text,
      m.timestamp,
      m.message_type,
      m.urls,
      (${rankExpr})::float AS score
    FROM messages m
    JOIN chats c ON c.id = m.chat_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY score DESC, m.timestamp DESC
    LIMIT $${limitIdx}
  `

  const res = await pool.query<SearchCandidate>(sql, params)
  return res.rows
}

export async function runSemanticSearch(
  filters: SearchFilters,
  fetchLimit: number,
): Promise<SearchCandidate[]> {
  const queryText = filters.q.trim()
  if (!queryText) return []

  const { embeddings } = await requestEmbeddingsWithRetry(
    [queryText],
    env.embeddingModel,
    'query',
    2,
  )
  const queryVec = `[${embeddings[0].join(',')}]`

  const params: unknown[] = [queryVec, env.embeddingModel]
  const conditions = buildFilterClauses(filters, params, 'm')
  conditions.push('me.model_name = $2')

  params.push(fetchLimit)
  const limitIdx = params.length

  const sql = `
    SELECT
      m.id::int,
      m.chat_id::int,
      c.chat_name,
      m.seq_index,
      m.sender,
      m.message_text,
      m.timestamp,
      m.message_type,
      m.urls,
      (1 - (me.embedding <=> $1::vector))::float AS score
    FROM messages m
    JOIN message_embeddings me ON me.message_id = m.id
    JOIN chats c ON c.id = m.chat_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY me.embedding <=> $1::vector ASC
    LIMIT $${limitIdx}
  `

  const res = await pool.query<SearchCandidate>(sql, params)
  return res.rows
}

export function reciprocalRankFusion(
  keywordHits: SearchCandidate[],
  semanticHits: SearchCandidate[],
  k = 60,
): FusedSearchHit[] {
  const map = new Map<
    number,
    {
      candidate: SearchCandidate
      rrfScore: number
      keywordRank: number | null
      semanticRank: number | null
      semanticSimilarity: number | null
    }
  >()

  keywordHits.forEach((hit, idx) => {
    const rank = idx + 1
    const rrf = 1 / (k + rank)
    map.set(hit.id, {
      candidate: hit,
      rrfScore: rrf,
      keywordRank: rank,
      semanticRank: null,
      semanticSimilarity: null,
    })
  })

  semanticHits.forEach((hit, idx) => {
    const rank = idx + 1
    const rrf = 1 / (k + rank)
    const existing = map.get(hit.id)
    if (existing) {
      existing.rrfScore += rrf
      existing.semanticRank = rank
      existing.semanticSimilarity = hit.score
    } else {
      map.set(hit.id, {
        candidate: hit,
        rrfScore: rrf,
        keywordRank: null,
        semanticRank: rank,
        semanticSimilarity: hit.score,
      })
    }
  })

  return Array.from(map.values())
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .map((entry) => {
      const { score: _s, ...rest } = entry.candidate
      const matchedBy: 'both' | 'keyword' | 'semantic' =
        entry.keywordRank && entry.semanticRank
          ? 'both'
          : entry.keywordRank
            ? 'keyword'
            : 'semantic'
      return {
        ...rest,
        rank: entry.rrfScore,
        rrfScore: entry.rrfScore,
        keywordRank: entry.keywordRank,
        semanticRank: entry.semanticRank,
        semanticSimilarity: entry.semanticSimilarity,
        matchedBy,
      }
    })
}

async function attachContext(hits: FusedSearchHit[], contextWindow: number) {
  if (hits.length === 0 || contextWindow <= 0) {
    return hits.map((h) => ({ ...h, contextBefore: [], contextAfter: [] }))
  }

  return Promise.all(
    hits.map(async (hit) => {
      const ctxRes = await pool.query(
        `SELECT id::int, seq_index, sender, message_text, timestamp, message_type, urls
         FROM messages
         WHERE chat_id = $1
           AND seq_index BETWEEN $2 AND $3
           AND seq_index <> $4
         ORDER BY seq_index ASC`,
        [
          hit.chat_id,
          hit.seq_index - contextWindow,
          hit.seq_index + contextWindow,
          hit.seq_index,
        ],
      )

      return {
        ...hit,
        contextBefore: ctxRes.rows.filter((r) => r.seq_index < hit.seq_index),
        contextAfter: ctxRes.rows.filter((r) => r.seq_index > hit.seq_index),
      }
    }),
  )
}

export async function searchMessages(filters: SearchFilters) {
  const limit = Math.min(50, Math.max(1, filters.limit ?? 15))
  const contextWindow = Math.min(5, Math.max(0, filters.contextWindow ?? 2))
  const rrfK = filters.rrfK ?? 60
  const requestedMode: SearchMode = filters.mode ?? 'hybrid'
  const effectiveMode: SearchMode = filters.q.trim() ? requestedMode : 'keyword'
  const candidatePoolSize = Math.max(limit * 3, 30)

  let fused: FusedSearchHit[] = []
  let activeMode: SearchMode = effectiveMode
  let fallbackReason: string | undefined

  if (effectiveMode === 'keyword') {
    const kw = await runKeywordSearch(filters, limit)
    fused = reciprocalRankFusion(kw, [], rrfK)
  } else if (effectiveMode === 'semantic') {
    const sem = await runSemanticSearch(filters, limit)
    fused = reciprocalRankFusion([], sem, rrfK)
  } else {
    // Hybrid mode: run keyword + semantic in parallel, degrade gracefully if ML is offline
    const [kw, semResult] = await Promise.all([
      runKeywordSearch(filters, candidatePoolSize),
      runSemanticSearch(filters, candidatePoolSize).catch((err) => ({
        error: err instanceof Error ? err.message : String(err),
      })),
    ])

    if (Array.isArray(semResult)) {
      fused = reciprocalRankFusion(kw, semResult, rrfK).slice(0, limit)
    } else {
      activeMode = 'keyword'
      fallbackReason = `ML service unavailable (${semResult.error}); using keyword search.`
      fused = reciprocalRankFusion(kw, [], rrfK).slice(0, limit)
    }
  }

  const results = await attachContext(fused, contextWindow)
  return {
    query: filters.q.trim(),
    mode: activeMode,
    requestedMode,
    fallbackReason,
    total: results.length,
    results,
  }
}
