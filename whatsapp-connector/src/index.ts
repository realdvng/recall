import fs from 'node:fs'
import path from 'node:path'
import cors from 'cors'
import dotenv from 'dotenv'
import express from 'express'
import { WhatsAppConnectionManager } from './connection.js'

dotenv.config()

const PORT = Number(process.env.CONNECTOR_PORT || 4020)
const app = express()
app.use(cors())
app.use(express.json())

const manager = new WhatsAppConnectionManager()

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'recall-whatsapp-connector', ...manager.getState() })
})

app.get('/status', (_req, res) => {
  res.json(manager.getState())
})

app.post('/connect', async (_req, res) => {
  try {
    const state = await manager.connect()
    res.json(state)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Connect failed' })
  }
})

app.post('/disconnect', async (_req, res) => {
  try {
    const state = await manager.disconnect()
    res.json(state)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Disconnect failed' })
  }
})

app.get('/chats', async (_req, res) => {
  try {
    const chats = await manager.listChats()
    res.json({ chats })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list chats' })
  }
})

app.post('/sync', async (req, res) => {
  const externalChatIds = Array.isArray(req.body?.externalChatIds)
    ? req.body.externalChatIds.map(String)
    : []
  const limitPerChat = Math.min(500, Math.max(10, Number(req.body?.limitPerChat || 100)))

  if (externalChatIds.length === 0) {
    res.status(400).json({ error: 'Provide externalChatIds to sync.' })
    return
  }

  try {
    const results = await manager.syncChats(externalChatIds, limitPerChat)
    res.json({ results })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Sync failed' })
  }
})

app.post('/enabled-chats', (req, res) => {
  const externalChatIds = Array.isArray(req.body?.externalChatIds)
    ? req.body.externalChatIds.map(String)
    : []
  manager.getListener().setEnabledChatIds(externalChatIds)
  res.json({ ok: true, count: externalChatIds.length })
})

app.post('/bot-settings', (req, res) => {
  manager.getListener().setBotSettings(req.body || {})
  res.json({ ok: true })
})

app.listen(PORT, () => {
  console.log(`Recall WhatsApp Connector listening on http://localhost:${PORT}`)
  const savedSessionDir = path.resolve('.wwebjs_auth', 'session-recall-whatsapp')
  if (fs.existsSync(savedSessionDir)) {
    console.log('Saved WhatsApp session found; auto-resuming connection...')
    void manager.connect()
  }
})
