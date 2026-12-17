import { describe, it, expect } from 'vitest'
import { parseLotteryTicketText } from '~/utils/lotteryOcr'

describe('lotteryOcr', () => {
  it('detects Euromillones tickets and extracts details', () => {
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
    expect(parsed.cost).toBe(5.00)
    expect(parsed.betsCount).toBe(2)
    expect(parsed.drawDate).toBe('2026-11-20')
  })

  it('detects Cuponazo ONCE tickets', () => {
    const rawOcrText = `
      ORGANIZACION NACIONAL DE CIEGOS ESPAÑOLES
      CUPONAZO DE LA ONCE
      VIERNES 21/11/2026
      NUMERO: 84920
      SERIE: 042
      PRECIO: 3,00 €
    `

    const parsed = parseLotteryTicketText(rawOcrText)
    expect(parsed.organization).toBe('once')
    expect(parsed.game).toBe('cuponazo')
    expect(parsed.cost).toBe(3.00)
    expect(parsed.numbers).toContain('84920')
  })

  it('detects Bonoloto and Lotería Nacional', () => {
    const bonolotoText = 'LOTERIAS DEL ESTADO BONOLOTO 15/11/2026 PRECIO 1,00€'
    const parsedBono = parseLotteryTicketText(bonolotoText)
    expect(parsedBono.organization).toBe('onlae')
    expect(parsedBono.game).toBe('bonoloto')
    expect(parsedBono.cost).toBe(1.00)

    const nacionalText = 'LOTERIA NACIONAL SORTEO DEL JUEVES 12/11/2026 DECIMO 54201 PRECIO 3,00€'
    const parsedNac = parseLotteryTicketText(nacionalText)
    expect(parsedNac.organization).toBe('onlae')
    expect(parsedNac.game).toBe('nacional')
    expect(parsedNac.cost).toBe(3.00)

    const accentedNacionalText = 'LOTERÍA NACIONAL SORTEO SÁBADO 21/11/2026 DÉCIMO 04215 FRACCIÓN 3 SERIE 2 PRECIO 6,00€'
    const parsedAccentedNac = parseLotteryTicketText(accentedNacionalText)
    expect(parsedAccentedNac.organization).toBe('onlae')
    expect(parsedAccentedNac.game).toBe('nacional')
    expect(parsedAccentedNac.cost).toBe(6.00)
    expect(parsedAccentedNac.numbers).toBe('04215 Frac. 3 Serie 2')
  })

  it('detects all remaining ONLAE, ONCE, and Otros games plus 2-digit year dates', () => {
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
    }

    const shortYear = parseLotteryTicketText('LA PRIMITIVA 5/3/26')
    expect(shortYear.drawDate).toBe('2026-03-05')
    expect(shortYear.cost).toBe(1.00)
    expect(shortYear.betsCount).toBe(1)

    const fallback = parseLotteryTicketText('TEXTO SIN PALABRAS CLAVE')
    expect(fallback.game).toBe('bonoloto')
    expect(fallback.drawDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})
