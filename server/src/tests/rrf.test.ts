import { describe, expect, it } from 'vitest'
import {
  reciprocalRankFusion,
  type SearchCandidate,
} from '../modules/search/search.service.js'

function makeCandidate(id: number, text: string, score = 1): SearchCandidate {
  return {
    id,
    chat_id: 1,
    chat_name: 'Test Chat',
    seq_index: id,
    sender: 'Alice',
    message_text: text,
    timestamp: '2026-12-14T18:30:00Z',
    message_type: 'text',
    urls: [],
    score,
  }
}

describe('reciprocalRankFusion', () => {
  it('boosts documents appearing in both keyword and semantic rankings', () => {
    const kw = [makeCandidate(1, 'A'), makeCandidate(2, 'B'), makeCandidate(3, 'C')]
    const sem = [makeCandidate(3, 'C'), makeCandidate(4, 'D'), makeCandidate(1, 'A')]

    const fused = reciprocalRankFusion(kw, sem, 60)
    // Docs 1 and 3 appear in both lists:
    // Doc 1: 1/61 + 1/63
    // Doc 3: 1/63 + 1/61 -> tied at top, both higher than doc 2 (1/62) or doc 4 (1/62)
    expect([1, 3]).toContain(fused[0].id)
    expect([1, 3]).toContain(fused[1].id)
    expect(fused[0].matchedBy).toBe('both')
    expect(fused[1].matchedBy).toBe('both')
    expect(fused[0].rrfScore).toBeGreaterThan(fused[2].rrfScore)
  })
})
