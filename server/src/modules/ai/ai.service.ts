import { pool } from '../../db/pool.js'
import type { ConversationTurn, LlmProvider } from './llm.service.js'
import { runRagPipeline } from './rag.service.js'

export interface AskWithPersistenceInput {
  question: string
  sessionId?: number | null
  chatId?: number | null
  topK?: number
  provider?: LlmProvider
  apiKey?: string
  model?: string
}

export async function listQaSessions() {
  const res = await pool.query(
    `SELECT id::int, chat_id::int, title, created_at, updated_at
     FROM qa_sessions
     ORDER BY updated_at DESC
     LIMIT 30`,
  )
  return res.rows
}

export async function getQaSessionWithMessages(sessionId: number) {
  const sessionRes = await pool.query(
    `SELECT id::int, chat_id::int, title, created_at, updated_at
     FROM qa_sessions
     WHERE id = $1`,
    [sessionId],
  )
  if (sessionRes.rowCount === 0) return null

  const msgRes = await pool.query(
    `SELECT id::int, session_id::int, role, content, sources, created_at
     FROM qa_messages
     WHERE session_id = $1
     ORDER BY created_at ASC, id ASC`,
    [sessionId],
  )

  return {
    session: sessionRes.rows[0],
    messages: msgRes.rows,
  }
}

export async function deleteQaSession(sessionId: number): Promise<boolean> {
  const res = await pool.query('DELETE FROM qa_sessions WHERE id = $1', [sessionId])
  return (res.rowCount ?? 0) > 0
}

export async function askRecall(input: AskWithPersistenceInput) {
  let sessionId = input.sessionId ?? null
  let history: ConversationTurn[] = []

  if (sessionId) {
    const existing = await getQaSessionWithMessages(sessionId)
    if (existing) {
      history = existing.messages.slice(-6).map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }))
    } else {
      sessionId = null
    }
  }

  if (!sessionId) {
    const title = input.question.trim().slice(0, 80) || 'Ask Recall Session'
    const created = await pool.query<{ id: number }>(
      `INSERT INTO qa_sessions (user_id, chat_id, title)
       VALUES (1, $1, $2)
       RETURNING id::int`,
      [input.chatId ?? null, title],
    )
    sessionId = created.rows[0].id
  }

  const ragResult = await runRagPipeline({
    question: input.question,
    chatId: input.chatId ?? null,
    topK: input.topK ?? 10,
    history,
    provider: input.provider,
    apiKey: input.apiKey,
    model: input.model,
  })

  await pool.query(
    `INSERT INTO qa_messages (session_id, role, content, sources)
     VALUES ($1, 'user', $2, '[]'::jsonb)`,
    [sessionId, input.question.trim()],
  )

  await pool.query(
    `INSERT INTO qa_messages (session_id, role, content, sources)
     VALUES ($1, 'assistant', $2, $3::jsonb)`,
    [sessionId, ragResult.answer, JSON.stringify(ragResult.citations)],
  )

  await pool.query('UPDATE qa_sessions SET updated_at = NOW() WHERE id = $1', [
    sessionId,
  ])

  return {
    sessionId,
    ...ragResult,
  }
}
