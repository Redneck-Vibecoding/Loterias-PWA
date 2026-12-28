import type { LotteryTicket } from '../../stores/lottery'
import type {
  Apuesta,
  BoletoComprobable,
  EstadoComprobacion,
  JuegoComprobable
} from '../../types/sorteo'
import type { LotteryStatus } from '../lotteryGames'
import { getTicketDrawDates, getTicketLastDrawDate } from '../ticketDates'
import { fechaLimiteCobroAprox } from './lote'
import { esJuegoComprobable } from './reglas'

export interface ParsedNumbersResult {
  bets: Apuesta[]
  refund?: number
}

export interface PrizeClaimInfo {
  deadlineDate: string
  daysRemaining: number
  isExpiringSoon: boolean
  isExpired: boolean
  isCollected: boolean
}

const EXPIRING_SOON_DAYS = 15

const stripAccents = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/**
 * Normalizes a ticket's game identifier or display name into one of the
 * supported SELAE checkable games ('primitiva' | 'bonoloto' | 'euromillones' | 'nacional').
 * Unsupported games return null so they are safely ignored.
 */
export function normalizeCheckableGame(game: string, gameName?: string): JuegoComprobable | null {
  const candidates = [game, gameName].filter((v): v is string => Boolean(v && v.trim()))

  for (const raw of candidates) {
    const normalized = stripAccents(raw).toLowerCase().trim()
    if (!normalized) continue

    if (esJuegoComprobable(normalized)) {
      return normalized
    }

    if (
      normalized.includes('gordo')
      || normalized.includes('internacional')
      || normalized.includes('once')
      || normalized.includes('cupon')
      || normalized.includes('rifa')
    ) {
      return null
    }
    if (normalized === 'la primitiva' || normalized.includes('primitiva')) {
      return 'primitiva'
    }
    if (normalized.includes('bonoloto')) {
      return 'bonoloto'
    }
    if (normalized.includes('euromillon')) {
      return 'euromillones'
    }
    if (
      normalized === 'nacional'
      || normalized === 'navidad_nino'
      || normalized.includes('loteria nacional')
      || normalized.includes('lot. nacional')
      || normalized.includes('navidad')
      || normalized.includes('el nino')
      || normalized.includes('del nino')
      || /(?:^|[\s/])nino\b/.test(normalized)
    ) {
      return 'nacional'
    }
  }

  return null
}

/**
 * Extracts YYYY-MM-DD from drawDate or fallbackDate.
 */
export function normalizeDrawDate(drawDate?: string, fallbackDate?: string): string {
  const raw = (drawDate || fallbackDate || '').trim()
  if (!raw) return ''

  const isoMatch = raw.match(/^(\d{4}-\d{2}-\d{2})/)
  if (isoMatch?.[1]) return isoMatch[1]

  const parsed = new Date(raw)
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10)
  }

  return ''
}

const extractIntegers = (segment: string): number[] => {
  const matches = segment.match(/\d+/g)
  if (!matches) return []
  return matches.map(token => Number.parseInt(token, 10))
}

/**
 * Parses free-form or OCR-extracted ticket numbers into structured bets and an
 * optional ticket-level reintegro (for Primitiva and Bonoloto).
 */
