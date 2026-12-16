import { env } from '../../config/env.js'
import { pool } from '../../db/pool.js'
import { askRecall } from '../ai/ai.service.js'
import { generatePendingEmbeddings } from '../embeddings/embeddings.service.js'

export interface IngestMessageItem {
  externalMessageId: string
  sender: string | null
  messageText: string
  timestamp: string
  messageType: 'text' | 'media' | 'deleted' | 'system'
  urls?: string[]
}

export interface IngestBatchInput {
  externalChatId: string
  chatName: string
  isGroup: boolean
  messages: IngestMessageItem[]
  skipEmbeddings?: boolean
}

export async function ingestWhatsAppBatch(input: IngestBatchInput) {
  const client = await pool.connect()
  let chatId = 0
  let inserted = 0

  try {
    await client.query('BEGIN')

    const chatRes = await client.query<{ id: number }>(
      `INSERT INTO chats (user_id, chat_name, chat_type, source, external_chat_id, sync_enabled, last_synced_at)
       VALUES (1, $1, $2, 'whatsapp_web', $3, TRUE, NOW())
       ON CONFLICT (source, external_chat_id) WHERE external_chat_id IS NOT NULL
       DO UPDATE SET
         chat_name = EXCLUDED.chat_name,
         sync_enabled = TRUE,
         last_synced_at = NOW()
       RETURNING id::int`,
      [input.chatName, input.isGroup ? 'whatsapp_group' : 'whatsapp', input.externalChatId],
    )
    chatId = chatRes.rows[0].id

    const maxSeqRes = await client.query<{ next_seq: number }>(
      `SELECT COALESCE(MAX(seq_index), -1)::int + 1 AS next_seq
       FROM messages
       WHERE chat_id = $1`,
      [chatId],
    )
    let nextSeq = maxSeqRes.rows[0]?.next_seq ?? 0

    for (const msg of input.messages) {
      if (!msg.externalMessageId || !msg.messageText) continue
      const ins = await client.query(
        `INSERT INTO messages (
           chat_id, seq_index, sender, message_text, timestamp, message_type, source, external_message_id, urls
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'whatsapp_web', $7, $8)
         ON CONFLICT (chat_id, external_message_id) WHERE external_message_id IS NOT NULL
         DO NOTHING`,
        [
          chatId,
          nextSeq,
          msg.sender,
          msg.messageText,
          msg.timestamp,
          msg.messageType || 'text',
          msg.externalMessageId,
          msg.urls || [],
        ],
      )
      if ((ins.rowCount ?? 0) > 0) {
        inserted++
        nextSeq++
      }
    }

    await client.query(
      `UPDATE chats
       SET message_count = (SELECT COUNT(*)::int FROM messages WHERE chat_id = $1),
           last_synced_at = NOW()
       WHERE id = $1`,
      [chatId],
    )

    await client.query(
      `UPDATE whatsapp_connections
       SET last_sync_at = NOW(), updated_at = NOW()
       WHERE user_id = 1 AND provider = 'whatsapp_web'`,
    )

    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }

  const skippedDuplicates = Math.max(0, input.messages.length - inserted)
  const embeddings =
    inserted > 0 && !input.skipEmbeddings
      ? await generatePendingEmbeddings({ chatId })
      : { status: 'nothing_to_do', insertedOrUpdated: 0 }

  return {
    chatId,
    inserted,
    skippedDuplicates,
    embeddings,
  }
}

export async function updateDbConnectionStatus(payload: {
  status: string
  accountName?: string | null
  phoneNumber?: string | null
  lastError?: string | null
}) {
  await pool.query(
    `INSERT INTO whatsapp_connections (user_id, provider, status, account_name, phone_number, last_error, updated_at)
     VALUES (1, 'whatsapp_web', $1, $2, $3, $4, NOW())
     ON CONFLICT (user_id, provider)
     DO UPDATE SET
       status = EXCLUDED.status,
       account_name = COALESCE(EXCLUDED.account_name, whatsapp_connections.account_name),
       phone_number = COALESCE(EXCLUDED.phone_number, whatsapp_connections.phone_number),
       last_error = EXCLUDED.last_error,
       updated_at = NOW()`,
    [
      payload.status,
      payload.accountName ?? null,
      payload.phoneNumber ?? null,
      payload.lastError ?? null,
    ],
  )
}

export async function getEnabledExternalChatIds(): Promise<string[]> {
  const res = await pool.query<{ external_chat_id: string }>(
    `SELECT external_chat_id
     FROM chats
     WHERE source = 'whatsapp_web'
       AND sync_enabled = TRUE
       AND external_chat_id IS NOT NULL`,
  )
  return res.rows.map((r) => r.external_chat_id)
}

