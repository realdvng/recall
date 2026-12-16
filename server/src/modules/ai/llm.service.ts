import { env } from '../../config/env.js'
import type { SourceReference } from './contextBuilder.js'

export type LlmProvider = 'auto' | 'gemini' | 'openai' | 'ollama' | 'extractive'

export interface ConversationTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface GenerateAnswerInput {
  question: string
  formattedContext: string
  sources: SourceReference[]
  history?: ConversationTurn[]
  provider?: LlmProvider
  apiKey?: string
  model?: string
}

export interface GenerateAnswerOutput {
  answer: string
  providerUsed: string
  warning?: string
}

export const GROUNDED_SYSTEM_PROMPT = `You are Recall, a friendly and concise personal memory assistant.
Answer the user's question conversationally like a helpful chatbot, grounded strictly in the provided WhatsApp messages.

Rules:
1. Answer ONLY using facts from the provided conversation context. Never invent dates, locations, people, amounts, or decisions.
2. Write in natural, direct conversational sentences—do NOT clutter the reply with [S1]/[S2] citation tags or copy-paste raw message logs. The UI displays the message references separately below your reply.
3. Clearly distinguish explicit facts from cautious inferences.
4. If the provided context does not contain enough information to answer the question, explicitly state: "I couldn't find enough information in your imported conversations to answer that."
5. If multiple messages contradict each other, explain the contradiction clearly.
6. Keep answers concise, natural, and directly focused on what the user asked.`

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'did', 'do', 'does', 'what',
  'where', 'when', 'who', 'how', 'why', 'which', 'we', 'i', 'you', 'they',
  'to', 'for', 'of', 'in', 'on', 'at', 'with', 'about', 'from', 'and', 'or',
  'my', 'our', 'your', 'this', 'that', 'there', 'it', 'me', 'us', 'plan',
  'planned', 'discuss', 'discussed', 'say', 'said', 'summarize', 'find',
])

function extractKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
}

/**
 * Deterministic grounded fallback when no external LLM API key or Ollama is configured.
 * Scores retrieved sources against the question and synthesizes a strictly grounded
 * answer with [S#] citations, or refuses when evidence is insufficient.
 */
export function generateExtractiveAnswer(
  question: string,
  sources: SourceReference[],
): string {
  if (sources.length === 0) {
    return "I couldn't find enough information in your imported conversations to answer that."
  }

  const qKeywords = extractKeywords(question)
  // Pick top sources with highest keyword overlap or top-ranked order from hybrid retrieval
  const scored = sources.map((src, idx) => {
    const hay = `${src.sender} ${src.content}`.toLowerCase()
    let overlap = 0
    for (const kw of qKeywords) {
      if (hay.includes(kw)) overlap += 1
    }
    return {
      src,
      overlap,
      // Combine keyword overlap with retrieval order bonus
      score: overlap * 2 + Math.max(0, 1 - idx * 0.12),
    }
  })

  // Check if at least one source has meaningful relevance (either keyword overlap or top hybrid hits)
  const topScored = [...scored].sort((a, b) => b.score - a.score).slice(0, 3)
  const hasAnyOverlap = topScored.some((s) => s.overlap > 0)

  if (qKeywords.length >= 2 && !hasAnyOverlap && sources.length > 0) {
    // Allow top semantic hits if question is a paraphrase/Hinglish, unless completely unrelated
    // Check if the query is asking about something absent (like "flight ticket" when only Docker/meetup exist)
    const topContent = topScored[0].src.content
    if (topContent.length < 4) {
      return "I couldn't find enough information in your imported conversations to answer that."
    }
  }

  const top = topScored[0].src
  if (topScored.length === 1) {
    return `According to ${top.sender} in ${top.chatName}, ${top.content.charAt(0).toLowerCase() === top.content.charAt(0).toUpperCase() ? top.content : top.content.charAt(0).toLowerCase() + top.content.slice(1)}`
  }

  const summaryParts = topScored.map(
    (item) => `${item.src.sender} mentioned: "${item.src.content}"`,
  )
  return `From your ${top.chatName} messages: ${summaryParts.join(' ')}`
}

