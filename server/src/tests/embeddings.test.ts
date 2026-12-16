import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Server } from 'node:http'
import { createApp } from '../app.js'
import { initDatabase, pool } from '../db/pool.js'
import {
  checkMlServiceHealth,
  generatePendingEmbeddings,
} from '../modules/embeddings/embeddings.service.js'

let server: Server
let baseUrl = ''
const createdChatIds: number[] = []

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
  for (const chatId of createdChatIds) {
    await pool.query('DELETE FROM chats WHERE id = $1', [chatId])
  }
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await pool.end()
})

describe('M5 Embedding generation pipeline', () => {
  it('generates 384-dim embeddings without duplicates, supports regeneration, and cascades deletes', async () => {
    const ml = await checkMlServiceHealth()
    if (!ml.online) {
      throw new Error(
        `ML service must be running on port 8020 to run M5 integration test (${ml.error})`,
      )
    }

    const sampleChat = [
      '14/12/26, 6:30 pm - Aarav: Here is a Docker tutorial for beginners.',
      '14/12/26, 6:31 pm - Maya: <Media omitted>',
      '14/12/26, 6:32 pm - Maya: This message was deleted',
      '14/12/26, 6:33 pm - Aarav: This course covers containerization from scratch.',
    ].join('\n')

    // 1. Import chat (only 2 eligible text messages; media/deleted excluded)
    const importRes = await fetch(`${baseUrl}/api/imports/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatName: 'M5 Embedding Test Chat',
        content: sampleChat,
      }),
    })
    expect(importRes.status).toBe(201)
    const imported = await importRes.json()
    const chatId = Number(imported.chat.id)
    createdChatIds.push(chatId)

    expect(imported.stats.total).toBe(4)
    expect(imported.embeddings.status).toBe('completed')
    expect(imported.embeddings.insertedOrUpdated).toBe(2)
    expect(imported.embeddings.pendingRemaining).toBe(0)

    // 2. Verify stored dimensions = 384
    const dimRes = await pool.query<{ dims: number; cnt: number }>(
      `SELECT vector_dims(me.embedding) AS dims, COUNT(*)::int AS cnt
       FROM message_embeddings me
       JOIN messages m ON m.id = me.message_id
       WHERE m.chat_id = $1
       GROUP BY vector_dims(me.embedding)`,
      [chatId],
    )
    expect(dimRes.rows[0]).toEqual({ dims: 384, cnt: 2 })

    // 3. Re-running without force does nothing (no duplicate embeddings)
    const repeat = await generatePendingEmbeddings({ chatId })
    expect(repeat.status).toBe('nothing_to_do')
    expect(repeat.insertedOrUpdated).toBe(0)

    // 4. Regenerating with force=true updates cleanly without duplicating rows
    const regen = await generatePendingEmbeddings({ chatId, force: true })
    expect(regen.status).toBe('completed')
    expect(regen.insertedOrUpdated).toBe(2)

    const countAfterRegen = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt
       FROM message_embeddings me
       JOIN messages m ON m.id = me.message_id
       WHERE m.chat_id = $1`,
      [chatId],
    )
    expect(countAfterRegen.rows[0].cnt).toBe(2)

    // 5. Deleting a message cascades and deletes its embedding
    const msgRow = await pool.query<{ id: number }>(
      `SELECT id FROM messages WHERE chat_id = $1 AND message_type = 'text' LIMIT 1`,
      [chatId],
    )
    const deletedMsgId = msgRow.rows[0].id
    await pool.query('DELETE FROM messages WHERE id = $1', [deletedMsgId])

    const embAfterDel = await pool.query(
      'SELECT id FROM message_embeddings WHERE message_id = $1',
      [deletedMsgId],
    )
    expect(embAfterDel.rowCount).toBe(0)
  })
})
