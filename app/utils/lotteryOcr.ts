import type { LotteryOrganization } from '~/utils/lotteryGames'
import { getGameById } from '~/utils/lotteryGames'
import {
  expandDrawDateRange,
  getUpcomingDrawDates,
  getWeekDrawDatesForGame,
  isValidIsoDate
} from '~/utils/ticketDates'

export interface ParsedLotteryData {
  organization: LotteryOrganization
  game: string
  gameName: string
  title: string
  drawDate?: string
  drawDates: string[]
  cost?: number
  betsCount?: number
  numbers?: string
  detectedGame: boolean
  detectedDrawDate: boolean
  detectedCost: boolean
  detectedNumbers: boolean
  detectedBetsCount: boolean
  rawText: string
}

const stripAccents = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const normalizeForKeywords = (value: string): string =>
  stripAccents(value).toUpperCase().replace(/0/g, 'O')

const MONTH_MAP: Record<string, string> = {
  ENE: '01',
  ENERO: '01',
  FEB: '02',
  FEBRERO: '02',
  MAR: '03',
  MARZO: '03',
  ABR: '04',
  ABRIL: '04',
  MAY: '05',
  MAYO: '05',
  JUN: '06',
  JUNIO: '06',
  JUL: '07',
  JULIO: '07',
  AGO: '08',
  AGOSTO: '08',
  SEP: '09',
  SEPT: '09',
  SEPTIEMBRE: '09',
  SET: '09',
  OCT: '10',
  OCTUBRE: '10',
  NOV: '11',
  NOVIEMBRE: '11',
  DIC: '12',
  DICIEMBRE: '12'
}

const MONTH_NAMES_PATTERN = Object.keys(MONTH_MAP).sort((a, b) => b.length - a.length).join('|')
const DRAW_LINE_KEYWORD_RE = /\b(?:SORTEOS?|VALIDEZ|DIAS?|JUEGA|SEMANAL|ABONO|DEL|HASTA|LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO|DOMINGO|LUN|MAR|MIE|JUE|VIE|SAB|DOM)\b/
const SALE_LINE_KEYWORD_RE = /\b(?:EXP|TERMINAL|VENTA|COMPRA|IMPRES\w*|HORA|RECEPTOR|FECHA\s+DE\s+VENTA|EMISION)\b/
const SKIP_NUMBER_LINE_RE = /\b(?:ADM\w*|RECEPTOR\w*|TERMINAL|TEL\w*|NIF|CIF|C\.?\s*P\.?|CALLE|AVDA|AVENIDA|PLAZA|PASEO|EXPED|TOTAL|IMPORTE|PRECIO|EUROS?|APUESTAS?|SORTEOS?|VALIDEZ|CONTROL|CODIGO|VERIF|SEGURO|FECHA|HORA|PAGO|COMISION)\b/
const MULTI_DRAW_GAMES = new Set([
  'bonoloto',
  'primitiva',
  'euromillones',
  'gordo_primitiva',
  'eurodreams',
  'eurojackpot'
])
const FIVE_DIGIT_GAMES = new Set([
  'nacional',
  'navidad_nino',
  'cupon_diario',
  'cuponazo',
  'sueldazo',
  'extra_once'
])

const MIN_LOTTERY_YEAR = 2020
const MAX_LOTTERY_YEAR = 2039

const toFourDigitYear = (rawYear: string): number | null => {
  const num = Number.parseInt(rawYear, 10)
  if (!Number.isFinite(num)) return null
  const year = rawYear.length === 2 ? 2000 + num : num
  if (year < MIN_LOTTERY_YEAR || year > MAX_LOTTERY_YEAR) return null
  return year
}

const buildIsoIfValid = (dayStr: string, monthStr: string, yearStr: string): string | null => {
  const year = toFourDigitYear(yearStr)
  const month = Number.parseInt(monthStr, 10)
  const day = Number.parseInt(dayStr, 10)
  if (year === null || month < 1 || month > 12 || day < 1 || day > 31) return null
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return isValidIsoDate(iso) ? iso : null
}