export function parseTicketNumbers(
  rawNumbers: string | undefined,
  game: JuegoComprobable
): ParsedNumbersResult {
  if (!rawNumbers || !rawNumbers.trim()) {
    return { bets: [] }
  }

  let working = rawNumbers.trim()
  let refund: number | undefined

  // Strip non-bet auxiliary codes (El Millón, Joker) so their digits are not
  // misinterpreted as main bet numbers.
  working = working
    .replace(/\(?\s*el\s+mill[oó]n\s*[:=]?\s*[a-z0-9-]+\s*\)?/gi, ' ')
    .replace(/,?\s*joker\s*[:=]?\s*\d+\s*/gi, ' ')

  // Extract ticket-level reintegro when applicable (e.g. "(R: 7)", "Reintegro: 5", "R=3").
  if (game === 'primitiva' || game === 'bonoloto') {
    const refundRegex = /\(?\s*(?:reintegro|reint\.?|r)\s*[:=]?\s*(\d)\s*\)?/i
    const refundMatch = working.match(refundRegex)
    if (refundMatch?.[1]) {
      const parsedRefund = Number.parseInt(refundMatch[1], 10)
      if (parsedRefund >= 0 && parsedRefund <= 9) {
        refund = parsedRefund
      }
      working = working.replace(refundRegex, ' ')
    }
  }

  const lines = working
    .split(/[\r\n;|]+/)
    .map(line => line.trim())
    .filter(Boolean)

  const bets: Apuesta[] = []

  for (const line of lines) {
    if (game === 'nacional') {
      let cleaned = line
      let fraccion: number | undefined
      let serie: number | undefined

      const fracRegex = /(?:fracc?i[oó]n|frac\.?)\s*[:=]?\s*(\d+)/i
      const fracMatch = cleaned.match(fracRegex)
      if (fracMatch?.[1]) {
        fraccion = Number.parseInt(fracMatch[1], 10)
        cleaned = cleaned.replace(fracRegex, ' ')
      }

      const serieRegex = /serie\s*[:=]?\s*(\d+)/i
      const serieMatch = cleaned.match(serieRegex)
      if (serieMatch?.[1]) {
        serie = Number.parseInt(serieMatch[1], 10)
        cleaned = cleaned.replace(serieRegex, ' ')
      }

      cleaned = cleaned
        .replace(/\b(\d{1,2})\.(\d{3})\b/g, (_, left: string, right: string) => `${left.padStart(2, '0')}${right}`)
        .replace(/\b(\d)\s+(\d)\s+(\d)\s+(\d)\s+(\d)\b/g, '$1$2$3$4$5')
        .replace(/\b(\d{2})\s+(\d{3})\b/g, '$1$2')
      const numMatch = cleaned.match(/\d+/)
      if (numMatch?.[0]) {
        const token = numMatch[0]
        const bet: Apuesta = {
          numeros: [Number.parseInt(token, 10)],
          numeroNacional: token
        }
        if (fraccion !== undefined) bet.fraccion = fraccion
        if (serie !== undefined) bet.serie = serie
        bets.push(bet)
      }
    } else if (game === 'euromillones') {
      const starSplit = line.split(/\+|estrellas?\s*[:=]?|\be\s*[:=]|\*/i)
      const mainNums = extractIntegers(starSplit[0] ?? '')
      const starNums = starSplit.length > 1 ? extractIntegers(starSplit.slice(1).join(' ')) : []
      if (mainNums.length > 0 || starNums.length > 0) {
        bets.push({
          numeros: mainNums,
          estrellas: starNums
        })
      }
    } else {
      const mainNums = extractIntegers(line)
      if (mainNums.length > 0) {
        bets.push({ numeros: mainNums })
      }
    }
  }

  return refund !== undefined ? { bets, refund } : { bets }
}

export function mapTicketStatusToVerificationState(status: LotteryStatus): EstadoComprobacion {
  switch (status) {
    case 'won':
      return 'premiado'
    case 'refund':
      return 'reintegro'
    case 'lost':
      return 'no_premiado'
    case 'pending':
    default:
      return 'pendiente'
  }
}

export function mapVerificationStateToTicketStatus(state: EstadoComprobacion): LotteryStatus {
  switch (state) {
    case 'premiado':
      return 'won'
    case 'reintegro':
      return 'refund'
    case 'no_premiado':
      return 'lost'
    case 'pendiente':
    case 'revisar':
    default:
      return 'pending'
  }
}

/**
 * Adapts a stored LotteryTicket into a BoletoComprobable for the pure checker.
 * Returns null for unsupported games (e.g., ONCE, Rifas).
 */
export function adaptTicketToCheckable(ticket: LotteryTicket): BoletoComprobable | null {
  const normalizedGame = normalizeCheckableGame(ticket.game, ticket.gameName)
  if (!normalizedGame) return null

  const fechaSorteo = normalizeDrawDate(ticket.drawDate, ticket.date)
  if (!fechaSorteo) return null

  const parsed = parseTicketNumbers(ticket.numbers, normalizedGame)
  const isVerified = ticket.verified === true && !ticket.ocrExtracted ? true : ticket.verified === true

  let costeUnitario: number | undefined
  if (normalizedGame === 'nacional') {
    if (parsed.bets.length === 1 && ticket.betsCount && ticket.betsCount > 1) {
      parsed.bets[0]!.decimos = ticket.betsCount
    }
    if (ticket.cost > 0) {
      const units = Math.max(1, ticket.betsCount || parsed.bets.length || 1)
      costeUnitario = Math.round((ticket.cost / units) * 100) / 100
    }
  }

  return {
    id: ticket.id,
    juego: normalizedGame,
    fechaSorteo,
    apuestas: parsed.bets,
    reintegro: parsed.refund,
    costeUnitario,
    verificado: isVerified,
    estadoActual: mapTicketStatusToVerificationState(ticket.status)
  }
}