async function callConnector<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30_000)
  try {
    const res = await fetch(`${env.whatsappConnectorUrl}${path}`, {
      ...init,
      signal: controller.signal,
    })
    const data = await res.json()
    if (!res.ok) {
      throw new Error(data.error || `Connector HTTP ${res.status}`)
    }
    return data as T
  } finally {
    clearTimeout(timer)
  }
}

export async function getWhatsAppConnectionSummary() {
  const dbConnRes = await pool.query<{
    status: string
    account_name: string | null
    phone_number: string | null
    self_bot_enabled: boolean
    command_prefix: string
    self_chat_id: string | null
    include_sources_in_reply: boolean
    last_sync_at: string | null
    last_error: string | null
  }>(
    `SELECT status, account_name, phone_number, self_bot_enabled, command_prefix,
            self_chat_id, include_sources_in_reply, last_sync_at, last_error
     FROM whatsapp_connections
     WHERE user_id = 1 AND provider = 'whatsapp_web'`,
  )

  const statsRes = await pool.query<{ chats_imported: number; messages_imported: number }>(
    `SELECT
       COUNT(DISTINCT c.id)::int AS chats_imported,
       COUNT(m.id)::int AS messages_imported
     FROM chats c
     LEFT JOIN messages m ON m.chat_id = c.id
     WHERE c.source = 'whatsapp_web'`,
  )

  let connectorOnline = true
  let liveState: {
    status: string
    accountName: string | null
    phoneNumber: string | null
    lastError: string | null
    qrDataUrl: string | null
    qrGeneratedAt: string | null
  } | null = null

  try {
    liveState = await callConnector('/status')
  } catch {
    connectorOnline = false
  }

  const dbConn = dbConnRes.rows[0]
  const stats = statsRes.rows[0] || { chats_imported: 0, messages_imported: 0 }

  return {
    connectorOnline,
    status: liveState?.status ?? (connectorOnline ? dbConn?.status ?? 'disconnected' : 'connector_offline'),
    accountName: liveState?.accountName ?? dbConn?.account_name ?? null,
    phoneNumber: liveState?.phoneNumber ?? dbConn?.phone_number ?? null,
    lastError: liveState?.lastError ?? dbConn?.last_error ?? null,
    qrDataUrl: liveState?.qrDataUrl ?? null,
    qrGeneratedAt: liveState?.qrGeneratedAt ?? null,
    lastSyncAt: dbConn?.last_sync_at ?? null,
    chatsImported: stats.chats_imported,
    messagesImported: stats.messages_imported,
    botSettings: {
      selfBotEnabled: dbConn?.self_bot_enabled ?? true,
      commandPrefix: dbConn?.command_prefix ?? '/recall',
      selfChatId: dbConn?.self_chat_id ?? null,
      includeSourcesInReply: dbConn?.include_sources_in_reply ?? false,
    },
  }
}

export async function connectWhatsApp() {
  return callConnector('/connect', { method: 'POST' })
}

export async function disconnectWhatsApp() {
  const state = await callConnector('/disconnect', { method: 'POST' })
  await updateDbConnectionStatus({
    status: 'disconnected',
    accountName: null,
    phoneNumber: null,
    lastError: null,
  })
  return state
}

export async function listWhatsAppChats() {
  const data = await callConnector<{
    chats: Array<{
      externalChatId: string
      chatName: string
      isGroup: boolean
      unreadCount: number
      lastMessageAt: string | null
    }>
  }>('/chats')

  const dbChats = await pool.query<{
    external_chat_id: string
    sync_enabled: boolean
    message_count: number
    last_synced_at: string | null
  }>(
    `SELECT external_chat_id, sync_enabled, message_count, last_synced_at
     FROM chats
     WHERE source = 'whatsapp_web' AND external_chat_id IS NOT NULL`,
  )

  const dbMap = new Map(dbChats.rows.map((r) => [r.external_chat_id, r]))

  return data.chats.map((c) => {
    const existing = dbMap.get(c.externalChatId)
    return {
      ...c,
      syncEnabled: existing?.sync_enabled ?? false,
      importedCount: existing?.message_count ?? 0,
      lastSyncedAt: existing?.last_synced_at ?? null,
    }
  })
}

export async function syncWhatsAppChats(externalChatIds: string[], limitPerChat = 100) {
  const res = await callConnector<{ results: unknown[] }>('/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ externalChatIds, limitPerChat }),
  })

  const enabled = await getEnabledExternalChatIds()
  await callConnector('/enabled-chats', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ externalChatIds: enabled }),
  }).catch(() => undefined)

  return res
}

