import { beforeEach, describe, expect, it, vi } from 'vitest'
import { preprocessImageForOcr, recognizeImages, recognizeText, recognizeTicketImage } from '~/utils/ocr'

const workerMock = vi.hoisted(() => ({
  setParameters: vi.fn<(params: Record<string, string>) => Promise<void>>(),
  recognize: vi.fn<(image: string | Blob) => Promise<{ data: { text: string } }>>(),
  terminate: vi.fn<() => Promise<void>>()
}))

const createWorkerMock = vi.hoisted(() => vi.fn())

vi.mock('tesseract.js', () => ({
  createWorker: createWorkerMock
}))

describe('ocr helpers', () => {
  beforeEach(() => {
    workerMock.setParameters.mockReset()
    workerMock.recognize.mockReset()
    workerMock.terminate.mockReset()
    createWorkerMock.mockReset()

    workerMock.setParameters.mockResolvedValue(undefined)
    workerMock.terminate.mockResolvedValue(undefined)
    createWorkerMock.mockResolvedValue(workerMock)
  })

  it('returns an empty string immediately when given no images', async () => {
    const text = await recognizeImages([])
    expect(text).toBe('')
    expect(createWorkerMock).not.toHaveBeenCalled()
  })

  it('reuses one spa worker with preserve_interword_spaces across images, scales progress, and terminates afterwards', async () => {
    const progressEvents: number[] = []
    createWorkerMock.mockImplementation(async (langs, oem, opts) => {
      expect(langs).toBe('spa')
      expect(oem).toBe(1)
      workerMock.recognize
        .mockImplementationOnce(async () => {
          opts?.logger?.({ status: 'loading tesseract core', progress: 0.5 })
          opts?.logger?.({ status: 'recognizing text', progress: 0.5 })
          opts?.logger?.({ status: 'recognizing text', progress: 1 })
          return { data: { text: 'Page 1 text' } }
        })
        .mockImplementationOnce(async () => {
          opts?.logger?.({ status: 'recognizing text', progress: 0.5 })
          opts?.logger?.({ status: 'recognizing text', progress: 1 })
          return { data: { text: 'Page 2 text' } }
        })
      return workerMock
    })

    const combined = await recognizeImages(
      ['data:image/png;base64,AAA', new Blob(['img2'], { type: 'image/png' })],
      p => progressEvents.push(p)
    )

    expect(combined).toBe('Page 1 text\nPage 2 text')
    expect(progressEvents).toEqual([0.25, 0.5, 0.75, 1])
    expect(createWorkerMock).toHaveBeenCalledTimes(1)
    expect(workerMock.setParameters).toHaveBeenCalledWith({ preserve_interword_spaces: '1' })
    expect(workerMock.recognize).toHaveBeenCalledTimes(2)
    expect(workerMock.terminate).toHaveBeenCalledTimes(1)
  })

  it('falls back to original source when canvas preprocessing is unavailable and runs recognizeTicketImage', async () => {
    const raw = 'data:image/png;base64,AAA'
    expect(await preprocessImageForOcr(raw)).toBe(raw)

    workerMock.recognize.mockResolvedValueOnce({ data: { text: 'EUROMILLONES' } })
    expect(await recognizeTicketImage(raw)).toBe('EUROMILLONES')
    expect(workerMock.terminate).toHaveBeenCalledTimes(1)
  })

  it('always terminates the worker even when recognize throws', async () => {
    workerMock.recognize.mockRejectedValueOnce(new Error('OCR crashed'))

    await expect(recognizeText('data:image/png;base64,AAA')).rejects.toThrow('OCR crashed')
    expect(workerMock.terminate).toHaveBeenCalledTimes(1)
  })
})
