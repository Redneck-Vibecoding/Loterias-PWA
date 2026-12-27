import { describe, it, expect } from 'vitest'
import { parseLotteryTicketText } from '~/utils/lotteryOcr'

describe('lotteryOcr', () => {
  it('detects Euromillones single-draw tickets and extracts numbers, stars, cost, and draw date', () => {
    const rawOcrText = `
      LOTERIAS Y APUESTAS DEL ESTADO
      EUROMILLONES
      FECHA: 20/11/2026
      2 APUESTAS
      PRECIO: 5,00 €
      08 19 24 33 46 + 02 08
    `

    const parsed = parseLotteryTicketText(rawOcrText)
    expect(parsed.organization).toBe('onlae')
    expect(parsed.game).toBe('euromillones')
    expect(parsed.detectedGame).toBe(true)
    expect(parsed.detectedCost).toBe(true)
    expect(parsed.detectedDrawDate).toBe(true)
    expect(parsed.detectedNumbers).toBe(true)
    expect(parsed.cost).toBe(5.00)
    expect(parsed.betsCount).toBe(2)
    expect(parsed.drawDate).toBe('2026-11-20')
    expect(parsed.drawDates).toEqual(['2026-11-20'])
    expect(parsed.numbers).toBe('08 19 24 33 46 + 02 08')
  })

  it('extracts multi-date Euromillones receipts with Spanish month names, two-line stars, sale timestamp trap, and noisy euro symbol', () => {
    const rawOcrText = `
      LOTERIAS Y APUESTAS DEL ESTADO
      RECEPTOR: 28001 MADRID
      EXP: 27/12/26 11:34
      EUROMILLONES
      MAR 29 DIC 26
      VIE 01 ENE 27
      1: 08 19 24 33 46
      ESTRELLAS: 02 08
      2: 04 11 22 35 49 * 03 11
      TOTAL 10 , 00 E
    `

    const parsed = parseLotteryTicketText(rawOcrText)
    expect(parsed.game).toBe('euromillones')
    expect(parsed.drawDates).toEqual(['2026-12-29', '2027-01-01'])
    expect(parsed.drawDate).toBe('2026-12-29')
    expect(parsed.title).toBe('Euromillones (2 sorteos)')
    expect(parsed.cost).toBe(10.00)
    expect(parsed.betsCount).toBe(2)
    expect(parsed.numbers).toBe('08 19 24 33 46 + 02 08\n04 11 22 35 49 + 03 11')
  })

  it('extracts Bonoloto and Primitiva combinations, reintegro, and ignores postal codes and numeric combinations mistaken as dates', () => {
    const bonolotoWeekly = `
      BONOLOTO
      ADM. 28013 MADRID
      VALIDEZ: DEL 28/12/26 AL 03/01/27
      1: 04 12 23 31 40 48
      2: 01 07 15 22 33 44
      R: 6
      EXP 27/12/26 10:15
      IMPORTE 7,00 €
    `
    const parsedBono = parseLotteryTicketText(bonolotoWeekly)
    expect(parsedBono.game).toBe('bonoloto')
    expect(parsedBono.drawDates).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03'
    ])
    expect(parsedBono.numbers).toBe('04 12 23 31 40 48\n01 07 15 22 33 44 (R: 6)')
    expect(parsedBono.betsCount).toBe(2)
    expect(parsedBono.cost).toBe(7.00)

    const primitivaMulti = `
      LA PRIMITIVA
      LUN 28 DIC 26
      2 SORTEOS
      04-12-23 31 40 49
      REINTEGRO: 3
      TOTAL: 2,00 EUR
    `
    const parsedPrim = parseLotteryTicketText(primitivaMulti)
    expect(parsedPrim.game).toBe('primitiva')
    expect(parsedPrim.drawDates).toEqual(['2026-12-28', '2026-12-31'])
    expect(parsedPrim.numbers).toBe('04 12 23 31 40 49 (R: 3)')
    expect(parsedPrim.cost).toBe(2.00)
  })

  it('detects Cuponazo ONCE and Lotería Nacional while avoiding postal code traps', () => {
    const cuponazoText = `
      ORGANIZACION NACIONAL DE CIEGOS ESPAÑOLES
      CUPONAZO DE LA ONCE
      VIERNES 21/11/2026
      NUMERO: 84920
      SERIE: 042
      PRECIO: 3,00 €
    `

    const parsed = parseLotteryTicketText(cuponazoText)
    expect(parsed.organization).toBe('once')
    expect(parsed.game).toBe('cuponazo')
    expect(parsed.cost).toBe(3.00)
    expect(parsed.numbers).toContain('84920')

    const nacionalText = `
      LOTERÍA NACIONAL
      28013 MADRID
      SORTEO SÁBADO 21/11/2026
      DÉCIMO 04.215 FRACCIÓN 3 SERIE 2
      PRECIO 6,00€
    `
    const parsedNac = parseLotteryTicketText(nacionalText)
    expect(parsedNac.organization).toBe('onlae')
    expect(parsedNac.game).toBe('nacional')
    expect(parsedNac.cost).toBe(6.00)
    expect(parsedNac.numbers).toBe('04215 Frac. 3 Serie 2')
  })

  it('detects all remaining ONLAE, ONCE, and Otros games and marks unrecognized text honestly', () => {
    const samples: Array<[string, string, 'onlae' | 'once' | 'otros']> = [
      ['LA PRIMITIVA 05/03/26 TOTAL: 2,00', 'primitiva', 'onlae'],
      ['EL GORDO DE LA PRIMITIVA 08-03-26', 'gordo_primitiva', 'onlae'],
      ['EURODREAMS 10.03.2026', 'eurodreams', 'onlae'],
      ['LA QUINIELA JORNADA 12', 'quiniela', 'onlae'],
      ['EL QUINIGOL JORNADA 5', 'quinigol', 'onlae'],
      ['SORTEO EXTRAORDINARIO DE NAVIDAD 22/12/2026', 'navidad_nino', 'onlae'],
      ['SUELDAZO FIN DE SEMANA ONCE', 'sueldazo', 'once'],
      ['EUROJACKPOT VIERNES 2,00 €', 'eurojackpot', 'once'],
      ['TRIPLEX DE LA ONCE', 'triplex', 'once'],
      ['MI DÍA DE LA ONCE', 'mi_dia', 'once'],
      ['SUPER ONCE SORTEO 1', 'super_once', 'once'],
      ['RASCA LINK ONCE', 'rascas', 'once'],
      ['CUPÓN DIARIO ONCE', 'cupon_diario', 'once'],
      ['LOTO CATALUNYA LA GROSSA', 'loto_catalunya', 'otros'],
      ['RIFA BENEFICA CESTA LOCAL', 'rifas', 'otros']
    ]

    for (const [text, expectedGame, expectedOrg] of samples) {
      const parsed = parseLotteryTicketText(text)
      expect(parsed.game).toBe(expectedGame)
      expect(parsed.organization).toBe(expectedOrg)
      expect(parsed.detectedGame).toBe(true)
    }

    const shortYear = parseLotteryTicketText('LA PRIMITIVA 5/3/26')
    expect(shortYear.drawDate).toBe('2026-03-05')
    expect(shortYear.cost).toBe(1.00)
    expect(shortYear.betsCount).toBe(1)

    const fallback = parseLotteryTicketText('TEXTO SIN PALABRAS CLAVE')
    expect(fallback.detectedGame).toBe(false)
    expect(fallback.detectedDrawDate).toBe(false)
    expect(fallback.detectedCost).toBe(false)
    expect(fallback.detectedNumbers).toBe(false)
    expect(fallback.drawDates).toEqual([])
    expect(fallback.numbers).toBeUndefined()
    expect(fallback.drawDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('tolerates OCR digit confusions in dates and costs and recognizes EST star separators', () => {
    const noisyEuromillones = `
      LOTERIAS Y APUESTAS DEL ESTADO
      EUROMILLONES
      SORTEOS: MAR 29 DIC 26
      Y VIE O1 ENE 27
      EXP: O5/12/2O26 10:12
      1: 08 19 24 33 46  EST: 02 08
      TOTAL 5,OO €
    `

    const parsed = parseLotteryTicketText(noisyEuromillones)
    expect(parsed.game).toBe('euromillones')
    expect(parsed.drawDates).toEqual(['2026-12-29', '2027-01-01'])
    expect(parsed.numbers).toBe('08 19 24 33 46 + 02 08')
    expect(parsed.cost).toBe(5.00)

    const numericConfused = parseLotteryTicketText('LA PRIMITIVA\nSORTEO: O5/12/2O26\nTOTAL: 1,OO EUR')
    expect(numericConfused.drawDates).toEqual(['2026-12-05'])
    expect(numericConfused.cost).toBe(1.00)

    const twoLineEst = `
      EUROMILLONES
      LO MAR 29
      08 19 24 33 46
      EST: 02 08
      TOTAL 2,50 €
    `
    const parsedTwoLine = parseLotteryTicketText(twoLineEst)
    expect(parsedTwoLine.detectedDrawDate).toBe(false)
    expect(parsedTwoLine.drawDates).toEqual([])
    expect(parsedTwoLine.numbers).toBe('08 19 24 33 46 + 02 08')
    expect(parsedTwoLine.cost).toBe(2.50)
  })
})