interface DateCandidate {
  iso: string
  priority: 'high' | 'neutral' | 'sale'
  lineIndex: number
  start: number
  end: number
}

const normalizeOcrDigits = (raw: string): string =>
  raw.replace(/[OQ]/g, '0').replace(/[IL|]/g, '1')

// Require at least one genuine digit per token so short Spanish words like "LO" or "EL" do not match.
const OCR_DAY_PATTERN = '(?=[0-9OIL]*\\d)[0-9OIL]{1,2}'
const OCR_YEAR_PATTERN = '(?=[0-9OIL]*\\d)[0-9OIL]{2,4}'

const extractDateCandidates = (lines: string[]): DateCandidate[] => {
  const candidates: DateCandidate[] = []
  const textMonthRe = new RegExp(
    `\\b(${OCR_DAY_PATTERN})\\s*(?:DE\\s+|[-/.]\\s*)?(${MONTH_NAMES_PATTERN})\\.?\\s*(?:DE\\s+|[-/.]\\s*)?(${OCR_YEAR_PATTERN})\\b`,
    'g'
  )
  const numericDateRe = new RegExp(
    `\\b(${OCR_DAY_PATTERN})\\s*[/.-]\\s*(${OCR_DAY_PATTERN})\\s*[/.-]\\s*(${OCR_YEAR_PATTERN})\\b`,
    'g'
  )

  const addCandidate = (
    iso: string,
    lineUpper: string,
    lineIndex: number,
    start: number,
    end: number,
    isTextMonth: boolean
  ) => {
    const trailing = lineUpper.slice(end, end + 12)
    const hasTimeSuffix = /^\s+(?:\d{1,2}:\d{2})/.test(trailing)
    const isSaleLine = hasTimeSuffix || SALE_LINE_KEYWORD_RE.test(lineUpper)
    const isDrawLine = !isSaleLine && (isTextMonth || DRAW_LINE_KEYWORD_RE.test(lineUpper))
    const priority: DateCandidate['priority'] = isSaleLine ? 'sale' : (isDrawLine ? 'high' : 'neutral')

    candidates.push({ iso, priority, lineIndex, start, end })
  }

  lines.forEach((line, lineIndex) => {
    const lineUpper = stripAccents(line).toUpperCase()
    const matchedSpans: Array<[number, number]> = []

    textMonthRe.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = textMonthRe.exec(lineUpper)) !== null) {
      const monthNum = MONTH_MAP[match[2] ?? '']
      if (!monthNum) continue
      const iso = buildIsoIfValid(normalizeOcrDigits(match[1]!), monthNum, normalizeOcrDigits(match[3]!))
      if (!iso) continue
      const start = match.index
      const end = match.index + match[0].length
      matchedSpans.push([start, end])
      addCandidate(iso, lineUpper, lineIndex, start, end, true)
    }

    numericDateRe.lastIndex = 0
    while ((match = numericDateRe.exec(lineUpper)) !== null) {
      const start = match.index
      const end = match.index + match[0].length
      // Ignore numeric fragments overlapping an already-parsed text month match.
      if (matchedSpans.some(([s, e]) => start < e && end > s)) continue
      const iso = buildIsoIfValid(
        normalizeOcrDigits(match[1]!),
        normalizeOcrDigits(match[2]!),
        normalizeOcrDigits(match[3]!)
      )
      if (!iso) continue
      addCandidate(iso, lineUpper, lineIndex, start, end, false)
    }
  })

  return candidates
}

