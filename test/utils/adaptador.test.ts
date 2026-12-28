import { describe, expect, it } from 'vitest'
import type { LotteryTicket } from '~/stores/lottery'
import type { Sorteo } from '~/types/sorteo'
import {
  adaptTicketsToCheckable,
  adaptTicketToCheckable,
  getPrizeClaimInfo,
  mapTicketStatusToVerificationState,
  mapVerificationStateToTicketStatus,
  normalizeCheckableGame,
  normalizeDrawDate,
  parseTicketNumbers
} from '~/utils/comprobacion/adaptador'
import { comprobarBoleto } from '~/utils/comprobacion/comprobar'

const makeTicket = (overrides: Partial<LotteryTicket> = {}): LotteryTicket => ({
  id: 'ticket-1',
  title: 'Primitiva Sabado',
  organization: 'onlae',
  game: 'primitiva',
  gameName: 'La Primitiva',
  date: '2026-10-10',
  drawDate: '2026-10-10',
  numbers: '03 07 15 42 43 49 (R: 9)',
  betsCount: 1,
  cost: 1,
  status: 'pending',
  prize: 0,
  createdAt: '2026-10-10T10:00:00.000Z',
  updatedAt: '2026-10-10T10:00:00.000Z',
  ...overrides
})

describe('normalizeCheckableGame', () => {
  it('normalizes supported SELAE games regardless of accents or casing', () => {
    expect(normalizeCheckableGame('primitiva')).toBe('primitiva')
    expect(normalizeCheckableGame('other', 'La Primitiva')).toBe('primitiva')
    expect(normalizeCheckableGame('bonoloto')).toBe('bonoloto')
    expect(normalizeCheckableGame('BonoLoto')).toBe('bonoloto')
    expect(normalizeCheckableGame('euromillones')).toBe('euromillones')
    expect(normalizeCheckableGame('custom', 'EuroMillónes')).toBe('euromillones')
    expect(normalizeCheckableGame('nacional')).toBe('nacional')
    expect(normalizeCheckableGame('custom', 'Lotería Nacional')).toBe('nacional')
    expect(normalizeCheckableGame('custom', 'Lot. Nacional')).toBe('nacional')
    expect(normalizeCheckableGame('navidad_nino', 'Navidad / El Niño')).toBe('nacional')
    expect(normalizeCheckableGame('custom', 'Lotería de Navidad')).toBe('nacional')
    expect(normalizeCheckableGame('custom', 'Sorteo del Niño')).toBe('nacional')
  })

  it('ignores unsupported games cleanly by returning null', () => {
    expect(normalizeCheckableGame('gordo_primitiva', 'El Gordo de la Primitiva')).toBeNull()
    expect(normalizeCheckableGame('internacional', 'Loterías Internacionales')).toBeNull()
    expect(normalizeCheckableGame('cuponazo', 'Cuponazo')).toBeNull()
    expect(normalizeCheckableGame('custom', 'Extra de Navidad ONCE')).toBeNull()
    expect(normalizeCheckableGame('custom', 'Cupón de Navidad')).toBeNull()
    expect(normalizeCheckableGame('custom', 'Rifa de Navidad')).toBeNull()
    expect(normalizeCheckableGame('quiniela')).toBeNull()
    expect(normalizeCheckableGame('rifas')).toBeNull()
    expect(normalizeCheckableGame('')).toBeNull()
  })
})

describe('normalizeDrawDate', () => {
  it('extracts YYYY-MM-DD from drawDate or falls back to registration date', () => {
    expect(normalizeDrawDate('2026-10-10T21:30:00Z', '2026-10-08')).toBe('2026-10-10')
    expect(normalizeDrawDate(undefined, '2026-10-08')).toBe('2026-10-08')
    expect(normalizeDrawDate('', '')).toBe('')
    expect(normalizeDrawDate('not-a-date')).toBe('')
  })
})

