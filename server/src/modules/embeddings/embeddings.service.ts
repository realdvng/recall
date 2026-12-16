import { env } from '../../config/env.js'
import { pool } from '../../db/pool.js'

export interface MlHealth {
  online: boolean
  modelName?: string
  dimensions?: number
  error?: string
}

export interface EmbeddingStats {
  modelName: string
  eligibleMessages: number
  embeddedMessages: number
  pendingMessages: number
}

export interface GenerateEmbeddingsOptions {
  chatId?: number | null
  modelName?: string
  batchSize?: number
  force?: boolean
}

export interface GenerateEmbeddingsResult {
  status: 'completed' | 'partial' | 'skipped_ml_offline' | 'nothing_to_do'
  modelName: string
  processed: number
  insertedOrUpdated: number
  failedBatches: number
  pendingRemaining: number
  error?: string
}

interface PendingMessageRow {
  id: number
  message_text: string
}

function toPgVector(vec: number[]): string {
  return `[${vec.join(',')}]`
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function checkMlServiceHealth(): Promise<MlHealth> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2500)
    const res = await fetch(`${env.mlServiceUrl}/health`, {
      signal: controller.signal,
    })
    clearTimeout(timer)

    if (!res.ok) {
      return { online: false, error: `HTTP ${res.status}` }
    }
    const data = await res.json()
    return {
      online: true,
      modelName: data.model_name,
      dimensions: data.dimensions,
    }
  } catch (err) {
    return {
      online: false,
      error: err instanceof Error ? err.message : 'Unreachable',
    }
  }
}

export async function getEmbeddingStats(
  modelName = env.embeddingModel,
  chatId?: number | null,
): Promise<EmbeddingStats> {
  const params: unknown[] = [modelName]
  let chatFilter = ''
  if (chatId && Number.isFinite(chatId)) {
    params.push(chatId)
    chatFilter = `AND m.chat_id = $${params.length}`
  }

  const res = await pool.query<{
    eligible_messages: number
    embedded_messages: number
  }>(
    `SELECT
       COUNT(*)::int AS eligible_messages,
       COUNT(me.id)::int AS embedded_messages
     FROM messages m
     LEFT JOIN message_embeddings me
       ON me.message_id = m.id AND me.model_name = $1
     WHERE m.message_type = 'text'
       AND LENGTH(TRIM(m.message_text)) > 0
       ${chatFilter}`,
    params,
  )

  const eligible = res.rows[0]?.eligible_messages ?? 0
  const embedded = res.rows[0]?.embedded_messages ?? 0
  return {
    modelName,
    eligibleMessages: eligible,
    embeddedMessages: embedded,
    pendingMessages: Math.max(0, eligible - embedded),
  }
}

export async function requestEmbeddingsWithRetry(
  texts: string[],
  modelName: string,
  prefixMode: 'passage' | 'query' | 'none' = 'passage',
  maxRetries = 3,
): Promise<{ modelName: string; dimensions: number; embeddings: number[][] }> {
  let lastError: Error | null = null

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 30_000)

      const res = await fetch(`${env.mlServiceUrl}/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          texts,
          model_name: modelName,
          prefix_mode: prefixMode,
        }),
        signal: controller.signal,
      })
      clearTimeout(timer)

      if (!res.ok) {
        const detail = await res.text()
        throw new Error(`ML service HTTP ${res.status}: ${detail}`)
      }

      const data = await res.json()
      if (!Array.isArray(data.embeddings) || data.embeddings.length !== texts.length) {
        throw new Error('ML service returned mismatched embedding batch size.')
      }
      if (data.dimensions !== 384) {
        throw new Error(`Expected 384-dim embeddings, got ${data.dimensions}`)
      }

      return {
        modelName: data.model_name || modelName,
        dimensions: data.dimensions,
        embeddings: data.embeddings,
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err))
      if (attempt < maxRetries) {
        await sleep(300 * attempt)
      }
    }
  }

  throw lastError || new Error('Embedding request failed after retries')
}

export async function generatePendingEmbeddings(
  options: GenerateEmbeddingsOptions = {},
): Promise<GenerateEmbeddingsResult> {
  const modelName = (options.modelName || env.embeddingModel).trim()
  const batchSize = Math.min(128, Math.max(1, options.batchSize ?? 32))
  const force = Boolean(options.force)

  const params: unknown[] = [modelName]
  const conditions: string[] = [
    "m.message_type = 'text'",
    'LENGTH(TRIM(m.message_text)) > 0',
  ]

  if (!force) {
    conditions.push('me.id IS NULL')
  }

  if (options.chatId && Number.isFinite(options.chatId)) {
    params.push(options.chatId)
    conditions.push(`m.chat_id = $${params.length}`)
  }

  const pendingRes = await pool.query<PendingMessageRow>(
    `SELECT m.id, m.message_text
     FROM messages m
     LEFT JOIN message_embeddings me
       ON me.message_id = m.id AND me.model_name = $1
     WHERE ${conditions.join(' AND ')}
     ORDER BY m.id ASC`,
    params,
  )

  const rows = pendingRes.rows
  if (rows.length === 0) {
    return {
      status: 'nothing_to_do',
      modelName,
      processed: 0,
      insertedOrUpdated: 0,
      failedBatches: 0,
      pendingRemaining: 0,
    }
  }

  const health = await checkMlServiceHealth()
  if (!health.online) {
    return {
      status: 'skipped_ml_offline',
      modelName,
      processed: 0,
      insertedOrUpdated: 0,
      failedBatches: 0,
      pendingRemaining: rows.length,
      error: `ML service offline (${health.error || 'unreachable'})`,
    }
  }

  let processed = 0
  let insertedOrUpdated = 0
  let failedBatches = 0

  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize)
    const texts = batch.map((r) => r.message_text.trim())

    try {
      const { embeddings } = await requestEmbeddingsWithRetry(texts, modelName, 'passage', 3)

      const values: unknown[] = []
      const placeholders: string[] = []
      batch.forEach((row, idx) => {
        const base = idx * 3
        placeholders.push(`($${base + 1}, $${base + 2}, $${base + 3}::vector)`)
        values.push(row.id, modelName, toPgVector(embeddings[idx]))
      })

      const conflictClause = force
        ? 'ON CONFLICT (message_id, model_name) DO UPDATE SET embedding = EXCLUDED.embedding, created_at = NOW()'
        : 'ON CONFLICT (message_id, model_name) DO NOTHING'

      const insertRes = await pool.query(
        `INSERT INTO message_embeddings (message_id, model_name, embedding)
         VALUES ${placeholders.join(', ')}
         ${conflictClause}`,
        values,
      )

      processed += batch.length
      insertedOrUpdated += insertRes.rowCount ?? batch.length
    } catch (err) {
      failedBatches++
      console.error(`Embedding batch ${i / batchSize + 1} failed:`, err)
    }
  }

  const statsAfter = await getEmbeddingStats(modelName, options.chatId)

  return {
    status: failedBatches > 0 ? 'partial' : 'completed',
    modelName,
    processed,
    insertedOrUpdated,
    failedBatches,
    pendingRemaining: statsAfter.pendingMessages,
  }
}
