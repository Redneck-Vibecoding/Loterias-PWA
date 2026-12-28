import { BarcodeDetector, setZXingModuleOverrides, type BarcodeFormat } from 'barcode-detector/pure'
import { setZXingModuleOverrides as setVueQrcodeReaderZXingModuleOverrides } from 'vue-qrcode-reader'
import zxingReaderWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import type { LotteryOrganization } from '~/utils/lotteryGames'
import { parseLotteryTicketText } from '~/utils/lotteryOcr'
import {
  parseNacionalBarcode20,
  parseSelaeQrPayload,
  type DecodeSelaeOptions
} from '~/utils/selaeCodes'

export const SUPPORTED_BARCODE_FORMATS: BarcodeFormat[] = [
  'code_128',
  'code_39',
  'code_93',
  'ean_13',
  'ean_8',
  'itf',
  'codabar',
  'upc_a',
  'upc_e',
  'qr_code',
  'pdf417',
  'data_matrix',
  'aztec'
]

export interface ScannedBarcode {
  rawValue: string
  format: string
}

export interface ParsedBarcodeData {
  barcode: string
  barcodeFormat: string
  organization?: LotteryOrganization
  game?: string
  gameName?: string
  title?: string
  drawDate?: string
  drawDates?: string[]
  cost?: number
  betsCount?: number
  numbers?: string
  summary: string
}

let isBarcodeDetectorConfigured = false

/**
 * Configures both `barcode-detector/pure` and `vue-qrcode-reader`'s bundled
 * zxing-wasm copy to load `zxing_reader.wasm` from the local Vite asset
 * instead of `fastly.jsdelivr.net` (blocked by production CSP and offline mode).
 */
export function configureBarcodeDetector(): void {
  if (isBarcodeDetectorConfigured) return
  const overrides = {
    locateFile: (path: string, prefix: string) =>
      path.endsWith('.wasm') ? zxingReaderWasmUrl : prefix + path
  }
  setZXingModuleOverrides(overrides)
  setVueQrcodeReaderZXingModuleOverrides(overrides)
  isBarcodeDetectorConfigured = true
}

const collectUniqueBarcodes = (
  detected: Array<{ rawValue?: string, format?: string }>
): ScannedBarcode[] => {
  const seen = new Set<string>()
  const results: ScannedBarcode[] = []

  for (const item of detected) {
    const rawValue = (item.rawValue ?? '').trim()
    if (!rawValue) continue
    const format = String(item.format || 'unknown')
    const key = `${format}:${rawValue}`
    if (seen.has(key)) continue
    seen.add(key)
    results.push({ rawValue, format })
  }

  return results
}

const getBarcodeRichnessScore = (code: ScannedBarcode): number => {
  const parsed = parseLotteryBarcode(code.rawValue, code.format)
  const hasStructuredData = Boolean(parsed.game || parsed.numbers)
  if (!hasStructuredData) return 0
  return code.format.toLowerCase() === 'qr_code' ? 2 : 1
}

const prioritizeBarcodes = (codes: ScannedBarcode[]): ScannedBarcode[] => {
  if (codes.length <= 1) return codes
  return codes
    .map((code, index) => ({ code, index, score: getBarcodeRichnessScore(code) }))
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
    .map(entry => entry.code)
}

const canUseCanvasFallbacks = (): boolean =>
  typeof document !== 'undefined'
  && typeof Image !== 'undefined'
  && typeof URL !== 'undefined'
  && typeof URL.createObjectURL === 'function'

const loadImageFromBlob = (blob: Blob): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Failed to decode image for barcode fallback scan'))
    }
    img.src = url
  })

const applyPercentileContrastStretch = (ctx: CanvasRenderingContext2D, width: number, height: number): void => {
  const imageData = ctx.getImageData(0, 0, width, height)
  const data = imageData.data
  const histogram = new Uint32Array(256)
  const pixelCount = width * height

  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!)
    data[i] = data[i + 1] = data[i + 2] = lum
    histogram[lum] = (histogram[lum] ?? 0) + 1
  }

  const lowTarget = Math.floor(pixelCount * 0.02)
  const highTarget = Math.floor(pixelCount * 0.98)
  let low = 0
  let high = 255
  let cumulative = 0

  for (let i = 0; i < 256; i++) {
    cumulative += histogram[i] ?? 0
    if (cumulative >= lowTarget) {
      low = i
      break
    }
  }

  cumulative = 0
  for (let i = 255; i >= 0; i--) {
    cumulative += histogram[i] ?? 0
    if (cumulative >= pixelCount - highTarget) {
      high = i
      break
    }
  }

  const span = Math.max(24, high - low)
  for (let i = 0; i < data.length; i += 4) {
    const stretched = Math.max(0, Math.min(255, Math.round(((data[i]! - low) / span) * 255)))
    data[i] = data[i + 1] = data[i + 2] = stretched
  }

  ctx.putImageData(imageData, 0, 0)
}