describe('parseTicketNumbers', () => {
  it('parses single and multiple Primitiva/Bonoloto bets with reintegro and ignores Joker', () => {
    const parsed = parseTicketNumbers(
      '03 07 15 42 43 49\n01 02 04 05 06 08 (R: 7), Joker: 1234567',
      'primitiva'
    )

    expect(parsed.refund).toBe(7)
    expect(parsed.bets).toEqual([
      { numeros: [3, 7, 15, 42, 43, 49] },
      { numeros: [1, 2, 4, 5, 6, 8] }
    ])
  })

  it('parses semicolon-separated bets and Reintegro= notation', () => {
    const parsed = parseTicketNumbers('4 15 23 38 42 49; 1 10 20 30 40 48 Reintegro: 5', 'bonoloto')

    expect(parsed.refund).toBe(5)
    expect(parsed.bets).toHaveLength(2)
    expect(parsed.bets[1]!.numeros).toEqual([1, 10, 20, 30, 40, 48])
  })

  it('parses Euromillones main numbers and stars and strips El Millón codes', () => {
    const parsed = parseTicketNumbers(
      '05 29 33 45 47 + 05 08 (El Millón: ZBC12345)\n01 12 24 36 50 estrellas: 02 11',
      'euromillones'
    )

    expect(parsed.refund).toBeUndefined()
    expect(parsed.bets).toEqual([
      { numeros: [5, 29, 33, 45, 47], estrellas: [5, 8] },
      { numeros: [1, 12, 24, 36, 50], estrellas: [2, 11] }
    ])
  })

  it('parses Lotería Nacional numbers preserving leading zeros, dots, fraction, series and multiple lines', () => {
    const parsedSingle = parseTicketNumbers('04.215 Fracción 3 Serie 12', 'nacional')
    expect(parsedSingle.bets).toEqual([
      { numeros: [4215], numeroNacional: '04215', fraccion: 3, serie: 12 }
    ])

    const parsedFourDot = parseTicketNumbers('9.445', 'nacional')
    expect(parsedFourDot.bets).toEqual([
      { numeros: [9445], numeroNacional: '09445' }
    ])

    const parsedSpaced = parseTicketNumbers('1 1 0 7 6', 'nacional')
    expect(parsedSpaced.bets).toEqual([
      { numeros: [11076], numeroNacional: '11076' }
    ])

    const parsedReversed = parseTicketNumbers('54201 Serie: 2 Frac. 7; 123', 'nacional')
    expect(parsedReversed.bets).toEqual([
      { numeros: [54201], numeroNacional: '54201', fraccion: 7, serie: 2 },
      { numeros: [123], numeroNacional: '123' }
    ])
  })

  it('returns empty bets for missing or blank strings', () => {
    expect(parseTicketNumbers('', 'primitiva')).toEqual({ bets: [] })
    expect(parseTicketNumbers('   ', 'euromillones')).toEqual({ bets: [] })
    expect(parseTicketNumbers(undefined, 'bonoloto')).toEqual({ bets: [] })
  })
})

describe('status mapping and ticket adaptation', () => {
  it('maps LotteryStatus <-> EstadoComprobacion bidirectionally', () => {
    expect(mapTicketStatusToVerificationState('pending')).toBe('pendiente')
    expect(mapTicketStatusToVerificationState('won')).toBe('premiado')
    expect(mapTicketStatusToVerificationState('refund')).toBe('reintegro')
    expect(mapTicketStatusToVerificationState('lost')).toBe('no_premiado')

    expect(mapVerificationStateToTicketStatus('pendiente')).toBe('pending')
    expect(mapVerificationStateToTicketStatus('premiado')).toBe('won')
    expect(mapVerificationStateToTicketStatus('reintegro')).toBe('refund')
    expect(mapVerificationStateToTicketStatus('no_premiado')).toBe('lost')
    expect(mapVerificationStateToTicketStatus('revisar')).toBe('pending')
  })

  it('marks unverified, OCR-extracted and legacy tickets as verificado=false', () => {
    const legacy = adaptTicketToCheckable(makeTicket())
    expect(legacy?.verificado).toBe(false)

    const ocrTicket = adaptTicketToCheckable(
      makeTicket({ ocrExtracted: true, verified: false })
    )
    expect(ocrTicket?.verificado).toBe(false)

    const confirmed = adaptTicketToCheckable(
      makeTicket({ ocrExtracted: true, verified: true })
    )
    expect(confirmed?.verificado).toBe(true)
  })

  it('filters unsupported games when adapting batches without breaking supported tickets', () => {
    const adapted = adaptTicketsToCheckable([
      makeTicket({ id: 't-prim', game: 'primitiva' }),
      makeTicket({ id: 't-once', game: 'cuponazo', gameName: 'Cuponazo' }),
      makeTicket({
        id: 't-nac',
        game: 'nacional',
        gameName: 'Lotería Nacional',
        numbers: '04215 Fracción 3 Serie 12',
        betsCount: 2,
        cost: 12
      }),
      makeTicket({ id: 't-euro', game: 'euromillones', gameName: 'Euromillones', numbers: '5 29 33 45 47 + 5 8' })
    ])

    expect(adapted.map(item => item.id)).toEqual(['t-prim', 't-nac', 't-euro'])
    expect(adapted[1]!.costeUnitario).toBe(6)
    expect(adapted[1]!.apuestas[0]).toEqual({
      numeros: [4215],
      numeroNacional: '04215',
      fraccion: 3,
      serie: 12,
      decimos: 2
    })
    expect(adapted[2]!.apuestas[0]).toEqual({ numeros: [5, 29, 33, 45, 47], estrellas: [5, 8] })
  })
})

