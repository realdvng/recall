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

export type SearchMode = 'hybrid' | 'semantic' | 'keyword'

export interface SearchHit extends ContextMessage {
  chat_id: number
  chat_name: string
  rank: number
  rrfScore?: number
  keywordRank?: number | null
  semanticRank?: number | null
  semanticSimilarity?: number | null
  matchedBy?: 'both' | 'keyword' | 'semantic'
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

export interface CitationRef {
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

export interface QaSessionSummary {
  id: number
  chat_id: number | null
  title: string
  created_at: string
  updated_at: string
}

export interface QaMessageItem {
  id: number
  session_id: number
  role: 'user' | 'assistant'
  content: string
  sources: CitationRef[]
  created_at: string
}

export async function askRecallQuestion(params: {
  question: string
  sessionId?: number | null
  chatId?: number | null
  topK?: number
  provider?: 'auto' | 'gemini' | 'openai' | 'ollama' | 'extractive'
  apiKey?: string
}): Promise<{
  sessionId: number
  answer: string
  citations: CitationRef[]
  providerUsed: string
  warning?: string
  latencyMs: number
}> {
  const res = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Failed to ask Recall')
  return data
}

export async function fetchQaSessions(): Promise<QaSessionSummary[]> {
  const res = await fetch('/api/qa/sessions')
  if (!res.ok) throw new Error('Failed to load Q&A sessions')
  const data = await res.json()
  return data.sessions
}

export async function fetchQaSession(sessionId: number): Promise<{
  session: QaSessionSummary
  messages: QaMessageItem[]
}> {
  const res = await fetch(`/api/qa/sessions/${sessionId}`)
  if (!res.ok) throw new Error('Failed to load Q&A session')
  return res.json()
}

export async function deleteQaSession(sessionId: number): Promise<void> {
  const res = await fetch(`/api/qa/sessions/${sessionId}`, { method: 'DELETE' })
  if (!res.ok) throw new Error('Failed to delete Q&A session')
}

export async function fetchMessagesAround(
  chatId: number,
  aroundSeq: number,
  window = 8,
): Promise<ContextMessage[]> {
  const res = await fetch(
    `/api/messages/chat/${chatId}?aroundSeq=${aroundSeq}&window=${window}`,
  )
  if (!res.ok) throw new Error('Failed to load conversation context')
  const data = await res.json()
  return data.messages
}

export interface WhatsAppBotSettings {
  selfBotEnabled: boolean
  commandPrefix: string
  selfChatId: string | null
  includeSourcesInReply: boolean
}

export interface WhatsAppConnectionSummary {
  connectorOnline: boolean
  status: string
  accountName: string | null
  phoneNumber: string | null
  lastError: string | null
  qrDataUrl: string | null
  qrGeneratedAt: string | null
  lastSyncAt: string | null
  chatsImported: number
  messagesImported: number
  botSettings?: WhatsAppBotSettings
}

export interface WhatsAppAccessibleChat {
  externalChatId: string
  chatName: string
  isGroup: boolean
  unreadCount: number
  lastMessageAt: string | null
  syncEnabled: boolean
  importedCount: number
  lastSyncedAt: string | null
}

export async function fetchWhatsAppStatus(): Promise<WhatsAppConnectionSummary> {
  const res = await fetch('/api/connections/whatsapp/status')
  if (!res.ok) throw new Error('Failed to fetch WhatsApp connection status')
  return res.json()
}

export async function connectWhatsAppAccount() {
  const res = await fetch('/api/connections/whatsapp/connect', { method: 'POST' })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Connect failed')
  return data
}

export async function disconnectWhatsAppAccount() {
  const res = await fetch('/api/connections/whatsapp/disconnect', { method: 'POST' })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Disconnect failed')
  return data
}

export async function fetchWhatsAppChats(): Promise<WhatsAppAccessibleChat[]> {
  const res = await fetch('/api/connections/whatsapp/chats')
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Failed to load WhatsApp chats')
  return data.chats
}

export async function syncSelectedWhatsAppChats(
  externalChatIds: string[],
  limitPerChat = 100,
) {
  const res = await fetch('/api/connections/whatsapp/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ externalChatIds, limitPerChat }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Sync failed')
  return data
}

export async function toggleWhatsAppChatLiveSync(params: {
  externalChatId: string
  chatName: string
  isGroup: boolean
  enabled: boolean
}) {
  const res = await fetch('/api/connections/whatsapp/chats/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Toggle failed')
  return data
}

export async function saveWhatsAppBotSettings(
  settings: Partial<WhatsAppBotSettings>,
): Promise<WhatsAppBotSettings> {
  const res = await fetch('/api/connections/whatsapp/bot-settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Failed to save bot settings')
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
  mode?: SearchMode
}): Promise<{
  total: number
  mode: SearchMode
  requestedMode?: SearchMode
  fallbackReason?: string
  results: SearchHit[]
}> {
  const qs = new URLSearchParams()
  if (params.q.trim()) qs.set('q', params.q.trim())
  if (params.chatId) qs.set('chatId', String(params.chatId))
  if (params.sender?.trim()) qs.set('sender', params.sender.trim())
  if (params.hasLinks) qs.set('hasLinks', 'true')
  if (params.mode) qs.set('mode', params.mode)
  qs.set('contextWindow', String(params.contextWindow ?? 2))

  const res = await fetch(`/api/search?${qs.toString()}`)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Search failed')
  return data
}
