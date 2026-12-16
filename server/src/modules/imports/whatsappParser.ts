export type MessageType = 'text' | 'media' | 'deleted' | 'system'

export interface ParsedMessage {
  seqIndex: number
  sender: string | null
  message: string
  timestamp: string // ISO-8601 UTC/local string
  type: MessageType
  urls: string[]
  originalMessageId: string
}

export interface ParseOptions {
  dateOrder?: 'auto' | 'DMY' | 'MDY'
}

// Clean invisible directional/BOM characters that WhatsApp exports insert
const INVISIBLE_CHARS_RE = /[\u200e\u200f\ufeff]/g
const NARROW_SPACE_RE = /[\u202f\u00a0]/g

// Matches:
// 1) Android: "14/12/26, 6:30 pm - ..." or "14/12/2026, 18:30 - ..." or "2026-12-14, 18:30 - ..."
// 2) iOS:     "[14/12/26, 6:30:12 PM] ..." or "[12/14/2026, 18:30] ..."
const ANDROID_LINE_RE =
  /^(\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?)\s+-\s+(.*)$/i
const IOS_LINE_RE =
  /^\[(\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?)\]\s+(.*)$/i

const URL_RE = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi

const DELETED_PATTERNS = [
  /^this message was deleted\.?$/i,
  /^you deleted this message\.?$/i,
  /^null$/i,
]

const MEDIA_PATTERNS = [
  /^<media omitted>$/i,
  /^(?:image|video|audio|sticker|gif|document|contact card) omitted$/i,
  /^<attached:\s*[^>]+>$/i,
  /\(file attached\)$/i,
]

interface RawEntry {
  dateStr: string
  timeStr: string
  body: string
  lineNumber: number
}

function detectDateOrder(entries: RawEntry[], option: 'auto' | 'DMY' | 'MDY'): 'DMY' | 'MDY' | 'YMD' {
  for (const e of entries) {
    const parts = e.dateStr.split(/[\/\-.]/).map(Number)
    if (parts[0] > 1000) return 'YMD'
  }
  if (option === 'DMY' || option === 'MDY') return option

  let dmyEvidence = 0
  let mdyEvidence = 0
  for (const e of entries) {
    const [a, b] = e.dateStr.split(/[\/\-.]/).map(Number)
    if (a > 12) dmyEvidence++
    if (b > 12) mdyEvidence++
  }
  if (mdyEvidence > dmyEvidence) return 'MDY'
  return 'DMY'
}

function parseTimestamp(
  dateStr: string,
  timeStr: string,
  order: 'DMY' | 'MDY' | 'YMD',
): string {
  const [p1, p2, p3] = dateStr.split(/[\/\-.]/).map((n) => parseInt(n, 10))
  let year: number
  let month: number
  let day: number

  if (order === 'YMD' || p1 > 1000) {
    year = p1
    month = p2
    day = p3
  } else if (order === 'MDY') {
    month = p1
    day = p2
    year = p3 < 100 ? 2000 + p3 : p3
  } else {
    day = p1
    month = p2
    year = p3 < 100 ? 2000 + p3 : p3
  }

  const timeClean = timeStr.trim().toLowerCase().replace(/\./g, '')
  const ampmMatch = timeClean.match(/\s*(am|pm)$/)
  const ampm = ampmMatch ? ampmMatch[1] : null
  const hmsPart = timeClean.replace(/\s*(am|pm)$/, '')
  const [hRaw, mRaw, sRaw] = hmsPart.split(':').map((n) => parseInt(n, 10))

  let hours = hRaw
  const minutes = mRaw || 0
  const seconds = sRaw || 0

  if (ampm === 'pm' && hours < 12) hours += 12
  if (ampm === 'am' && hours === 12) hours = 0

  const pad = (v: number) => String(v).padStart(2, '0')
  return `${year}-${pad(month)}-${pad(day)}T${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
}

function classifyMessage(sender: string | null, text: string): MessageType {
  if (sender === null) return 'system'
  const trimmed = text.trim()
  if (DELETED_PATTERNS.some((re) => re.test(trimmed))) return 'deleted'
  if (MEDIA_PATTERNS.some((re) => re.test(trimmed))) return 'media'
  return 'text'
}

function extractUrls(text: string): string[] {
  const matches = text.match(URL_RE)
  if (!matches) return []
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;!?)]+$/, ''))))
}

function splitSenderAndBody(rest: string): { sender: string | null; text: string } {
  // Sender names cannot contain newlines; find the first ": " separator
  const colonIdx = rest.indexOf(': ')
  if (colonIdx <= 0) {
    return { sender: null, text: rest }
  }
  const candidateSender = rest.slice(0, colonIdx).trim()
  // Guard against false-positive system notices that contain ": " after a long phrase
  if (!candidateSender || candidateSender.length > 64) {
    return { sender: null, text: rest }
  }
  return {
    sender: candidateSender,
    text: rest.slice(colonIdx + 2),
  }
}

export function parseWhatsAppChat(rawText: string, options: ParseOptions = {}): ParsedMessage[] {
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(NARROW_SPACE_RE, ' ')

  const rawLines = normalized.split('\n')
  const entries: RawEntry[] = []

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]
    const match = line.match(ANDROID_LINE_RE) || line.match(IOS_LINE_RE)

    if (match) {
      entries.push({
        dateStr: match[1],
        timeStr: match[2],
        body: match[3],
        lineNumber: i + 1,
      })
    } else if (entries.length > 0) {
      // Multi-line continuation of the previous message
      entries[entries.length - 1].body += `\n${line}`
    }
  }

  if (entries.length === 0) return []

  const order = detectDateOrder(entries, options.dateOrder ?? 'auto')

  return entries.map((entry, idx) => {
    // Trim trailing blank lines on multi-line blocks while preserving internal newlines
    const cleanedBody = entry.body.replace(/\n+$/, '')
    const firstNewline = cleanedBody.indexOf('\n')
    const firstLine = firstNewline === -1 ? cleanedBody : cleanedBody.slice(0, firstNewline)
    const remainingLines = firstNewline === -1 ? '' : cleanedBody.slice(firstNewline)

    const { sender, text } = splitSenderAndBody(firstLine)
    const fullMessage = `${text}${remainingLines}`
    const type = classifyMessage(sender, fullMessage)
    const timestamp = parseTimestamp(entry.dateStr, entry.timeStr, order)
    const urls = type === 'text' ? extractUrls(fullMessage) : []

    return {
      seqIndex: idx,
      sender,
      message: fullMessage,
      timestamp,
      type,
      urls,
      originalMessageId: `line:${entry.lineNumber}`,
    }
  })
}