describe('getPrizeClaimInfo', () => {
  it('computes 3-month deadline, expiringSoon and expired states for uncollected prizes', () => {
    const winning = makeTicket({
      status: 'won',
      prize: 120,
      drawDate: '2026-07-07'
    })

    // fechaLimiteCobroAprox('primitiva', '2026-07-07') -> '2026-10-08'
    const normal = getPrizeClaimInfo(winning, '2026-08-01')
    expect(normal).toEqual({
      deadlineDate: '2026-10-08',
      daysRemaining: 68,
      isExpiringSoon: false,
      isExpired: false,
      isCollected: false
    })

    const expiring = getPrizeClaimInfo(winning, '2026-09-28')
    expect(expiring?.isExpiringSoon).toBe(true)
    expect(expiring?.isExpired).toBe(false)
    expect(expiring?.daysRemaining).toBe(10)

    const expired = getPrizeClaimInfo(winning, '2026-10-12')
    expect(expired?.isExpiringSoon).toBe(false)
    expect(expired?.isExpired).toBe(true)
    expect(expired?.daysRemaining).toBe(-4)
  })

  it('suppresses expiring/expired warnings once the prize is marked collected', () => {
    const collected = makeTicket({
      status: 'refund',
      prize: 1,
      drawDate: '2026-07-07',
      collected: true,
      collectedAt: '2026-07-10T12:00:00.000Z'
    })

    const info = getPrizeClaimInfo(collected, '2026-10-20')
    expect(info?.isCollected).toBe(true)
    expect(info?.isExpiringSoon).toBe(false)
    expect(info?.isExpired).toBe(false)
  })

  it('computes claim deadline for Lotería Nacional and returns null for pending, lost, or unsupported tickets', () => {
    const nacInfo = getPrizeClaimInfo(
      makeTicket({ status: 'won', game: 'nacional', gameName: 'Lotería Nacional', drawDate: '2026-07-07' }),
      '2026-10-01'
    )
    expect(nacInfo?.deadlineDate).toBe('2026-10-08')
    expect(nacInfo?.isExpiringSoon).toBe(true)

    expect(getPrizeClaimInfo(makeTicket({ status: 'pending' }), '2026-10-10')).toBeNull()
    expect(getPrizeClaimInfo(makeTicket({ status: 'lost' }), '2026-10-10')).toBeNull()
    expect(getPrizeClaimInfo(makeTicket({ status: 'won', game: 'cuponazo', gameName: 'Cuponazo' }), '2026-10-10')).toBeNull()
  })

  it('expands multi-date tickets into per-draw checkables and computes claim deadline from the LAST draw date', () => {
    const multiTicket = makeTicket({
      id: 't-multi-1',
      game: 'euromillones',
      gameName: 'Euromillones',
      drawDate: '2026-12-29',
      drawDates: ['2026-12-29', '2027-01-01'],
      numbers: '08 19 24 33 46 + 02 08',
      drawResults: {
        '2026-12-29': { status: 'won', prize: 15, checkedAt: '2026-12-30T10:00:00.000Z' }
      },
      verified: true
    })

    const expanded = adaptTicketsToCheckable([multiTicket])
    expect(expanded).toHaveLength(2)
    expect(expanded[0]?.id).toBe('t-multi-1::2026-12-29')
    expect(expanded[0]?.ticketId).toBe('t-multi-1')
    expect(expanded[0]?.estadoActual).toBe('premiado')
    expect(expanded[1]?.id).toBe('t-multi-1::2027-01-01')
    expect(expanded[1]?.ticketId).toBe('t-multi-1')
    expect(expanded[1]?.estadoActual).toBe('pendiente')

    const finalizedWin = { ...multiTicket, status: 'won' as const, prize: 15 }
    const claim = getPrizeClaimInfo(finalizedWin, '2027-02-01')
    // 3 months from day after LAST draw (2027-01-01 -> 2027-01-02 + 3m = 2027-04-02)
    expect(claim?.deadlineDate).toBe('2027-04-02')
  })
})

describe('SELAE rules verification assumptions (documented without altering core engine)', () => {
  /**
   * SELAE official rules (Normas de La Primitiva, loteriasyapuestas.es):
   * A bet matching 6 numbers + reintegro ("Especial") receives BOTH the
   * 1st category prize AND the Especial category prize (1_500_000 in this fixture).
   *
   * The frozen core engine (`comprobar.ts`) currently awards only `'especial'`
   * plus the 1 EUR ticket-level reintegro (1_000_001). This test documents the
   * observed behavior so it can be tracked without modifying `comprobar.ts`.
   */
  it('documents current Primitiva 6+reintegro engine behavior vs SELAE Especial+1a rule', () => {
    const sorteo: Sorteo = {
      id: 'primitiva:2026-10-10',
      juego: 'primitiva',
      fecha: '2026-10-10',
      numeros: [3, 7, 15, 42, 43, 49],
      complementario: 44,
      reintegro: 9,
      premios: [
        { categoria: 'especial', importe: 1_000_000 },
        { categoria: '1', importe: 500_000 }
      ],
      origen: 'manual',
      actualizadoEn: '2026-10-11T00:00:00.000Z'
    }

    const adapted = adaptTicketToCheckable(
      makeTicket({
        numbers: '03 07 15 42 43 49 (R: 9)',
        verified: true
      })
    )
    expect(adapted).not.toBeNull()

    const result = comprobarBoleto(adapted!, sorteo)
    expect(result.apuestas[0]!.categoria).toBe('especial')
    // Current unmodified comprobar.ts adds especial (1_000_000) + reintegro (1) = 1_000_001
    // instead of SELAE's accumulated especial + 1a category (1_500_000).
    expect(result.premioTotal).toBe(1_000_001)
  })
})
