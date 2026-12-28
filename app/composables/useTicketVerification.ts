import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useLotteryStore, type LotteryTicket } from '~/stores/lottery'
import { useSorteosStore, type AutoVerificationSummary } from '~/stores/sorteos'
import type {
  BoletoComprobable,
  DatosSorteoNacional,
  JuegoComprobable,
  PremioCategoria,
  ResultadoComprobacion,
  Sorteo
} from '~/types/sorteo'
import {
  adaptTicketsToCheckable,
  getPrizeClaimInfo,
  mapVerificationStateToTicketStatus,
  normalizeCheckableGame,
  type PrizeClaimInfo
} from '~/utils/comprobacion/adaptador'
import { comprobarBoleto, idSorteo } from '~/utils/comprobacion/comprobar'
import {
  loadSelaeResultsFeed,
  localDrawSource,
  type DrawResultSource
} from '~/utils/comprobacion/fuente'
import { evaluarPendientes } from '~/utils/comprobacion/lote'
import { esJuegoComprobable, REGLAS } from '~/utils/comprobacion/reglas'
import { validarSorteo } from '~/utils/comprobacion/validar'
import { getTicketDrawDates } from '~/utils/ticketDates'

export const DEFAULT_AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000

let inFlightAutoVerify: Promise<AutoVerificationSummary> | null = null
let rerunAutoVerifyRequested = false

export interface EnrichedProposal {
  result: ResultadoComprobacion
  ticket: LotteryTicket
  checkable: BoletoComprobable
  draw: Sorteo
}

export interface PendingWithoutResult {
  checkable: BoletoComprobable
  ticket: LotteryTicket
}

export interface UncollectedPrizeItem {
  ticket: LotteryTicket
  claim: PrizeClaimInfo
}

export interface VerificationOptions {
  today?: () => string
  source?: DrawResultSource
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const FIVE_DIGITS_RE = /^\d{5}$/

const normalizeNationalCode = (raw: unknown, width: number): string => {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < 10 ** width) {
    return String(raw).padStart(width, '0')
  }
  if (typeof raw === 'string') {
    return raw.trim()
  }
  return ''
}

const normalizeNationalExtractionList = (raw: unknown, width: number): string[] | undefined => {
  if (!Array.isArray(raw)) return undefined
  return raw
    .map(item => normalizeNationalCode(item, width))
    .filter(Boolean)
}

const parseOptionalIntField = (raw: unknown): number | undefined => {
  if (raw === undefined || raw === null || raw === '') return undefined
  const num = Number(raw)
  return Number.isFinite(num) ? num : Number.NaN
}

const parseNacionalDrawData = (rec: Record<string, unknown>): DatosSorteoNacional => {
  const src = rec.nacional && typeof rec.nacional === 'object'
    ? (rec.nacional as Record<string, unknown>)
    : rec

  const tipoSorteo = typeof src.tipoSorteo === 'string' && src.tipoSorteo.trim()
    ? src.tipoSorteo.trim()
    : undefined
  const primerPremio = normalizeNationalCode(src.primerPremio, 5)
  const rawSegundo = normalizeNationalCode(src.segundoPremio, 5)
  const segundoPremio = rawSegundo || undefined
  const rawTercer = normalizeNationalCode(src.tercerPremio, 5)
  const tercerPremio = rawTercer || undefined
  const cuartosPremios = normalizeNationalExtractionList(src.cuartosPremios, 5)
  const quintosPremios = normalizeNationalExtractionList(src.quintosPremios, 5)
  const pedreas = normalizeNationalExtractionList(src.pedreas, 5)
  const fraccionEspecial = parseOptionalIntField(src.fraccionEspecial)
  const serieEspecial = parseOptionalIntField(src.serieEspecial)
  const extracciones4 = normalizeNationalExtractionList(src.extracciones4, 4)
  const extracciones3 = normalizeNationalExtractionList(src.extracciones3, 3)
  const extracciones2 = normalizeNationalExtractionList(src.extracciones2, 2)
  const reintegros = Array.isArray(src.reintegros)
    ? src.reintegros.map(Number)
    : []
  const precioDecimo = parseOptionalIntField(src.precioDecimo)

  return {
    ...(tipoSorteo ? { tipoSorteo } : {}),
    primerPremio,
    segundoPremio,
    ...(tercerPremio ? { tercerPremio } : {}),
    ...(cuartosPremios ? { cuartosPremios } : {}),
    ...(quintosPremios ? { quintosPremios } : {}),
    ...(pedreas ? { pedreas } : {}),
    fraccionEspecial,
    serieEspecial,
    extracciones4,
    extracciones3,
    extracciones2,
    reintegros,
    precioDecimo
  }
}

