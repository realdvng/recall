export interface RetrievedMessageForContext {
  id: number
  chat_id: number
  chat_name: string
  seq_index: number
  sender: string | null
  message_text: string
  timestamp: string
  urls: string[]
  semanticSimilarity?: number | null
  matchedBy?: 'both' | 'keyword' | 'semantic'
  contextBefore?: Array<{
    id: number
    seq_index: number
    sender: string | null
    message_text: string
    timestamp: string
    urls: string[]
  }>
  contextAfter?: Array<{
    id: number
    seq_index: number
    sender: string | null
    message_text: string
    timestamp: string
    urls: string[]
  }>
}

export interface SourceReference {
  sourceId: string
  messageId: number
  chatId: number
  chatName: string
  seqIndex: number
  sender: string
  timestamp: string
  content: string
  urls: string[]
}

export interface BuiltContext {
  formattedContext: string
  sources: SourceReference[]
  sourceMap: Map<string, SourceReference>
}

function formatDate(ts: string): string {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ts
  return d.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function formatTime(ts: string): string {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function buildRagContext(
  hits: RetrievedMessageForContext[],
  maxTotalMessages = 18,
): BuiltContext {
  const seenMessageIds = new Set<number>()
  const orderedEntries: Array<{
    id: number
    chatId: number
    chatName: string
    seqIndex: number
    sender: string
    timestamp: string
    content: string
    urls: string[]
  }> = []

  for (const hit of hits) {
    if (orderedEntries.length >= maxTotalMessages) break

    // Include 1 immediate before/after message if useful and not already present
    const candidates = [
      ...(hit.contextBefore?.slice(-1) ?? []).map((c) => ({
        id: c.id,
        chatId: hit.chat_id,
        chatName: hit.chat_name,
        seqIndex: c.seq_index,
        sender: c.sender || 'System',
        timestamp: c.timestamp,
        content: c.message_text,
        urls: c.urls || [],
      })),
      {
        id: hit.id,
        chatId: hit.chat_id,
        chatName: hit.chat_name,
        seqIndex: hit.seq_index,
        sender: hit.sender || 'System',
        timestamp: hit.timestamp,
        content: hit.message_text,
        urls: hit.urls || [],
      },
      ...(hit.contextAfter?.slice(0, 1) ?? []).map((c) => ({
        id: c.id,
        chatId: hit.chat_id,
        chatName: hit.chat_name,
        seqIndex: c.seq_index,
        sender: c.sender || 'System',
        timestamp: c.timestamp,
        content: c.message_text,
        urls: c.urls || [],
      })),
    ]

    for (const item of candidates) {
      if (orderedEntries.length >= maxTotalMessages) break
      if (seenMessageIds.has(item.id)) continue
      seenMessageIds.add(item.id)
      orderedEntries.push(item)
    }
  }

  const sources: SourceReference[] = []
  const sourceMap = new Map<string, SourceReference>()
  const blocks: string[] = []

  orderedEntries.forEach((entry, idx) => {
    const sourceId = `S${idx + 1}`
    const ref: SourceReference = {
      sourceId,
      messageId: entry.id,
      chatId: entry.chatId,
      chatName: entry.chatName,
      seqIndex: entry.seqIndex,
      sender: entry.sender,
      timestamp: entry.timestamp,
      content: entry.content,
      urls: entry.urls,
    }
    sources.push(ref)
    sourceMap.set(sourceId, ref)

    blocks.push(
      [
        `Chat: ${entry.chatName}`,
        `Date: ${formatDate(entry.timestamp)}`,
        `[${sourceId}]`,
        `Sender: ${entry.sender}`,
        `Time: ${formatTime(entry.timestamp)}`,
        `Content: ${entry.content}`,
      ].join('\n'),
    )
  })

  return {
    formattedContext: blocks.join('\n\n'),
    sources,
    sourceMap,
  }
}
