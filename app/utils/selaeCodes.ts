import { getGameById } from '~/utils/lotteryGames'
import {
  addCalendarDays,
  getIsoWeekday,
  getUpcomingDrawDates,
  isValidIsoDate,
  normalizeDrawDates
} from '~/utils/ticketDates'

export interface NacionalDrawLookupEntry {
  fecha: string
  idSorteoSelae?: string
  precioDecimo?: number
}

export interface DecodeSelaeOptions {
  knownNacionalDraws?: readonly NacionalDrawLookupEntry[]
  referenceYear?: number
}

export interface DecodedSelaeTicket {
  source: 'selae_qr' | 'nacional_barcode_20'
  organization: 'onlae'
  game: string
  gameName: string
  title: string
  drawDate?: string
  drawDates?: string[]
  drawCount: number
  sorteoCode?: string
  resolvedYear?: number
  numbers?: string
  betsCount?: number
  cost?: number
  reintegro?: number
  joker?: string
  elMillon?: string[]
  summary: string
}

const SPANISH_MONTH_MAP: Record<string, number> = {
  ENE: 1,
  FEB: 2,
  MAR: 3,
  ABR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AGO: 8,
  SEP: 9,
  SET: 9,
  OCT: 10,
  NOV: 11,
  DIC: 12
}

const SELAE_PRODUCT_MAP: Record<string, string> = {
  1: 'primitiva',
  2: 'bonoloto',
  3: 'quiniela',
  4: 'gordo_primitiva',
  5: 'nacional',
  6: 'quinigol',
  7: 'euromillones',
  8: 'lototurf',
  9: 'lototurf',
  10: 'nacional',
  14: 'eurodreams'
}

const MIN_LOTTERY_YEAR = 2020
const MAX_LOTTERY_YEAR = 2039

const pad2 = (value: number): string => String(value).padStart(2, '0')
const round2 = (value: number): number => Math.round(value * 100) / 100

const stripLeadingControlAndAimPrefix = (raw: string): string => {
  let index = 0
  while (index < raw.length) {
    const code = raw.charCodeAt(index)
    if (code <= 0x1F || (code >= 0x7F && code <= 0x9F)) {
      index += 1
      continue
    }
    break
  }

  let cleaned = raw.slice(index).trim()
  // Strip optional AIM symbology identifier (e.g. "]C1", "]d2", "]Q3") emitted by some scanners.
  if (cleaned.startsWith(']') && cleaned.length >= 3 && /^[A-Za-z0-9]{2}/.test(cleaned.slice(1, 3))) {
    cleaned = cleaned.slice(3).trim()
  } else if (cleaned.startsWith(']') && cleaned.length >= 2 && /^[A-Za-z0-9]/.test(cleaned.slice(1, 2))) {
    cleaned = cleaned.slice(2).trim()
  }
  return cleaned
}

const toFourDigitYear = (rawYear: string): number | null => {
  const num = Number.parseInt(rawYear, 10)
  if (!Number.isFinite(num)) return null
  const year = rawYear.length === 2 ? 2000 + num : num
  if (year < MIN_LOTTERY_YEAR || year > MAX_LOTTERY_YEAR) return null
  return year
}

const buildIsoDate = (day: number, month: number, year: number): string | null => {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const iso = `${year}-${pad2(month)}-${pad2(day)}`
  return isValidIsoDate(iso) ? iso : null
}

const chunkTwoDigits = (segment: string): number[] | null => {
  const trimmed = segment.trim()
  if (!trimmed || trimmed.length < 2 || trimmed.length % 2 !== 0 || !/^\d+$/.test(trimmed)) {
    return null
  }
  const result: number[] = []
  for (let i = 0; i < trimmed.length; i += 2) {
    result.push(Number.parseInt(trimmed.slice(i, i + 2), 10))
  }
  return result
}

const isUniqueInRange = (nums: readonly number[], min: number, max: number): boolean => {
  const seen = new Set<number>()
  for (const n of nums) {
    if (!Number.isInteger(n) || n < min || n > max || seen.has(n)) {
      return false
    }
    seen.add(n)
  }
  return seen.size === nums.length
}

const combinationsCount = (n: number, k: number): number => {
  if (k < 0 || k > n) return 0
  if (k === 0 || k === n) return 1
  const r = Math.min(k, n - k)
  let result = 1
  for (let i = 1; i <= r; i++) {
    result = (result * (n - r + i)) / i
  }
  return Math.round(result)
}