const defaultToday = (): string => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function useTicketVerification(options: VerificationOptions = {}) {
  const lotteryStore = useLotteryStore()
  const sorteosStore = useSorteosStore()

  const getToday = options.today ?? defaultToday
  const drawSource = options.source ?? localDrawSource

  const isLoading = ref(false)
  const isReady = computed(() => sorteosStore.cargado)
  const {
    isSyncingOfficial,
    isCheckingPrizes,
    isOfflineMode,
    officialUpdatedAt,
    officialStatus,
    officialExtrasById,
    lastVerificationAt,
    lastVerificationSummary
  } = storeToRefs(sorteosStore)

  /**
   * Loads draw results from the configured source and ensures local store hydration.
   */
  async function initialize(): Promise<void> {
    if (isLoading.value) return
    isLoading.value = true
    try {
      await sorteosStore.cargar()
      if (drawSource.id !== localDrawSource.id) {
        const externalDraws = await drawSource.loadDraws()
        for (const draw of externalDraws) {
          await sorteosStore.guardar({
            juego: draw.juego,
            fecha: draw.fecha,
            numeros: draw.numeros,
            complementario: draw.complementario,
            reintegro: draw.reintegro,
            estrellas: draw.estrellas,
            nacional: draw.nacional,
            premios: draw.premios,
            origen: draw.origen
          })
        }
      }
    } finally {
      isLoading.value = false
    }
  }

  /**
   * Syncs the latest 10 official draws per game from `resultados.json`
   * without overwriting manual user edits and respecting offline cache.
   */
  async function syncOfficialResults(feedUrl?: string): Promise<void> {
    if (isSyncingOfficial.value) return
    isSyncingOfficial.value = true

    const navOffline = typeof navigator !== 'undefined' && navigator.onLine === false
    isOfflineMode.value = navOffline

    try {
      await sorteosStore.cargar()
      const feed = await loadSelaeResultsFeed(feedUrl)
      officialUpdatedAt.value = feed.updatedAt
      officialExtrasById.value = feed.extrasById
      officialStatus.value = navOffline ? 'offline' : feed.status

      for (const draw of feed.draws) {
        const existing = sorteosStore.buscar(draw.juego, draw.fecha)
        if (existing && existing.origen === 'manual') {
          continue
        }
        await sorteosStore.guardar({
          juego: draw.juego,
          fecha: draw.fecha,
          numeros: draw.numeros,
          complementario: draw.complementario,
          reintegro: draw.reintegro,
          estrellas: draw.estrellas,
          nacional: draw.nacional,
          premios: draw.premios,
          origen: 'remoto'
        })
      }

      sorteosStore.lastSyncAttemptAt = Date.now()
    } catch (err) {
      console.warn('No se pudo actualizar resultados.json desde la red:', err)
      isOfflineMode.value = true
      officialStatus.value = 'offline'
    } finally {
      isSyncingOfficial.value = false
    }
  }

  /**
   * Syncs official results only when online, idle, and past the staleness cooldown.
   */
  async function syncOfficialResultsIfStale(options?: {
    maxAgeMs?: number
    feedUrl?: string
    nowMs?: number
  }): Promise<boolean> {
    const maxAgeMs = options?.maxAgeMs ?? DEFAULT_AUTO_SYNC_INTERVAL_MS
    const nowMs = options?.nowMs ?? Date.now()

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      isOfflineMode.value = true
      return false
    }

    if (isSyncingOfficial.value) {
      return false
    }

    if (sorteosStore.lastSyncAttemptAt > 0 && (nowMs - sorteosStore.lastSyncAttemptAt) < maxAgeMs) {
      return false
    }

    await syncOfficialResults(options?.feedUrl)
    return true
  }

  const officialFeedByGame = computed<Record<JuegoComprobable, Sorteo[]>>(() => {
    const grouped: Record<JuegoComprobable, Sorteo[]> = {
      nacional: [],
      primitiva: [],
      bonoloto: [],
      euromillones: []
    }
    for (const draw of sorteosStore.lista) {
      if (draw.juego in grouped) {
        grouped[draw.juego].push(draw)
      }
    }
    for (const key of Object.keys(grouped) as JuegoComprobable[]) {
      grouped[key] = grouped[key]
        .sort((a, b) => b.fecha.localeCompare(a.fecha))
        .slice(0, 10)
    }
    return grouped
  })

  const checkableTickets = computed(() => adaptTicketsToCheckable(lotteryStore.tickets))

  const evaluation = computed(() =>
    evaluarPendientes(checkableTickets.value, sorteosStore.lista, getToday())
  )

  const ticketsById = computed(() => {
    const map = new Map<string, LotteryTicket>()
    for (const ticket of lotteryStore.tickets) {
      map.set(ticket.id, ticket)
    }
    return map
  })

  const checkableById = computed(() => {
    const map = new Map<string, BoletoComprobable>()
    for (const checkable of checkableTickets.value) {
      map.set(checkable.id, checkable)
    }
    return map
  })

  const drawsById = computed(() => {
    const map = new Map<string, Sorteo>()
    for (const draw of sorteosStore.lista) {
      map.set(draw.id, draw)
    }
    return map
  })

  const proposals = computed<EnrichedProposal[]>(() => {
    const list: EnrichedProposal[] = []
    for (const res of evaluation.value.propuestas) {
      const checkable = checkableById.value.get(res.boletoId)
      const ticket = checkable ? ticketsById.value.get(checkable.ticketId ?? checkable.id) : undefined
      const draw = res.sorteoId ? drawsById.value.get(res.sorteoId) : undefined
      if (ticket && checkable && draw) {
        list.push({ result: res, ticket, checkable, draw })
      }
    }
    return list
  })

  const withoutResult = computed<PendingWithoutResult[]>(() => {
    const list: PendingWithoutResult[] = []
    for (const checkable of evaluation.value.sinResultado) {
      const ticket = ticketsById.value.get(checkable.ticketId ?? checkable.id)
      if (ticket) {
        list.push({ checkable, ticket })
      }
    }
    return list
  })

  const futureCount = computed(() => evaluation.value.futuros)

  const uncollectedPrizes = computed<UncollectedPrizeItem[]>(() => {
    const today = getToday()
    const list: UncollectedPrizeItem[] = []
    for (const ticket of lotteryStore.tickets) {
      const claim = getPrizeClaimInfo(ticket, today)
      if (claim && !claim.isCollected) {
        list.push({ ticket, claim })
      }
    }
    return list.sort((a, b) => a.claim.daysRemaining - b.claim.daysRemaining)
  })

  const expiringSoonPrizes = computed(() =>
    uncollectedPrizes.value.filter(item => item.claim.isExpiringSoon || item.claim.isExpired)
  )

  const upgradeableCheckedTickets = computed<EnrichedProposal[]>(() => {
    const list: EnrichedProposal[] = []
    for (const checkable of checkableTickets.value) {
      if (checkable.estadoActual === 'pendiente') continue
      const ticket = ticketsById.value.get(checkable.ticketId ?? checkable.id)
      if (!ticket || ticket.collected) continue

      const draw = drawsById.value.get(idSorteo(checkable.juego, checkable.fechaSorteo))
      if (!draw || draw.origen === 'ocr') continue

      const res = comprobarBoleto(checkable, draw)
      if (res.estado === 'revisar' || res.importePendiente) continue

      const isMultiDraw = getTicketDrawDates(ticket).length > 1
      const currentPrize = isMultiDraw
        ? (ticket.drawResults?.[draw.fecha]?.prize ?? 0)
        : (ticket.prize ?? 0)

      if (res.premioTotal > currentPrize + 0.001) {
        list.push({ result: res, ticket, checkable, draw })
      }
    }
    return list
  })

  const pendingVerificationCount = computed(() =>
    proposals.value.length + withoutResult.value.length + upgradeableCheckedTickets.value.length
  )

  const hasPendingVerification = computed(() => pendingVerificationCount.value > 0)

  const winningTickets = computed<LotteryTicket[]>(() =>
    lotteryStore.tickets.filter(t => t.status === 'won' || t.status === 'refund')
  )

  const uncollectedWinningTickets = computed<LotteryTicket[]>(() =>
    winningTickets.value.filter(t => !t.collected)
  )

  const winningTotalAmount = computed(() =>
    Math.round(winningTickets.value.reduce((sum, t) => sum + (Number(t.prize) || 0), 0) * 100) / 100
  )

  const uncollectedWinningTotalAmount = computed(() =>
    Math.round(uncollectedWinningTickets.value.reduce((sum, t) => sum + (Number(t.prize) || 0), 0) * 100) / 100
  )

  /**
   * Automatically applies all unambiguous pending proposals and upgrades any uncollected
   * checked ticket whose official draw now yields a strictly higher verified prize.
   */
  async function runAutomaticVerificationPass(): Promise<AutoVerificationSummary> {
    let checkedCount = 0
    let wonCount = 0
    let refundCount = 0
    let lostCount = 0
    let upgradedCount = 0
    let skippedReviewCount = 0
    let totalPrizeFound = 0

    await Promise.all([
      lotteryStore.loadTickets(),
      sorteosStore.cargar()
    ])

    const proposalSnapshot = [...proposals.value]
    for (const item of proposalSnapshot) {
      const { result, ticket, draw } = item
      if (result.estado === 'revisar' || result.importePendiente || draw.origen === 'ocr') {
        skippedReviewCount += 1
        continue
      }
      const mappedStatus = mapVerificationStateToTicketStatus(result.estado)
      const isMultiDraw = getTicketDrawDates(ticket).length > 1
      await lotteryStore.applyVerificationResult(ticket.id, mappedStatus, result.premioTotal, {
        markVerified: false,
        ...(isMultiDraw ? { drawDate: draw.fecha } : {})
      })
      checkedCount += 1
      if (mappedStatus === 'won') {
        wonCount += 1
        totalPrizeFound += result.premioTotal
      } else if (mappedStatus === 'refund') {
        refundCount += 1
        totalPrizeFound += result.premioTotal
      } else if (mappedStatus === 'lost') {
        lostCount += 1
      }
    }

    const upgradeSnapshot = [...upgradeableCheckedTickets.value]
    for (const item of upgradeSnapshot) {
      const { result, ticket, draw } = item
      const mappedStatus = mapVerificationStateToTicketStatus(result.estado)
      const isMultiDraw = getTicketDrawDates(ticket).length > 1
      await lotteryStore.applyVerificationResult(ticket.id, mappedStatus, result.premioTotal, {
        markVerified: false,
        ...(isMultiDraw ? { drawDate: draw.fecha } : {})
      })
      upgradedCount += 1
      checkedCount += 1
      if (mappedStatus === 'won') {
        wonCount += 1
        totalPrizeFound += result.premioTotal
      } else if (mappedStatus === 'refund') {
        refundCount += 1
        totalPrizeFound += result.premioTotal
      }
    }

    const summary: AutoVerificationSummary = {
      checkedCount,
      wonCount,
      refundCount,
      lostCount,
      upgradedCount,
      skippedReviewCount,
      pendingWithoutResultCount: withoutResult.value.length,
      totalPrizeFound: Math.round(totalPrizeFound * 100) / 100,
      ranAt: new Date().toISOString()
    }
    lastVerificationAt.value = summary.ranAt
    lastVerificationSummary.value = summary
    return summary
  }

  async function applyAutomaticVerification(): Promise<AutoVerificationSummary> {
    if (inFlightAutoVerify) {
      rerunAutoVerifyRequested = true
      return await inFlightAutoVerify
    }

    isCheckingPrizes.value = true
    const run = (async (): Promise<AutoVerificationSummary> => {
      let summary = await runAutomaticVerificationPass()
      while (rerunAutoVerifyRequested) {
        rerunAutoVerifyRequested = false
        const extra = await runAutomaticVerificationPass()
        summary = {
          checkedCount: summary.checkedCount + extra.checkedCount,
          wonCount: summary.wonCount + extra.wonCount,
          refundCount: summary.refundCount + extra.refundCount,
          lostCount: summary.lostCount + extra.lostCount,
          upgradedCount: summary.upgradedCount + extra.upgradedCount,
          skippedReviewCount: extra.skippedReviewCount,
          pendingWithoutResultCount: extra.pendingWithoutResultCount,
          totalPrizeFound: Math.round((summary.totalPrizeFound + extra.totalPrizeFound) * 100) / 100,
          ranAt: extra.ranAt
        }
        lastVerificationSummary.value = summary
      }
      return summary
    })()

    inFlightAutoVerify = run
    try {
      return await run
    } finally {
      inFlightAutoVerify = null
      rerunAutoVerifyRequested = false
      isCheckingPrizes.value = false
    }
  }

  /**
   * Syncs official results (forced or staleness-gated) and immediately runs automatic verification.
   */
  async function verifyTicketsNow(opts?: {
    forceSync?: boolean
    feedUrl?: string
  }): Promise<AutoVerificationSummary> {
    await Promise.all([
      lotteryStore.loadTickets(),
      sorteosStore.cargar()
    ])
    if (opts?.forceSync) {
      await syncOfficialResults(opts.feedUrl)
    } else {
      await syncOfficialResultsIfStale({ feedUrl: opts?.feedUrl })
    }
    return await applyAutomaticVerification()
  }

  /**
   * Validates and persists a single draw result, immediately updating proposals.
   */
  async function saveDrawResult(
    input: Omit<Sorteo, 'id' | 'actualizadoEn'>
  ): Promise<{ ok: boolean, sorteo?: Sorteo, errors: string[] }> {
    if (!esJuegoComprobable(input.juego)) {
      return { ok: false, errors: [`Juego no soportado: ${input.juego}`] }
    }
    if (!ISO_DATE_RE.test(input.fecha)) {
      return { ok: false, errors: ['La fecha del sorteo debe tener formato YYYY-MM-DD'] }
    }

    const candidate: Sorteo = {
      ...input,
      id: idSorteo(input.juego, input.fecha),
      actualizadoEn: new Date().toISOString()
    }

    const errors = validarSorteo(candidate, REGLAS[input.juego])
    if (errors.length > 0) {
      return { ok: false, errors }
    }

    const saved = await sorteosStore.guardar(input)
    return { ok: true, sorteo: saved, errors: [] }
  }

  /**
   * Parses and validates a JSON payload containing one draw, an array of draws,
   * or `{ sorteos: [...] }`, saving all valid entries into local storage.
   */
  async function importDrawsFromJson(
    rawJson: string
  ): Promise<{ imported: number, errors: string[] }> {
    let parsed: unknown
    try {
      parsed = JSON.parse(rawJson)
    } catch {
      return { imported: 0, errors: ['El texto no es un JSON válido.'] }
    }

    let items: unknown[] = []
    if (Array.isArray(parsed)) {
      items = parsed
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>
      if (Array.isArray(obj.sorteos)) {
        items = obj.sorteos
      } else {
        items = [parsed]
      }
    } else {
      return { imported: 0, errors: ['Formato JSON no reconocido: se esperaba un sorteo o una lista de sorteos.'] }
    }

    if (items.length === 0) {
      return { imported: 0, errors: ['El JSON no contiene ningún sorteo para importar.'] }
    }

    const errors: string[] = []
    let imported = 0

    for (let i = 0; i < items.length; i++) {
      const label = `Sorteo #${i + 1}`
      const rawItem = items[i]
      if (!rawItem || typeof rawItem !== 'object') {
        errors.push(`${label}: debe ser un objeto JSON`)
        continue
      }

      const rec = rawItem as Record<string, unknown>
      const rawGame = typeof rec.juego === 'string' ? rec.juego : ''
      const normalizedGame: JuegoComprobable | null = esJuegoComprobable(rawGame)
        ? rawGame
        : normalizeCheckableGame(rawGame)

      if (!normalizedGame) {
        errors.push(`${label}: juego no soportado (${rawGame || 'vacío'})`)
        continue
      }

      const fecha = typeof rec.fecha === 'string' ? rec.fecha.trim() : ''
      if (!ISO_DATE_RE.test(fecha)) {
        errors.push(`${label} (${normalizedGame}): fecha inválida, usa YYYY-MM-DD`)
        continue
      }

      const nacional = normalizedGame === 'nacional' ? parseNacionalDrawData(rec) : undefined
      const numeros = normalizedGame === 'nacional'
        ? [
            ...(FIVE_DIGITS_RE.test(nacional!.primerPremio) ? [Number(nacional!.primerPremio)] : []),
            ...(nacional!.segundoPremio && FIVE_DIGITS_RE.test(nacional!.segundoPremio)
              ? [Number(nacional!.segundoPremio)]
              : []),
            ...(nacional!.tercerPremio && FIVE_DIGITS_RE.test(nacional!.tercerPremio)
              ? [Number(nacional!.tercerPremio)]
              : [])
          ]
        : (Array.isArray(rec.numeros) ? rec.numeros.map(Number) : [])
      const complementario = rec.complementario !== undefined && rec.complementario !== null
        ? Number(rec.complementario)
        : undefined
      const reintegro = rec.reintegro !== undefined && rec.reintegro !== null
        ? Number(rec.reintegro)
        : undefined
      const estrellas = Array.isArray(rec.estrellas) ? rec.estrellas.map(Number) : undefined

      const premiosRaw = Array.isArray(rec.premios) ? rec.premios : []
      const premios: PremioCategoria[] = premiosRaw
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map(p => ({
          categoria: String(p.categoria ?? '').trim(),
          importe: p.importe === null || p.importe === undefined || p.importe === ''
            ? null
            : Number(p.importe),
          acertantes: typeof p.acertantes === 'number' ? p.acertantes : undefined
        }))
        .filter(p => p.categoria.length > 0 && (p.importe === null || Number.isFinite(p.importe)))

      const draft: Omit<Sorteo, 'id' | 'actualizadoEn'> = {
        juego: normalizedGame,
        fecha,
        numeros,
        complementario,
        reintegro,
        estrellas,
        nacional,
        premios,
        origen: rec.origen === 'remoto' ? 'remoto' : 'importado'
      }

      const saveRes = await saveDrawResult(draft)
      if (!saveRes.ok) {
        errors.push(`${label} (${normalizedGame} ${fecha}): ${saveRes.errors.join('; ')}`)
        continue
      }
      imported += 1
    }

    return { imported, errors }
  }

  /**
   * Confirms a pending verification proposal and applies status + prize to the ticket.
   * Refuses to apply proposals marked 'revisar' or missing a required manual prize.
   */
  async function confirmProposal(
    ticketId: string,
    confirmOptions?: { manualPrize?: number, drawDate?: string }
  ): Promise<{ ok: boolean, error?: string }> {
    const match = proposals.value.find(
      p => p.ticket.id === ticketId && (!confirmOptions?.drawDate || p.draw.fecha === confirmOptions.drawDate)
    )
    if (!match) {
      return { ok: false, error: 'No se encontró la propuesta para este boleto.' }
    }

    const { result, ticket, draw } = match
    if (result.estado === 'revisar') {
      return {
        ok: false,
        error: 'El boleto contiene datos incoherentes o incompletos. Edítalo antes de confirmar.'
      }
    }

    let finalPrize = result.premioTotal
    if (result.importePendiente) {
      const manual = confirmOptions?.manualPrize
      if (manual === undefined || !Number.isFinite(manual) || manual < 0) {
        return {
          ok: false,
          error: 'Introduce el importe del premio para las categorías pendientes antes de confirmar.'
        }
      }
      finalPrize = Math.round(manual * 100) / 100
    }

    const mappedStatus = mapVerificationStateToTicketStatus(result.estado)
    const isMultiDraw = getTicketDrawDates(ticket).length > 1
    await lotteryStore.applyVerificationResult(ticketId, mappedStatus, finalPrize, {
      markVerified: true,
      ...(isMultiDraw ? { drawDate: draw.fecha } : {})
    })

    return { ok: true }
  }

  async function deleteDrawResult(id: string): Promise<void> {
    await sorteosStore.borrar(id)
  }

  async function markPrizeCollected(ticketId: string, collected: boolean): Promise<void> {
    await lotteryStore.setPrizeCollected(ticketId, collected)
  }

  return {
    isLoading,
    isReady,
    isSyncingOfficial,
    isCheckingPrizes,
    isOfflineMode,
    officialUpdatedAt,
    officialStatus,
    officialExtrasById,
    officialFeedByGame,
    lastVerificationAt,
    lastVerificationSummary,
    draws: computed(() => sorteosStore.lista),
    proposals,
    withoutResult,
    upgradeableCheckedTickets,
    pendingVerificationCount,
    hasPendingVerification,
    winningTickets,
    uncollectedWinningTickets,
    winningTotalAmount,
    uncollectedWinningTotalAmount,
    futureCount,
    uncollectedPrizes,
    expiringSoonPrizes,
    initialize,
    syncOfficialResults,
    syncOfficialResultsIfStale,
    applyAutomaticVerification,
    verifyTicketsNow,
    saveDrawResult,
    importDrawsFromJson,
    confirmProposal,
    deleteDrawResult,
    markPrizeCollected
  }
}