export async function toggleChatSync(params: {
  externalChatId: string
  chatName: string
  isGroup: boolean
  enabled: boolean
}) {
  await pool.query(
    `INSERT INTO chats (user_id, chat_name, chat_type, source, external_chat_id, sync_enabled)
     VALUES (1, $1, $2, 'whatsapp_web', $3, $4)
     ON CONFLICT (source, external_chat_id) WHERE external_chat_id IS NOT NULL
     DO UPDATE SET sync_enabled = EXCLUDED.sync_enabled`,
    [
      params.chatName,
      params.isGroup ? 'whatsapp_group' : 'whatsapp',
      params.externalChatId,
      params.enabled,
    ],
  )

  const enabled = await getEnabledExternalChatIds()
  await callConnector('/enabled-chats', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ externalChatIds: enabled }),
  }).catch(() => undefined)

  return { externalChatId: params.externalChatId, syncEnabled: params.enabled }
}

export interface WhatsAppBotSettings {
  selfBotEnabled: boolean
  commandPrefix: string
  selfChatId: string | null
  includeSourcesInReply: boolean
}

export async function getWhatsAppBotSettings(): Promise<WhatsAppBotSettings> {
  const res = await pool.query<{
    self_bot_enabled: boolean
    command_prefix: string
    self_chat_id: string | null
    include_sources_in_reply: boolean
  }>(
    `SELECT self_bot_enabled, command_prefix, self_chat_id, include_sources_in_reply
     FROM whatsapp_connections
     WHERE user_id = 1 AND provider = 'whatsapp_web'`,
  )
  const row = res.rows[0]
  return {
    selfBotEnabled: row?.self_bot_enabled ?? true,
    commandPrefix: row?.command_prefix ?? '/recall',
    selfChatId: row?.self_chat_id ?? null,
    includeSourcesInReply: row?.include_sources_in_reply ?? false,
  }
}

export async function updateWhatsAppBotSettings(
  input: Partial<WhatsAppBotSettings>,
): Promise<WhatsAppBotSettings> {
  const current = await getWhatsAppBotSettings()
  const next: WhatsAppBotSettings = {
    selfBotEnabled:
      typeof input.selfBotEnabled === 'boolean'
        ? input.selfBotEnabled
        : current.selfBotEnabled,
    commandPrefix:
      typeof input.commandPrefix === 'string' && input.commandPrefix.trim()
        ? input.commandPrefix.trim()
        : current.commandPrefix,
    selfChatId:
      input.selfChatId !== undefined
        ? input.selfChatId?.trim() || null
        : current.selfChatId,
    includeSourcesInReply:
      typeof input.includeSourcesInReply === 'boolean'
        ? input.includeSourcesInReply
        : current.includeSourcesInReply,
  }

  await pool.query(
    `INSERT INTO whatsapp_connections (
       user_id, provider, self_bot_enabled, command_prefix, self_chat_id, include_sources_in_reply, updated_at
     )
     VALUES (1, 'whatsapp_web', $1, $2, $3, $4, NOW())
     ON CONFLICT (user_id, provider)
     DO UPDATE SET
       self_bot_enabled = EXCLUDED.self_bot_enabled,
       command_prefix = EXCLUDED.command_prefix,
       self_chat_id = EXCLUDED.self_chat_id,
       include_sources_in_reply = EXCLUDED.include_sources_in_reply,
       updated_at = NOW()`,
    [
      next.selfBotEnabled,
      next.commandPrefix,
      next.selfChatId,
      next.includeSourcesInReply,
    ],
  )

  await callConnector('/bot-settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(next),
  }).catch(() => undefined)

  return next
}

export async function answerWhatsAppSelfCommand(question: string) {
  const connRes = await pool.query<{
    self_qa_session_id: number | null
    include_sources_in_reply: boolean
  }>(
    `SELECT self_qa_session_id::int, include_sources_in_reply
     FROM whatsapp_connections
     WHERE user_id = 1 AND provider = 'whatsapp_web'`,
  )

  const sessionId = connRes.rows[0]?.self_qa_session_id ?? null
  const includeSources = connRes.rows[0]?.include_sources_in_reply ?? false

  const rag = await askRecall({
    question,
    sessionId,
    chatId: null,
    topK: 10,
  })

  if (rag.sessionId !== sessionId) {
    await pool.query(
      `UPDATE whatsapp_connections
       SET self_qa_session_id = $1, updated_at = NOW()
       WHERE user_id = 1 AND provider = 'whatsapp_web'`,
      [rag.sessionId],
    )
  }

  let replyText = `🤖 *Recall:*\n${rag.answer}`
  if (includeSources && rag.citations.length > 0) {
    const refs = Array.from(
      new Set(rag.citations.slice(0, 3).map((c) => `${c.sender} (${c.chatName})`)),
    )
    replyText += `\n\n_Sources: ${refs.join(', ')}_`
  }

  return {
    replyText,
    sessionId: rag.sessionId,
    providerUsed: rag.providerUsed,
    citationsCount: rag.citations.length,
  }
}
