import type wwebjs from 'whatsapp-web.js'
import { normalizeWWebMessage, type RawWWebMessage } from './messageNormalizer.js'
import {
  askRecallFromWhatsApp,
  fetchBotSettings,
  fetchEnabledSyncChatIds,
  pushIngestBatch,
  type BotSettingsPayload,
} from './recallApi.js'

export function parseSelfCommand(body: string, prefix: string): string | null {
  const trimmed = body.trim()
  const cleanPrefix = prefix.trim()
  if (!trimmed || !cleanPrefix) return null

  const lowerBody = trimmed.toLowerCase()
  const lowerPrefix = cleanPrefix.toLowerCase()
  if (!lowerBody.startsWith(lowerPrefix)) return null

  // Require either end-of-string or whitespace right after the command flag
  const after = trimmed.slice(cleanPrefix.length)
  if (after.length > 0 && !/^\s/.test(after)) return null

  return after.trim()
}

export class LiveMessageListener {
  private enabledChatIds = new Set<string>()
  private botSentMessageIds = new Set<string>()
  private botSettings: BotSettingsPayload = {
    selfBotEnabled: true,
    commandPrefix: '/recall',
    selfChatId: null,
  }
  private attached = false
  private refreshTimer: NodeJS.Timeout | null = null

  public setEnabledChatIds(ids: string[]) {
    this.enabledChatIds = new Set(ids)
  }

  public addEnabledChatIds(ids: string[]) {
    for (const id of ids) this.enabledChatIds.add(id)
  }

  public removeEnabledChatId(id: string) {
    this.enabledChatIds.delete(id)
  }

  public setBotSettings(settings: Partial<BotSettingsPayload>) {
    this.botSettings = {
      selfBotEnabled:
        typeof settings.selfBotEnabled === 'boolean'
          ? settings.selfBotEnabled
          : this.botSettings.selfBotEnabled,
      commandPrefix:
        typeof settings.commandPrefix === 'string' && settings.commandPrefix.trim()
          ? settings.commandPrefix.trim()
          : this.botSettings.commandPrefix,
      selfChatId:
        settings.selfChatId !== undefined
          ? settings.selfChatId
          : this.botSettings.selfChatId,
    }
  }

  public async refreshConfig() {
    const [enabled, settings] = await Promise.all([
      fetchEnabledSyncChatIds(),
      fetchBotSettings(),
    ])
    this.enabledChatIds = enabled
    if (settings) {
      this.setBotSettings(settings)
    }
  }

  public attach(
    client: InstanceType<typeof wwebjs.Client>,
    getSelfName: () => string | undefined,
  ) {
    if (this.attached) return
    this.attached = true

    void this.refreshConfig()
    this.refreshTimer = setInterval(() => {
      void this.refreshConfig()
    }, 30_000)

    client.on('message_create', async (msg) => {
      try {
        const msgId = msg.id?._serialized
        const body = (msg.body || '').trim()

        // Loop prevention: ignore bot's own generated replies
        if ((msgId && this.botSentMessageIds.has(msgId)) || body.startsWith('🤖')) {
          return
        }

        // Check for self-chat command ("Message Yourself" / (You) chat)
        const selfWid = client.info?.wid?._serialized
        const isSelfRecipient =
          msg.from === msg.to ||
          (Boolean(selfWid) && msg.to === selfWid) ||
          (Boolean(this.botSettings.selfChatId) &&
            (msg.to === this.botSettings.selfChatId ||
              msg.from === this.botSettings.selfChatId))

        if (this.botSettings.selfBotEnabled && msg.fromMe && isSelfRecipient) {
          const question = parseSelfCommand(body, this.botSettings.commandPrefix)
          if (question !== null) {
            const targetChatId = msg.to || msg.from
            let replyText: string
            if (!question) {
              replyText = `🤖 *Recall:* Ask a question after \`${this.botSettings.commandPrefix}\`, e.g. \`${this.botSettings.commandPrefix} Where did we plan to meet?\``
            } else {
              const res = await askRecallFromWhatsApp(question)
              replyText = res.replyText
            }

            const sent = await client.sendMessage(targetChatId, replyText)
            if (sent?.id?._serialized) {
              this.botSentMessageIds.add(sent.id._serialized)
              if (this.botSentMessageIds.size > 500) {
                const first = this.botSentMessageIds.values().next().value
                if (first) this.botSentMessageIds.delete(first)
              }
            }
            return
          }
        }

        // Normal live ingestion for selected sync-enabled chats
        const externalChatId = msg.fromMe ? msg.to : msg.from
        if (!externalChatId || !this.enabledChatIds.has(externalChatId)) {
          return
        }

        const chat = await msg.getChat()
        const normalized = await normalizeWWebMessage(
          msg as unknown as RawWWebMessage,
          getSelfName(),
        )
        if (!normalized) return

        await pushIngestBatch({
          externalChatId: chat.id._serialized,
          chatName: chat.name || chat.id.user || chat.id._serialized,
          isGroup: Boolean(chat.isGroup),
          messages: [normalized],
        })
      } catch (err) {
        console.error('Live message listener error:', err)
      }
    })
  }

  public stop() {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer)
      this.refreshTimer = null
    }
    this.attached = false
  }
}
