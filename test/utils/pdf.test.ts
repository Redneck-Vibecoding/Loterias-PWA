// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderPdfToImages } from '~/utils/pdf'

const pdfMocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  GlobalWorkerOptions: { workerSrc: '' }
}))

vi.mock('pdfjs-dist', () => ({
  getDocument: pdfMocks.getDocument,
  GlobalWorkerOptions: pdfMocks.GlobalWorkerOptions
}))

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({
  default: '/assets/pdf.worker.min.mjs'
}))

describe('pdf rendering helper', () => {
  beforeEach(() => {
    pdfMocks.getDocument.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('configures workerSrc once, renders up to maxPages at scale 2, and cleans up PDF document', async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined)
    const renderCalls: Array<{ page: number, scale: number }> = []
    const getPage = vi.fn(async (pageNumber: number) => ({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 100.2 * scale,
        height: 200.4 * scale,
        scale
      }),
      render: ({ viewport }: { viewport: { scale: number } }) => {
        renderCalls.push({ page: pageNumber, scale: viewport.scale })
        return { promise: Promise.resolve() }
      }
    }))

    pdfMocks.getDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 5,
        getPage,
        cleanup
      })
    })

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => 'data:image/png;base64,MOCKPAGE')

    const dataUrl = `data:application/pdf;base64,${btoa('%PDF-1.4')}`
    const images = await renderPdfToImages(dataUrl, 2)

    expect(pdfMocks.GlobalWorkerOptions.workerSrc).toBe('/assets/pdf.worker.min.mjs')
    expect(images).toEqual([
      'data:image/png;base64,MOCKPAGE',
      'data:image/png;base64,MOCKPAGE'
    ])
    expect(renderCalls).toEqual([
      { page: 1, scale: 2 },
      { page: 2, scale: 2 }
    ])
    expect(cleanup).toHaveBeenCalledTimes(1)

    // Second invocation renders all pages when Infinity is passed and skips pages if 2d context is null
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValueOnce(null)
    const allImages = await renderPdfToImages(dataUrl, Number.POSITIVE_INFINITY)
    expect(allImages).toHaveLength(4)
  })
})
