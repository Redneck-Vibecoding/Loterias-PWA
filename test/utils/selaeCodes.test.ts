import { describe, expect, it } from 'vitest'
import { parseTicketNumbers } from '~/utils/comprobacion/adaptador'
import { parseNacionalBarcode20, parseSelaeQrPayload } from '~/utils/selaeCodes'

describe('parseSelaeQrPayload', () => {
  it('decodes weekly Primitiva QR with multiple draw dates and round-trips through parseTicketNumbers', () => {
    const decoded = parseSelaeQrPayload(
      'P=1;S=13202NOV26:3;W=1;.1=010304082728.2=010506134749.3=010827284749;R=8;J=NO;'
    )
    expect(decoded).not.toBeNull()
    expect(decoded?.source).toBe('selae_qr')
    expect(decoded?.organization).toBe('onlae')
    expect(decoded?.game).toBe('primitiva')
    expect(decoded?.gameName).toBe('La Primitiva')
    expect(decoded?.drawDates).toEqual(['2026-11-02', '2026-11-05', '2026-11-07'])
    expect(decoded?.drawDate).toBe('2026-11-02')
    expect(decoded?.drawCount).toBe(3)
    expect(decoded?.betsCount).toBe(3)
    expect(decoded?.reintegro).toBe(8)
    expect(decoded?.joker).toBeUndefined()
    expect(decoded?.cost).toBe(9)
    expect(decoded?.numbers).toBe(
      '01 03 04 08 27 28\n01 05 06 13 47 49\n01 08 27 28 47 49 (R: 8)'
    )

    const parsed = parseTicketNumbers(decoded?.numbers, 'primitiva')
    expect(parsed.refund).toBe(8)
    expect(parsed.bets).toEqual([
      { numeros: [1, 3, 4, 8, 27, 28] },
      { numeros: [1, 5, 6, 13, 47, 49] },
      { numeros: [1, 8, 27, 28, 47, 49] }
    ])
  })

  it('decodes Primitiva QR with A= header and 7-digit Joker and round-trips cleanly', () => {
    const decoded = parseSelaeQrPayload(
      'A=9876543210;P=1;S=13202NOV26:3;W=1;.1=010304082728.2=010506134749;R=8;J=1234567;'
    )
    expect(decoded).not.toBeNull()
    expect(decoded?.game).toBe('primitiva')
    expect(decoded?.betsCount).toBe(2)
    expect(decoded?.joker).toBe('1234567')
    // (2 bets * 3 draws * 1.0) + (3 draws * 1.0 Joker) = 9.0
    expect(decoded?.cost).toBe(9)
    expect(decoded?.numbers).toBe('01 03 04 08 27 28\n01 05 06 13 47 49 (R: 8), Joker: 1234567')

    const parsed = parseTicketNumbers(decoded?.numbers, 'primitiva')
    expect(parsed.refund).toBe(8)
    expect(parsed.bets).toEqual([
      { numeros: [1, 3, 4, 8, 27, 28] },
      { numeros: [1, 5, 6, 13, 47, 49] }
    ])
  })

  it('decodes Bonoloto QR with 5 bets', () => {
    const decoded = parseSelaeQrPayload(
      'P=2;S=31208NOV26:1;W=0;.1=040815234244.2=141732364246.3=101221304149.4=010811263236.5=060709263031;R=0;'
    )
    expect(decoded).not.toBeNull()
    expect(decoded?.game).toBe('bonoloto')
    expect(decoded?.drawDates).toEqual(['2026-11-08'])
    expect(decoded?.betsCount).toBe(5)
    expect(decoded?.reintegro).toBe(0)
    expect(decoded?.cost).toBe(2.5)

    const parsed = parseTicketNumbers(decoded?.numbers, 'bonoloto')
    expect(parsed.refund).toBe(0)
    expect(parsed.bets).toHaveLength(5)
  })

  it('decodes El Gordo QR with clave', () => {
    const decoded = parseSelaeQrPayload('P=4;S=04508NOV26:1;W=0;.1=2328404854:06;')
    expect(decoded).not.toBeNull()
    expect(decoded?.game).toBe('gordo_primitiva')
    expect(decoded?.drawDate).toBe('2026-11-08')
    expect(decoded?.betsCount).toBe(1)
    expect(decoded?.cost).toBe(1.5)
    expect(decoded?.numbers).toBe('23 28 40 48 54 (Clave: 6)')
  })

  it('decodes multi-draw Euromillones QR with El Millón range and round-trips through parseTicketNumbers', () => {
    const decoded = parseSelaeQrPayload(
      'A=999;P=7;S=09529DIC26:2;W=1;.1=0819243346:0208;RI=1[1,ABC12345-12346];'
    )
    expect(decoded).not.toBeNull()
    expect(decoded?.game).toBe('euromillones')
    expect(decoded?.drawDates).toEqual(['2026-12-29', '2027-01-01'])
    expect(decoded?.betsCount).toBe(1)
    expect(decoded?.cost).toBe(5)
    expect(decoded?.elMillon).toEqual(['ABC12345', 'ABC12346'])
    expect(decoded?.numbers).toBe('08 19 24 33 46 + 02 08\n(El Millón: ABC12345-ABC12346)')

    const parsed = parseTicketNumbers(decoded?.numbers, 'euromillones')
    expect(parsed.bets).toEqual([
      { numeros: [8, 19, 24, 33, 46], estrellas: [2, 8] }
    ])
  })

  it('decodes EuroDreams QR with sueño', () => {
    const decoded = parseSelaeQrPayload('P=14;S=08802NOV26:1;W=0;.1=031118243340:04;')
    expect(decoded).not.toBeNull()
    expect(decoded?.game).toBe('eurodreams')
    expect(decoded?.drawDate).toBe('2026-11-02')
    expect(decoded?.betsCount).toBe(1)
    expect(decoded?.cost).toBe(2.5)
    expect(decoded?.numbers).toBe('03 11 18 24 33 40 (Sueño: 4)')
  })

  it('decodes Lotería Nacional Navidad QR without shifting Tuesday Dec 22 to Thursday', () => {
    const decoded = parseSelaeQrPayload('P=5;S=10222DIC26:1;N=04215;SE=145;DF=3;')
    expect(decoded).not.toBeNull()
    expect(decoded?.game).toBe('nacional')
    expect(decoded?.drawDate).toBe('2026-12-22')
    expect(decoded?.drawDates).toEqual(['2026-12-22'])
    expect(decoded?.cost).toBe(20)
    expect(decoded?.numbers).toBe('04215 Frac. 3 Serie 145')

    const parsed = parseTicketNumbers(decoded?.numbers, 'nacional')
    expect(parsed.bets).toEqual([
      { numeros: [4215], numeroNacional: '04215', fraccion: 3, serie: 145 }
    ])
  })

  it('returns null for opaque tokens without S= or N= metadata', () => {
    expect(parseSelaeQrPayload('A=123456;P=001234')).toBeNull()
    expect(parseSelaeQrPayload('https://www.loteriasyapuestas.es/es/comprobar?id=999')).toBeNull()
    expect(parseSelaeQrPayload('')).toBeNull()
  })
})

