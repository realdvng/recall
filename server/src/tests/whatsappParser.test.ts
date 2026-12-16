import { describe, expect, it } from 'vitest'
import { parseWhatsAppChat } from '../modules/imports/whatsappParser.js'

describe('parseWhatsAppChat', () => {
  it('parses standard Android 12h format with URLs and colons', () => {
    const sample = [
      '14/12/26, 6:30 pm - Person A: Check out this GitHub repository.',
      '14/12/26, 6:32 pm - Person B: Looks interesting!',
      '14/12/26, 6:35 pm - Person A: https://github.com/example/project',
    ].join('\n')

    const parsed = parseWhatsAppChat(sample)
    expect(parsed).toHaveLength(3)
    expect(parsed[0]).toMatchObject({
      sender: 'Person A',
      message: 'Check out this GitHub repository.',
      timestamp: '2026-12-14T18:30:00',
      type: 'text',
      urls: [],
    })
    expect(parsed[2]).toMatchObject({
      sender: 'Person A',
      message: 'https://github.com/example/project',
      timestamp: '2026-12-14T18:35:00',
      type: 'text',
      urls: ['https://github.com/example/project'],
    })
  })

  it('handles multi-line messages, system notifications, deleted, media, and iOS brackets', () => {
    const sample = [
      '[14/12/26, 9:05:10 AM] ‎Messages and calls are end-to-end encrypted.',
      '[14/12/26, 9:06:00 AM] Alice: Here are two notes:',
      'Line two of the same message',
      'And a link: https://docs.docker.com/get-started/',
      '[14/12/26, 9:07:15 AM] Bob: <Media omitted>',
      '[14/12/26, 9:08:00 AM] Bob: This message was deleted',
    ].join('\n')

    const parsed = parseWhatsAppChat(sample)
    expect(parsed).toHaveLength(4)
    expect(parsed[0].type).toBe('system')
    expect(parsed[0].sender).toBeNull()

    expect(parsed[1].sender).toBe('Alice')
    expect(parsed[1].message).toContain('Line two of the same message')
    expect(parsed[1].urls).toEqual(['https://docs.docker.com/get-started/'])

    expect(parsed[2].type).toBe('media')
    expect(parsed[3].type).toBe('deleted')
  })

  it('auto-detects US MM/DD/YYYY date format and 24-hour time', () => {
    const sample = [
      '12/25/2026, 21:15 - Sam: Merry Christmas!',
      '12/26/2026, 00:05 - Sam: Late night message with time: 12:05',
    ].join('\n')

    const parsed = parseWhatsAppChat(sample)
    expect(parsed).toHaveLength(2)
    expect(parsed[0].timestamp).toBe('2026-12-25T21:15:00')
    expect(parsed[1].timestamp).toBe('2026-12-26T00:05:00')
    expect(parsed[1].message).toBe('Late night message with time: 12:05')
  })
})
