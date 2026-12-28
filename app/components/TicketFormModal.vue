<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { v4 as uuidv4 } from 'uuid'
import { useLotteryStore, type LotteryTicket } from '~/stores/lottery'
import { useSorteosStore } from '~/stores/sorteos'
import type { LotteryOrganization, LotteryStatus } from '~/utils/lotteryGames'
import {
  getGamesByOrganization,
  getGameById
} from '~/utils/lotteryGames'
import { compressImageToDataUrl, fileToDataUrl } from '~/utils/ticket'
import { getLotteryAttachment } from '~/utils/lotteryAttachments'
import {
  detectBarcodesFromImage,
  formatBarcodeTypeLabel,
  parseLotteryBarcode,
  type ParsedBarcodeData,
  type ScannedBarcode
} from '~/utils/barcode'
import { loadSelaeResultsFeed } from '~/utils/comprobacion/fuente'
import type { NacionalDrawLookupEntry } from '~/utils/selaeCodes'
import { parseLotteryTicketText } from '~/utils/lotteryOcr'
import { recognizeTicketImage } from '~/utils/ocr'
import {
  formatShortDrawDate,
  getTicketDrawDates,
  getUpcomingDrawDates,
  getWeekDrawDatesForGame,
  isValidIsoDate,
  normalizeDrawDates
} from '~/utils/ticketDates'

const props = defineProps<{
  initialData?: LotteryTicket | null
}>()

const emit = defineEmits<{
  (e: 'saved', ticket: LotteryTicket): void
}>()

const isOpen = defineModel<boolean>('open', { default: false })
const lotteryStore = useLotteryStore()
const sorteosStore = useSorteosStore()
const toast = useToast()

const isEditing = computed(() => Boolean(props.initialData?.id))
const isProcessingImage = ref(false)
const isRunningOcr = ref(false)
const ocrProgress = ref(0)
const lastOcrRawText = ref('')
const showOcrRawText = ref(false)
const lastCroppedBlob = ref<Blob | null>(null)
const isApplyingAutoFill = ref(false)

// Cropper modal state
const isCropperOpen = ref(false)
const rawImageSrc = ref<string | null>(null)
const isBarcodeScannerOpen = ref(false)

// Hidden file input refs
const cameraInputRef = ref<HTMLInputElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)

const getTodayIso = (): string => new Date().toISOString().slice(0, 10)

// Form State
const state = reactive({
  id: '',
  title: '',
  organization: 'onlae' as LotteryOrganization,
  game: 'bonoloto',
  gameName: 'Bonoloto',
  date: getTodayIso(),
  drawDate: getTodayIso(),
  drawDates: [getTodayIso()] as string[],
  numbers: '',
  betsCount: 1,
  barcode: undefined as string | undefined,
  barcodeFormat: undefined as string | undefined,
  cost: 1.00,
  status: 'pending' as LotteryStatus,
  prize: 0,
  ticketPhoto: undefined as string | undefined,
  ticketPhotoId: undefined as string | undefined,
  ticketPhotoName: undefined as string | undefined,
  ticketPhotoType: undefined as string | undefined,
  notes: '',
  verified: true,
  ocrExtracted: false,
  shared: false
})

const costInput = ref('1.00')
const prizeInput = ref('0.00')
const dateInputValue = ref(getTodayIso())
const multiDateMode = ref(false)

const gamesList = computed(() => getGamesByOrganization(state.organization))
const currentGameDef = computed(() => getGameById(state.game))
const supportsMultiDraw = computed(() => Boolean(currentGameDef.value.supportsMultiDraw))

const upcomingDrawOptions = computed(() => {
  if (!supportsMultiDraw.value) return []
  const anchor = state.drawDates[0] || getTodayIso()
  const count = state.game === 'bonoloto' ? 7 : 4
  return getUpcomingDrawDates(state.game, anchor, count)
})

const syncPrimaryDrawDate = () => {
  const normalized = normalizeDrawDates(state.drawDates)
  if (normalized.length > 0) {
    state.drawDates = normalized
    state.drawDate = normalized[0]!
  } else {
    const fallback = getTodayIso()
    state.drawDates = [fallback]
    state.drawDate = fallback
  }
  multiDateMode.value = state.drawDates.length > 1
}

const onPrimaryDateInputChange = (event: Event) => {
  const value = (event.target as HTMLInputElement).value
  if (!isValidIsoDate(value)) return
  dateInputValue.value = value
  if (!multiDateMode.value && state.drawDates.length <= 1) {
    state.drawDates = [value]
    state.drawDate = value
  }
}

const addDrawDate = (candidate?: string) => {
  const target = (candidate ?? dateInputValue.value).trim()
  if (!isValidIsoDate(target)) return
  if (!state.drawDates.includes(target)) {
    state.drawDates = normalizeDrawDates([...state.drawDates, target])
    state.drawDate = state.drawDates[0]!
  }
  multiDateMode.value = true
}

const enableMultiDateMode = () => {
  multiDateMode.value = true
  const nextOption = upcomingDrawOptions.value.find(d => !state.drawDates.includes(d))
  if (nextOption) {
    dateInputValue.value = nextOption
  }
}

const removeDrawDate = (dateToRemove: string) => {
  if (state.drawDates.length <= 1) return
  state.drawDates = state.drawDates.filter(d => d !== dateToRemove)
  syncPrimaryDrawDate()
  dateInputValue.value = state.drawDate
}

const toggleUpcomingDrawDate = (dateIso: string) => {
  if (state.drawDates.includes(dateIso)) {
    if (state.drawDates.length === 1) return
    removeDrawDate(dateIso)
  } else {
    addDrawDate(dateIso)
  }
}

const applyFullWeekPreset = () => {
  const anchor = state.drawDates[0] || getTodayIso()
  const weekDates = getWeekDrawDatesForGame(state.game, anchor)
  if (weekDates.length === 0) return
  state.drawDates = weekDates
  syncPrimaryDrawDate()
  dateInputValue.value = state.drawDate
}

