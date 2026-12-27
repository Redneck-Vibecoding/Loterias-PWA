import { getGameById } from '~/utils/lotteryGames'

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const ISO_DATE_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].+)?$/
const WEEKDAY_SHORT_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const

const parseIsoParts = (isoDate: string): { year: number, month: number, day: number } | null => {
  const match = ISO_DATE_PREFIX_RE.exec(isoDate.trim())
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null

  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year
    || check.getUTCMonth() !== month - 1
    || check.getUTCDate() !== day
  ) {
    return null
  }

  return { year, month, day }
}

const formatPartsToIso = (date: Date): string => {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Checks whether a value is a valid calendar date in YYYY-MM-DD format.
 */
export function isValidIsoDate(value: string): boolean {
  const trimmed = value.trim()
  if (!ISO_DATE_RE.test(trimmed)) return false
  return parseIsoParts(trimmed) !== null
}

/**
 * Extracts a valid YYYY-MM-DD calendar date from an ISO date or timestamp string.
 */
export function extractIsoDate(value?: string): string {
  const trimmed = (value ?? '').trim()
  if (!trimmed) return ''

  const parts = parseIsoParts(trimmed)
  if (parts) {
    return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`
  }

  const parsed = new Date(trimmed)
  if (!Number.isNaN(parsed.getTime())) {
    return formatPartsToIso(parsed)
  }

  return ''
}

/**
 * Normalizes one or more draw dates into a sorted, deduplicated YYYY-MM-DD array.
 */
export function normalizeDrawDates(
  drawDates?: readonly string[],
  drawDate?: string,
  fallbackDate?: string
): string[] {
  const unique = new Set<string>()

  if (Array.isArray(drawDates)) {
    for (const candidate of drawDates) {
      const normalized = extractIsoDate(candidate)
      if (normalized) unique.add(normalized)
    }
  }

  const primary = extractIsoDate(drawDate)
  if (primary) unique.add(primary)

  if (unique.size === 0) {
    const fallback = extractIsoDate(fallbackDate)
    if (fallback) unique.add(fallback)
  }

  return Array.from(unique).sort((a, b) => a.localeCompare(b))
}

/**
 * Returns all normalized draw dates for a ticket (sorted ascending).
 */
export function getTicketDrawDates(ticket: {
  drawDates?: string[]
  drawDate?: string
  date?: string
}): string[] {
  return normalizeDrawDates(ticket.drawDates, ticket.drawDate, ticket.date)
}

/**
 * Returns the first (earliest) draw date for a ticket, or empty string if none.
 */
export function getTicketPrimaryDrawDate(ticket: {
  drawDates?: string[]
  drawDate?: string
  date?: string
}): string {
  const dates = getTicketDrawDates(ticket)
  return dates[0] ?? ''
}

/**
 * Returns the last (latest) draw date for a ticket, or empty string if none.
 */
export function getTicketLastDrawDate(ticket: {
  drawDates?: string[]
  drawDate?: string
  date?: string
}): string {
  const dates = getTicketDrawDates(ticket)
  return dates[dates.length - 1] ?? ''
}

/**
 * Adds a signed number of calendar days to an ISO date using UTC arithmetic.
 */
export function addCalendarDays(isoDate: string, days: number): string {
  const parts = parseIsoParts(isoDate)
  if (!parts) return ''
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days))
  return formatPartsToIso(dt)
}

/**
 * Returns the UTC weekday index (0 = Sunday .. 6 = Saturday) for an ISO date.
 */
export function getIsoWeekday(isoDate: string): number | null {
  const parts = parseIsoParts(isoDate)
  if (!parts) return null
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay()
}

/**
 * Formats an ISO date concisely in Spanish with weekday abbreviation (e.g. "Mar 29/12").
 */
export function formatShortDrawDate(isoDate: string, includeYear = false): string {
  const parts = parseIsoParts(isoDate)
  if (!parts) return isoDate
  const weekday = WEEKDAY_SHORT_LABELS[new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay()] ?? ''
  const dd = String(parts.day).padStart(2, '0')
  const mm = String(parts.month).padStart(2, '0')
  return includeYear ? `${weekday} ${dd}/${mm}/${parts.year}` : `${weekday} ${dd}/${mm}`
}

/**
 * Returns the next `count` draw dates on or after `fromIsoDate` for a game.
 */
export function getUpcomingDrawDates(gameId: string, fromIsoDate: string, count: number): string[] {
  const start = extractIsoDate(fromIsoDate)
  if (!start || count <= 0) return []

  const weekdays = getGameById(gameId).drawWeekdays
  const allowedDays = weekdays && weekdays.length > 0 ? new Set(weekdays) : null

  const result: string[] = []
  let current = start
  // Guard against unexpected inputs while still covering several weeks of weekly draws.
  const maxIterations = Math.max(count * 8, 64)
  for (let i = 0; i < maxIterations && result.length < count; i++) {
    const weekday = getIsoWeekday(current)
    if (!allowedDays || (weekday !== null && allowedDays.has(weekday))) {
      result.push(current)
    }
    current = addCalendarDays(current, 1)
    if (!current) break
  }

  return result
}

/**
 * Returns all scheduled draw dates for a game within the ISO week (Mon..Sun)
 * containing `anchorIsoDate`.
 */
export function getWeekDrawDatesForGame(
  gameId: string,
  anchorIsoDate: string,
  options?: { fromAnchorOnly?: boolean }
): string[] {
  const anchor = extractIsoDate(anchorIsoDate)
  if (!anchor) return []

  const weekday = getIsoWeekday(anchor)
  if (weekday === null) return []

  const mondayOffset = (weekday + 6) % 7
  const weekMonday = addCalendarDays(anchor, -mondayOffset)
  if (!weekMonday) return []

  const weekdays = getGameById(gameId).drawWeekdays
  const allowedDays = weekdays && weekdays.length > 0 ? new Set(weekdays) : null

  const result: string[] = []
  for (let offset = 0; offset < 7; offset++) {
    const candidate = addCalendarDays(weekMonday, offset)
    if (!candidate) continue
    if (options?.fromAnchorOnly && candidate < anchor) continue
    const candidateWeekday = getIsoWeekday(candidate)
    if (!allowedDays || (candidateWeekday !== null && allowedDays.has(candidateWeekday))) {
      result.push(candidate)
    }
  }

  return result.length > 0 ? result : [anchor]
}

/**
 * Expands an inclusive date range into draw dates (filtered by game drawWeekdays
 * when available and yielding at least one match), capped at `maxDays`.
 */
export function expandDrawDateRange(
  startIsoDate: string,
  endIsoDate: string,
  gameId?: string,
  maxDays = 31
): string[] {
  const start = extractIsoDate(startIsoDate)
  const end = extractIsoDate(endIsoDate)
  if (!start || !end) return []

  const [from, to] = start <= end ? [start, end] : [end, start]
  const cap = Math.max(1, maxDays)

  const allDates: string[] = []
  let current = from
  for (let i = 0; i < cap && current && current <= to; i++) {
    allDates.push(current)
    current = addCalendarDays(current, 1)
  }

  if (!gameId) return allDates

  const weekdays = getGameById(gameId).drawWeekdays
  if (!weekdays || weekdays.length === 0) return allDates

  const allowedDays = new Set(weekdays)
  const filtered = allDates.filter((date) => {
    const weekday = getIsoWeekday(date)
    return weekday !== null && allowedDays.has(weekday)
  })

  return filtered.length > 0 ? filtered : allDates
}