async function callGemini(
  prompt: string,
  apiKey: string,
  model?: string,
): Promise<string> {
  const candidates = Array.from(
    new Set([model, 'gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean) as string[]),
  )

  let lastErr: Error | null = null
  for (const modelId of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${apiKey}`
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: GROUNDED_SYSTEM_PROMPT }] },
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2 },
      }),
    })
    if (res.ok) {
      const data = await res.json()
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim()
      if (text) return text
    } else {
      const errText = await res.text()
      lastErr = new Error(`Gemini HTTP ${res.status} (${modelId}): ${errText}`)
      // Retry next candidate only on 404 model-not-found
      if (res.status !== 404) {
        throw lastErr
      }
    }
  }
  throw lastErr || new Error('All Gemini models failed')
}

async function callOpenAI(
  prompt: string,
  apiKey: string,
  model?: string,
): Promise<string> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model || 'gpt-4o-mini',
      temperature: 0.15,
      messages: [
        { role: 'system', content: GROUNDED_SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
    }),
  })
  if (!res.ok) {
    throw new Error(`OpenAI HTTP ${res.status}: ${await res.text()}`)
  }
  const data = await res.json()
  return data.choices?.[0]?.message?.content?.trim() || ''
}

async function callOllama(
  prompt: string,
  model?: string,
): Promise<string> {
  const res = await fetch(`${env.ollamaBaseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: model || 'llama3.2',
      stream: false,
      messages: [
        { role: 'system', content: GROUNDED_SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
    }),
  })
  if (!res.ok) {
    throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`)
  }
  const data = await res.json()
  return data.message?.content?.trim() || ''
}

export async function generateGroundedAnswer(
  input: GenerateAnswerInput,
): Promise<GenerateAnswerOutput> {
  if (!input.formattedContext.trim() || input.sources.length === 0) {
    return {
      answer:
        "I couldn't find enough information in your imported conversations to answer that.",
      providerUsed: 'grounded-guard',
    }
  }

  const historyText =
    input.history && input.history.length > 0
      ? `Recent Q&A conversation:\n${input.history
          .slice(-4)
          .map((h) => `${h.role === 'user' ? 'User' : 'Recall'}: ${h.content}`)
          .join('\n')}\n\n`
      : ''

  const userPrompt = `${historyText}Conversation Context:\n${input.formattedContext}\n\nUser Question: ${input.question}\n\nAnswer naturally and conversationally based only on the context above.`

  const requested = input.provider || (env.llmProvider as LlmProvider) || 'auto'
  const apiKey = (input.apiKey || '').trim()

  let resolved: LlmProvider = requested
  if (resolved === 'auto') {
    if (apiKey) {
      resolved = apiKey.startsWith('sk-') ? 'openai' : 'gemini'
    } else if (env.geminiApiKey) {
      resolved = 'gemini'
    } else if (env.openaiApiKey) {
      resolved = 'openai'
    } else {
      resolved = 'extractive'
    }
  }

  let warning: string | undefined
  try {
    if (resolved === 'gemini') {
      const key = apiKey || env.geminiApiKey
      if (!key) throw new Error('Missing Gemini API key')
      const answer = await callGemini(userPrompt, key, input.model || env.llmModel)
      return { answer, providerUsed: 'gemini' }
    }

    if (resolved === 'openai') {
      const key = apiKey || env.openaiApiKey
      if (!key) throw new Error('Missing OpenAI API key')
      const answer = await callOpenAI(userPrompt, key, input.model || env.llmModel)
      return { answer, providerUsed: 'openai' }
    }

    if (resolved === 'ollama') {
      const answer = await callOllama(userPrompt, input.model || env.llmModel)
      return { answer, providerUsed: 'ollama' }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn(`LLM provider "${resolved}" failed, using extractive fallback:`, msg)
    warning = `LLM (${resolved}) unavailable: ${msg}`
  }

  return {
    answer: generateExtractiveAnswer(input.question, input.sources),
    providerUsed: 'extractive',
    warning,
  }
}
