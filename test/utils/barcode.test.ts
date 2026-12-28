import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  detectBarcodesFromImage,
  formatBarcodeTypeLabel,
  parseLotteryBarcode
} from '~/utils/barcode'

const detectMock = vi.fn()
const setOverridesMock = vi.fn()
const setVueQrcodeReaderOverridesMock = vi.fn()

vi.mock('barcode-detector/pure', () => ({
  BarcodeDetector: vi.fn().mockImplementation(() => ({
    detect: detectMock
  })),
  setZXingModuleOverrides: (...args: unknown[]) => setOverridesMock(...args)
}))

vi.mock('vue-qrcode-reader', () => ({
  setZXingModuleOverrides: (...args: unknown[]) => setVueQrcodeReaderOverridesMock(...args)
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

  it('delegates readable lottery text QR codes to OCR text parser including multi-date payloads', () => {
    const parsed = parseLotteryBarcode(
      'LOTERÍA NACIONAL SORTEO 21/11/2026 DÉCIMO 04215 PRECIO 6,00€',
      'qr_code'
    )
    expect(parsed.organization).toBe('onlae')
    expect(parsed.game).toBe('nacional')
    expect(parsed.numbers).toBe('04215')
    expect(parsed.cost).toBe(6)
    expect(parsed.drawDate).toBe('2026-11-21')

    const multiParsed = parseLotteryBarcode(
      'EUROMILLONES MAR 29 DIC 26 VIE 01 ENE 27 TOTAL 5,00€ 08 19 24 33 46 + 02 08',
      'qr_code'
    )
    expect(multiParsed.game).toBe('euromillones')
    expect(multiParsed.drawDates).toEqual(['2026-12-29', '2027-01-01'])
    expect(multiParsed.drawDate).toBe('2026-12-29')
  })

  it('extracts exact 5-digit numerical barcodes as ticket number', () => {
    const parsed = parseLotteryBarcode('04215', 'code_128')
    expect(parsed.numbers).toBe('04215')
    expect(parsed.barcode).toBe('04215')
  })

  it('decodes full SELAE QR payloads with A= header and S= schedule', () => {
    const parsed = parseLotteryBarcode(
      'A=9876543210;P=1;S=13202NOV26:3;W=1;.1=010304082728.2=010506134749;R=8;J=1234567;',
      'qr_code'
    )
    expect(parsed.organization).toBe('onlae')
    expect(parsed.game).toBe('primitiva')
    expect(parsed.drawDate).toBe('2026-11-02')
    expect(parsed.drawDates).toEqual(['2026-11-02', '2026-11-05', '2026-11-07'])
    expect(parsed.betsCount).toBe(2)
    expect(parsed.cost).toBe(9)
    expect(parsed.numbers).toBe('01 03 04 08 27 28\n01 05 06 13 47 49 (R: 8), Joker: 1234567')
  })

  it('decodes valid 20-digit Lotería Nacional barcode with optional known draw lookup', () => {
    const parsed = parseLotteryBarcode('11026031450042151234', 'code_128', {
      referenceYear: 2026,
      knownNacionalDraws: [
        { fecha: '2026-12-22', idSorteoSelae: '1332409102', precioDecimo: 20 }
      ]
    })
    expect(parsed.organization).toBe('onlae')
    expect(parsed.game).toBe('nacional')
    expect(parsed.drawDate).toBe('2026-12-22')
    expect(parsed.cost).toBe(20)
    expect(parsed.numbers).toBe('04215 Frac. 3 Serie 145')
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

  it('returns deduplicated non-empty barcodes and configures local wasm locateFile for both modules', async () => {
    detectMock.mockResolvedValue([
      { rawValue: '84123456789012345678', format: 'code_128' },
      { rawValue: '84123456789012345678', format: 'code_128' },
      { rawValue: '   ', format: 'qr_code' },
      { rawValue: 'A=123;P=456', format: 'qr_code' }
    ])

    const blob = new Blob(['fake-image'], { type: 'image/png' })
    const results = await detectBarcodesFromImage(blob)

    expect(setOverridesMock).toHaveBeenCalledTimes(1)
    expect(setVueQrcodeReaderOverridesMock).toHaveBeenCalledTimes(1)
    const pureLocateFile = setOverridesMock.mock.calls[0]![0].locateFile as (path: string, prefix: string) => string
    const vqrLocateFile = setVueQrcodeReaderOverridesMock.mock.calls[0]![0].locateFile as (path: string, prefix: string) => string
    expect(pureLocateFile('zxing_reader.wasm', 'https://fastly.jsdelivr.net/')).not.toContain('fastly.jsdelivr.net')
    expect(vqrLocateFile('zxing_reader.wasm', 'https://fastly.jsdelivr.net/')).not.toContain('fastly.jsdelivr.net')
    expect(results).toEqual([
      { rawValue: '84123456789012345678', format: 'code_128' },
      { rawValue: 'A=123;P=456', format: 'qr_code' }
    ])
  })

  it('ranks a decodable SELAE QR ahead of an opaque 1D barcode', async () => {
    const selaeQr = 'P=4;S=04508NOV26:1;W=0;.1=2328404854:06;'
    detectMock.mockResolvedValue([
      { rawValue: '84123456789012345678', format: 'code_128' },
      { rawValue: selaeQr, format: 'qr_code' }
    ])

    const blob = new Blob(['receipt-image'], { type: 'image/png' })
    const results = await detectBarcodesFromImage(blob)

    expect(results).toEqual([
      { rawValue: selaeQr, format: 'qr_code' },
      { rawValue: '84123456789012345678', format: 'code_128' }
    ])
  })

  it('returns an empty array when no barcodes are found', async () => {
    detectMock.mockResolvedValue([])
    const blob = new Blob(['empty'], { type: 'image/png' })
    const results = await detectBarcodesFromImage(blob)
    expect(results).toEqual([])
  })
})
