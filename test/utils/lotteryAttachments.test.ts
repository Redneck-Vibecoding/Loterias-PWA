import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildLotteryAttachmentId,
  deleteLotteryAttachment,
  deleteLotteryAttachments,
  getAttachmentSize,
  getLotteryAttachment,
  saveLotteryAttachment
} from '~/utils/lotteryAttachments'

describe('lotteryAttachments', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('builds attachment IDs consistently', () => {
    expect(buildLotteryAttachmentId('ticket-123')).toBe('ticket_photo:ticket-123')
  })

  it('computes decoded byte sizes from data URLs or explicit size', () => {
    // "Hello!" -> SGVsbG8h (8 chars, 0 padding => 6 bytes)
    expect(getAttachmentSize({ dataUrl: 'data:text/plain;base64,SGVsbG8h' })).toBe(6)
    // "Hello" -> SGVsbG8= (1 padding => 5 bytes)
    expect(getAttachmentSize({ dataUrl: 'data:text/plain;base64,SGVsbG8=' })).toBe(5)
    // "Hell" -> SGVsbA== (2 padding => 4 bytes)
    expect(getAttachmentSize({ dataUrl: 'data:text/plain;base64,SGVsbA==' })).toBe(4)
    // Raw base64 without comma prefix
    expect(getAttachmentSize({ dataUrl: 'SGVsbG8=' })).toBe(5)
    // Explicit size wins over computed base64 size
    expect(getAttachmentSize({ dataUrl: 'data:text/plain;base64,SGVsbG8h', size: 999 })).toBe(999)
  })

  it('saves, loads, and deletes attachments in IndexedDB', async () => {
    const saved = await saveLotteryAttachment({
      id: 'ticket_photo:t-1',
      dataUrl: 'data:image/jpeg;base64,SGVsbG8h',
      name: 'receipt.jpg',
      type: 'image/jpeg'
    })

    expect(saved.size).toBe(6)

    const loaded = await getLotteryAttachment('ticket_photo:t-1')
    expect(loaded).toEqual(saved)
    expect(await getLotteryAttachment('ticket_photo:missing')).toBeNull()

    await saveLotteryAttachment({
      id: 'ticket_photo:t-2',
      dataUrl: 'data:image/jpeg;base64,SGVsbG8='
    })

    await deleteLotteryAttachment('ticket_photo:t-1')
    expect(await getLotteryAttachment('ticket_photo:t-1')).toBeNull()
    expect(await getLotteryAttachment('ticket_photo:t-2')).not.toBeNull()

    await deleteLotteryAttachments(['ticket_photo:t-2', 'ticket_photo:nonexistent'])
    expect(await getLotteryAttachment('ticket_photo:t-2')).toBeNull()
  })

  it('handles IndexedDB errors gracefully on read and delete', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const originalIndexedDb = globalThis.indexedDB
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true
    })

    try {
      await expect(getLotteryAttachment('ticket_photo:broken')).resolves.toBeNull()
      await expect(deleteLotteryAttachment('ticket_photo:broken')).resolves.toBeUndefined()
      expect(consoleSpy).toHaveBeenCalledTimes(2)
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: originalIndexedDb,
        configurable: true,
        writable: true
      })
    }
  })
})