const resolveGameFromQr = (upper: string): string | null => {
  const productMatch = upper.match(/(?:^|;)P=(\d{1,2})(?:;|$)/)
  if (productMatch?.[1]) {
    const mapped = SELAE_PRODUCT_MAP[String(Number.parseInt(productMatch[1], 10))]
    return mapped ?? null
  }

  // Fallback heuristics only when P= is omitted.
  if (/(?:^|;)N=\d{5}(?:;|$)/.test(upper) && /(?:^|;)(?:SE|DF|F|S)=/.test(upper)) {
    return 'nacional'
  }
  if (/(?:^|;)RI=/.test(upper)) {
    return 'euromillones'
  }
  if (/(?:^|;)J=(?:\d{7}|NO)(?:;|$)/.test(upper)) {
    return 'primitiva'
  }

  return null
}

interface ParsedScheduleToken {
  isoDate: string
  sorteoCode: string
  year: number
  count: number
}

const parseScheduleTokens = (upper: string): ParsedScheduleToken[] => {
  const tokens: ParsedScheduleToken[] = []
  const scheduleRe = /(?:^|;)S=(\d{1,4})(\d{2})([A-Z]{3})(\d{2,4})(?::(\d{1,2}))?/g
  let match: RegExpExecArray | null

  while ((match = scheduleRe.exec(upper)) !== null) {
    const rawSorteo = match[1] ?? ''
    const day = Number.parseInt(match[2] ?? '', 10)
    const monthAbbr = match[3] ?? ''
    const rawYear = match[4] ?? ''
    const rawCount = match[5]

    const month = SPANISH_MONTH_MAP[monthAbbr]
    const year = toFourDigitYear(rawYear)
    if (!month || year === null) continue

    const isoDate = buildIsoDate(day, month, year)
    if (!isoDate) continue

    const parsedCount = rawCount ? Number.parseInt(rawCount, 10) : 1
    const count = Number.isFinite(parsedCount) ? Math.min(14, Math.max(1, parsedCount)) : 1
    const sorteoCode = rawSorteo.padStart(3, '0').slice(-3)

    tokens.push({ isoDate, sorteoCode, year, count })
  }

  return tokens
}

const expandSelaeDrawDates = (
  game: string,
  tokens: readonly ParsedScheduleToken[]
): { drawDates: string[], drawCount: number } => {
  if (tokens.length === 0) return { drawDates: [], drawCount: 1 }

  const first = tokens[0]!
  const gameDef = getGameById(game)
  const drawCount = first.count

  // Preserve the exact draw date for single-draw tickets and non-multi-draw games
  // (e.g. Navidad Dec 22, 2026 is Tuesday while nacional.drawWeekdays is [4, 6]).
  if (drawCount <= 1 || !gameDef.supportsMultiDraw) {
    if (tokens.length > 1) {
      const merged = normalizeDrawDates(tokens.map(t => t.isoDate))
      return { drawDates: merged, drawCount: merged.length }
    }
    return { drawDates: [first.isoDate], drawCount: 1 }
  }

  const upcoming = getUpcomingDrawDates(game, first.isoDate, drawCount)
  if (upcoming.length === drawCount && upcoming[0] === first.isoDate) {
    return { drawDates: upcoming, drawCount }
  }

  const nextDay = addCalendarDays(first.isoDate, 1)
  const remaining = nextDay ? getUpcomingDrawDates(game, nextDay, drawCount - 1) : []
  const merged = normalizeDrawDates([first.isoDate, ...remaining])
  return { drawDates: merged, drawCount: merged.length }
}

const extractElMillonCodes = (upper: string): string[] => {
  const codes = new Set<string>()

  const riRe = /RI=\d+\[[^,\]]*,([A-Z]{3}\d{5})(?:-([A-Z]{3})?(\d{5}))?\]/g
  let match: RegExpExecArray | null
  while ((match = riRe.exec(upper)) !== null) {
    const startCode = match[1]
    if (!startCode) continue
    codes.add(startCode)
    const endDigits = match[3]
    if (endDigits) {
      const endPrefix = match[2] || startCode.slice(0, 3)
      codes.add(`${endPrefix}${endDigits}`)
    }
  }

  const scheduleMillonRe = /S=[^;]*?,([A-Z]{3}\d{5})/g
  while ((match = scheduleMillonRe.exec(upper)) !== null) {
    if (match[1]) codes.add(match[1])
  }

  return Array.from(codes)
}

