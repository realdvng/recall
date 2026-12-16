export interface ChatSummary {
  id: number
  chat_name: string
  chat_type: string
  source_filename: string | null
  message_count: number
  participant_count: number
  link_count: number
  imported_at: string
}

export interface ContextMessage {
  id: number
  seq_index: number
  sender: string | null
  message_text: string
  timestamp: string
  message_type: string
  urls: string[]
}

export interface SearchHit extends ContextMessage {
  chat_id: number
  chat_name: string
  rank: number
  contextBefore: ContextMessage[]
  contextAfter: ContextMessage[]
}

export interface EmbeddingStatus {
  mlService: {
    online: boolean
    modelName?: string
    dimensions?: number
    error?: string
  }
  modelName: string
  eligibleMessages: number
  embeddedMessages: number
  pendingMessages: number
}

export async function fetchEmbeddingStatus(chatId?: number | null): Promise<EmbeddingStatus> {
  const qs = chatId ? `?chatId=${chatId}` : ''
  const res = await fetch(`/api/embeddings/status${qs}`)
  if (!res.ok) throw new Error('Failed to fetch embedding status')
  return res.json()
}

export async function triggerGenerateEmbeddings(params: {
  chatId?: number | null
  force?: boolean
}) {
  const res = await fetch('/api/embeddings/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Embedding generation failed')
  return data
}

export async function fetchChats(): Promise<ChatSummary[]> {
  const res = await fetch('/api/chats')
  if (!res.ok) throw new Error('Failed to fetch chats')
  const data = await res.json()
  return data.chats
}

export async function deleteChat(chatId: number): Promise<void> {
  const res = await fetch(`/api/chats/${chatId}`, { method: 'DELETE' })
  if (!res.ok) throw new Error('Failed to delete chat')
}

export async function importWhatsAppFile(params: {
  file?: File
  content?: string
  chatName: string
  dateOrder: 'auto' | 'DMY' | 'MDY'
}) {
  if (params.file) {
    const form = new FormData()
    form.append('file', params.file)
    form.append('chatName', params.chatName)
    form.append('dateOrder', params.dateOrder)
    const res = await fetch('/api/imports/whatsapp', { method: 'POST', body: form })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Import failed')
    return data
  }

  const res = await fetch('/api/imports/whatsapp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chatName: params.chatName,
      content: params.content,
      dateOrder: params.dateOrder,
    }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Import failed')
  return data
}

export async function searchMessages(params: {
  q: string
  chatId?: number | null
  sender?: string
  hasLinks?: boolean
  contextWindow?: number
}): Promise<{ total: number; results: SearchHit[] }> {
  const qs = new URLSearchParams()
  if (params.q.trim()) qs.set('q', params.q.trim())
  if (params.chatId) qs.set('chatId', String(params.chatId))
  if (params.sender?.trim()) qs.set('sender', params.sender.trim())
  if (params.hasLinks) qs.set('hasLinks', 'true')
  qs.set('contextWindow', String(params.contextWindow ?? 2))

  const res = await fetch(`/api/search?${qs.toString()}`)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Search failed')
  return data
}
