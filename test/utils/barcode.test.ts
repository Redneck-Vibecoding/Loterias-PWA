import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  detectBarcodesFromImage,
  formatBarcodeTypeLabel,
  parseLotteryBarcode
} from '~/utils/barcode'

const detectMock = vi.fn()
const setOverridesMock = vi.fn()

vi.mock('barcode-detector/pure', () => ({
  BarcodeDetector: vi.fn().mockImplementation(() => ({
    detect: detectMock
  })),
  setZXingModuleOverrides: (...args: unknown[]) => setOverridesMock(...args)
}))

describe('formatBarcodeTypeLabel', () => {
  it('maps standard barcode and 2D formats to readable labels', () => {
    expect(formatBarcodeTypeLabel('code_128')).toBe('Code 128')
    expect(formatBarcodeTypeLabel('ean_13')).toBe('EAN-13')
    expect(formatBarcodeTypeLabel('itf')).toBe('ITF')
    expect(formatBarcodeTypeLabel('qr_code')).toBe('QR')
    expect(formatBarcodeTypeLabel('pdf417')).toBe('PDF417')
    expect(formatBarcodeTypeLabel(undefined)).toBe('Código')
  })
})

describe('parseLotteryBarcode', () => {
  it('preserves 20-digit Code 128 Lotería Nacional barcode without fabricating numbers or drawDate', () => {
    const parsed = parseLotteryBarcode('84123456789012345678', 'code_128')
    expect(parsed.barcode).toBe('84123456789012345678')
    expect(parsed.barcodeFormat).toBe('code_128')
    expect(parsed.numbers).toBeUndefined()
    expect(parsed.drawDate).toBeUndefined()
    expect(parsed.game).toBeUndefined()
    expect(parsed.summary).toContain('Code 128')
  })

  it('detects SELAE QR payloads and URLs without fabricating unverified bets', () => {
    const tokenParsed = parseLotteryBarcode('A=123456;P=001234', 'qr_code')
    expect(tokenParsed.organization).toBe('onlae')
    expect(tokenParsed.numbers).toBeUndefined()
    expect(tokenParsed.summary).toContain('SELAE')

    const urlParsed = parseLotteryBarcode('https://www.loteriasyapuestas.es/es/comprobar?id=999', 'qr_code')
    expect(urlParsed.organization).toBe('onlae')
    expect(urlParsed.numbers).toBeUndefined()
  })

  it('detects ONCE URLs cleanly', () => {
    const parsed = parseLotteryBarcode('https://www.juegosonce.es/comprobar-cupon?n=12345', 'qr_code')
    expect(parsed.organization).toBe('once')
    expect(parsed.numbers).toBeUndefined()
    expect(parsed.summary).toContain('ONCE')
  })

  it('delegates readable lottery text QR codes to OCR text parser', () => {
    const parsed = parseLotteryBarcode(
      'LOTERÍA NACIONAL SORTEO 21/11/2026 DÉCIMO 04215 PRECIO 6,00€',
      'qr_code'
    )
    expect(parsed.organization).toBe('onlae')
    expect(parsed.game).toBe('nacional')
    expect(parsed.numbers).toBe('04215')
    expect(parsed.cost).toBe(6)
    expect(parsed.drawDate).toBe('2026-11-21')
  })

  it('extracts exact 5-digit numerical barcodes as ticket number', () => {
    const parsed = parseLotteryBarcode('04215', 'code_128')
    expect(parsed.numbers).toBe('04215')
    expect(parsed.barcode).toBe('04215')
  })

  it('handles blank strings safely', () => {
    const parsed = parseLotteryBarcode('   ', 'qr_code')
    expect(parsed.barcode).toBe('')
    expect(parsed.summary).toBe('Código vacío')
  })
})

describe('detectBarcodesFromImage', () => {
  beforeEach(() => {
    detectMock.mockReset()
  })

  it('returns deduplicated non-empty barcodes and configures local wasm locateFile', async () => {
    detectMock.mockResolvedValue([
      { rawValue: '84123456789012345678', format: 'code_128' },
      { rawValue: '84123456789012345678', format: 'code_128' },
      { rawValue: '   ', format: 'qr_code' },
      { rawValue: 'A=123;P=456', format: 'qr_code' }
    ])

    const blob = new Blob(['fake-image'], { type: 'image/png' })
    const results = await detectBarcodesFromImage(blob)

    expect(setOverridesMock).toHaveBeenCalledTimes(1)
    expect(results).toEqual([
      { rawValue: '84123456789012345678', format: 'code_128' },
      { rawValue: 'A=123;P=456', format: 'qr_code' }
    ])
  })

  it('returns an empty array when no barcodes are found', async () => {
    detectMock.mockResolvedValue([])
    const blob = new Blob(['empty'], { type: 'image/png' })
    const results = await detectBarcodesFromImage(blob)
    expect(results).toEqual([])
  })
})