const detectDrawDates = (
  text: string,
  upper: string,
  game: string,
  detectedGame: boolean
): string[] => {
  const lines = text.split(/\r?\n/)
  const candidates = extractDateCandidates(lines)
  if (candidates.length === 0) return []

  const high = candidates.filter(c => c.priority === 'high')
  const neutral = candidates.filter(c => c.priority === 'neutral')
  const selectedPool = high.length > 0 ? high : (neutral.length > 0 ? neutral : candidates)

  const uniqueDates = Array.from(new Set(selectedPool.map(c => c.iso))).sort((a, b) => a.localeCompare(b))
  const gameForSchedule = detectedGame ? game : undefined

  // Expand explicit date ranges on the same line (e.g. "DEL 14/12/26 AL 19/12/26" or "MAR 15 DIC 26 - VIE 18 DIC 26").
  if (selectedPool.length === 2) {
    const first = selectedPool[0]!
    const second = selectedPool[1]!
    if (first.lineIndex === second.lineIndex && first.iso < second.iso) {
      const lineUpper = stripAccents(lines[first.lineIndex] ?? '').toUpperCase()
      const between = lineUpper.slice(first.end, second.start)
      const isRange = /\b(?:AL|HASTA|A)\b|[-–—]/.test(between) || /\bDEL\b/.test(lineUpper)
      if (isRange) {
        const diffDays = Math.round((Date.parse(second.iso) - Date.parse(first.iso)) / 86400000)
        if (diffDays > 0 && diffDays <= 28) {
          return expandDrawDateRange(first.iso, second.iso, gameForSchedule, 31)
        }
      }
    }
  }

  // Expand single date when ticket explicitly states "SEMANAL" or "N SORTEOS".
  if (uniqueDates.length === 1 && gameForSchedule && MULTI_DRAW_GAMES.has(gameForSchedule)) {
    const anchor = uniqueDates[0]!
    const multiCountMatch = upper.match(/\b([2-7])\s*SORTEOS?\b/)
    if (multiCountMatch?.[1]) {
      return getUpcomingDrawDates(gameForSchedule, anchor, Number.parseInt(multiCountMatch[1], 10))
    }
    if (/\bSEMANAL\b/.test(upper)) {
      return getWeekDrawDatesForGame(gameForSchedule, anchor, { fromAnchorOnly: true })
    }
  }

  return uniqueDates
}

const detectGameAndOrg = (upper: string): {
  organization: LotteryOrganization
  game: string
  detectedGame: boolean
} => {
  const kw = normalizeForKeywords(upper)

  if (kw.includes('EUROMILLONES') || kw.includes('EUROMILLIONS') || kw.includes('EURO MILLONES') || kw.includes('EL MILLON')) {
    return { organization: 'onlae', game: 'euromillones', detectedGame: true }
  }
  if (kw.includes('BONOLOTO') || kw.includes('BONO LOTO')) {
    return { organization: 'onlae', game: 'bonoloto', detectedGame: true }
  }
  if (kw.includes('GORDO')) {
    return { organization: 'onlae', game: 'gordo_primitiva', detectedGame: true }
  }
  if (kw.includes('PRIMITIVA') || kw.includes('JOKER')) {
    return { organization: 'onlae', game: 'primitiva', detectedGame: true }
  }
  if (kw.includes('EURODREAMS') || kw.includes('EURO DREAMS')) {
    return { organization: 'onlae', game: 'eurodreams', detectedGame: true }
  }
  if (kw.includes('QUINIELA') || kw.includes('PLENO AL 15')) {
    return { organization: 'onlae', game: 'quiniela', detectedGame: true }
  }
  if (kw.includes('QUINIGOL')) {
    return { organization: 'onlae', game: 'quinigol', detectedGame: true }
  }
  if (kw.includes('LOTERIA NACIONAL') || kw.includes('LOT. NACIONAL') || (kw.includes('DECIMO') && !kw.includes('ONCE'))) {
    return { organization: 'onlae', game: 'nacional', detectedGame: true }
  }
  if (kw.includes('NAVIDAD') || kw.includes('EL NINO')) {
    return { organization: 'onlae', game: 'navidad_nino', detectedGame: true }
  }
  if (kw.includes('CUPONAZO')) {
    return { organization: 'once', game: 'cuponazo', detectedGame: true }
  }
  if (kw.includes('SUELDAZO')) {
    return { organization: 'once', game: 'sueldazo', detectedGame: true }
  }
  if (kw.includes('EUROJACKPOT')) {
    return { organization: 'once', game: 'eurojackpot', detectedGame: true }
  }
  if (kw.includes('TRIPLEX')) {
    return { organization: 'once', game: 'triplex', detectedGame: true }
  }
  if (kw.includes('MI DIA')) {
    return { organization: 'once', game: 'mi_dia', detectedGame: true }
  }
  if (kw.includes('SUPER ONCE')) {
    return { organization: 'once', game: 'super_once', detectedGame: true }
  }
  if (kw.includes('RASCA')) {
    return { organization: 'once', game: 'rascas', detectedGame: true }
  }
  if (kw.includes('ONCE') || kw.includes('CUPON')) {
    return { organization: 'once', game: 'cupon_diario', detectedGame: true }
  }
  if (kw.includes('GROSSA') || kw.includes('CATALUNYA') || kw.includes('6/49')) {
    return { organization: 'otros', game: 'loto_catalunya', detectedGame: true }
  }
  if (kw.includes('RIFA') || kw.includes('CESTA')) {
    return { organization: 'otros', game: 'rifas', detectedGame: true }
  }

  return { organization: 'onlae', game: 'bonoloto', detectedGame: false }
}

