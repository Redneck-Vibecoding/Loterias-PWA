<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useTicketVerification } from '~/composables/useTicketVerification'
import type { DatosSorteoNacional, JuegoComprobable, PremioCategoria, Sorteo } from '~/types/sorteo'
import { idSorteo } from '~/utils/comprobacion/comprobar'
import { NACIONAL_PRIZE_PRESETS, REGLAS, type NacionalDrawPresetKey } from '~/utils/comprobacion/reglas'
import { validarSorteo } from '~/utils/comprobacion/validar'

const props = defineProps<{
  initialDraw?: Sorteo | null
  prefillGame?: JuegoComprobable | null
  prefillDate?: string | null
}>()

const emit = defineEmits<{
  (e: 'saved', sorteo: Sorteo): void
  (e: 'cancel'): void
}>()

const { saveDrawResult } = useTicketVerification()
const toast = useToast()

const GAME_OPTIONS: { value: JuegoComprobable, label: string }[] = [
  { value: 'primitiva', label: 'La Primitiva' },
  { value: 'bonoloto', label: 'Bonoloto' },
  { value: 'euromillones', label: 'Euromillones' },
  { value: 'nacional', label: 'Lotería Nacional' }
]

const selectedGame = ref<JuegoComprobable>('primitiva')
const drawDate = ref<string>(new Date().toISOString().slice(0, 10))
const mainNumbers = ref<string[]>(['', '', '', '', '', ''])
const stars = ref<string[]>(['', ''])
const complementary = ref<string>('')
const refundNumber = ref<string>('')

// Lotería Nacional fields
const nationalTipoSorteo = ref<string>('')
const nationalFirstPrize = ref<string>('')
const nationalSecondPrize = ref<string>('')
const nationalThirdPrize = ref<string>('')
const nationalFourthPrizesText = ref<string>('')
const nationalFifthPrizesText = ref<string>('')
const nationalPedreasText = ref<string>('')
const nationalSpecialFrac = ref<string>('')
const nationalSpecialSerie = ref<string>('')
const nationalExtraRefunds = ref<string[]>(['', ''])
const nationalExtr4Text = ref<string>('')
const nationalExtr3Text = ref<string>('')
const nationalExtr2Text = ref<string>('')
const nationalTicketPrice = ref<string>('6')

const prizeInputs = ref<Record<string, string>>({})
const validationErrors = ref<string[]>([])
const isSaving = ref(false)

const activeRule = computed(() => REGLAS[selectedGame.value])

const prizeCategories = computed(() => {
  const rows = activeRule.value.categorias.map(c => ({
    id: c.id,
    label: c.etiqueta
  }))
  if (activeRule.value.reintegro) {
    const defaultRefund = selectedGame.value === 'nacional'
      ? (parseOptionalDecimal(nationalTicketPrice.value) ?? activeRule.value.importeReintegro ?? 6)
      : activeRule.value.importeReintegro
    const formattedRefund = typeof defaultRefund === 'number' && !Number.isNaN(defaultRefund)
      ? defaultRefund.toFixed(2)
      : '—'
    rows.push({
      id: 'reintegro',
      label: `Reintegro (${formattedRefund} € por defecto)`
    })
  }
  return rows
})

const resetPrizeInputs = (existingPrizes?: PremioCategoria[]) => {
  const next: Record<string, string> = {}
  for (const cat of prizeCategories.value) {
    const found = existingPrizes?.find(p => p.categoria === cat.id)
    if (found && found.importe !== null && found.importe !== undefined) {
      next[cat.id] = String(found.importe)
    } else if (cat.id === 'reintegro' && activeRule.value.importeReintegro !== undefined) {
      const defaultRefund = selectedGame.value === 'nacional'
        ? (parseOptionalDecimal(nationalTicketPrice.value) ?? activeRule.value.importeReintegro)
        : activeRule.value.importeReintegro
      next[cat.id] = typeof defaultRefund === 'number' && !Number.isNaN(defaultRefund)
        ? String(defaultRefund)
        : ''
    } else {
      next[cat.id] = ''
    }
  }
  prizeInputs.value = next
}

