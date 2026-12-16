import type wwebjs from 'whatsapp-web.js'
import { normalizeWWebMessage, type RawWWebMessage } from './messageNormalizer.js'
import { fetchEnabledSyncChatIds, pushIngestBatch } from './recallApi.js'

export class LiveMessageListener {
  private enabledChatIds = new Set<string>()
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

  public async refreshEnabledChats() {
    this.enabledChatIds = await fetchEnabledSyncChatIds()
  }

  public attach(
    client: InstanceType<typeof wwebjs.Client>,
    getSelfName: () => string | undefined,
  ) {
    if (this.attached) return
    this.attached = true

    void this.refreshEnabledChats()
    this.refreshTimer = setInterval(() => {
      void this.refreshEnabledChats()
    }, 30_000)

    client.on('message_create', async (msg) => {
      try {
        const chat = await msg.getChat()
        const externalChatId = chat.id._serialized
        if (!this.enabledChatIds.has(externalChatId)) {
          return
        }

        const normalized = await normalizeWWebMessage(
          msg as unknown as RawWWebMessage,
          getSelfName(),
        )
        if (!normalized) return

        await pushIngestBatch({
          externalChatId,
          chatName: chat.name || chat.id.user || externalChatId,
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
