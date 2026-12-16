import type { NormalizedMessage } from './messageNormalizer.js'

const RECALL_API_URL = process.env.RECALL_API_URL || 'http://127.0.0.1:4010'
const INTERNAL_SECRET =
  process.env.CONNECTOR_INTERNAL_SECRET || 'recall-local-connector-secret'

async function postInternal(path: string, body: unknown) {
  const res = await fetch(`${RECALL_API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-internal-token': INTERNAL_SECRET,
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const detail = await res.text()
    throw new Error(`Recall API ${path} HTTP ${res.status}: ${detail}`)
  }
  return res.json()
}

export async function pushIngestBatch(payload: {
  externalChatId: string
  chatName: string
  isGroup: boolean
  messages: NormalizedMessage[]
}) {
  return postInternal('/api/internal/whatsapp/ingest', payload)
}

export async function reportConnectionStatus(payload: {
  status: string
  accountName?: string | null
  phoneNumber?: string | null
  lastError?: string | null
}) {
  try {
    await postInternal('/api/internal/whatsapp/status', payload)
  } catch (err) {
    console.warn('Could not report status to Recall server:', err)
  }
}

export async function fetchEnabledSyncChatIds(): Promise<Set<string>> {
  try {
    const res = await fetch(`${RECALL_API_URL}/api/internal/whatsapp/enabled-chats`, {
      headers: { 'x-internal-token': INTERNAL_SECRET },
    })
    if (!res.ok) return new Set()
    const data = (await res.json()) as { externalChatIds?: string[] }
    return new Set(data.externalChatIds || [])
  } catch {
    return new Set()
  }
}

export interface BotSettingsPayload {
  selfBotEnabled: boolean
  commandPrefix: string
  selfChatId: string | null
  includeSourcesInReply?: boolean
}

export async function fetchBotSettings(): Promise<BotSettingsPayload | null> {
  try {
    const res = await fetch(`${RECALL_API_URL}/api/internal/whatsapp/bot-settings`, {
      headers: { 'x-internal-token': INTERNAL_SECRET },
    })
    if (!res.ok) return null
    return (await res.json()) as BotSettingsPayload
  } catch {
    return null
  }
}

export async function askRecallFromWhatsApp(question: string): Promise<{ replyText: string }> {
  return postInternal('/api/internal/whatsapp/ask', { question }) as Promise<{
    replyText: string
  }>
}
