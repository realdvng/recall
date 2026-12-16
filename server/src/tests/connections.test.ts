import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Server } from 'node:http'
import { createApp } from '../app.js'
import { env } from '../config/env.js'
import { initDatabase, pool } from '../db/pool.js'
import { checkMlServiceHealth } from '../modules/embeddings/embeddings.service.js'

let server: Server
let baseUrl = ''
let createdChatId: number | null = null

beforeAll(async () => {
  await initDatabase()
  const app = createApp()
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address()
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`
      }
      resolve()
    })
  })
})

afterAll(async () => {
  if (createdChatId) {
    await pool.query('DELETE FROM chats WHERE id = $1', [createdChatId])
  }
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await pool.end()
})

describe('M12 Direct WhatsApp incremental ingestion & deduplication', () => {
  it('enforces internal secret, deduplicates external_message_id, and generates embeddings', async () => {
    const ml = await checkMlServiceHealth()
    if (!ml.online) {
      throw new Error(`ML service must be running on port 8020 (${ml.error})`)
    }

    const unauth = await fetch(`${baseUrl}/api/internal/whatsapp/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(unauth.status).toBe(401)

    const payload = {
      externalChatId: 'test-m12-chat@g.us',
      chatName: 'M12 Test Group',
      isGroup: true,
      messages: [
        {
          externalMessageId: 'true_test-m12-chat@g.us_MSG001',
          sender: 'Rahul',
          messageText: 'Check the new Kubernetes notes: https://kubernetes.io/docs/home/',
          timestamp: '2026-12-16T06:00:00.000Z',
          messageType: 'text',
          urls: ['https://kubernetes.io/docs/home/'],
        },
        {
          externalMessageId: 'true_test-m12-chat@g.us_MSG002',
          sender: 'Devang',
          messageText: 'Got it, will review tonight.',
          timestamp: '2026-12-16T06:02:00.000Z',
          messageType: 'text',
          urls: [],
        },
      ],
    }

    // 1. Initial ingest
    const res1 = await fetch(`${baseUrl}/api/internal/whatsapp/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-token': env.connectorInternalSecret,
      },
      body: JSON.stringify(payload),
    })
    expect(res1.status).toBe(200)
    const d1 = await res1.json()
    createdChatId = d1.chatId
    expect(d1.inserted).toBe(2)
    expect(d1.skippedDuplicates).toBe(0)
    expect(d1.embeddings.insertedOrUpdated).toBe(2)

    // 2. Duplicate re-ingest + 1 new incremental message
    const res2 = await fetch(`${baseUrl}/api/internal/whatsapp/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-token': env.connectorInternalSecret,
      },
      body: JSON.stringify({
        ...payload,
        messages: [
          ...payload.messages,
          {
            externalMessageId: 'true_test-m12-chat@g.us_MSG003',
            sender: 'Sneha',
            messageText: 'Adding Redis queue next week.',
            timestamp: '2026-12-16T06:05:00.000Z',
            messageType: 'text',
            urls: [],
          },
        ],
      }),
    })
    expect(res2.status).toBe(200)
    const d2 = await res2.json()
    expect(d2.chatId).toBe(createdChatId)
    expect(d2.inserted).toBe(1)
    expect(d2.skippedDuplicates).toBe(2)
    expect(d2.embeddings.insertedOrUpdated).toBe(1)

    // 3. Status endpoint reflects imported whatsapp_web chat
    const statusRes = await fetch(`${baseUrl}/api/connections/whatsapp/status`)
    expect(statusRes.status).toBe(200)
    const statusData = await statusRes.json()
    expect(statusData.chatsImported).toBeGreaterThanOrEqual(1)
    expect(statusData.messagesImported).toBeGreaterThanOrEqual(3)

    // 4. Self-chat bot settings + internal /ask command reply
    const settingsRes = await fetch(`${baseUrl}/api/connections/whatsapp/bot-settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        selfBotEnabled: true,
        commandPrefix: '/recall',
        includeSourcesInReply: true,
      }),
    })
    expect(settingsRes.status).toBe(200)

    const askRes = await fetch(`${baseUrl}/api/internal/whatsapp/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-token': env.connectorInternalSecret,
      },
      body: JSON.stringify({
        question: 'What link was shared for Kubernetes?',
      }),
    })
    expect(askRes.status).toBe(200)
    const askData = await askRes.json()
    expect(askData.replyText).toContain('🤖 *Recall:*')
    expect(askData.replyText.toLowerCase()).toContain('kubernetes')
    expect(askData.replyText).toContain('_Sources:')
  })
})
