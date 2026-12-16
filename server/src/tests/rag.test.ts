import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Server } from 'node:http'
import { createApp } from '../app.js'
import { initDatabase, pool } from '../db/pool.js'
import { mapCitations } from '../modules/ai/citation.service.js'
import type { SourceReference } from '../modules/ai/contextBuilder.js'
import { checkMlServiceHealth } from '../modules/embeddings/embeddings.service.js'

let server: Server
let baseUrl = ''
const createdChatIds: number[] = []
const createdSessionIds: number[] = []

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
  for (const sid of createdSessionIds) {
    await pool.query('DELETE FROM qa_sessions WHERE id = $1', [sid])
  }
  for (const cid of createdChatIds) {
    await pool.query('DELETE FROM chats WHERE id = $1', [cid])
  }
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await pool.end()
})

describe('M7 Citation mapping', () => {
  it('maps valid [S1]/[S2] citations and ignores fabricated [S99] IDs', () => {
    const sourceMap = new Map<string, SourceReference>([
      [
        'S1',
        {
          sourceId: 'S1',
          messageId: 101,
          chatId: 1,
          chatName: 'College Friends',
          seqIndex: 0,
          sender: 'Rahul',
          timestamp: '2026-12-15T18:30:00Z',
          content: "Let's meet at FC Road tomorrow.",
          urls: [],
        },
      ],
    ])

    const mapped = mapCitations(
      'You planned to meet at FC Road [S1] and maybe somewhere else [S99].',
      sourceMap,
    )
    expect(mapped).toHaveLength(1)
    expect(mapped[0].messageId).toBe(101)
    expect(mapped[0].sender).toBe('Rahul')
  })
})

describe('M7 RAG Question Answering (POST /api/ask)', () => {
  it('answers factual, follow-up, and insufficient-evidence questions with persisted sessions and citations', async () => {
    const ml = await checkMlServiceHealth()
    if (!ml.online) {
      throw new Error(`ML service must be running on port 8020 (${ml.error})`)
    }

    const chat1 = [
      "15/12/26, 6:30 pm - Rahul: Let's meet at FC Road tomorrow around 6 PM.",
      '15/12/26, 6:32 pm - Devang: Sure, around 6 PM works for me.',
      '15/12/26, 6:35 pm - Rahul: For the backend stack we decided to use Node.js, Express, and PostgreSQL with pgvector.',
      '15/12/26, 6:40 pm - Sneha: I will finish the internship resume review by Friday.',
    ].join('\n')

    const importRes = await fetch(`${baseUrl}/api/imports/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatName: 'College Friends M7',
        content: chat1,
      }),
    })
    expect(importRes.status).toBe(201)
    const imported = await importRes.json()
    const chatId = Number(imported.chat.id)
    createdChatIds.push(chatId)

    // 1. Factual question
    const ask1 = await fetch(`${baseUrl}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Where did we plan to meet?',
        chatId,
        topK: 5,
      }),
    })
    expect(ask1.status).toBe(200)
    const ans1 = await ask1.json()
    createdSessionIds.push(ans1.sessionId)
    expect(ans1.answer.toLowerCase()).toContain('fc road')
    expect(ans1.citations.length).toBeGreaterThanOrEqual(1)
    expect(ans1.citations[0].chatId).toBe(chatId)

    // 2. Follow-up question reusing sessionId
    const ask2 = await fetch(`${baseUrl}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Who suggested it?',
        sessionId: ans1.sessionId,
        chatId,
        topK: 5,
      }),
    })
    expect(ask2.status).toBe(200)
    const ans2 = await ask2.json()
    expect(ans2.sessionId).toBe(ans1.sessionId)
    expect(ans2.answer).toContain('Rahul')

    // 3. Verify QA session persistence (2 user + 2 assistant = 4 messages)
    const sessRes = await fetch(`${baseUrl}/api/qa/sessions/${ans1.sessionId}`)
    expect(sessRes.status).toBe(200)
    const sessData = await sessRes.json()
    expect(sessData.messages).toHaveLength(4)

    // 4. Insufficient evidence guard
    const ask3 = await fetch(`${baseUrl}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'What is my passport number and flight gate?',
        chatId,
        topK: 5,
      }),
    })
    expect(ask3.status).toBe(200)
    const ans3 = await ask3.json()
    expect(ans3.answer.toLowerCase()).toContain("couldn't find enough information")
    expect(ans3.citations).toHaveLength(0)
  })
})