const collapseToSingleDrawDate = () => {
  const first = state.drawDates[0] || getTodayIso()
  state.drawDates = [first]
  state.drawDate = first
  dateInputValue.value = first
  multiDateMode.value = false
}

watch(() => state.organization, (newOrg) => {
  if (isApplyingAutoFill.value) return
  const available = getGamesByOrganization(newOrg)
  if (!available.some(g => g.id === state.game)) {
    const firstGame = available[0]
    if (firstGame) {
      state.game = firstGame.id
      state.gameName = firstGame.name
      if (!isEditing.value && !state.ocrExtracted) {
        state.cost = firstGame.defaultCost
        costInput.value = firstGame.defaultCost.toFixed(2)
        state.title = firstGame.name
      }
    }
  }
})

watch(() => state.game, (newGameId, oldGameId) => {
  const g = getGameById(newGameId)
  const prev = oldGameId ? getGameById(oldGameId) : null
  state.gameName = g.name
  if (isApplyingAutoFill.value) return
  if (!isEditing.value && !state.ocrExtracted) {
    if (!state.title || (prev && state.title === prev.name)) {
      state.title = g.name
    }
    if (prev && (state.cost === prev.defaultCost || costInput.value === prev.defaultCost.toFixed(2))) {
      state.cost = g.defaultCost
      costInput.value = g.defaultCost.toFixed(2)
    }
  }
})

const applyNationalTicketUnitPrice = (unitPrice: number) => {
  const total = Math.round(unitPrice * Math.max(1, state.betsCount || 1) * 100) / 100
  state.cost = total
  costInput.value = total.toFixed(2)
}

const resetForm = () => {
  const today = getTodayIso()
  state.id = uuidv4()
  state.organization = 'onlae'
  const def = getGameById('bonoloto')
  state.game = 'bonoloto'
  state.gameName = def.name
  state.title = 'Bonoloto'
  state.date = today
  state.drawDate = today
  state.drawDates = [today]
  dateInputValue.value = today
  multiDateMode.value = false
  state.numbers = ''
  state.betsCount = 1
  state.barcode = undefined
  state.barcodeFormat = undefined
  state.cost = def.defaultCost
  state.status = 'pending'
  state.prize = 0
  state.ticketPhoto = undefined
  state.ticketPhotoId = undefined
  state.ticketPhotoName = undefined
  state.ticketPhotoType = undefined
  state.notes = ''
  state.verified = true
  state.ocrExtracted = false
  state.shared = false
  costInput.value = def.defaultCost.toFixed(2)
  prizeInput.value = '0.00'
  ocrProgress.value = 0
  lastOcrRawText.value = ''
  showOcrRawText.value = false
  lastCroppedBlob.value = null
}

watch(() => props.initialData, async (t) => {
  if (t) {
    const today = getTodayIso()
    const resolvedDates = getTicketDrawDates(t)
    const initialDates = resolvedDates.length > 0 ? resolvedDates : [today]
    isApplyingAutoFill.value = true
    state.id = t.id
    state.title = t.title
    state.organization = t.organization
    state.game = t.game
    state.gameName = t.gameName
    state.date = t.date || today
    state.drawDates = initialDates
    state.drawDate = initialDates[0]!
    dateInputValue.value = initialDates[0]!
    multiDateMode.value = initialDates.length > 1
    state.numbers = t.numbers || ''
    state.betsCount = t.betsCount || 1
    state.barcode = t.barcode
    state.barcodeFormat = t.barcodeFormat
    state.cost = t.cost || 0
    state.status = t.status || 'pending'
    state.prize = t.prize || 0
    state.ticketPhoto = t.ticketPhoto
    state.ticketPhotoId = t.ticketPhotoId
    state.ticketPhotoName = t.ticketPhotoName
    state.ticketPhotoType = t.ticketPhotoType
    state.notes = t.notes || ''
    state.verified = t.verified ?? !t.ocrExtracted
    state.ocrExtracted = Boolean(t.ocrExtracted)
    state.shared = Boolean(t.shared)
    costInput.value = t.cost ? t.cost.toFixed(2) : '0.00'
    prizeInput.value = t.prize ? t.prize.toFixed(2) : '0.00'
    ocrProgress.value = 0
    lastOcrRawText.value = ''
    showOcrRawText.value = false
    lastCroppedBlob.value = null
    await nextTick()
    isApplyingAutoFill.value = false

    if (!state.ticketPhoto && t.ticketPhotoId) {
      const attachment = await getLotteryAttachment(t.ticketPhotoId)
      if (attachment?.dataUrl && state.id === t.id) {
        state.ticketPhoto = attachment.dataUrl
      }
    }
  } else {
    resetForm()
  }
}, { immediate: true })

const getKnownNacionalDraws = (): NacionalDrawLookupEntry[] =>
  sorteosStore.lista
    .filter(s => s.juego === 'nacional')
    .map(s => ({
      fecha: s.fecha,
      idSorteoSelae: sorteosStore.officialExtrasById[s.id]?.idSorteoSelae,
      precioDecimo: s.nacional?.precioDecimo
    }))

const ensureOfficialDrawsLoaded = async (): Promise<void> => {
  if (Object.keys(sorteosStore.officialExtrasById).length > 0 || sorteosStore.isSyncingOfficial) {
    return
  }
  try {
    await sorteosStore.cargar()
    const feed = await loadSelaeResultsFeed()
    sorteosStore.officialExtrasById = feed.extrasById
    for (const draw of feed.draws) {
      if (draw.juego !== 'nacional') continue
      const existing = sorteosStore.buscar(draw.juego, draw.fecha)
      if (existing && existing.origen === 'manual') continue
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
  } catch {
    // Ignore offline/network errors; barcode decoder works without draw metadata.
  }
}

watch(isOpen, (open) => {
  if (open) {
    if (!props.initialData) {
      resetForm()
    }
    void ensureOfficialDrawsLoaded()
  }
}, { immediate: true })

// Photo Handling
const openCamera = () => {
  cameraInputRef.value?.click()
}

const openGallery = () => {
  fileInputRef.value?.click()
}

const onFileSelected = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  try {
    isProcessingImage.value = true
    const dataUrl = await fileToDataUrl(file)
    rawImageSrc.value = dataUrl
    isCropperOpen.value = true
  } catch (e) {
    console.error('Error reading image:', e)
    toast.add({ title: 'Error', description: 'No se pudo leer la imagen seleccionada', color: 'error' })
  } finally {
    isProcessingImage.value = false
    input.value = ''
  }
}

