import type { SourceReference } from './contextBuilder.js'

export interface MappedCitation extends SourceReference {}

/**
 * Extract [S1], [S2], ... (or [S1, S2]) from LLM output and map strictly
 * against server-owned SourceReferences so the LLM cannot invent DB IDs.
 */
export function mapCitations(
  answerText: string,
  sourceMap: Map<string, SourceReference>,
): MappedCitation[] {
  const citedIds: string[] = []
  const seen = new Set<string>()

  // Match [S1], [S1, S2], [1]
  const bracketRe = /\[([^\]]+)\]/g
  let match: RegExpExecArray | null
  while ((match = bracketRe.exec(answerText)) !== null) {
    const inner = match[1]
    const tokens = inner.split(/[\s,;]+/)
    for (const rawTok of tokens) {
      const tok = rawTok.trim().toUpperCase()
      const normalized = /^S\d+$/.test(tok)
        ? tok
        : /^\d+$/.test(tok)
          ? `S${tok}`
          : null
      if (normalized && sourceMap.has(normalized) && !seen.has(normalized)) {
        seen.add(normalized)
        citedIds.push(normalized)
      }
    }
  }

  return citedIds
    .map((id) => sourceMap.get(id))
    .filter((ref): ref is SourceReference => Boolean(ref))
}
