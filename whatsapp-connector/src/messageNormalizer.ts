const URL_RE = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi

export interface NormalizedMessage {
  externalMessageId: string
  sender: string | null
  messageText: string
  timestamp: string
  messageType: 'text' | 'media' | 'deleted' | 'system'
  urls: string[]
}

function extractUrls(text: string): string[] {
  const matches = text.match(URL_RE)
  if (!matches) return []
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;!?)]+$/, ''))))
}

export interface RawWWebMessage {
  id?: { _serialized?: string }
  body?: string
  timestamp?: number
  type?: string
  hasMedia?: boolean
  fromMe?: boolean
  author?: string
  from?: string
  _data?: { notifyName?: string }
  getContact?: () => Promise<{ pushname?: string; name?: string; number?: string }>
}

export async function normalizeWWebMessage(
  msg: RawWWebMessage,
  selfName?: string,
): Promise<NormalizedMessage | null> {
  const externalMessageId = msg.id?._serialized
  if (!externalMessageId) return null

  const rawBody = (msg.body || '').trim()
  const rawType = (msg.type || 'chat').toLowerCase()

  let messageType: NormalizedMessage['messageType'] = 'text'
  let messageText = rawBody

  if (rawType === 'revoked') {
    messageType = 'deleted'
    messageText = 'This message was deleted'
  } else if (
    msg.hasMedia &&
    !rawBody
  ) {
    messageType = 'media'
    messageText = `<${rawType} omitted>`
  } else if (
    rawType === 'notification_template' ||
    rawType === 'gp2' ||
    rawType === 'e2e_notification'
  ) {
    messageType = 'system'
  } else if (!rawBody) {
    return null
  }

  let sender: string | null = null
  if (messageType !== 'system') {
    if (msg.fromMe) {
      sender = selfName || 'Me'
    } else {
      try {
        const contact = msg.getContact ? await msg.getContact() : null
        sender =
          contact?.name ||
          contact?.pushname ||
          msg._data?.notifyName ||
          contact?.number ||
          msg.author ||
          msg.from ||
          'Unknown'
      } catch {
        sender = msg._data?.notifyName || msg.author || msg.from || 'Unknown'
      }
    }
  }

  const tsMs = typeof msg.timestamp === 'number' ? msg.timestamp * 1000 : Date.now()
  const timestamp = new Date(tsMs).toISOString()
  const urls = messageType === 'text' ? extractUrls(messageText) : []

  return {
    externalMessageId,
    sender,
    messageText,
    timestamp,
    messageType,
    urls,
  }
}