const applyNationalPreset = (presetKey: NacionalDrawPresetKey) => {
  const preset = NACIONAL_PRIZE_PRESETS[presetKey]
  nationalTipoSorteo.value = presetKey
  nationalTicketPrice.value = String(preset.precioDecimo)
  const next: Record<string, string> = {}
  for (const cat of prizeCategories.value) {
    const amount = preset.premios[cat.id]
    next[cat.id] = amount !== undefined ? String(amount) : ''
  }
  prizeInputs.value = next
}

const syncFieldsForGame = (game: JuegoComprobable, existing?: Sorteo | null) => {
  if (game === 'nacional') {
    const nat = existing?.nacional
    nationalTipoSorteo.value = nat?.tipoSorteo ?? ''
    nationalFirstPrize.value = nat?.primerPremio ?? ''
    nationalSecondPrize.value = nat?.segundoPremio ?? ''
    nationalThirdPrize.value = nat?.tercerPremio ?? ''
    nationalFourthPrizesText.value = (nat?.cuartosPremios ?? []).join(', ')
    nationalFifthPrizesText.value = (nat?.quintosPremios ?? []).join(', ')
    nationalPedreasText.value = (nat?.pedreas ?? []).join(', ')
    nationalSpecialFrac.value = nat?.fraccionEspecial !== undefined ? String(nat.fraccionEspecial) : ''
    nationalSpecialSerie.value = nat?.serieEspecial !== undefined ? String(nat.serieEspecial) : ''
    const p1LastDigit = nat?.primerPremio && /^\d{5}$/.test(nat.primerPremio)
      ? Number(nat.primerPremio.slice(-1))
      : undefined
    const extras = (nat?.reintegros ?? []).filter(r => r !== p1LastDigit)
    nationalExtraRefunds.value = [
      extras[0] !== undefined ? String(extras[0]) : '',
      extras[1] !== undefined ? String(extras[1]) : ''
    ]
    nationalExtr4Text.value = (nat?.extracciones4 ?? []).join(', ')
    nationalExtr3Text.value = (nat?.extracciones3 ?? []).join(', ')
    nationalExtr2Text.value = (nat?.extracciones2 ?? []).join(', ')
    nationalTicketPrice.value = nat?.precioDecimo !== undefined ? String(nat.precioDecimo) : '6'
    mainNumbers.value = []
    stars.value = []
    complementary.value = ''
    refundNumber.value = ''
    resetPrizeInputs(existing?.premios)
    validationErrors.value = []
    return
  }

  const count = REGLAS[game].numeros.cantidad
  mainNumbers.value = Array.from({ length: count }, (_, idx) => {
    const val = existing?.numeros?.[idx]
    return val !== undefined ? String(val) : ''
  })

  if (REGLAS[game].estrellas) {
    const starCount = REGLAS[game].estrellas!.cantidad
    stars.value = Array.from({ length: starCount }, (_, idx) => {
      const val = existing?.estrellas?.[idx]
      return val !== undefined ? String(val) : ''
    })
  } else {
    stars.value = []
  }

  complementary.value = existing?.complementario !== undefined ? String(existing.complementario) : ''
  refundNumber.value = existing?.reintegro !== undefined ? String(existing.reintegro) : ''
  resetPrizeInputs(existing?.premios)
  validationErrors.value = []
}

watch(
  () => props.initialDraw,
  (draw) => {
    if (draw) {
      selectedGame.value = draw.juego
      drawDate.value = draw.fecha
      syncFieldsForGame(draw.juego, draw)
    } else {
      const targetGame = props.prefillGame || selectedGame.value
      selectedGame.value = targetGame
      if (props.prefillDate) drawDate.value = props.prefillDate
      syncFieldsForGame(targetGame, null)
    }
  },
  { immediate: true }
)

watch(
  () => [props.prefillGame, props.prefillDate] as const,
  ([game, date]) => {
    if (props.initialDraw) return
    if (game) {
      selectedGame.value = game
      syncFieldsForGame(game, null)
    }
    if (date) {
      drawDate.value = date
    }
  }
)

