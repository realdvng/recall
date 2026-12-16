import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Server } from 'node:http'
import { createApp } from '../app.js'
import { initDatabase, pool } from '../db/pool.js'
import { checkMlServiceHealth } from '../modules/embeddings/embeddings.service.js'
import { searchMessages, type SearchMode } from '../modules/search/search.service.js'

let server: Server
let baseUrl = ''
let evalChatId: number | null = null

interface EvalCase {
  name: string
  query: string
  expectedSubstring: string
}

const EVAL_DATASET: EvalCase[] = [
  {
    name: 'Exact keyword',
    query: 'FC Road',
    expectedSubstring: 'FC Road around 6 tomorrow',
  },
  {
    name: 'Paraphrased question (meetup)',
    query: 'Where did we plan to meet?',
    expectedSubstring: 'FC Road around 6 tomorrow',
  },
  {
    name: 'Semantic paraphrase (Docker)',
    query: 'containerization guide',
    expectedSubstring: 'Docker tutorial explains how to package applications into containers',
  },
  {
    name: 'Hinglish query (meetup)',
    query: 'kal milne ka plan kya hai',
    expectedSubstring: 'FC Road around 6 tomorrow',
  },
  {
    name: 'Question + repo',
    query: 'What GitHub repo was shared for vector search?',
    expectedSubstring: 'github.com/pgvector/pgvector',
  },
  {
    name: 'Trip budget question',
    query: 'How much money are we spending on the trip?',
    expectedSubstring: '5000 rupees',
  },
  {
    name: 'Exam schedule',
    query: 'When is the DSA test?',
    expectedSubstring: 'DSA exam next Monday',
  },
  {
    name: 'Hinglish Docker resource',
    query: 'Docker seekhne ka tutorial bhejo',
    expectedSubstring: 'Docker tutorial explains how to package applications into containers',
  },
  {
    name: 'Laptop bringer',
    query: 'Who is bringing a computer?',
    expectedSubstring: 'bring my laptop',
  },
  {
    name: 'Tech stack exact',
    query: 'pgvector',
    expectedSubstring: 'github.com/pgvector/pgvector',
  },
  {
    name: 'Hinglish trip kharcha',
    query: 'Lonavala trip ka kitna kharcha hai',
    expectedSubstring: '5000 rupees',
  },
]

function evaluateMode(
  rankedTextsPerQuery: string[][],
  dataset: EvalCase[],
  k = 3,
) {
  let recallHits = 0
  let precisionSum = 0
  let rrSum = 0

  dataset.forEach((item, idx) => {
    const topK = rankedTextsPerQuery[idx].slice(0, k)
    const matchIdx = topK.findIndex((txt) =>
      txt.toLowerCase().includes(item.expectedSubstring.toLowerCase()),
    )
    if (matchIdx !== -1) {
      recallHits += 1
      precisionSum += 1 / k
      rrSum += 1 / (matchIdx + 1)
    }
  })

  const n = dataset.length
  return {
    recallAtK: Number((recallHits / n).toFixed(3)),
    precisionAtK: Number((precisionSum / n).toFixed(3)),
    mrr: Number((rrSum / n).toFixed(3)),
  }
}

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
  if (evalChatId) {
    await pool.query('DELETE FROM chats WHERE id = $1', [evalChatId])
  }
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await pool.end()
})

describe('M6 Retrieval Quality Evaluation (Keyword vs Semantic vs Hybrid)', () => {
  it('evaluates Recall@3, Precision@3, and MRR across exact, paraphrase, and Hinglish queries', async () => {
    const ml = await checkMlServiceHealth()
    if (!ml.online) {
      throw new Error(`ML service must be running on port 8020 (${ml.error})`)
    }

    const evalChat = [
      "14/12/26, 6:00 pm - Rahul: Let's meet at FC Road around 6 tomorrow.",
      '14/12/26, 6:05 pm - Sneha: Sounds good, I will bring my laptop.',
      '14/12/26, 6:10 pm - Aarav: This Docker tutorial explains how to package applications into containers.',
      '14/12/26, 6:15 pm - Maya: For vector similarity in Postgres use https://github.com/pgvector/pgvector',
      '14/12/26, 6:20 pm - Rohan: Our budget for the Lonavala trip is around 5000 rupees.',
      '14/12/26, 6:25 pm - Rahul: Also remember we have the DSA exam next Monday.',
    ].join('\n')

    const importRes = await fetch(`${baseUrl}/api/imports/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatName: 'M6 Eval Chat',
        content: evalChat,
      }),
    })
    expect(importRes.status).toBe(201)
    const imported = await importRes.json()
    evalChatId = Number(imported.chat.id)
    expect(imported.embeddings.insertedOrUpdated).toBe(6)

    const modes: SearchMode[] = ['keyword', 'semantic', 'hybrid']
    const summary: Record<string, { recallAtK: number; precisionAtK: number; mrr: number }> = {}

    for (const mode of modes) {
      const resultsPerQuery: string[][] = []
      for (const item of EVAL_DATASET) {
        const res = await searchMessages({
          q: item.query,
          chatId: evalChatId,
          mode,
          limit: 3,
          contextWindow: 0,
        })
        resultsPerQuery.push(res.results.map((r) => r.message_text))
      }
      summary[mode] = evaluateMode(resultsPerQuery, EVAL_DATASET, 3)
    }

    console.log('M6 Retrieval Evaluation (K=3):', summary)

    expect(summary.semantic.recallAtK).toBeGreaterThan(summary.keyword.recallAtK)
    expect(summary.hybrid.recallAtK).toBeGreaterThanOrEqual(summary.semantic.recallAtK)
    expect(summary.hybrid.mrr).toBeGreaterThan(summary.keyword.mrr)
    expect(summary.hybrid.recallAtK).toBeGreaterThanOrEqual(0.8)
  }, 20_000)
})
