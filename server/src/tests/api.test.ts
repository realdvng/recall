import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../app.js'
import { initDatabase, pool } from '../db/pool.js'
import type { Server } from 'node:http'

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

describe('Recall import & keyword search API', () => {
  it('imports a WhatsApp chat and retrieves matches with nearby context', async () => {
    const sampleChat = [
      '14/12/26, 6:30 pm - Person A: Hey, anyone learning containers?',
      '14/12/26, 6:31 pm - Person B: Yeah! Trying to learn Docker this week.',
      '14/12/26, 6:32 pm - Person A: Check out this GitHub repo for learning Docker: https://github.com/docker/getting-started',
      '14/12/26, 6:35 pm - Person B: Awesome, bookmarking this!',
    ].join('\n')

    const importRes = await fetch(`${baseUrl}/api/imports/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatName: 'Dev Study Group',
        content: sampleChat,
      }),
    })
    expect(importRes.status).toBe(201)
    const imported = await importRes.json()
    createdChatId = Number(imported.chat.id)
    expect(imported.stats.total).toBe(4)
    expect(imported.stats.urlsCount).toBe(1)

    const searchRes = await fetch(
      `${baseUrl}/api/search?q=${encodeURIComponent('Docker')}&chatId=${createdChatId}&hasLinks=true&contextWindow=1`,
    )
    expect(searchRes.status).toBe(200)
    const searchData = await searchRes.json()
    expect(searchData.total).toBe(1)

    const hit = searchData.results[0]
    expect(hit.sender).toBe('Person A')
    expect(hit.chat_name).toBe('Dev Study Group')
    expect(hit.urls).toContain('https://github.com/docker/getting-started')
    expect(hit.contextBefore).toHaveLength(1)
    expect(hit.contextAfter).toHaveLength(1)
  })
})