const applyScannedBarcode = (scanned: ScannedBarcode, showToast: boolean = true): ParsedBarcodeData => {
  const parsed = parseLotteryBarcode(scanned.rawValue, scanned.format, {
    knownNacionalDraws: getKnownNacionalDraws()
  })
  state.barcode = parsed.barcode
  state.barcodeFormat = parsed.barcodeFormat

  const duplicate = lotteryStore.tickets.find(t => t.id !== state.id && t.barcode === parsed.barcode)
  if (duplicate) {
    toast.add({
      title: 'Código ya registrado',
      description: `Este código coincide con el boleto "${duplicate.title}".`,
      color: 'warning'
    })
  }

  const prevGameDef = getGameById(state.game)
  isApplyingAutoFill.value = true
  if (parsed.game || parsed.numbers) {
    state.ocrExtracted = true
    state.verified = false
  }
  if (parsed.organization) state.organization = parsed.organization
  if (parsed.game) state.game = parsed.game
  if (parsed.gameName) state.gameName = parsed.gameName
  if (parsed.title) state.title = parsed.title
  if (parsed.drawDates && parsed.drawDates.length > 0) {
    state.drawDates = [...parsed.drawDates]
    syncPrimaryDrawDate()
    dateInputValue.value = state.drawDate
  } else if (parsed.drawDate) {
    state.drawDates = [parsed.drawDate]
    state.drawDate = parsed.drawDate
    dateInputValue.value = parsed.drawDate
    multiDateMode.value = false
  }
  if (parsed.cost !== undefined && parsed.cost > 0) {
    state.cost = parsed.cost
    costInput.value = parsed.cost.toFixed(2)
  } else if (parsed.game && !isEditing.value) {
    if (state.cost === prevGameDef.defaultCost || costInput.value === prevGameDef.defaultCost.toFixed(2)) {
      const nextDefault = getGameById(parsed.game).defaultCost
      state.cost = nextDefault
      costInput.value = nextDefault.toFixed(2)
    }
  }
  if (parsed.numbers) state.numbers = parsed.numbers
  if (parsed.betsCount) state.betsCount = parsed.betsCount
  void nextTick(() => {
    isApplyingAutoFill.value = false
  })

  if (showToast) {
    toast.add({
      title: 'Código escaneado',
      description: parsed.summary,
      color: 'success'
    })
  }

  return parsed
}

const onBarcodeDetected = (scanned: ScannedBarcode) => {
  applyScannedBarcode(scanned, true)
}

const clearBarcode = () => {
  state.barcode = undefined
  state.barcodeFormat = undefined
}

const runOcrAnalysis = async (source: Blob | string) => {
  try {
    isRunningOcr.value = true
    ocrProgress.value = 0
    const [ocrSettled, barcodeSettled] = await Promise.allSettled([
      recognizeTicketImage(source, (progress) => {
        ocrProgress.value = Math.round(progress * 100)
      }),
      detectBarcodesFromImage(source)
    ])

    const lookupOptions = { knownNacionalDraws: getKnownNacionalDraws() }
    const existingBarcodeData = state.barcode
      ? parseLotteryBarcode(state.barcode, state.barcodeFormat, lookupOptions)
      : null

    const barcodeFound = barcodeSettled.status === 'fulfilled' && barcodeSettled.value.length > 0
    if (barcodeFound && (!state.barcode || (!existingBarcodeData?.game && !existingBarcodeData?.numbers))) {
      applyScannedBarcode(barcodeSettled.value[0]!, false)
    }

    const activeBarcodeData = state.barcode
      ? parseLotteryBarcode(state.barcode, state.barcodeFormat, lookupOptions)
      : null
    const hasStructuredBarcode = Boolean(activeBarcodeData?.game || activeBarcodeData?.numbers)

    const ocrText = ocrSettled.status === 'fulfilled' ? ocrSettled.value : ''
    lastOcrRawText.value = ocrText.trim()

    if (ocrText.trim()) {
      const parsed = parseLotteryTicketText(ocrText)
      const detectedSummary: string[] = []

      isApplyingAutoFill.value = true
      const willApplyGame = parsed.detectedGame && !activeBarcodeData?.game
      const willApplyDrawDate = parsed.detectedDrawDate
        && parsed.drawDates.length > 0
        && !(activeBarcodeData?.drawDates?.length || activeBarcodeData?.drawDate)
      const willApplyCost = parsed.detectedCost
        && parsed.cost !== undefined
        && activeBarcodeData?.cost === undefined
      const willApplyNumbers = parsed.detectedNumbers
        && Boolean(parsed.numbers)
        && !activeBarcodeData?.numbers
      const willApplyBetsCount = parsed.detectedBetsCount
        && Boolean(parsed.betsCount)
        && activeBarcodeData?.betsCount === undefined

      const anyFieldDetected =
        willApplyGame
        || willApplyDrawDate
        || willApplyCost
        || willApplyNumbers
        || willApplyBetsCount

      if (anyFieldDetected) {
        state.ocrExtracted = true
        state.verified = false
      }

      if (willApplyGame) {
        state.organization = parsed.organization
        state.game = parsed.game
        state.gameName = parsed.gameName
        state.title = parsed.title
        detectedSummary.push(parsed.gameName)
      }
      if (willApplyDrawDate) {
        state.drawDates = [...parsed.drawDates]
        syncPrimaryDrawDate()
        dateInputValue.value = state.drawDate
        detectedSummary.push(
          parsed.drawDates.length > 1
            ? `${parsed.drawDates.length} sorteos`
            : parsed.drawDates[0]!
        )
      }
      if (willApplyCost && parsed.cost !== undefined) {
        state.cost = parsed.cost
        costInput.value = parsed.cost.toFixed(2)
        detectedSummary.push(`${parsed.cost.toFixed(2)} €`)
      }
      if (willApplyNumbers && parsed.numbers) {
        state.numbers = parsed.numbers
        detectedSummary.push('números')
      }
      if (willApplyBetsCount && parsed.betsCount) {
        state.betsCount = parsed.betsCount
      }
      await nextTick()
      isApplyingAutoFill.value = false

      if (barcodeFound && hasStructuredBarcode && activeBarcodeData) {
        const extra = detectedSummary.length > 0 ? ` · OCR: ${detectedSummary.join(' · ')}` : ''
        toast.add({
          title: 'Código detectado en la imagen',
          description: `${activeBarcodeData.summary}${extra}`,
          color: 'success'
        })
      } else if (detectedSummary.length > 0) {
        toast.add({
          title: 'Boleto reconocido',
          description: `Detectado: ${detectedSummary.join(' · ')}. Revisa los datos antes de confirmar.`,
          color: 'info'
        })
      } else if (barcodeFound) {
        toast.add({
          title: 'Código detectado en la imagen',
          description: parseLotteryBarcode(barcodeSettled.value[0]!.rawValue, barcodeSettled.value[0]!.format, lookupOptions).summary,
          color: 'success'
        })
      } else {
        toast.add({
          title: 'OCR sin datos claros',
          description: 'No se reconocieron datos fiables del boleto. Puedes revisar el texto leído o completarlos manualmente.',
          color: 'warning'
        })
      }
    } else if (barcodeFound) {
      toast.add({
        title: 'Código detectado en la imagen',
        description: (activeBarcodeData ?? parseLotteryBarcode(barcodeSettled.value[0]!.rawValue, barcodeSettled.value[0]!.format, lookupOptions)).summary,
        color: 'success'
      })
    } else if (ocrSettled.status === 'rejected') {
      console.warn('OCR failed:', ocrSettled.reason)
      toast.add({
        title: 'No se pudo ejecutar el OCR',
        description: 'Comprueba la conexión la primera vez para descargar el idioma español o introduce los datos manualmente.',
        color: 'warning'
      })
    }
  } catch (e) {
    console.warn('OCR error or unsupported:', e)
    toast.add({
      title: 'Error en OCR',
      description: 'No se pudo analizar la imagen del boleto.',
      color: 'warning'
    })
  } finally {
    isRunningOcr.value = false
    ocrProgress.value = 0
  }
}