const parseAmountToken = (raw: string): number | undefined => {
  const normalized = raw.replace(/\s+/g, '').replace(/O/gi, '0').replace(',', '.')
  const parsed = Number.parseFloat(normalized)
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed >= 1000) return undefined
  return Math.round(parsed * 100) / 100
}

const detectCost = (text: string): number | undefined => {
  const priorityPatterns: RegExp[] = [
    /(?:TOTAL(?:\s+A\s+PAGAR)?|A\s+PAGAR|IMPORTE)\s*[:=]?\s*(\d{1,3}\s*[.,]\s*[0-9O]{2})(?:\s*(?:€|EUR(?:OS)?|E\b))?/i,
    /(?:PRECIO|EUROS?|EUR)\s*[:=]?\s*(\d{1,3}\s*[.,]\s*[0-9O]{2})/i,
    /(\d{1,3}\s*[.,]\s*[0-9O]{2})\s*(?:€|EUR(?:OS)?\b)/i,
    /(?:€)\s*(\d{1,3}\s*[.,]\s*[0-9O]{2})/i,
    /(\d{1,3}\s*[.,]\s*[0-9O]{2})\s*E\b/
  ]

  for (const regex of priorityPatterns) {
    const match = stripAccents(text).match(regex)
    if (match?.[1]) {
      const amount = parseAmountToken(match[1])
      if (amount !== undefined) return amount
    }
  }

  return undefined
}

const sanitizeNumericToken = (token: string): string => {
  if (/^\d{1,2}$/.test(token)) return token
  // Fix common thermal OCR digit confusions only inside short numeric-like tokens.
  if (/^[0-9OIlS]{2}$/.test(token)) {
    return token.replace(/O/g, '0').replace(/[Il]/g, '1').replace(/S/g, '5')
  }
  return ''
}

const extractIntegersFromLine = (line: string): number[] => {
  const tokens = line
    .replace(/^\s*(?:\d{1,2}|[A-H])\s*[:.)-]\s+/, '')
    .split(/[\s,;|\-–—]+/)
    .filter(Boolean)

  const numbers: number[] = []
  for (const rawToken of tokens) {
    const cleaned = sanitizeNumericToken(rawToken)
    if (!cleaned) continue
    numbers.push(Number.parseInt(cleaned, 10))
  }
  return numbers
}

const isValidUniqueSet = (nums: number[], min: number, max: number): boolean => {
  const seen = new Set<number>()
  for (const n of nums) {
    if (!Number.isInteger(n) || n < min || n > max) return false
    if (seen.has(n)) return false
    seen.add(n)
  }
  return seen.size === nums.length
}

