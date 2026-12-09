import { BarcodeDetector, setZXingModuleOverrides, type BarcodeFormat } from 'barcode-detector/pure'
import zxingReaderWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import type { LotteryOrganization } from '~/utils/lotteryGames'
import { parseLotteryTicketText } from '~/utils/lotteryOcr'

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
  cost?: number
  betsCount?: number
  numbers?: string
  summary: string
}

let isBarcodeDetectorConfigured = false

/**
 * Configures zxing-wasm to load its WebAssembly binary from the local Vite asset
 * instead of fetching from an external CDN, ensuring full offline PWA operation.
 */
export function configureBarcodeDetector(): void {
  if (isBarcodeDetectorConfigured) return
  setZXingModuleOverrides({
    locateFile: (path: string, prefix: string) =>
      path.endsWith('.wasm') ? zxingReaderWasmUrl : prefix + path
  })
  isBarcodeDetectorConfigured = true
}

/**
 * Detects 1D barcodes and 2D matrix codes locally from an image Blob, Data URL, or URL.
 */
export async function detectBarcodesFromImage(source: string | Blob): Promise<ScannedBarcode[]> {
  configureBarcodeDetector()

  const blob = typeof source === 'string'
    ? await fetch(source).then(res => res.blob())
    : source

  const detector = new BarcodeDetector({ formats: SUPPORTED_BARCODE_FORMATS })
  const detected = await detector.detect(blob)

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
 * Interprets a scanned barcode or QR payload without fabricating unverified ticket fields
 * when the underlying encoding is opaque (e.g., encrypted SELAE QR or 1D control numbers).
 */
export function parseLotteryBarcode(rawValue: string, format?: string): ParsedBarcodeData {
  const trimmed = rawValue.trim()
  const barcodeFormat = (format || 'unknown').trim() || 'unknown'

  if (!trimmed) {
    return {
      barcode: '',
      barcodeFormat,
      summary: 'Código vacío'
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