const triggerRescanOcr = () => {
  const source = lastCroppedBlob.value || state.ticketPhoto
  if (!source) return
  void runOcrAnalysis(source)
}

const onCropConfirm = async (blob: Blob, grayscale: boolean) => {
  try {
    isProcessingImage.value = true
    lastCroppedBlob.value = blob
    const compressed = await compressImageToDataUrl(blob, `ticket-${Date.now()}.jpg`, { grayscale })
    state.ticketPhoto = compressed.dataUrl
    state.ticketPhotoName = compressed.name
    state.ticketPhotoType = compressed.type

    toast.add({
      title: 'Foto guardada',
      description: 'Imagen del boleto optimizada y lista',
      color: 'success'
    })

    // Run barcode + OCR analysis on the uncompressed cropped blob for sharp edges.
    void runOcrAnalysis(blob)
  } catch (e) {
    console.error('Error compressing image:', e)
  } finally {
    isProcessingImage.value = false
  }
}

const removePhoto = () => {
  state.ticketPhoto = undefined
  state.ticketPhotoId = undefined
  state.ticketPhotoName = undefined
  state.ticketPhotoType = undefined
  lastCroppedBlob.value = null
  lastOcrRawText.value = ''
  showOcrRawText.value = false
}

const handleSave = async () => {
  const parsedCost = parseFloat(costInput.value.replace(',', '.')) || 0
  const parsedPrize = parseFloat(prizeInput.value.replace(',', '.')) || 0
  const normalizedDates = normalizeDrawDates(state.drawDates, state.drawDate)
  const finalDates = normalizedDates.length > 0 ? normalizedDates : [getTodayIso()]

  const preservedDrawResults = (() => {
    if (!props.initialData?.drawResults || finalDates.length <= 1) return undefined
    const allowed = new Set(finalDates)
    const next: NonNullable<LotteryTicket['drawResults']> = {}
    for (const [key, value] of Object.entries(props.initialData.drawResults)) {
      if (allowed.has(key)) next[key] = value
    }
    return Object.keys(next).length > 0 ? next : undefined
  })()

  const ticketData: LotteryTicket = {
    id: state.id || uuidv4(),
    title: state.title.trim() || state.gameName || 'Boleto de Lotería',
    organization: state.organization,
    game: state.game,
    gameName: state.gameName,
    date: state.date,
    drawDate: finalDates[0]!,
    drawDates: finalDates.length > 1 ? finalDates : undefined,
    drawResults: preservedDrawResults,
    numbers: state.numbers.trim() || undefined,
    betsCount: state.betsCount || 1,
    barcode: state.barcode?.trim() || undefined,
    barcodeFormat: state.barcodeFormat?.trim() || undefined,
    cost: parsedCost,
    status: state.status,
    prize: state.status === 'won' ? parsedPrize : (state.status === 'refund' ? parsedCost : 0),
    ticketPhoto: state.ticketPhoto,
    ticketPhotoId: state.ticketPhotoId,
    ticketPhotoName: state.ticketPhotoName,
    ticketPhotoType: state.ticketPhotoType,
    notes: state.notes.trim() || undefined,
    verified: state.verified,
    ocrExtracted: state.ocrExtracted,
    shared: state.shared,
    sharedBy: props.initialData?.sharedBy,
    sharedUpdatedBy: props.initialData?.sharedUpdatedBy,
    collected: props.initialData?.collected,
    collectedAt: props.initialData?.collectedAt,
    createdAt: props.initialData?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }

  await lotteryStore.saveTicket(ticketData)
  toast.add({
    title: isEditing.value ? 'Boleto actualizado' : 'Boleto guardado',
    description: `${ticketData.title} guardado con éxito`,
    color: 'success'
  })

  emit('saved', ticketData)
  isOpen.value = false
}
</script>