watch(selectedGame, (game, prevGame) => {
  if (game !== prevGame && !props.initialDraw) {
    syncFieldsForGame(game, null)
  }
})

const parseOptionalInt = (raw: string | number | null | undefined): number | undefined => {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return undefined
  if (!/^-?\d+$/.test(trimmed)) return Number.NaN
  return Number.parseInt(trimmed, 10)
}

const parseOptionalDecimal = (raw: string | number | null | undefined): number | null => {
  const trimmed = String(raw ?? '').trim().replace(',', '.')
  if (!trimmed) return null
  const val = Number(trimmed)
  return Number.isFinite(val) && val >= 0 ? val : Number.NaN
}

const parseExtractionTokens = (raw: string): string[] => {
  return raw
    .split(/[\s,;]+/)
    .map(token => token.trim())
    .filter(Boolean)
}

const handleSubmit = async () => {
  validationErrors.value = []
  const errors: string[] = []

  if (!/^\d{4}-\d{2}-\d{2}$/.test(drawDate.value)) {
    errors.push('Selecciona una fecha válida (YYYY-MM-DD).')
  }

  const premios: PremioCategoria[] = []
  for (const cat of prizeCategories.value) {
    const raw = prizeInputs.value[cat.id] ?? ''
    const amount = parseOptionalDecimal(raw)
    if (Number.isNaN(amount)) {
      errors.push(`Importe inválido en categoría "${cat.label}".`)
      continue
    }
    premios.push({
      categoria: cat.id,
      importe: amount
    })
  }

  let candidate: Sorteo
  if (selectedGame.value === 'nacional') {
    const p1 = nationalFirstPrize.value.trim()
    const p2 = nationalSecondPrize.value.trim()
    const p3 = nationalThirdPrize.value.trim()
    const parsedPrice = parseOptionalDecimal(nationalTicketPrice.value)
    if (Number.isNaN(parsedPrice)) {
      errors.push('Precio por décimo inválido.')
    }

    const extraRefunds: number[] = []
    for (const rawRef of nationalExtraRefunds.value) {
      const parsed = parseOptionalInt(rawRef)
      if (parsed !== undefined) extraRefunds.push(parsed)
    }

    const combinedRefunds = Array.from(new Set([
      ...(/^\d{5}$/.test(p1) ? [Number(p1.slice(-1))] : []),
      ...extraRefunds
    ]))

    const inferredTipoSorteo = nationalTipoSorteo.value
      || (drawDate.value.endsWith('-12-22') ? 'navidad' : (drawDate.value.endsWith('-01-06') ? 'nino' : undefined))
    const cuartosPremios = parseExtractionTokens(nationalFourthPrizesText.value)
    const quintosPremios = parseExtractionTokens(nationalFifthPrizesText.value)
    const pedreas = parseExtractionTokens(nationalPedreasText.value)

    const nationalData: DatosSorteoNacional = {
      ...(inferredTipoSorteo ? { tipoSorteo: inferredTipoSorteo } : {}),
      primerPremio: p1,
      segundoPremio: p2 || undefined,
      ...(p3 ? { tercerPremio: p3 } : {}),
      ...(cuartosPremios.length > 0 ? { cuartosPremios } : {}),
      ...(quintosPremios.length > 0 ? { quintosPremios } : {}),
      ...(pedreas.length > 0 ? { pedreas } : {}),
      fraccionEspecial: parseOptionalInt(nationalSpecialFrac.value),
      serieEspecial: parseOptionalInt(nationalSpecialSerie.value),
      extracciones4: parseExtractionTokens(nationalExtr4Text.value),
      extracciones3: parseExtractionTokens(nationalExtr3Text.value),
      extracciones2: parseExtractionTokens(nationalExtr2Text.value),
      reintegros: combinedRefunds,
      precioDecimo: parsedPrice && !Number.isNaN(parsedPrice) ? parsedPrice : undefined
    }

    candidate = {
      id: idSorteo(selectedGame.value, drawDate.value),
      juego: 'nacional',
      fecha: drawDate.value,
      numeros: [
        ...(/^\d{5}$/.test(p1) ? [Number(p1)] : []),
        ...(/^\d{5}$/.test(p2) ? [Number(p2)] : []),
        ...(/^\d{5}$/.test(p3) ? [Number(p3)] : [])
      ],
      nacional: nationalData,
      premios,
      origen: 'manual',
      actualizadoEn: new Date().toISOString()
    }
  } else {
    const parsedNums = mainNumbers.value.map(v => parseOptionalInt(v))
    const numericNums = parsedNums.filter((n): n is number => n !== undefined)

    const parsedStars = activeRule.value.estrellas
      ? stars.value.map(v => parseOptionalInt(v)).filter((n): n is number => n !== undefined)
      : undefined

    const parsedComp = activeRule.value.complementario
      ? parseOptionalInt(complementary.value)
      : undefined

    const parsedRefund = activeRule.value.reintegro
      ? parseOptionalInt(refundNumber.value)
      : undefined

    candidate = {
      id: idSorteo(selectedGame.value, drawDate.value),
      juego: selectedGame.value,
      fecha: drawDate.value,
      numeros: numericNums,
      complementario: parsedComp,
      reintegro: parsedRefund,
      estrellas: parsedStars,
      premios,
      origen: 'manual',
      actualizadoEn: new Date().toISOString()
    }
  }

  errors.push(...validarSorteo(candidate, activeRule.value))

  if (errors.length > 0) {
    validationErrors.value = errors
    return
  }

  isSaving.value = true
  try {
    const res = await saveDrawResult({
      juego: candidate.juego,
      fecha: candidate.fecha,
      numeros: candidate.numeros,
      complementario: candidate.complementario,
      reintegro: candidate.reintegro,
      estrellas: candidate.estrellas,
      nacional: candidate.nacional,
      premios: candidate.premios,
      origen: 'manual'
    })

    if (!res.ok || !res.sorteo) {
      validationErrors.value = res.errors
      return
    }

    toast.add({
      title: 'Sorteo guardado',
      description: `Resultado de ${GAME_OPTIONS.find(g => g.value === res.sorteo!.juego)?.label} (${res.sorteo.fecha}) guardado correctamente.`,
      color: 'success'
    })
    emit('saved', res.sorteo)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <form class="space-y-5 w-full min-w-0 max-w-full" @submit.prevent="handleSubmit">
    <!-- Game & Date -->
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div class="space-y-1.5 min-w-0">
        <label class="block text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
          Juego SELAE
        </label>
        <select
          v-model="selectedGame"
          :disabled="Boolean(initialDraw)"
          class="w-full min-w-0 max-w-full min-h-11 px-3 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-60"
        >
          <option v-for="opt in GAME_OPTIONS" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>
      </div>

      <div class="space-y-1.5 min-w-0">
        <label class="block text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
          Fecha del Sorteo
        </label>
        <input
          v-model="drawDate"
          type="date"
          :disabled="Boolean(initialDraw)"
          class="w-full min-w-0 max-w-full min-h-11 px-3 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-60"
        >
      </div>
    </div>

    <!-- Main Winning Numbers: Lotería Nacional vs Standard SELAE -->
    <div v-if="selectedGame === 'nacional'" class="p-4 rounded-2xl bg-blue-50/50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-xs font-bold uppercase tracking-wide text-brand-900 dark:text-brand-200">
          Resultados oficiales de Lotería Nacional
        </span>
        <div class="flex flex-wrap items-center gap-1.5">
          <UButton
            type="button"
            size="xs"
            color="primary"
            variant="subtle"
            label="Plantilla Jueves (3 €)"
            @click="applyNationalPreset('jueves')"
          />
          <UButton
            type="button"
            size="xs"
            color="primary"
            variant="subtle"
            label="Plantilla Sábado (6 €)"
            @click="applyNationalPreset('sabado')"
          />
          <UButton
            type="button"
            size="xs"
            color="neutral"
            variant="outline"
            label="Especial (12 €)"
            @click="applyNationalPreset('especial')"
          />
          <UButton
            type="button"
            size="xs"
            color="warning"
            variant="subtle"
            label="Navidad (20 €)"
            @click="applyNationalPreset('navidad')"
          />
          <UButton
            type="button"
            size="xs"
            color="info"
            variant="subtle"
            label="El Niño (20 €)"
            @click="applyNationalPreset('nino')"
          />
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            1º Premio (5 cifras) *
          </label>
          <input
            v-model="nationalFirstPrize"
            type="text"
            inputmode="numeric"
            maxlength="5"
            placeholder="04215"
            class="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-blue-300 dark:border-blue-700 font-mono text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>

        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            2º Premio (5 cifras, opcional)
          </label>
          <input
            v-model="nationalSecondPrize"
            type="text"
            inputmode="numeric"
            maxlength="5"
            placeholder="18902"
            class="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-blue-200 dark:border-blue-800 font-mono text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>

        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            3º Premio (5 cifras, opcional)
          </label>
          <input
            v-model="nationalThirdPrize"
            type="text"
            inputmode="numeric"
            maxlength="5"
            placeholder="65539"
            class="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-indigo-200 dark:border-indigo-800 font-mono text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            4º Premios (5 cifras, opc.)
          </label>
          <input
            v-model="nationalFourthPrizesText"
            type="text"
            placeholder="Ej: 63042, 83256"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-mono text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>

        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            5º Premios (5 cifras, opc.)
          </label>
          <input
            v-model="nationalFifthPrizesText"
            type="text"
            placeholder="Ej: 09445, 42599"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-mono text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>

        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Pedreas (5 cifras, opc.)
          </label>
          <input
            v-model="nationalPedreasText"
            type="text"
            placeholder="Ej: 05054, 12345"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-mono text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Fracción Especial (1-10, opc.)
          </label>
          <input
            v-model="nationalSpecialFrac"
            type="number"
            min="1"
            max="10"
            placeholder="Frac."
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-amber-300 dark:border-amber-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
          >
        </div>

        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Serie Especial (1-999, opc.)
          </label>
          <input
            v-model="nationalSpecialSerie"
            type="number"
            min="1"
            max="999"
            placeholder="Serie"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-amber-300 dark:border-amber-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
          >
        </div>

        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Precio del décimo (€)
          </label>
          <input
            v-model="nationalTicketPrice"
            type="text"
            inputmode="decimal"
            placeholder="6"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>
      </div>

      <div class="space-y-1.5 min-w-0">
        <div class="flex flex-wrap items-center justify-between gap-1">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Reintegros adicionales (0-9)
          </label>
          <span class="text-[11px] text-gray-500 dark:text-gray-400">
            La última cifra del 1º premio se incluye automáticamente.
          </span>
        </div>
        <div class="grid grid-cols-2 gap-3 w-full sm:max-w-xs">
          <input
            v-for="(_, idx) in nationalExtraRefunds"
            :key="`nat-ref-${idx}`"
            v-model="nationalExtraRefunds[idx]"
            type="number"
            min="0"
            max="9"
            :placeholder="`R${idx + 2}`"
            class="w-full min-w-0 text-center px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-cyan-300 dark:border-cyan-700 text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-cyan-500"
          >
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Extracciones de 4 cifras
          </label>
          <input
            v-model="nationalExtr4Text"
            type="text"
            placeholder="Ej: 1234, 5678"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-mono text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>

        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Extracciones de 3 cifras
          </label>
          <input
            v-model="nationalExtr3Text"
            type="text"
            placeholder="Ej: 123, 456, 789"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-mono text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>

        <div class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Extracciones de 2 cifras
          </label>
          <input
            v-model="nationalExtr2Text"
            type="text"
            placeholder="Ej: 12, 34, 56"
            class="w-full min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-mono text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>
      </div>
    </div>

    <!-- Main Winning Numbers -->
    <div v-else class="p-4 rounded-2xl bg-blue-50/50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 space-y-4">
      <div class="min-w-0">
        <span class="block text-xs font-bold uppercase tracking-wide text-brand-900 dark:text-brand-200">
          Combinación ganadora ({{ activeRule.numeros.cantidad }} números entre {{ activeRule.numeros.min }} y {{ activeRule.numeros.max }})
        </span>
        <div class="grid grid-cols-3 sm:grid-cols-6 gap-2 mt-2">
          <input
            v-for="(_, idx) in mainNumbers"
            :key="idx"
            v-model="mainNumbers[idx]"
            type="number"
            :min="activeRule.numeros.min"
            :max="activeRule.numeros.max"
            :placeholder="`N${idx + 1}`"
            class="w-full min-w-0 text-center px-2 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-blue-200 dark:border-blue-800 text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>
      </div>

      <!-- Complementario & Reintegro (Primitiva / Bonoloto) -->
      <div v-if="activeRule.complementario || activeRule.reintegro" class="grid grid-cols-2 gap-4">
        <div v-if="activeRule.complementario" class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Complementario ({{ activeRule.numeros.min }}-{{ activeRule.numeros.max }})
          </label>
          <input
            v-model="complementary"
            type="number"
            :min="activeRule.numeros.min"
            :max="activeRule.numeros.max"
            placeholder="C"
            class="w-full min-w-0 text-center px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-amber-300 dark:border-amber-700 text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
          >
        </div>

        <div v-if="activeRule.reintegro" class="space-y-1 min-w-0">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Reintegro (0-9)
          </label>
          <input
            v-model="refundNumber"
            type="number"
            min="0"
            max="9"
            placeholder="R"
            class="w-full min-w-0 text-center px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-cyan-300 dark:border-cyan-700 text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-cyan-500"
          >
        </div>
      </div>

      <!-- Estrellas (Euromillones) -->
      <div v-if="activeRule.estrellas" class="space-y-1 min-w-0">
        <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
          Estrellas ({{ activeRule.estrellas.cantidad }} entre {{ activeRule.estrellas.min }} y {{ activeRule.estrellas.max }})
        </label>
        <div class="grid grid-cols-2 gap-3 w-full sm:max-w-xs">
          <input
            v-for="(_, idx) in stars"
            :key="idx"
            v-model="stars[idx]"
            type="number"
            :min="activeRule.estrellas.min"
            :max="activeRule.estrellas.max"
            :placeholder="`E${idx + 1}`"
            class="w-full min-w-0 text-center px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-amber-300 dark:border-amber-700 text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
          >
        </div>
      </div>
    </div>

    <!-- Prize Table -->
    <div class="space-y-2.5 min-w-0">
      <div class="flex items-center justify-between">
        <span class="text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
          Tabla de premios por categoría (opcional si aún no se conoce)
        </span>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div
          v-for="cat in prizeCategories"
          :key="cat.id"
          class="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800 min-w-0"
        >
          <span class="text-xs font-bold text-gray-800 dark:text-gray-200 min-w-0 flex-1 break-words">
            {{ cat.label }}
          </span>
          <div class="relative w-28 sm:w-32 shrink-0">
            <input
              v-model="prizeInputs[cat.id]"
              type="text"
              inputmode="decimal"
              placeholder="Sin importe"
              class="w-full min-w-0 pl-2.5 pr-6 py-1.5 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-bold text-right text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
            >
            <span class="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-gray-400 font-bold">€</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Validation Errors -->
    <UAlert
      v-if="validationErrors.length > 0"
      color="error"
      variant="soft"
      icon="i-heroicons-exclamation-triangle"
      title="Revisa los datos del sorteo"
    >
      <template #description>
        <ul class="list-disc list-inside text-xs space-y-0.5 mt-1">
          <li v-for="err in validationErrors" :key="err">{{ err }}</li>
        </ul>
      </template>
    </UAlert>

    <!-- Actions -->
    <div class="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2">
      <UButton
        v-if="initialDraw"
        type="button"
        color="neutral"
        variant="ghost"
        label="Cancelar edición"
        class="w-full sm:w-auto justify-center"
        @click="emit('cancel')"
      />
      <UButton
        type="submit"
        color="primary"
        icon="i-heroicons-check"
        :loading="isSaving"
        :label="initialDraw ? 'Actualizar Sorteo' : 'Guardar Sorteo'"
        class="w-full sm:w-auto justify-center"
      />
    </div>
  </form>
</template>