const buildFallbackCanvases = (img: HTMLImageElement): HTMLCanvasElement[] => {
  const srcW = img.naturalWidth || img.width
  const srcH = img.naturalHeight || img.height
  if (srcW <= 0 || srcH <= 0) return []

  const canvases: HTMLCanvasElement[] = []
  const maxSide = 1600
  const baseScale = Math.min(1, maxSide / Math.max(srcW, srcH))
  const baseW = Math.max(1, Math.round(srcW * baseScale))
  const baseH = Math.max(1, Math.round(srcH * baseScale))

  const createCanvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] => {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
    }
    return [canvas, ctx]
  }

  // Pass 2: crisp resized canvas with white backdrop (handles transparent PNGs)
  const [resizedCanvas, resizedCtx] = createCanvas(baseW, baseH)
  if (resizedCtx) {
    resizedCtx.drawImage(img, 0, 0, baseW, baseH)
    canvases.push(resizedCanvas)
  }

  // Pass 3: contrast-stretched grayscale (rescues washed-out thermal SELAE tickets)
  const [contrastCanvas, contrastCtx] = createCanvas(baseW, baseH)
  if (contrastCtx) {
    contrastCtx.drawImage(img, 0, 0, baseW, baseH)
    applyPercentileContrastStretch(contrastCtx, baseW, baseH)
    canvases.push(contrastCanvas)
  }

  // Pass 4: 90° clockwise rotation (rescues vertical 1D barcodes on décimos)
  const [rotatedCanvas, rotatedCtx] = createCanvas(baseH, baseW)
  if (rotatedCtx) {
    rotatedCtx.translate(baseH, 0)
    rotatedCtx.rotate(Math.PI / 2)
    rotatedCtx.drawImage(img, 0, 0, baseW, baseH)
    canvases.push(rotatedCanvas)
  }

  // Pass 5 & 6: zoomed bottom 45% and top 45% crops (rescues dense QR codes in full receipts)
  const cropRegions = [
    { sy: Math.floor(srcH * 0.55), sh: Math.ceil(srcH * 0.45) },
    { sy: 0, sh: Math.ceil(srcH * 0.45) }
  ]
  for (const region of cropRegions) {
    if (region.sh <= 0) continue
    const targetScale = Math.min(2, Math.max(1, 1200 / srcW))
    const cw = Math.max(1, Math.round(srcW * targetScale))
    const ch = Math.max(1, Math.round(region.sh * targetScale))
    const [cropCanvas, cropCtx] = createCanvas(cw, ch)
    if (cropCtx) {
      cropCtx.drawImage(img, 0, region.sy, srcW, region.sh, 0, 0, cw, ch)
      applyPercentileContrastStretch(cropCtx, cw, ch)
      canvases.push(cropCanvas)
    }
  }

  return canvases
}

/**
 * Detects 1D barcodes and 2D matrix codes locally from an image Blob, Data URL, or URL.
 * Falls back to resized, contrast-enhanced, rotated, and cropped canvases when the
 * direct pass finds nothing on difficult thermal receipt photos.
 */
export async function detectBarcodesFromImage(source: string | Blob): Promise<ScannedBarcode[]> {
  configureBarcodeDetector()

  const blob = typeof source === 'string'
    ? await fetch(source).then(res => res.blob())
    : source

  const detector = new BarcodeDetector({ formats: SUPPORTED_BARCODE_FORMATS })
  const direct = prioritizeBarcodes(collectUniqueBarcodes(await detector.detect(blob)))
  if (direct.length > 0 || !canUseCanvasFallbacks()) {
    return direct
  }

  try {
    const img = await loadImageFromBlob(blob)
    const fallbackCanvases = buildFallbackCanvases(img)
    for (const canvas of fallbackCanvases) {
      const detected = prioritizeBarcodes(collectUniqueBarcodes(await detector.detect(canvas)))
      if (detected.length > 0) {
        return detected
      }
    }
  } catch {
    // Graceful empty result if the image cannot be decoded onto a canvas.
  }

  return []
}

