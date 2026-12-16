import type { Request, Response } from 'express'
import {
  askRecall,
  deleteQaSession,
  getQaSessionWithMessages,
  listQaSessions,
} from './ai.service.js'
import type { LlmProvider } from './llm.service.js'

export async function handleAsk(req: Request, res: Response) {
  const question = String(req.body?.question || '').trim()
  if (!question) {
    res.status(400).json({ error: 'Question cannot be empty.' })
    return
  }

  const sessionId = req.body?.sessionId ? Number(req.body.sessionId) : null
  const chatId = req.body?.chatId ? Number(req.body.chatId) : null
  const topK = req.body?.topK ? Number(req.body.topK) : 10
  const provider = req.body?.provider as LlmProvider | undefined
  const apiKey = req.body?.apiKey ? String(req.body.apiKey) : undefined
  const model = req.body?.model ? String(req.body.model) : undefined

  try {
    const result = await askRecall({
      question,
      sessionId,
      chatId,
      topK,
      provider,
      apiKey,
      model,
    })
    res.json(result)
  } catch (err) {
    console.error('POST /api/ask failed:', err)
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to answer question.',
    })
  }
}

export async function handleListSessions(_req: Request, res: Response) {
  try {
    const sessions = await listQaSessions()
    res.json({ sessions })
  } catch (err) {
    console.error('List QA sessions failed:', err)
    res.status(500).json({ error: 'Failed to list QA sessions.' })
  }
}

export async function handleGetSession(req: Request, res: Response) {
  const id = Number(req.params.id)
  if (!Number.isFinite(id)) {
    res.status(400).json({ error: 'Invalid session id.' })
    return
  }
  try {
    const data = await getQaSessionWithMessages(id)
    if (!data) {
      res.status(404).json({ error: 'Session not found.' })
      return
    }
    res.json(data)
  } catch (err) {
    console.error('Get QA session failed:', err)
    res.status(500).json({ error: 'Failed to load QA session.' })
  }
}

export async function handleDeleteSession(req: Request, res: Response) {
  const id = Number(req.params.id)
  if (!Number.isFinite(id)) {
    res.status(400).json({ error: 'Invalid session id.' })
    return
  }
  try {
    const ok = await deleteQaSession(id)
    if (!ok) {
      res.status(404).json({ error: 'Session not found.' })
      return
    }
    res.json({ deletedId: id })
  } catch (err) {
    console.error('Delete QA session failed:', err)
    res.status(500).json({ error: 'Failed to delete QA session.' })
  }
}