<template>
  <div>
    <!-- Hidden inputs for Camera and Gallery -->
    <input ref="cameraInputRef" type="file" accept="image/*" capture="environment" class="hidden" @change="onFileSelected" />
    <input ref="fileInputRef" type="file" accept="image/*" class="hidden" @change="onFileSelected" />

    <!-- Cropper Modal -->
    <TicketCropperModal
      v-model:open="isCropperOpen"
      :src="rawImageSrc"
      @confirm="onCropConfirm"
    />

    <!-- Barcode / QR Scanner Modal -->
    <TicketBarcodeScannerModal
      v-model:open="isBarcodeScannerOpen"
      @detected="onBarcodeDetected"
    />

    <Teleport to="body">
      <div v-if="isOpen" data-swipe-lock="true" class="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center sm:p-4">
        <div class="fixed inset-0 bg-gray-900/60 backdrop-blur-xs" @click="isOpen = false" />

        <div class="relative z-10 w-full max-w-full sm:max-w-2xl bg-white dark:bg-gray-900 sm:rounded-3xl shadow-2xl border border-gray-200 dark:border-gray-800 flex flex-col max-h-[100dvh] sm:max-h-[92vh] overflow-x-hidden">
          <!-- Modal Header -->
          <div class="flex items-center justify-between gap-2 p-4 sm:p-5 border-b border-gray-100 dark:border-gray-800">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="size-9 rounded-xl bg-brand-50 dark:bg-brand-950 flex items-center justify-center text-brand-600 dark:text-brand-400 shrink-0">
                <UIcon name="i-heroicons-ticket" class="size-5" />
              </div>
              <div class="min-w-0">
                <h2 class="text-lg font-black text-gray-900 dark:text-white truncate">
                  {{ isEditing ? 'Editar Boleto' : 'Registrar Nuevo Boleto' }}
                </h2>
                <p class="text-xs text-gray-500 dark:text-gray-400">
                  Guarda foto, tipo de sorteo, gastos y premios
                </p>
              </div>
            </div>

            <UButton
              icon="i-heroicons-x-mark"
              color="neutral"
              variant="ghost"
              size="sm"
              aria-label="Cerrar"
              class="shrink-0"
              @click="isOpen = false"
            />
          </div>

          <!-- Modal Scrollable Body -->
          <div class="flex-1 overflow-y-auto overflow-x-hidden min-w-0 p-4 sm:p-6 space-y-5">
            <!-- 1. PHOTO CAPTURE & ATTACHMENT SECTION -->
            <div class="p-4 rounded-2xl bg-brand-50/40 dark:bg-brand-950/20 border border-brand-100 dark:border-brand-900/40 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs font-bold uppercase tracking-wider text-brand-900 dark:text-brand-200 flex items-center gap-1.5">
                  <UIcon name="i-heroicons-camera" class="size-4 text-brand-600 dark:text-brand-400 shrink-0" />
                  Foto del Boleto (Almacenamiento Local)
                </span>
                <span v-if="state.ticketPhoto" class="text-xs text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                  <UIcon name="i-heroicons-check-circle" class="size-4" /> Foto lista
                </span>
              </div>

              <!-- When photo is present: preview & actions -->
              <div v-if="state.ticketPhoto" class="flex flex-col min-[380px]:flex-row items-start min-[380px]:items-center gap-3 sm:gap-4 min-w-0">
                <div class="relative size-20 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 shadow-xs shrink-0">
                  <img :src="state.ticketPhoto" alt="Boleto" class="w-full h-full object-cover">
                </div>
                <div class="space-y-1.5 min-w-0 w-full">
                  <div class="flex flex-wrap items-center gap-2">
                    <UButton
                      type="button"
                      size="xs"
                      color="primary"
                      variant="subtle"
                      icon="i-heroicons-sparkles"
                      :label="isRunningOcr ? `Analizando… ${ocrProgress}%` : 'Re-escanear con OCR'"
                      :loading="isRunningOcr"
                      @click="triggerRescanOcr"
                    />
                    <UButton
                      type="button"
                      size="xs"
                      color="primary"
                      variant="outline"
                      icon="i-heroicons-qr-code"
                      label="Escanear código"
                      @click="isBarcodeScannerOpen = true"
                    />
                    <UButton
                      type="button"
                      size="xs"
                      color="error"
                      variant="ghost"
                      icon="i-heroicons-trash"
                      label="Quitar foto"
                      @click="removePhoto"
                    />
                  </div>
                  <p class="text-[11px] text-gray-500 dark:text-gray-400 text-justify sm:text-left">
                    Guardado seguro en tu navegador en alta calidad.
                  </p>
                </div>
              </div>

              <!-- When no photo yet: Camera, Gallery & Barcode buttons -->
              <div v-else class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  class="flex flex-col items-center justify-center p-3.5 rounded-xl border-2 border-dashed border-brand-300 dark:border-brand-800 bg-white dark:bg-gray-900 hover:bg-brand-50/50 dark:hover:bg-brand-950/40 transition-colors cursor-pointer group"
                  @click="openCamera"
                >
                  <UIcon name="i-heroicons-camera" class="size-6 text-brand-600 dark:text-brand-400 group-hover:scale-110 transition-transform mb-1" />
                  <span class="text-xs font-bold text-gray-800 dark:text-gray-200">Hacer Foto</span>
                  <span class="text-[10px] text-gray-400">Cámara del móvil</span>
                </button>

                <button
                  type="button"
                  class="flex flex-col items-center justify-center p-3.5 rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors cursor-pointer group"
                  @click="openGallery"
                >
                  <UIcon name="i-heroicons-photo" class="size-6 text-gray-500 group-hover:scale-110 transition-transform mb-1" />
                  <span class="text-xs font-bold text-gray-800 dark:text-gray-200">Galería / Archivo</span>
                  <span class="text-[10px] text-gray-400">Seleccionar imagen</span>
                </button>

                <button
                  type="button"
                  class="flex flex-col items-center justify-center p-3.5 rounded-xl border-2 border-dashed border-emerald-300 dark:border-emerald-800 bg-white dark:bg-gray-900 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer group"
                  @click="isBarcodeScannerOpen = true"
                >
                  <UIcon name="i-heroicons-qr-code" class="size-6 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform mb-1" />
                  <span class="text-xs font-bold text-gray-800 dark:text-gray-200">Código de Barras</span>
                  <span class="text-[10px] text-gray-400">Barras o QR local</span>
                </button>
              </div>

              <!-- Collapsible raw OCR text preview -->
              <div v-if="lastOcrRawText" class="pt-1">
                <button
                  type="button"
                  :aria-expanded="showOcrRawText"
                  aria-controls="ticket-ocr-raw-text"
                  class="text-[11px] font-bold text-brand-700 dark:text-brand-300 hover:underline flex items-center gap-1 cursor-pointer"
                  @click="showOcrRawText = !showOcrRawText"
                >
                  <UIcon :name="showOcrRawText ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'" class="size-3.5" />
                  <span>{{ showOcrRawText ? 'Ocultar texto leído por OCR' : 'Ver texto leído por OCR' }}</span>
                </button>
                <pre
                  v-if="showOcrRawText"
                  id="ticket-ocr-raw-text"
                  class="mt-1.5 max-h-36 overflow-auto rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 p-2.5 text-[11px] font-mono text-gray-700 dark:text-gray-300 whitespace-pre-wrap"
                >{{ lastOcrRawText }}</pre>
              </div>

              <!-- Detected Barcode / QR Badge -->
              <div
                v-if="state.barcode"
                class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-emerald-200 dark:border-emerald-800/60 text-xs"
              >
                <div class="flex items-center gap-2 min-w-0">
                  <UIcon name="i-heroicons-qr-code" class="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span class="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 font-bold text-[10px] shrink-0">
                    {{ formatBarcodeTypeLabel(state.barcodeFormat) }}
                  </span>
                  <span class="font-mono text-gray-800 dark:text-gray-200 truncate">
                    {{ state.barcode }}
                  </span>
                </div>
                <UButton
                  type="button"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-heroicons-x-mark"
                  title="Quitar código"
                  aria-label="Quitar código"
                  @click="clearBarcode"
                />
              </div>
            </div>

            <!-- 2. ORGANIZATION SELECTOR (ONLAE / ONCE / OTROS) -->
            <div class="space-y-1.5">
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Organización de Lotería
              </label>
              <div class="grid grid-cols-3 gap-2">
                <!-- ONLAE -->
                <button
                  type="button"
                  class="min-w-0 p-2 sm:p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center gap-1"
                  :class="state.organization === 'onlae'
                    ? 'bg-blue-50 dark:bg-blue-950/50 border-brand-600 text-brand-900 dark:text-brand-100 font-bold ring-2 ring-brand-500/20'
                    : 'border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800/50 text-gray-700 dark:text-gray-300'"
                  @click="state.organization = 'onlae'"
                >
                  <UIcon name="i-heroicons-building-library" class="size-5 text-blue-600 shrink-0" />
                  <span class="text-xs leading-none">ONLAE</span>
                  <span class="text-[10px] opacity-70 leading-tight break-words max-w-full">Loterías Estado</span>
                </button>

                <!-- ONCE -->
                <button
                  type="button"
                  class="min-w-0 p-2 sm:p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center gap-1"
                  :class="state.organization === 'once'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-600 text-emerald-900 dark:text-emerald-100 font-bold ring-2 ring-emerald-500/20'
                    : 'border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800/50 text-gray-700 dark:text-gray-300'"
                  @click="state.organization = 'once'"
                >
                  <UIcon name="i-heroicons-sparkles" class="size-5 text-emerald-600 shrink-0" />
                  <span class="text-xs leading-none">ONCE</span>
                  <span class="text-[10px] opacity-70 leading-tight break-words max-w-full">Cupones / Rascas</span>
                </button>

                <!-- OTROS -->
                <button
                  type="button"
                  class="min-w-0 p-2 sm:p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center gap-1"
                  :class="state.organization === 'otros'
                    ? 'bg-purple-50 dark:bg-purple-950/50 border-purple-600 text-purple-900 dark:text-purple-100 font-bold ring-2 ring-purple-500/20'
                    : 'border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800/50 text-gray-700 dark:text-gray-300'"
                  @click="state.organization = 'otros'"
                >
                  <UIcon name="i-heroicons-puzzle-piece" class="size-5 text-purple-600 shrink-0" />
                  <span class="text-xs leading-none">Otros</span>
                  <span class="text-[10px] opacity-70 leading-tight break-words max-w-full">Rifas / Catalunya</span>
                </button>
              </div>
            </div>

            <!-- 3. GAME SELECTOR & DRAW DATES -->
            <div class="space-y-4 min-w-0">
              <!-- Game Selection -->
              <div class="space-y-1.5 min-w-0">
                <label for="ticket-game-select" class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                  Tipo de Juego
                </label>
                <select
                  id="ticket-game-select"
                  v-model="state.game"
                  class="w-full min-w-0 max-w-full min-h-11 px-3 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-sm font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
                >
                  <option v-for="g in gamesList" :key="g.id" :value="g.id">
                    {{ g.name }}
                  </option>
                </select>
              </div>

              <!-- Draw Dates (Single or Multi-date) -->
              <fieldset class="min-w-0 w-full max-w-full space-y-2.5 p-3.5 rounded-2xl bg-gray-50/80 dark:bg-gray-800/40 border border-gray-200 dark:border-gray-800">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <legend class="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    {{ state.drawDates.length > 1 ? `Fechas del Sorteo (${state.drawDates.length})` : 'Fecha del Sorteo' }}
                  </legend>

                  <div class="flex flex-wrap items-center gap-1.5">
                    <button
                      v-if="supportsMultiDraw"
                      type="button"
                      class="px-2 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer"
                      @click="applyFullWeekPreset"
                    >
                      Semana completa
                    </button>
                    <button
                      v-if="state.drawDates.length > 1"
                      type="button"
                      class="px-2 py-1 rounded-lg text-[11px] font-bold bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                      @click="collapseToSingleDrawDate"
                    >
                      Solo 1 sorteo
                    </button>
                  </div>
                </div>

                <!-- Date input + Add date action -->
                <div class="flex flex-col sm:flex-row sm:items-stretch gap-2 w-full min-w-0">
                  <label for="ticket-draw-date-input" class="sr-only">Seleccionar fecha de sorteo</label>
                  <input
                    id="ticket-draw-date-input"
                    :value="dateInputValue"
                    type="date"
                    class="w-full min-w-0 max-w-full sm:flex-1 min-h-11 px-3 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-sm font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
                    @input="onPrimaryDateInputChange"
                    @change="onPrimaryDateInputChange"
                  >
                  <UButton
                    v-if="!multiDateMode && state.drawDates.length === 1"
                    type="button"
                    size="sm"
                    color="primary"
                    variant="subtle"
                    icon="i-heroicons-plus"
                    label="Añadir fecha"
                    class="w-full sm:w-auto justify-center min-h-11 shrink-0"
                    @click="enableMultiDateMode"
                  />
                  <UButton
                    v-else
                    type="button"
                    size="sm"
                    color="primary"
                    variant="subtle"
                    icon="i-heroicons-plus"
                    label="Añadir"
                    class="w-full sm:w-auto justify-center min-h-11 shrink-0"
                    @click="addDrawDate()"
                  />
                </div>

                <!-- Quick upcoming draw day chips for multi-draw games -->
                <div v-if="supportsMultiDraw && upcomingDrawOptions.length > 0" class="space-y-1.5 min-w-0">
                  <span class="block text-[11px] font-medium text-gray-500 dark:text-gray-400 text-justify sm:text-left">
                    Próximos sorteos de {{ currentGameDef.shortName }} (pulsa para marcar o desmarcar):
                  </span>
                  <div class="grid grid-cols-2 min-[420px]:grid-cols-3 sm:flex sm:flex-wrap gap-1.5 w-full">
                    <button
                      v-for="optionDate in upcomingDrawOptions"
                      :key="`opt-${optionDate}`"
                      type="button"
                      :aria-pressed="state.drawDates.includes(optionDate)"
                      class="min-w-0 px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer text-center"
                      :class="state.drawDates.includes(optionDate)
                        ? 'bg-brand-600 text-white border-brand-600 shadow-xs'
                        : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800'"
                      @click="toggleUpcomingDrawDate(optionDate)"
                    >
                      {{ formatShortDrawDate(optionDate) }}
                    </button>
                  </div>
                </div>

                <!-- Selected draw dates chips (shown when multiple dates selected) -->
                <div v-if="state.drawDates.length > 1" class="flex flex-wrap gap-1.5 pt-1">
                  <span
                    v-for="selectedDate in state.drawDates"
                    :key="`sel-${selectedDate}`"
                    class="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-900 dark:text-indigo-200 text-xs font-bold"
                  >
                    <span>{{ formatShortDrawDate(selectedDate, true) }}</span>
                    <button
                      type="button"
                      :disabled="state.drawDates.length <= 1"
                      :aria-label="`Quitar fecha ${selectedDate}`"
                      class="size-5 rounded-full inline-flex items-center justify-center hover:bg-indigo-200/80 dark:hover:bg-indigo-900 disabled:opacity-40 cursor-pointer"
                      @click="removeDrawDate(selectedDate)"
                    >
                      <UIcon name="i-heroicons-x-mark" class="size-3.5" />
                    </button>
                  </span>
                </div>
              </fieldset>
            </div>

            <!-- 4. TITLE / DESCRIPTION -->
            <div class="space-y-1.5 min-w-0">
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Título o Identificador
              </label>
              <input
                v-model="state.title"
                type="text"
                placeholder="Ej. Euromillones 2 apuestas, Décimo Navidad 84920..."
                class="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
              />
            </div>

            <!-- 5. PLAYED NUMBERS & COMBINATIONS -->
            <div class="space-y-2 min-w-0">
              <label for="ticket-numbers-input" class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                {{ state.game === 'nacional' ? 'Número de Décimo (5 cifras) · Fracción y Serie' : 'Combinación / Números Jugados (Opcional)' }}
              </label>
              <textarea
                id="ticket-numbers-input"
                v-model="state.numbers"
                :rows="state.numbers.includes('\n') ? Math.min(6, state.numbers.split('\n').length) : 2"
                :placeholder="state.game === 'nacional' ? 'Ej: 54201 Fracción 3 Serie 2' : 'Ej: 04 15 23 38 42 (R: 5) o Número 74821 Serie 04 Frac 2'"
                class="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-sm font-mono text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none [field-sizing:content] min-h-[2.75rem] max-h-40 resize-y"
              />
              <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                <USwitch
                  v-model="state.verified"
                  label="Números y fecha verificados manualmente"
                />
                <span v-if="state.ocrExtracted && !state.verified" class="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  {{ lastOcrRawText ? 'Pendiente de revisar (OCR)' : 'Extraído del código · revisar' }}
                </span>
              </div>
            </div>

            <!-- 6. GASTO (COST) & APUESTAS -->
            <div class="space-y-2 min-w-0">
              <div v-if="state.game === 'nacional'" class="flex flex-wrap items-center gap-1.5">
                <span class="text-[11px] font-bold text-gray-500 dark:text-gray-400 mr-1">
                  Importe habitual:
                </span>
                <button
                  v-for="preset in [{ label: 'Jueves 3 €', price: 3 }, { label: 'Sábado 6 €', price: 6 }, { label: 'Especial 12 €', price: 12 }, { label: 'Extra 15 €', price: 15 }, { label: 'Navidad/Niño 20 €', price: 20 }]"
                  :key="preset.price"
                  type="button"
                  class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-50 dark:bg-blue-950/50 text-brand-700 dark:text-brand-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors cursor-pointer"
                  @click="applyNationalTicketUnitPrice(preset.price)"
                >
                  {{ preset.label }}
                </button>
              </div>

              <div class="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3 sm:gap-4">
                <div class="space-y-1.5 min-w-0">
                  <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    Gasto (€)
                  </label>
                  <div class="relative">
                    <input
                      v-model="costInput"
                      type="text"
                      inputmode="decimal"
                      placeholder="1.00"
                      class="w-full min-w-0 pl-3 pr-8 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-base font-black text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
                    >
                    <span class="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold">€</span>
                  </div>
                </div>

                <div class="space-y-1.5 min-w-0">
                  <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    {{ state.game === 'nacional' ? 'Nº Décimos' : 'Nº Apuestas' }}
                  </label>
                  <input
                    v-model.number="state.betsCount"
                    type="number"
                    min="1"
                    max="100"
                    class="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-base font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none"
                  >
                </div>
              </div>
            </div>

            <!-- 7. STATUS & PREMIOS -->
            <div class="p-4 rounded-2xl bg-gray-50 dark:bg-gray-800/40 border border-gray-200 dark:border-gray-800 space-y-3">
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Estado del Sorteo y Premio
              </label>

              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  class="p-2 rounded-xl border text-center text-xs font-bold cursor-pointer transition-all"
                  :class="state.status === 'pending'
                    ? 'bg-blue-100 border-blue-500 text-blue-900 dark:bg-blue-900/60 dark:text-blue-100'
                    : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'"
                  @click="state.status = 'pending'"
                >
                  Pendiente
                </button>

                <button
                  type="button"
                  class="p-2 rounded-xl border text-center text-xs font-bold cursor-pointer transition-all"
                  :class="state.status === 'won'
                    ? 'bg-emerald-100 border-emerald-500 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-100'
                    : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'"
                  @click="state.status = 'won'"
                >
                  Premiado
                </button>

                <button
                  type="button"
                  class="p-2 rounded-xl border text-center text-xs font-bold cursor-pointer transition-all"
                  :class="state.status === 'refund'
                    ? 'bg-cyan-100 border-cyan-500 text-cyan-900 dark:bg-cyan-900/60 dark:text-cyan-100'
                    : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'"
                  @click="state.status = 'refund'"
                >
                  Reintegro
                </button>

                <button
                  type="button"
                  class="p-2 rounded-xl border text-center text-xs font-bold cursor-pointer transition-all"
                  :class="state.status === 'lost'
                    ? 'bg-rose-100 border-rose-500 text-rose-900 dark:bg-rose-900/60 dark:text-rose-100'
                    : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'"
                  @click="state.status = 'lost'"
                >
                  No Premiado
                </button>
              </div>

              <!-- Prize input if won or refund -->
              <div v-if="state.status === 'won'" class="pt-2">
                <label class="block text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase">
                  Premio Obtenido (€)
                </label>
                <div class="relative mt-1">
                  <input
                    v-model="prizeInput"
                    type="text"
                    inputmode="decimal"
                    placeholder="0.00"
                    class="w-full pl-3 pr-8 py-2 rounded-xl bg-white dark:bg-gray-900 border border-emerald-400 dark:border-emerald-600 text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <span class="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold">€</span>
                </div>
              </div>
            </div>

            <!-- 7B. SHARED TICKET (GOOGLE DRIVE GROUP SYNC) -->
            <div
              class="p-4 rounded-2xl border transition-colors space-y-2.5"
              :class="state.shared
                ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/70'
                : 'bg-gray-50 dark:bg-gray-800/40 border-gray-200 dark:border-gray-800'"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="flex items-start gap-2.5 min-w-0">
                  <div
                    class="size-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                    :class="state.shared
                      ? 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300'
                      : 'bg-gray-200/70 dark:bg-gray-700/60 text-gray-500 dark:text-gray-400'"
                  >
                    <UIcon name="i-heroicons-user-group" class="size-4" />
                  </div>
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-xs font-bold text-gray-900 dark:text-white">
                        Compartir boleto en grupo (Google Drive)
                      </span>
                      <span
                        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold"
                        :class="state.shared
                          ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/70 dark:text-indigo-200'
                          : 'bg-gray-200/80 text-gray-600 dark:bg-gray-700 dark:text-gray-300'"
                      >
                        <UIcon
                          :name="state.shared ? 'i-heroicons-user-group' : 'i-heroicons-lock-closed'"
                          class="size-3"
                        />
                        {{ state.shared ? 'Compartido' : 'Privado (solo este dispositivo)' }}
                      </span>
                    </div>
                    <p class="text-[11px] text-gray-500 dark:text-gray-400 mt-1 leading-relaxed text-justify sm:text-left">
                      Solo los boletos marcados como compartidos se sincronizan con otros usuarios; los demás permanecen privados en este dispositivo.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  :aria-checked="state.shared"
                  aria-label="Compartir boleto en grupo (Google Drive)"
                  class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 dark:focus:ring-offset-gray-900"
                  :class="state.shared ? 'bg-indigo-600 dark:bg-indigo-500' : 'bg-gray-300 dark:bg-gray-600'"
                  @click="state.shared = !state.shared"
                >
                  <span
                    class="inline-block size-4 transform rounded-full bg-white shadow-xs transition-transform"
                    :class="state.shared ? 'translate-x-6' : 'translate-x-1'"
                  />
                </button>
              </div>
            </div>

            <!-- 8. NOTES -->
            <div class="space-y-1.5">
              <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                Notas adicionales (Opcional)
              </label>
              <textarea
                v-model="state.notes"
                rows="2"
                placeholder="Lugar de compra, administración, peña, etc."
                class="w-full px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>

          <!-- Modal Footer -->
          <div class="p-4 sm:p-5 border-t border-gray-100 dark:border-gray-800 flex items-center justify-end gap-3">
            <UButton color="neutral" variant="ghost" label="Cancelar" @click="isOpen = false" />
            <UButton
              color="primary"
              icon="i-heroicons-check"
              :loading="isProcessingImage"
              :label="isEditing ? 'Guardar Cambios' : 'Añadir Boleto'"
              @click="handleSave"
            />
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
