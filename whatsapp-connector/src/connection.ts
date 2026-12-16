import type wwebjs from 'whatsapp-web.js'
import { generateQrPayload, type QrState } from './auth.js'
import { listAccessibleChats, syncChatsByIds } from './chatSync.js'
import { createWhatsAppClient } from './client.js'
import { LiveMessageListener } from './messageListener.js'
import { reportConnectionStatus } from './recallApi.js'

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'qr_ready'
  | 'connected'
  | 'error'

export class WhatsAppConnectionManager {
  private client: InstanceType<typeof wwebjs.Client> | null = null
  private status: ConnectionStatus = 'disconnected'
  private accountName: string | null = null
  private phoneNumber: string | null = null
  private lastError: string | null = null
  private qr: QrState = { qrRaw: null, qrDataUrl: null, generatedAt: null }
  private listener = new LiveMessageListener()

  public getState() {
    return {
      status: this.status,
      accountName: this.accountName,
      phoneNumber: this.phoneNumber,
      lastError: this.lastError,
      qrDataUrl: this.qr.qrDataUrl,
      qrGeneratedAt: this.qr.generatedAt,
    }
  }

  public getListener() {
    return this.listener
  }

  public async connect() {
    if (this.status === 'connected' || this.status === 'connecting' || this.status === 'qr_ready') {
      return this.getState()
    }

    this.status = 'connecting'
    this.lastError = null
    this.qr = { qrRaw: null, qrDataUrl: null, generatedAt: null }
    await reportConnectionStatus({ status: 'connecting', lastError: null })

    const client = createWhatsAppClient()
    this.client = client

    client.on('qr', async (qrText) => {
      try {
        this.qr = await generateQrPayload(qrText)
        this.status = 'qr_ready'
        await reportConnectionStatus({ status: 'qr_ready' })
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err)
      }
    })

    client.on('authenticated', () => {
      this.qr = { qrRaw: null, qrDataUrl: null, generatedAt: null }
      this.status = 'connecting'
    })

    client.on('ready', async () => {
      this.status = 'connected'
      this.lastError = null
      this.qr = { qrRaw: null, qrDataUrl: null, generatedAt: null }
      this.accountName = client.info?.pushname || 'WhatsApp User'
      this.phoneNumber = client.info?.wid?.user || null

      this.listener.attach(client, () => this.accountName || undefined)
      await reportConnectionStatus({
        status: 'connected',
        accountName: this.accountName,
        phoneNumber: this.phoneNumber,
        lastError: null,
      })
    })

    client.on('auth_failure', async (msg) => {
      this.status = 'error'
      this.lastError = `Authentication failed: ${msg}`
      await reportConnectionStatus({
        status: 'error',
        lastError: this.lastError,
      })
    })

    client.on('disconnected', async (reason) => {
      this.status = 'disconnected'
      this.qr = { qrRaw: null, qrDataUrl: null, generatedAt: null }
      this.lastError = `Disconnected: ${String(reason)}`
      this.listener.stop()
      this.client = null
      await reportConnectionStatus({
        status: 'disconnected',
        lastError: this.lastError,
      })
    })

    client.initialize().catch(async (err) => {
      this.status = 'error'
      this.lastError = err instanceof Error ? err.message : String(err)
      await reportConnectionStatus({
        status: 'error',
        lastError: this.lastError,
      })
    })

    return this.getState()
  }

  public async disconnect() {
    this.listener.stop()
    if (this.client) {
      try {
        await this.client.logout()
      } catch {
        // ignore if not authenticated
      }
      try {
        await this.client.destroy()
      } catch {
        // ignore
      }
      this.client = null
    }
    this.status = 'disconnected'
    this.accountName = null
    this.phoneNumber = null
    this.qr = { qrRaw: null, qrDataUrl: null, generatedAt: null }
    await reportConnectionStatus({
      status: 'disconnected',
      accountName: null,
      phoneNumber: null,
      lastError: null,
    })
    return this.getState()
  }

  public async listChats() {
    if (!this.client || this.status !== 'connected') {
      throw new Error('WhatsApp client is not connected.')
    }
    return listAccessibleChats(this.client)
  }

  public async syncChats(externalChatIds: string[], limitPerChat = 100) {
    if (!this.client || this.status !== 'connected') {
      throw new Error('WhatsApp client is not connected.')
    }
    this.listener.addEnabledChatIds(externalChatIds)
    return syncChatsByIds(
      this.client,
      externalChatIds,
      limitPerChat,
      this.accountName || undefined,
    )
  }
}
