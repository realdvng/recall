import { Router, type NextFunction, type Request, type Response } from 'express'
import { env } from '../../config/env.js'
import {
  answerWhatsAppSelfCommand,
  connectWhatsApp,
  disconnectWhatsApp,
  getEnabledExternalChatIds,
  getWhatsAppBotSettings,
  getWhatsAppConnectionSummary,
  ingestWhatsAppBatch,
  listWhatsAppChats,
  syncWhatsAppChats,
  toggleChatSync,
  updateDbConnectionStatus,
  updateWhatsAppBotSettings,
} from './connections.service.js'

export const connectionsRouter = Router()
export const internalWhatsAppRouter = Router()

function requireInternalSecret(req: Request, res: Response, next: NextFunction) {
  const token = req.header('x-internal-token')
  if (token !== env.connectorInternalSecret) {
    res.status(401).json({ error: 'Unauthorized internal connector request.' })
    return
  }
  next()
}

internalWhatsAppRouter.use(requireInternalSecret)

internalWhatsAppRouter.post('/ingest', async (req, res) => {
  const { externalChatId, chatName, isGroup, messages, skipEmbeddings } = req.body || {}
  if (!externalChatId || !chatName || !Array.isArray(messages)) {
    res.status(400).json({ error: 'Invalid ingest payload.' })
    return
  }
  try {
    const result = await ingestWhatsAppBatch({
      externalChatId: String(externalChatId),
      chatName: String(chatName),
      isGroup: Boolean(isGroup),
      messages,
      skipEmbeddings: Boolean(skipEmbeddings),
    })
    res.json(result)
  } catch (err) {
    console.error('Internal ingest failed:', err)
    res.status(500).json({ error: 'Failed to ingest WhatsApp messages.' })
  }
})

internalWhatsAppRouter.post('/status', async (req, res) => {
  try {
    await updateDbConnectionStatus(req.body || {})
    res.json({ ok: true })
  } catch (err) {
    console.error('Status update failed:', err)
    res.status(500).json({ error: 'Failed to update status.' })
  }
})

internalWhatsAppRouter.get('/enabled-chats', async (_req, res) => {
  try {
    const externalChatIds = await getEnabledExternalChatIds()
    res.json({ externalChatIds })
  } catch (err) {
    console.error('Get enabled chats failed:', err)
    res.status(500).json({ error: 'Failed to load enabled chats.' })
  }
})

internalWhatsAppRouter.get('/bot-settings', async (_req, res) => {
  try {
    const settings = await getWhatsAppBotSettings()
    res.json(settings)
  } catch (err) {
    console.error('Get bot settings failed:', err)
    res.status(500).json({ error: 'Failed to load bot settings.' })
  }
})

internalWhatsAppRouter.post('/ask', async (req, res) => {
  const question = String(req.body?.question || '').trim()
  if (!question) {
    res.status(400).json({ error: 'Question cannot be empty.' })
    return
  }
  try {
    const result = await answerWhatsAppSelfCommand(question)
    res.json(result)
  } catch (err) {
    console.error('Internal WhatsApp ask failed:', err)
    res.status(500).json({ error: 'Failed to generate Recall reply.' })
  }
})

connectionsRouter.get('/whatsapp/status', async (_req, res) => {
  try {
    const summary = await getWhatsAppConnectionSummary()
    res.json(summary)
  } catch (err) {
    console.error('WhatsApp status failed:', err)
    res.status(500).json({ error: 'Failed to fetch WhatsApp connection status.' })
  }
})

connectionsRouter.post('/whatsapp/connect', async (_req, res) => {
  try {
    const state = await connectWhatsApp()
    res.json(state)
  } catch (err) {
    res.status(503).json({
      error:
        err instanceof Error
          ? `WhatsApp connector unreachable: ${err.message}`
          : 'WhatsApp connector unreachable',
    })
  }
})

connectionsRouter.post('/whatsapp/disconnect', async (_req, res) => {
  try {
    const state = await disconnectWhatsApp()
    res.json(state)
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : 'Disconnect failed',
    })
  }
})

connectionsRouter.get('/whatsapp/chats', async (_req, res) => {
  try {
    const chats = await listWhatsAppChats()
    res.json({ chats })
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to list WhatsApp chats',
    })
  }
})

connectionsRouter.post('/whatsapp/sync', async (req, res) => {
  const externalChatIds = Array.isArray(req.body?.externalChatIds)
    ? req.body.externalChatIds.map(String)
    : []
  const limitPerChat = Number(req.body?.limitPerChat || 100)

  try {
    const targetIds =
      externalChatIds.length > 0 ? externalChatIds : await getEnabledExternalChatIds()

    if (targetIds.length === 0) {
      res.status(400).json({ error: 'Select at least one WhatsApp chat to sync.' })
      return
    }

    const data = await syncWhatsAppChats(targetIds, limitPerChat)
    res.json(data)
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Sync failed',
    })
  }
})

connectionsRouter.post('/whatsapp/chats/toggle', async (req, res) => {
  const { externalChatId, chatName, isGroup, enabled } = req.body || {}
  if (!externalChatId || !chatName) {
    res.status(400).json({ error: 'externalChatId and chatName are required.' })
    return
  }
  try {
    const data = await toggleChatSync({
      externalChatId: String(externalChatId),
      chatName: String(chatName),
      isGroup: Boolean(isGroup),
      enabled: Boolean(enabled),
    })
    res.json(data)
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to update chat sync state',
    })
  }
})

connectionsRouter.get('/whatsapp/bot-settings', async (_req, res) => {
  try {
    const settings = await getWhatsAppBotSettings()
    res.json(settings)
  } catch (err) {
    res.status(500).json({ error: 'Failed to load bot settings' })
  }
})

connectionsRouter.post('/whatsapp/bot-settings', async (req, res) => {
  try {
    const settings = await updateWhatsAppBotSettings(req.body || {})
    res.json(settings)
  } catch (err) {
    res.status(500).json({ error: 'Failed to update bot settings' })
  }
})