describe('parseNacionalBarcode20', () => {
  it('decodes 20-digit Lotería Nacional barcode with AIM prefix and resolves draw date & price from known draws', () => {
    const decoded = parseNacionalBarcode20(']C111026031450042151234', {
      referenceYear: 2026,
      knownNacionalDraws: [
        { fecha: '2026-12-22', idSorteoSelae: '1332409102', precioDecimo: 20 }
      ]
    })
    expect(decoded).not.toBeNull()
    expect(decoded?.source).toBe('nacional_barcode_20')
    expect(decoded?.organization).toBe('onlae')
    expect(decoded?.game).toBe('nacional')
    expect(decoded?.sorteoCode).toBe('102')
    expect(decoded?.resolvedYear).toBe(2026)
    expect(decoded?.drawDate).toBe('2026-12-22')
    expect(decoded?.drawDates).toEqual(['2026-12-22'])
    expect(decoded?.cost).toBe(20)
    expect(decoded?.numbers).toBe('04215 Frac. 3 Serie 145')
  })

  it('decodes 20-digit barcode without known draws without fabricating date or cost', () => {
    const decoded = parseNacionalBarcode20('11026031450042151234', {
      referenceYear: 2026
    })
    expect(decoded).not.toBeNull()
    expect(decoded?.game).toBe('nacional')
    expect(decoded?.drawDate).toBeUndefined()
    expect(decoded?.drawDates).toBeUndefined()
    expect(decoded?.cost).toBeUndefined()
    expect(decoded?.numbers).toBe('04215 Frac. 3 Serie 145')
    expect(decoded?.summary).toContain('Décimo 04215')
  })

  it('rejects non-LNAC 20-digit barcodes', () => {
    expect(parseNacionalBarcode20('84123456789012345678', { referenceYear: 2026 })).toBeNull()
  })
})