const isLikelyCandidateLine = (rawLine: string): boolean => {
  const upper = stripAccents(rawLine).toUpperCase().trim()
  if (!upper) return false
  if (SKIP_NUMBER_LINE_RE.test(upper)) return false
  const dateCandidates = extractDateCandidates([rawLine])
  if (dateCandidates.length > 0) {
    const hasFourDigitYear = /\b\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{4}\b/.test(upper)
    const hasTextMonth = new RegExp(`\\b${OCR_DAY_PATTERN}\\s*(?:DE\\s+|[-/.]\\s*)?(?:${MONTH_NAMES_PATTERN})\\b`).test(upper)
    const isOnlyDate = /^\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{2,4}$/.test(upper)
    const hasDateLabel = DRAW_LINE_KEYWORD_RE.test(upper) || SALE_LINE_KEYWORD_RE.test(upper)
    if (hasFourDigitYear || hasTextMonth || isOnlyDate || hasDateLabel) {
      return false
    }
  }
  if (/\d{1,2}:\d{2}/.test(upper)) return false
  if (/\d{8,}/.test(upper)) return false
  if (/\d+[.,]\d{2}\s*(?:€|EUR|E\b)/.test(upper)) return false
  return true
}

const formatPad2 = (n: number): string => String(n).padStart(2, '0')

const extractSixBallCombination = (rawLine: string, maxBall: number): number[] | null => {
  const nums = extractIntegersFromLine(rawLine)
  if (nums.length === 6 && isValidUniqueSet(nums, 1, maxBall)) {
    return nums
  }
  // Handle leading bet index (e.g. "1 04 12 19 27 38 45") without separator punctuation.
  if (nums.length === 7 && nums[0]! >= 1 && nums[0]! <= 8) {
    const tail = nums.slice(1)
    if (isValidUniqueSet(tail, 1, maxBall)) {
      return tail
    }
  }
  return null
}

const parsePrimitivaOrBonolotoNumbers = (text: string): { numbers?: string, betsCount?: number } => {
  const lines = text.split(/\r?\n/)
  const bets: string[] = []

  for (const line of lines) {
    if (!isLikelyCandidateLine(line)) continue
    // Strip trailing inline reintegro before parsing the 6 main balls.
    const cleaned = stripAccents(line).toUpperCase()
      .replace(/\(?\s*(?:REINTEGRO|REINT\.?|R)\s*[:=\-.]?\s*\d\s*\)?/g, ' ')
    const combo = extractSixBallCombination(cleaned, 49)
    if (combo) {
      bets.push(combo.map(formatPad2).join(' '))
    }
  }

  if (bets.length === 0) return {}

  const refundMatch = stripAccents(text).match(/(?:REINTEGRO|REINT\.?|R)\s*[:=\-.]?\s*(\d)\b/i)
  const suffix = refundMatch?.[1] !== undefined ? ` (R: ${refundMatch[1]})` : ''
  return {
    numbers: `${bets.join('\n')}${suffix}`,
    betsCount: bets.length
  }
}

const parseStarsFromSegment = (segment: string): number[] | null => {
  const nums = extractIntegersFromLine(segment)
  if (nums.length === 2 && isValidUniqueSet(nums, 1, 12)) {
    return nums
  }
  return null
}