const resolveNacionalDrawEntry = (
  knownDraws: readonly NacionalDrawLookupEntry[] | undefined,
  options: { drawDate?: string, year?: number, sorteoCode?: string }
): NacionalDrawLookupEntry | undefined => {
  if (!knownDraws || knownDraws.length === 0) return undefined

  if (options.drawDate) {
    const byDate = knownDraws.find(entry => entry.fecha === options.drawDate)
    if (byDate) return byDate
  }

  if (options.year !== undefined && options.sorteoCode) {
    const yearPrefix = `${options.year}-`
    return knownDraws.find(
      entry => entry.fecha.startsWith(yearPrefix)
        && Boolean(entry.idSorteoSelae && entry.idSorteoSelae.slice(-3) === options.sorteoCode)
    )
  }

  return undefined
}

const computeDeterministicCost = (params: {
  game: string
  betsCount?: number
  effectiveDraws: number
  joker?: string
  hasElige8: boolean
  drawDate?: string
  sorteoCode?: string
  resolvedYear?: number
  knownNacionalDraws?: readonly NacionalDrawLookupEntry[]
}): number | undefined => {
  const {
    game,
    betsCount,
    effectiveDraws,
    joker,
    hasElige8,
    drawDate,
    sorteoCode,
    resolvedYear,
    knownNacionalDraws
  } = params

  if (game === 'nacional') {
    const unitCount = Math.max(1, betsCount || 1)
    const matched = resolveNacionalDrawEntry(knownNacionalDraws, {
      drawDate,
      year: resolvedYear,
      sorteoCode
    })
    if (matched?.precioDecimo && matched.precioDecimo > 0) {
      return round2(matched.precioDecimo * unitCount)
    }
    if (drawDate?.endsWith('-12-22') || drawDate?.endsWith('-01-06') || sorteoCode === '102') {
      return round2(20 * unitCount)
    }
    if (drawDate && getIsoWeekday(drawDate) === 4) {
      return round2(3 * unitCount)
    }
    return undefined
  }

  if (!betsCount || betsCount <= 0) return undefined

  switch (game) {
    case 'primitiva':
      return round2(betsCount * effectiveDraws * 1.0 + (joker ? 1.0 * effectiveDraws : 0))
    case 'bonoloto':
      return round2(betsCount * effectiveDraws * 0.5)
    case 'euromillones':
      return round2(betsCount * effectiveDraws * 2.5)
    case 'gordo_primitiva':
      return round2(betsCount * effectiveDraws * 1.5)
    case 'eurodreams':
      return round2(betsCount * effectiveDraws * 2.5)
    case 'quiniela':
      return round2(betsCount * effectiveDraws * 0.75 + (hasElige8 ? 0.5 * effectiveDraws : 0))
    case 'quinigol':
      return round2(betsCount * effectiveDraws * 1.0)
    default:
      return undefined
  }
}

const buildSummary = (params: {
  gameName: string
  game: string
  drawDates: string[]
  betsCount?: number
  joker?: string
  nacionalNumero?: string
  serie?: number
  fraccion?: number
  sorteoCode?: string
  resolvedYear?: number
}): string => {
  const parts: string[] = [params.gameName]

  if (params.game === 'nacional' && params.nacionalNumero) {
    parts.push(`Décimo ${params.nacionalNumero}`)
    if (params.serie !== undefined) parts.push(`Serie ${params.serie}`)
    if (params.fraccion !== undefined) parts.push(`Frac. ${params.fraccion}`)
    if (params.drawDates[0]) {
      parts.push(`Sorteo ${params.drawDates[0]}`)
    } else if (params.sorteoCode && params.resolvedYear !== undefined) {
      parts.push(`Sorteo ${Number.parseInt(params.sorteoCode, 10)}/${params.resolvedYear}`)
    }
    return parts.join(' · ')
  }

  if (params.drawDates.length > 1) {
    parts.push(`${params.drawDates.length} sorteos`)
  } else if (params.drawDates[0]) {
    parts.push(params.drawDates[0])
  }

  if (params.betsCount && params.betsCount > 0) {
    const betLabel = params.betsCount === 1 ? '1 apuesta' : `${params.betsCount} apuestas`
    parts.push(params.joker ? `${betLabel} (+ Joker)` : betLabel)
  }

  return parts.join(' · ')
}