const FORMAT_LABELS: Record<string, string> = {
  code_128: 'Code 128',
  code_39: 'Code 39',
  code_93: 'Code 93',
  ean_13: 'EAN-13',
  ean_8: 'EAN-8',
  itf: 'ITF',
  codabar: 'Codabar',
  upc_a: 'UPC-A',
  upc_e: 'UPC-E',
  qr_code: 'QR',
  pdf417: 'PDF417',
  data_matrix: 'DataMatrix',
  aztec: 'Aztec',
  micro_qr_code: 'Micro QR',
  rm_qr_code: 'rMQR'
}

export function formatBarcodeTypeLabel(format?: string): string {
  if (!format) return 'Código'
  const normalized = format.toLowerCase().trim()
  return FORMAT_LABELS[normalized] || format.toUpperCase()
}

const stripAccents = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const GAME_KEYWORDS = [
  'PRIMITIVA',
  'BONOLOTO',
  'EUROMILLON',
  'LOTERIA NACIONAL',
  'DECIMO',
  'GORDO',
  'EURODREAMS',
  'QUINIELA',
  'QUINIGOL',
  'CUPONAZO',
  'SUELDAZO',
  'EUROJACKPOT',
  'ONCE',
  'GROSSA',
  'CATALUNYA',
  'RIFA'
]

/**
 * Interprets a scanned barcode or QR payload locally. Decodes official SELAE QR
 * payloads and 20-digit Lotería Nacional 1D barcodes when valid, without fabricating
 * unverified ticket fields for opaque encodings (e.g., encrypted tokens or ONCE IDs).
 */
export function parseLotteryBarcode(
  rawValue: string,
  format?: string,
  options?: DecodeSelaeOptions
): ParsedBarcodeData {
  const trimmed = rawValue.trim()
  const barcodeFormat = (format || 'unknown').trim() || 'unknown'

  if (!trimmed) {
    return {
      barcode: '',
      barcodeFormat,
      summary: 'Código vacío'
    }
  }

  const selaeQr = parseSelaeQrPayload(trimmed, options)
  if (selaeQr) {
    return {
      barcode: trimmed,
      barcodeFormat,
      organization: selaeQr.organization,
      game: selaeQr.game,
      gameName: selaeQr.gameName,
      title: selaeQr.title,
      drawDate: selaeQr.drawDate,
      drawDates: selaeQr.drawDates,
      cost: selaeQr.cost,
      betsCount: selaeQr.betsCount,
      numbers: selaeQr.numbers,
      summary: selaeQr.summary
    }
  }

  const nacional20 = parseNacionalBarcode20(trimmed, options)
  if (nacional20) {
    return {
      barcode: trimmed,
      barcodeFormat,
      organization: nacional20.organization,
      game: nacional20.game,
      gameName: nacional20.gameName,
      title: nacional20.title,
      drawDate: nacional20.drawDate,
      drawDates: nacional20.drawDates,
      cost: nacional20.cost,
      betsCount: nacional20.betsCount,
      numbers: nacional20.numbers,
      summary: nacional20.summary
    }
  }

  const normalizedUpper = stripAccents(trimmed).toUpperCase()

  const isSelaePayload =
    (/(?:^|;)A=[^;]+/i.test(trimmed) && /P=/i.test(trimmed))
    || /loteriasyapuestas\.es|selae\.es/i.test(trimmed)

  if (isSelaePayload) {
    return {
      barcode: trimmed,
      barcodeFormat,
      organization: 'onlae',
      summary: 'Código de resguardo SELAE detectado'
    }
  }

  if (/juegosonce\.es|once\.es/i.test(trimmed)) {
    return {
      barcode: trimmed,
      barcodeFormat,
      organization: 'once',
      summary: 'Código de boleto ONCE detectado'
    }
  }

  if (GAME_KEYWORDS.some(keyword => normalizedUpper.includes(keyword))) {
    const parsedText = parseLotteryTicketText(trimmed)
    return {
      barcode: trimmed,
      barcodeFormat,
      organization: parsedText.organization,
      game: parsedText.game,
      gameName: parsedText.gameName,
      title: parsedText.title,
      drawDate: parsedText.drawDate,
      drawDates: parsedText.drawDates.length > 0 ? parsedText.drawDates : undefined,
      cost: parsedText.cost,
      betsCount: parsedText.betsCount,
      numbers: parsedText.numbers,
      summary: `Datos de ${parsedText.gameName} extraídos del código`
    }
  }

  if (/^\d{5}$/.test(trimmed)) {
    return {
      barcode: trimmed,
      barcodeFormat,
      numbers: trimmed,
      summary: 'Código numérico de 5 cifras detectado'
    }
  }

  return {
    barcode: trimmed,
    barcodeFormat,
    summary: `Código ${formatBarcodeTypeLabel(barcodeFormat)} leído (${trimmed.length} caracteres)`
  }
}
