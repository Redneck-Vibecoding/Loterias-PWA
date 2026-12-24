// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_TICKET_BYTES,
  TicketProcessingError,
  compressImageToDataUrl,
  fileToDataUrl,
  isImageFile,
  processDocumentFile,
  processTicketFile
} from '~/utils/ticket'

const imageCompressionMock = vi.hoisted(() => {
  const fn = vi.fn<(file: File, options: unknown) => Promise<File>>()
  const getDataUrlFromFile = vi.fn<(file: Blob) => Promise<string>>()
  return Object.assign(fn, { getDataUrlFromFile })
})

vi.mock('browser-image-compression', () => ({
  default: imageCompressionMock
}))

describe('ticket processing utilities', () => {
  beforeEach(() => {
    imageCompressionMock.mockReset()
    imageCompressionMock.getDataUrlFromFile.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('detects image MIME types accurately', () => {
    expect(isImageFile(new File(['a'], 'photo.jpg', { type: 'image/jpeg' }))).toBe(true)
    expect(isImageFile(new File(['a'], 'scan.png', { type: 'image/png' }))).toBe(true)
    expect(isImageFile(new File(['a'], 'ticket.pdf', { type: 'application/pdf' }))).toBe(false)
    expect(isImageFile(new File(['a'], 'notes.txt', { type: 'text/plain' }))).toBe(false)
  })

  it('reads Blobs as data URLs and throws TicketProcessingError on FileReader failure', async () => {
    const blob = new Blob(['hello'], { type: 'text/plain' })
    const dataUrl = await fileToDataUrl(blob)
    expect(dataUrl).toMatch(/^data:text\/plain;base64,/)

    class FailingFileReader {
      result: string | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      readAsDataURL() {
        queueMicrotask(() => this.onerror?.())
      }
    }
    vi.stubGlobal('FileReader', FailingFileReader)
    await expect(fileToDataUrl(blob)).rejects.toMatchObject({
      name: 'Error',
      reason: 'error'
    })
  })

  it('compresses images, normalizes extension to .jpg, and processes grayscale scans', async () => {
    const inputFile = new File(['raw-image'], 'boletos.png', { type: 'image/png' })
    const compressedFile = new File(['compressed'], 'boletos.jpg', { type: 'image/jpeg' })
    imageCompressionMock.mockResolvedValueOnce(compressedFile)
    imageCompressionMock.getDataUrlFromFile.mockResolvedValueOnce('data:image/jpeg;base64,SGVsbG8h')

    const result = await compressImageToDataUrl(inputFile, 'boletos.png')
    expect(result).toEqual({
      dataUrl: 'data:image/jpeg;base64,SGVsbG8h',
      name: 'boletos.jpg',
      type: 'image/jpeg'
    })

    // Grayscale canvas pipeline + Blob without extension
    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-ticket')
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const mockContext = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray([100, 150, 200, 255])
      })),
      putImageData: vi.fn()
    } as unknown as CanvasRenderingContext2D

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockContext)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
      cb(new Blob(['gray-bytes'], { type: 'image/jpeg' }))
    })

    class MockImage {
      naturalWidth = 10
      naturalHeight = 10
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
    vi.stubGlobal('Image', MockImage)

    imageCompressionMock.mockResolvedValueOnce(compressedFile)
    imageCompressionMock.getDataUrlFromFile.mockResolvedValueOnce('data:image/jpeg;base64,SGVsbG8h')

    const grayResult = await compressImageToDataUrl(new Blob(['raw'], { type: 'image/png' }), '.hidden', {
      grayscale: true
    })
    expect(grayResult.name).toBe('ticket.jpg')
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-ticket')

    // Falls back to original input if Image fails during grayscale conversion
    class FailingImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onerror?.())
      }
    }
    vi.stubGlobal('Image', FailingImage)
    imageCompressionMock.mockResolvedValueOnce(compressedFile)
    imageCompressionMock.getDataUrlFromFile.mockResolvedValueOnce('data:image/jpeg;base64,SGVsbG8h')

    const fallbackGray = await compressImageToDataUrl(inputFile, 'scan.webp', { grayscale: true })
    expect(fallbackGray.name).toBe('scan.jpg')
  })

  it('rejects oversized or failing image compression with typed errors', async () => {
    const file = new File(['x'], 'big.jpg', { type: 'image/jpeg' })
    const hugeBase64 = 'A'.repeat(Math.ceil(((MAX_TICKET_BYTES + 64) * 4) / 3))
    imageCompressionMock.mockResolvedValueOnce(file)
    imageCompressionMock.getDataUrlFromFile.mockResolvedValueOnce(`data:image/jpeg;base64,${hugeBase64}`)

    await expect(compressImageToDataUrl(file)).rejects.toMatchObject({
      reason: 'too_large'
    })

    imageCompressionMock.mockRejectedValueOnce(new Error('worker crashed'))
    await expect(compressImageToDataUrl(file)).rejects.toBeInstanceOf(TicketProcessingError)
  })

  it('validates and processes PDF documents and dispatches via processTicketFile', async () => {
    const txtFile = new File(['plain'], 'notes.txt', { type: 'text/plain' })
    await expect(processDocumentFile(txtFile)).rejects.toMatchObject({ reason: 'invalid' })

    const pdfFile = new File(['%PDF-1.4'], 'boleto.pdf', { type: 'application/pdf' })
    const pdfResult = await processTicketFile(pdfFile)
    expect(pdfResult.name).toBe('boleto.pdf')
    expect(pdfResult.type).toBe('application/pdf')
    expect(pdfResult.dataUrl).toMatch(/^data:application\/pdf;base64,/)

    const hugePdf = new File([new Uint8Array(MAX_TICKET_BYTES + 50)], 'huge.pdf', {
      type: 'application/pdf'
    })
    await expect(processDocumentFile(hugePdf)).rejects.toMatchObject({ reason: 'too_large' })

    const imgFile = new File(['img'], 'receipt.png', { type: 'image/png' })
    imageCompressionMock.mockResolvedValueOnce(new File(['c'], 'receipt.jpg', { type: 'image/jpeg' }))
    imageCompressionMock.getDataUrlFromFile.mockResolvedValueOnce('data:image/jpeg;base64,SGVsbG8=')
    const imgResult = await processTicketFile(imgFile)
    expect(imgResult.type).toBe('image/jpeg')
  })
})