/**
 * Decodes official SELAE QR receipt payloads (semicolon-delimited key=value pairs)
 * locally without external calls or fabricating missing fields.
 */
export function parseSelaeQrPayload(
  rawValue: string,
  options?: DecodeSelaeOptions
): DecodedSelaeTicket | null {
  const trimmed = rawValue.trim()
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return null
  if (!trimmed.includes(';') || !trimmed.includes('=')) return null

  const upper = trimmed.toUpperCase()
  const game = resolveGameFromQr(upper)
  if (!game) return null

  const scheduleTokens = parseScheduleTokens(upper)
  const hasNacionalNumber = /(?:^|;)N=\d{5}(?:;|$)/.test(upper)
  const hasNacionalMeta = /(?:^|;)(?:SE|DF|F)=\d+(?:;|$)/.test(upper)

  if (scheduleTokens.length === 0) {
    if (!(game === 'nacional' && hasNacionalNumber && hasNacionalMeta)) {
      return null
    }
  }

  const { drawDates, drawCount } = expandSelaeDrawDates(game, scheduleTokens)
  const drawDate = drawDates[0]
  const sorteoCode = scheduleTokens[0]?.sorteoCode
  const resolvedYear = scheduleTokens[0]?.year

  const betSegments = Array.from(upper.matchAll(/\.(\d{1,2})=([^.;]+)/g)).map(m => m[2] ?? '')

  let numbers: string | undefined
  let betsCount: number | undefined
  let reintegro: number | undefined
  let joker: string | undefined
  let elMillon: string[] | undefined
  let nacionalNumero: string | undefined
  let serie: number | undefined
  let fraccion: number | undefined

  if (game === 'primitiva' || game === 'bonoloto') {
    const lines: string[] = []
    let totalBets = 0
    for (const seg of betSegments) {
      const mainPart = seg.split(':')[0] ?? ''
      const nums = chunkTwoDigits(mainPart)
      if (!nums || !isUniqueInRange(nums, 1, 49)) continue
      if (nums.length === 6) {
        totalBets += 1
      } else if (nums.length === 5) {
        totalBets += 44
      } else if (nums.length >= 7 && nums.length <= 11) {
        totalBets += combinationsCount(nums.length, 6)
      } else {
        continue
      }
      lines.push(nums.map(pad2).join(' '))
    }

    const rMatch = upper.match(/(?:^|;)R=(\d)(?:;|$)/)
    if (rMatch?.[1] !== undefined) {
      const parsedR = Number.parseInt(rMatch[1], 10)
      if (parsedR >= 0 && parsedR <= 9) reintegro = parsedR
    }

    if (game === 'primitiva') {
      const jMatch = upper.match(/(?:^|;)J=(\d{7})(?:;|$)/)
      if (jMatch?.[1]) joker = jMatch[1]
    }

    if (lines.length > 0) {
      const rSuffix = reintegro !== undefined ? ` (R: ${reintegro})` : ''
      const jSuffix = joker ? `, Joker: ${joker}` : ''
      numbers = `${lines.join('\n')}${rSuffix}${jSuffix}`
      betsCount = totalBets
    }
  } else if (game === 'euromillones') {
    const lines: string[] = []
    let totalBets = 0
    for (const seg of betSegments) {
      const [mainPart = '', starPart = ''] = seg.split(':')
      const mainNums = chunkTwoDigits(mainPart)
      const starNums = chunkTwoDigits(starPart)
      if (!mainNums || !starNums) continue
      if (mainNums.length < 5 || mainNums.length > 10 || !isUniqueInRange(mainNums, 1, 50)) continue
      if (starNums.length < 2 || starNums.length > 5 || !isUniqueInRange(starNums, 1, 12)) continue

      totalBets += combinationsCount(mainNums.length, 5) * combinationsCount(starNums.length, 2)
      lines.push(`${mainNums.map(pad2).join(' ')} + ${starNums.map(pad2).join(' ')}`)
    }

    const extractedMillon = extractElMillonCodes(upper)
    if (extractedMillon.length > 0) elMillon = extractedMillon

    if (lines.length > 0) {
      // Join multiple El Millón codes strictly with hyphens so adaptador.ts strips the entire suffix cleanly.
      const millonSuffix = elMillon && elMillon.length > 0
        ? `\n(El Millón: ${elMillon.join('-')})`
        : ''
      numbers = `${lines.join('\n')}${millonSuffix}`
      betsCount = totalBets
    }
  } else if (game === 'gordo_primitiva') {
    const lines: string[] = []
    let totalBets = 0
    let clave: number | undefined

    for (const seg of betSegments) {
      const [mainPart = '', clavePart = ''] = seg.split(':')
      const mainNums = chunkTwoDigits(mainPart)
      if (!mainNums || mainNums.length < 5 || mainNums.length > 11 || !isUniqueInRange(mainNums, 1, 54)) {
        continue
      }
      totalBets += combinationsCount(mainNums.length, 5)
      lines.push(mainNums.map(pad2).join(' '))

      if (clave === undefined && /^\d{1,2}$/.test(clavePart.trim())) {
        const parsedClave = Number.parseInt(clavePart.trim(), 10)
        if (parsedClave >= 0 && parsedClave <= 9) clave = parsedClave
      }
    }

    if (clave === undefined) {
      const fallbackClave = upper.match(/(?:^|;)(?:R|C)=(\d)(?:;|$)/)
      if (fallbackClave?.[1] !== undefined) {
        const parsed = Number.parseInt(fallbackClave[1], 10)
        if (parsed >= 0 && parsed <= 9) clave = parsed
      }
    }

    if (lines.length > 0) {
      numbers = `${lines.join('\n')}${clave !== undefined ? ` (Clave: ${clave})` : ''}`
      betsCount = totalBets
    }
  } else if (game === 'eurodreams') {
    const lines: string[] = []
    let totalBets = 0
    let dream: number | undefined

    for (const seg of betSegments) {
      const [mainPart = '', dreamPart = ''] = seg.split(':')
      const mainNums = chunkTwoDigits(mainPart)
      if (!mainNums || mainNums.length < 6 || mainNums.length > 10 || !isUniqueInRange(mainNums, 1, 40)) {
        continue
      }
      totalBets += combinationsCount(mainNums.length, 6)
      lines.push(mainNums.map(pad2).join(' '))

      if (dream === undefined && /^\d{1,2}$/.test(dreamPart.trim())) {
        const parsedDream = Number.parseInt(dreamPart.trim(), 10)
        if (parsedDream >= 1 && parsedDream <= 5) dream = parsedDream
      }
    }

    if (lines.length > 0) {
      numbers = `${lines.join('\n')}${dream !== undefined ? ` (Sueño: ${dream})` : ''}`
      betsCount = totalBets
    }
  } else if (game === 'nacional') {
    const nMatch = upper.match(/(?:^|;)N=(\d{5})(?:;|$)/)
    const fallbackBet = betSegments[0] && /^\d{5}$/.test(betSegments[0]) ? betSegments[0] : undefined
    nacionalNumero = nMatch?.[1] ?? fallbackBet

    const seMatch = upper.match(/(?:^|;)SE=(\d{1,4})(?:;|$)/)
    if (seMatch?.[1]) {
      const parsedSerie = Number.parseInt(seMatch[1], 10)
      if (parsedSerie > 0) serie = parsedSerie
    }

    const dfMatch = upper.match(/(?:^|;)(?:DF|F)=(\d{1,3})(?:;|$)/)
    if (dfMatch?.[1]) {
      const parsedFrac = Number.parseInt(dfMatch[1], 10)
      if (parsedFrac > 0) fraccion = parsedFrac
    }

    if (nacionalNumero) {
      const parts = [nacionalNumero]
      if (fraccion !== undefined) parts.push(`Frac. ${fraccion}`)
      if (serie !== undefined) parts.push(`Serie ${serie}`)
      numbers = parts.join(' ')
      betsCount = 1
    }
  } else if (game === 'quiniela') {
    const lines: string[] = []
    for (const seg of betSegments) {
      if (!/^[1X2012M]+(?::[012M]{2})?$/.test(seg)) continue
      const [col, pleno] = seg.split(':')
      lines.push(pleno ? `${col} (Pleno: ${pleno})` : (col ?? seg))
    }
    if (lines.length > 0) {
      numbers = lines.join('\n')
    }
    betsCount = betSegments.length || undefined
  } else if (game === 'quinigol') {
    const lines = betSegments.filter(seg => /^[012M-]+$/.test(seg))
    if (lines.length > 0) {
      numbers = lines.join('\n')
    }
    betsCount = betSegments.length || undefined
  } else if (game === 'lototurf') {
    betsCount = betSegments.length || undefined
  }

  const effectiveDraws = drawDates.length > 0 ? drawDates.length : drawCount
  const cost = computeDeterministicCost({
    game,
    betsCount,
    effectiveDraws,
    joker,
    hasElige8: /EF=\d+\[/.test(upper),
    drawDate,
    sorteoCode,
    resolvedYear,
    knownNacionalDraws: options?.knownNacionalDraws
  })

  const gameDef = getGameById(game)
  const titleSuffix = drawDates.length > 1
    ? ` (${drawDates.length} sorteos)`
    : (drawDate ? ` (${drawDate})` : '')

  return {
    source: 'selae_qr',
    organization: 'onlae',
    game,
    gameName: gameDef.name,
    title: `${gameDef.name}${titleSuffix}`,
    drawDate,
    drawDates: drawDates.length > 0 ? drawDates : undefined,
    drawCount: effectiveDraws,
    sorteoCode,
    resolvedYear,
    numbers,
    betsCount,
    cost,
    reintegro,
    joker,
    elMillon,
    summary: buildSummary({
      gameName: gameDef.name,
      game,
      drawDates,
      betsCount,
      joker,
      nacionalNumero,
      serie,
      fraccion,
      sorteoCode,
      resolvedYear
    })
  }
}

/**
 * Decodes a 20-digit Lotería Nacional 1D barcode locally (sorteo, year digit,
 * fracción, serie, and 5-digit number). Draw date and price are resolved only
 * when matching metadata exists in `options.knownNacionalDraws`.
 */
export function parseNacionalBarcode20(
  rawValue: string,
  options?: DecodeSelaeOptions
): DecodedSelaeTicket | null {
  const cleaned = stripLeadingControlAndAimPrefix(rawValue)
  if (!/^\d{20}$/.test(cleaned)) return null

  const sorteoCode = cleaned.slice(1, 4)
  const sorteoNum = Number.parseInt(sorteoCode, 10)
  const yearDigit = Number.parseInt(cleaned.slice(4, 5), 10)
  const fraccion = Number.parseInt(cleaned.slice(5, 7), 10)
  const serie = Number.parseInt(cleaned.slice(7, 10), 10)
  const numero = cleaned.slice(11, 16)

  // Reject arbitrary 20-digit barcodes that fall outside Lotería Nacional ranges.
  if (
    sorteoNum < 1 || sorteoNum > 120
    || fraccion < 1 || fraccion > 20
    || serie < 1 || serie > 300
  ) {
    return null
  }

  const refYear = options?.referenceYear ?? new Date().getUTCFullYear()
  let resolvedYear = refYear
  for (let y = refYear - 7; y <= refYear + 2; y++) {
    if (((y % 10) + 10) % 10 === yearDigit) {
      resolvedYear = y
      break
    }
  }

  const matched = resolveNacionalDrawEntry(options?.knownNacionalDraws, {
    year: resolvedYear,
    sorteoCode
  })

  const drawDate = matched?.fecha
  const cost = matched?.precioDecimo && matched.precioDecimo > 0
    ? round2(matched.precioDecimo)
    : undefined

  const gameDef = getGameById('nacional')
  const title = drawDate
    ? `${gameDef.name} (${drawDate})`
    : `${gameDef.name} · Décimo ${numero} (Sorteo ${sorteoNum}/${resolvedYear})`

  return {
    source: 'nacional_barcode_20',
    organization: 'onlae',
    game: 'nacional',
    gameName: gameDef.name,
    title,
    drawDate,
    drawDates: drawDate ? [drawDate] : undefined,
    drawCount: 1,
    sorteoCode,
    resolvedYear,
    numbers: `${numero} Frac. ${fraccion} Serie ${serie}`,
    betsCount: 1,
    cost,
    summary: buildSummary({
      gameName: gameDef.name,
      game: 'nacional',
      drawDates: drawDate ? [drawDate] : [],
      nacionalNumero: numero,
      serie,
      fraccion,
      sorteoCode,
      resolvedYear
    })
  }
}
