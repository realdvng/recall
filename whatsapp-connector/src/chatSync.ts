import type wwebjs from 'whatsapp-web.js'
import {
  normalizeWWebMessage,
  type NormalizedMessage,
  type RawWWebMessage,
} from './messageNormalizer.js'
import { pushIngestBatch } from './recallApi.js'

export interface AccessibleChat {
  externalChatId: string
  chatName: string
  isGroup: boolean
  unreadCount: number
  lastMessageAt: string | null
}

export async function listAccessibleChats(
  client: InstanceType<typeof wwebjs.Client>,
): Promise<AccessibleChat[]> {
  // Fast in-memory Store read avoids whatsapp-web.js getChats() hanging on groupMetadata.update()
  const pupPage = (client as unknown as {
    pupPage?: {
      evaluate: <T>(fn: () => T) => Promise<T>
    }
  }).pupPage

  if (pupPage) {
    try {
      const fastChats = await pupPage.evaluate(() => {
        const w = window as unknown as {
          require: (mod: string) => {
            Chat?: { getModelsArray: () => Array<Record<string, unknown>> }
          }
        }
        const chatCollection = w.require('WAWebCollections')?.Chat
        if (!chatCollection) return null

        const models = chatCollection.getModelsArray()
        return models
          .map((c) => {
            const idObj = c.id as { _serialized?: string; user?: string } | undefined
            const serialized = idObj?._serialized || ''
            if (!serialized || serialized === 'status@broadcast') return null

            const t = typeof c.t === 'number' ? c.t : 0
            const formattedTitle =
              (typeof c.formattedTitle === 'string' && c.formattedTitle) ||
              (typeof c.name === 'string' && c.name) ||
              idObj?.user ||
              serialized

            return {
              externalChatId: serialized,
              chatName: formattedTitle,
              isGroup: Boolean(c.groupMetadata) || serialized.endsWith('@g.us'),
              unreadCount: typeof c.unreadCount === 'number' ? c.unreadCount : 0,
              lastMessageAt: t > 0 ? new Date(t * 1000).toISOString() : null,
              sortTs: t,
            }
          })
          .filter(Boolean) as Array<AccessibleChat & { sortTs: number }>
      })

      if (fastChats && fastChats.length > 0) {
        fastChats.sort((a, b) => b.sortTs - a.sortTs)
        return fastChats.map(({ sortTs: _s, ...rest }) => rest)
      }
    } catch (err) {
      console.warn('Fast Store chat read failed, falling back to getChats():', err)
    }
  }

  const chats = await client.getChats()
  return chats.map((c) => ({
    externalChatId: c.id._serialized,
    chatName: c.name || c.id.user || c.id._serialized,
    isGroup: Boolean(c.isGroup),
    unreadCount: c.unreadCount || 0,
    lastMessageAt:
      typeof c.timestamp === 'number' && c.timestamp > 0
        ? new Date(c.timestamp * 1000).toISOString()
        : null,
  }))
}

export async function syncChatsByIds(
  client: InstanceType<typeof wwebjs.Client>,
  externalChatIds: string[],
  limitPerChat = 100,
  selfName?: string,
) {
  const results: Array<{
    externalChatId: string
    chatName: string
    fetched: number
    inserted: number
    skippedDuplicates: number
    error?: string
  }> = []

  for (const chatId of externalChatIds) {
    try {
      const chat = await client.getChatById(chatId)
      const chatName = chat.name || chat.id.user || chatId
      const rawMessages = await chat.fetchMessages({ limit: limitPerChat })

      const normalized: NormalizedMessage[] = []
      for (const raw of rawMessages) {
        const norm = await normalizeWWebMessage(raw as unknown as RawWWebMessage, selfName)
        if (norm) normalized.push(norm)
      }

      normalized.sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
      )

      if (normalized.length === 0) {
        results.push({
          externalChatId: chatId,
          chatName,
          fetched: 0,
          inserted: 0,
          skippedDuplicates: 0,
        })
        continue
      }

      const ingestRes = await pushIngestBatch({
        externalChatId: chatId,
        chatName,
        isGroup: Boolean(chat.isGroup),
        messages: normalized,
      })

      results.push({
        externalChatId: chatId,
        chatName,
        fetched: normalized.length,
        inserted: ingestRes.inserted ?? 0,
        skippedDuplicates: ingestRes.skippedDuplicates ?? 0,
      })
    } catch (err) {
      results.push({
        externalChatId: chatId,
        chatName: chatId,
        fetched: 0,
        inserted: 0,
        skippedDuplicates: 0,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return results
}