export function buildMultiDrawCheckableId(ticketId: string, drawDate: string): string {
  return `${ticketId}::${drawDate}`
}

/**
 * Expands a LotteryTicket into one BoletoComprobable per scheduled draw date.
 * Single-date tickets keep `id: ticket.id` for full backward compatibility.
 */
export function adaptTicketToCheckables(ticket: LotteryTicket): BoletoComprobable[] {
  const normalizedGame = normalizeCheckableGame(ticket.game, ticket.gameName)
  if (!normalizedGame) return []

  const drawDates = getTicketDrawDates(ticket)
  if (drawDates.length === 0) return []

  if (drawDates.length === 1) {
    const single = adaptTicketToCheckable({ ...ticket, drawDate: drawDates[0] })
    return single ? [single] : []
  }

  const parsed = parseTicketNumbers(ticket.numbers, normalizedGame)
  const isVerified = ticket.verified === true && !ticket.ocrExtracted ? true : ticket.verified === true

  let costeUnitario: number | undefined
  if (normalizedGame === 'nacional') {
    if (parsed.bets.length === 1 && ticket.betsCount && ticket.betsCount > 1) {
      parsed.bets[0]!.decimos = ticket.betsCount
    }
    if (ticket.cost > 0) {
      const units = Math.max(1, ticket.betsCount || parsed.bets.length || 1)
      costeUnitario = Math.round((ticket.cost / units) * 100) / 100
    }
  }

  const hasPerDrawResults = Boolean(ticket.drawResults && Object.keys(ticket.drawResults).length > 0)

  return drawDates.map((fechaSorteo) => {
    const perDraw = ticket.drawResults?.[fechaSorteo]
    const estadoActual = perDraw
      ? mapTicketStatusToVerificationState(perDraw.status)
      : (!hasPerDrawResults && ticket.status !== 'pending'
          ? mapTicketStatusToVerificationState(ticket.status)
          : 'pendiente')

    return {
      id: buildMultiDrawCheckableId(ticket.id, fechaSorteo),
      ticketId: ticket.id,
      juego: normalizedGame,
      fechaSorteo,
      apuestas: parsed.bets,
      reintegro: parsed.refund,
      costeUnitario,
      verificado: isVerified,
      estadoActual
    }
  })
}

export function adaptTicketsToCheckable(tickets: LotteryTicket[]): BoletoComprobable[] {
  const result: BoletoComprobable[] = []
  for (const ticket of tickets) {
    result.push(...adaptTicketToCheckables(ticket))
  }
  return result
}

const diffCalendarDays = (fromIsoDate: string, toIsoDate: string): number => {
  const [fy, fm, fd] = fromIsoDate.split('-').map(Number)
  const [ty, tm, td] = toIsoDate.split('-').map(Number)
  const fromUtc = Date.UTC(fy!, fm! - 1, fd!)
  const toUtc = Date.UTC(ty!, tm! - 1, td!)
  return Math.round((toUtc - fromUtc) / 86400000)
}

/**
 * Computes approximate prize claim deadline info for winning/refund tickets.
 * Official SELAE rules (loteriasyapuestas.es): prizes expire 3 calendar months
 * counting from the day following the draw (or the last draw for multi-draw
 * tickets; extended to the next business day when falling on a holiday/weekend).
 */
export function getPrizeClaimInfo(
  ticket: LotteryTicket,
  today: string = new Date().toISOString().slice(0, 10)
): PrizeClaimInfo | null {
  if (ticket.status !== 'won' && ticket.status !== 'refund') return null

  const normalizedGame = normalizeCheckableGame(ticket.game, ticket.gameName)
  if (!normalizedGame) return null

  const drawDate = getTicketLastDrawDate(ticket) || normalizeDrawDate(ticket.drawDate, ticket.date)
  if (!drawDate) return null

  const deadlineDate = fechaLimiteCobroAprox(normalizedGame, drawDate)
  if (!deadlineDate) return null

  const daysRemaining = diffCalendarDays(today, deadlineDate)
  const isCollected = Boolean(ticket.collected)

  return {
    deadlineDate,
    daysRemaining,
    isExpiringSoon: !isCollected && daysRemaining >= 0 && daysRemaining <= EXPIRING_SOON_DAYS,
    isExpired: !isCollected && daysRemaining < 0,
    isCollected
  }
}