const parseEuromillonesNumbers = (text: string): { numbers?: string, betsCount?: number } => {
  const lines = text.split(/\r?\n/)
  const bets: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!
    if (!isLikelyCandidateLine(rawLine)) continue

    const upper = stripAccents(rawLine).toUpperCase()
      .replace(/\(?\s*EL\s+MILL[O]N\s*[:=]?\s*[A-Z0-9-]+\s*\)?/g, ' ')
    const starSplit = upper.split(/\+|ESTRELLAS?\s*[:=.]?|\bEST\.?(?:\s*[:=]|\s+)|\bE\s*[:=]|\*/)

    if (starSplit.length >= 2) {
      const mainNums = extractIntegersFromLine(starSplit[0] ?? '')
      const trimmedMain = mainNums.length === 6 && mainNums[0]! >= 1 && mainNums[0]! <= 8
        ? mainNums.slice(1)
        : mainNums
      const stars = parseStarsFromSegment(starSplit.slice(1).join(' '))
      if (trimmedMain.length === 5 && isValidUniqueSet(trimmedMain, 1, 50) && stars) {
        bets.push(`${trimmedMain.map(formatPad2).join(' ')} + ${stars.map(formatPad2).join(' ')}`)
      }
      continue
    }

    const nums = extractIntegersFromLine(upper)
    const candidate = nums.length === 8 && nums[0]! >= 1 && nums[0]! <= 8 ? nums.slice(1) : nums
    if (candidate.length === 7) {
      const mainNums = candidate.slice(0, 5)
      const stars = candidate.slice(5)
      if (isValidUniqueSet(mainNums, 1, 50) && isValidUniqueSet(stars, 1, 12)) {
        bets.push(`${mainNums.map(formatPad2).join(' ')} + ${stars.map(formatPad2).join(' ')}`)
        continue
      }
    }

    // Handle two-line SELAE layout: main 5 numbers on line i, stars on line i+1.
    const mainOnly = nums.length === 6 && nums[0]! >= 1 && nums[0]! <= 8 ? nums.slice(1) : nums
    if (mainOnly.length === 5 && isValidUniqueSet(mainOnly, 1, 50) && i + 1 < lines.length) {
      const nextUpper = stripAccents(lines[i + 1]!).toUpperCase()
      const nextStarMatch = nextUpper.match(/(?:ESTRELLAS?|EST\.?|E|\*|\+)\s*[:=]?\s*(.+)/)
      if (nextStarMatch?.[1]) {
        const stars = parseStarsFromSegment(nextStarMatch[1])
        if (stars) {
          bets.push(`${mainOnly.map(formatPad2).join(' ')} + ${stars.map(formatPad2).join(' ')}`)
          i += 1
        }
      }
    }
  }

  if (bets.length === 0) return {}
  return {
    numbers: bets.join('\n'),
    betsCount: bets.length
  }
}

const parseGordoNumbers = (text: string): { numbers?: string, betsCount?: number } => {
  const lines = text.split(/\r?\n/)
  const bets: string[] = []
  for (const line of lines) {
    if (!isLikelyCandidateLine(line)) continue
    const upper = stripAccents(line).toUpperCase()
    const keySplit = upper.split(/\bCLAVE\b|\bC\s*[:=]|\/|\+/)
    const mainNums = extractIntegersFromLine(keySplit[0] ?? '')
    const trimmedMain = mainNums.length === 6 && mainNums[0]! >= 1 && mainNums[0]! <= 8
      ? mainNums.slice(1)
      : mainNums
    if (trimmedMain.length === 5 && isValidUniqueSet(trimmedMain, 1, 54)) {
      bets.push(trimmedMain.map(formatPad2).join(' '))
    }
  }
  if (bets.length === 0) return {}
  const keyMatch = stripAccents(text).match(/(?:CLAVE|R)\s*[:=\-.]?\s*(\d)\b/i)
  const suffix = keyMatch?.[1] !== undefined ? ` (Clave: ${keyMatch[1]})` : ''
  return {
    numbers: `${bets.join('\n')}${suffix}`,
    betsCount: bets.length
  }
}

const parseEurodreamsNumbers = (text: string): { numbers?: string, betsCount?: number } => {
  const lines = text.split(/\r?\n/)
  const bets: string[] = []
  for (const line of lines) {
    if (!isLikelyCandidateLine(line)) continue
    const combo = extractSixBallCombination(stripAccents(line).toUpperCase(), 40)
    if (combo) {
      bets.push(combo.map(formatPad2).join(' '))
    }
  }
  if (bets.length === 0) return {}
  const dreamMatch = stripAccents(text).match(/(?:SUENO|S)\s*[:=\-.]?\s*([1-5])\b/i)
  const suffix = dreamMatch?.[1] ? ` (Sueño: ${dreamMatch[1]})` : ''
  return {
    numbers: `${bets.join('\n')}${suffix}`,
    betsCount: bets.length
  }
}

