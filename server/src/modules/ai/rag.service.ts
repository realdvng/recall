import { searchMessages, type SearchMode } from '../search/search.service.js'
import { mapCitations, type MappedCitation } from './citation.service.js'
import { buildRagContext, type SourceReference } from './contextBuilder.js'
import {
  generateGroundedAnswer,
  type ConversationTurn,
  type LlmProvider,
} from './llm.service.js'

export interface AskRagRequest {
  question: string
  chatId?: number | null
  topK?: number
  history?: ConversationTurn[]
  provider?: LlmProvider
  apiKey?: string
  model?: string
  minSemanticSimilarity?: number
}

export interface AskRagResult {
  question: string
  retrievalQuery: string
  answer: string
  citations: MappedCitation[]
  allSources: SourceReference[]
  providerUsed: string
  warning?: string
  retrievalMode: SearchMode
  latencyMs: number
}

const FOLLOWUP_CUE_RE = /\b(it|there|that|this|he|she|they|them|his|her|their|who|when|which one)\b/i

/**
 * M7.8: Expand follow-up questions with short conversation history
 * so retrieval finds the right original WhatsApp messages.
 */
export function buildRetrievalQuery(
  question: string,
  history: ConversationTurn[] = [],
): string {
  const trimmed = question.trim()
  if (history.length === 0) return trimmed

  const needsContext = trimmed.split(/\s+/).length <= 7 || FOLLOWUP_CUE_RE.test(trimmed)
  if (!needsContext) return trimmed

  const lastUserTurn = [...history].reverse().find((h) => h.role === 'user')
  if (!lastUserTurn) return trimmed

  return `${lastUserTurn.content} ${trimmed}`
}

export async function runRagPipeline(req: AskRagRequest): Promise<AskRagResult> {
  const start = Date.now()
  const topK = Math.min(20, Math.max(1, req.topK ?? 10))
  const minSim = req.minSemanticSimilarity ?? 0.795
  const retrievalQuery = buildRetrievalQuery(req.question, req.history)

  const searchRes = await searchMessages({
    q: retrievalQuery,
    chatId: req.chatId ?? null,
    limit: topK,
    contextWindow: 1,
    mode: 'hybrid',
  })

  // Filter out weak semantic-only noise so insufficient-evidence guard works reliably
  const relevantHits = searchRes.results.filter((hit) => {
    if (hit.matchedBy === 'both' || hit.matchedBy === 'keyword') return true
    if (typeof hit.semanticSimilarity === 'number') {
      return hit.semanticSimilarity >= minSim
    }
    return true
  })

  const { formattedContext, sources, sourceMap } = buildRagContext(relevantHits)

  const { answer, providerUsed, warning } = await generateGroundedAnswer({
    question: req.question,
    formattedContext,
    sources,
    history: req.history,
    provider: req.provider,
    apiKey: req.apiKey,
    model: req.model,
  })

  let citations = mapCitations(answer, sourceMap)
  const isInsufficient = /couldn't find enough information|insufficient/i.test(answer)
  if (citations.length === 0 && !isInsufficient && sources.length > 0) {
    citations = sources.slice(0, 5)
  }

  return {
    question: req.question,
    retrievalQuery,
    answer,
    citations,
    allSources: sources,
    providerUsed,
    warning,
    retrievalMode: searchRes.mode,
    latencyMs: Date.now() - start,
  }
}