const parseFiveDigitNumbers = (text: string): { numbers?: string } => {
  const serieMatch = text.match(/serie\s*[:=]?\s*(\d+)/i)
  const fracMatch = text.match(/(?:fracc?i[oó]n|frac\.?)\s*[:=]?\s*(\d+)/i)

  const labeledMatch = text.match(/(?:n[uú]mero|n[uú]m\.?|d[eé]cimo|billete)\s*[:=]?\s*(\d{2}\.\d{3}|\d{5})\b/i)
  let ticketNumber = labeledMatch?.[1]?.replace('.', '')

  if (!ticketNumber) {
    for (const line of text.split(/\r?\n/)) {
      const upper = stripAccents(line).toUpperCase()
      if (SKIP_NUMBER_LINE_RE.test(upper)) continue
      if (/\b\d{5}\s+[A-Z]{3,}\b/.test(upper)) continue // Likely Spanish postal code + city
      const bareMatch = line.match(/\b(\d{2}\.\d{3}|\d{5})\b/)
      if (bareMatch?.[1]) {
        ticketNumber = bareMatch[1].replace('.', '')
        break
      }
    }
  }

  if (!ticketNumber) return {}

  let formatted = ticketNumber
  if (fracMatch?.[1]) formatted += ` Frac. ${fracMatch[1]}`
  if (serieMatch?.[1]) formatted += ` Serie ${serieMatch[1]}`
  return { numbers: formatted }
}

const detectNumbersForGame = (
  text: string,
  game: string,
  detectedGame: boolean
): { numbers?: string, betsCount?: number } => {
  if (!detectedGame) return {}

  if (game === 'bonoloto' || game === 'primitiva') {
    return parsePrimitivaOrBonolotoNumbers(text)
  }
  if (game === 'euromillones') {
    return parseEuromillonesNumbers(text)
  }
  if (game === 'gordo_primitiva') {
    return parseGordoNumbers(text)
  }
  if (game === 'eurodreams') {
    return parseEurodreamsNumbers(text)
  }
  if (FIVE_DIGIT_GAMES.has(game)) {
    return parseFiveDigitNumbers(text)
  }
  return {}
}

export const parseLotteryTicketText = (text: string): ParsedLotteryData => {
  const upper = stripAccents(text).toUpperCase()

  const { organization, game, detectedGame } = detectGameAndOrg(upper)
  const drawDates = detectDrawDates(text, upper, game, detectedGame)
  const detectedDrawDate = drawDates.length > 0
  const primaryDrawDate = drawDates[0]

  const detectedCostValue = detectCost(text)
  const detectedCost = detectedCostValue !== undefined

  const explicitBetsMatch = text.match(/(\d+)\s*(?:APUESTAS?|COLUMNAS?|JUGADAS?)/i)
  const explicitBetsCount = explicitBetsMatch?.[1] ? Number.parseInt(explicitBetsMatch[1], 10) : undefined

  const parsedNumbers = detectNumbersForGame(text, game, detectedGame)
  const detectedNumbers = Boolean(parsedNumbers.numbers)

  const resolvedBetsCount = explicitBetsCount ?? parsedNumbers.betsCount
  const detectedBetsCount = resolvedBetsCount !== undefined && resolvedBetsCount > 0

  const gameDef = getGameById(game)
  const titleDateSuffix = drawDates.length > 1
    ? ` (${drawDates.length} sorteos)`
    : (primaryDrawDate ? ` (${primaryDrawDate})` : '')

  return {
    organization,
    game,
    gameName: gameDef.name,
    title: `${gameDef.name}${titleDateSuffix}`,
    drawDate: primaryDrawDate || new Date().toISOString().slice(0, 10),
    drawDates,
    cost: detectedCostValue ?? gameDef.defaultCost,
    betsCount: resolvedBetsCount ?? 1,
    numbers: parsedNumbers.numbers,
    detectedGame,
    detectedDrawDate,
    detectedCost,
    detectedNumbers,
    detectedBetsCount,
    rawText: text
  }
}
