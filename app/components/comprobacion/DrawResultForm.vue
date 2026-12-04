<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useTicketVerification } from '~/composables/useTicketVerification'
import type { JuegoComprobable, PremioCategoria, Sorteo } from '~/types/sorteo'
import { idSorteo } from '~/utils/comprobacion/comprobar'
import { REGLAS } from '~/utils/comprobacion/reglas'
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
  { value: 'euromillones', label: 'Euromillones' }
]

const selectedGame = ref<JuegoComprobable>('primitiva')
const drawDate = ref<string>(new Date().toISOString().slice(0, 10))
const mainNumbers = ref<string[]>(['', '', '', '', '', ''])
const stars = ref<string[]>(['', ''])
const complementary = ref<string>('')
const refundNumber = ref<string>('')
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
    rows.push({
      id: 'reintegro',
      label: `Reintegro (${activeRule.value.importeReintegro?.toFixed(2) ?? '—'} € por defecto)`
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
      next[cat.id] = String(activeRule.value.importeReintegro)
    } else {
      next[cat.id] = ''
    }
  }
  prizeInputs.value = next
}

const syncFieldsForGame = (game: JuegoComprobable, existing?: Sorteo | null) => {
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

const parseOptionalInt = (raw: string): number | undefined => {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (!/^-?\d+$/.test(trimmed)) return Number.NaN
  return Number.parseInt(trimmed, 10)
}

const parseOptionalDecimal = (raw: string): number | null => {
  const trimmed = raw.trim().replace(',', '.')
  if (!trimmed) return null
  const val = Number(trimmed)
  return Number.isFinite(val) && val >= 0 ? val : Number.NaN
}

const handleSubmit = async () => {
  validationErrors.value = []
  const errors: string[] = []

  if (!/^\d{4}-\d{2}-\d{2}$/.test(drawDate.value)) {
    errors.push('Selecciona una fecha válida (YYYY-MM-DD).')
  }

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

  const candidate: Sorteo = {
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
  <form class="space-y-5" @submit.prevent="handleSubmit">
    <!-- Game & Date -->
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div class="space-y-1.5">
        <label class="block text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
          Juego SELAE
        </label>
        <select
          v-model="selectedGame"
          :disabled="Boolean(initialDraw)"
          class="w-full px-3 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-60"
        >
          <option v-for="opt in GAME_OPTIONS" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>
      </div>

      <div class="space-y-1.5">
        <label class="block text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
          Fecha del Sorteo
        </label>
        <input
          v-model="drawDate"
          type="date"
          :disabled="Boolean(initialDraw)"
          class="w-full px-3 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-60"
        >
      </div>
    </div>

    <!-- Main Winning Numbers -->
    <div class="p-4 rounded-2xl bg-blue-50/50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 space-y-4">
      <div>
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
            class="w-full text-center px-2 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-blue-200 dark:border-blue-800 text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>
      </div>

      <!-- Complementario & Reintegro (Primitiva / Bonoloto) -->
      <div v-if="activeRule.complementario || activeRule.reintegro" class="grid grid-cols-2 gap-4">
        <div v-if="activeRule.complementario" class="space-y-1">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Complementario ({{ activeRule.numeros.min }}-{{ activeRule.numeros.max }})
          </label>
          <input
            v-model="complementary"
            type="number"
            :min="activeRule.numeros.min"
            :max="activeRule.numeros.max"
            placeholder="C"
            class="w-full text-center px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-amber-300 dark:border-amber-700 text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
          >
        </div>

        <div v-if="activeRule.reintegro" class="space-y-1">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
            Reintegro (0-9)
          </label>
          <input
            v-model="refundNumber"
            type="number"
            min="0"
            max="9"
            placeholder="R"
            class="w-full text-center px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-cyan-300 dark:border-cyan-700 text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-cyan-500"
          >
        </div>
      </div>

      <!-- Estrellas (Euromillones) -->
      <div v-if="activeRule.estrellas" class="space-y-1">
        <label class="block text-xs font-bold text-gray-700 dark:text-gray-300">
          Estrellas ({{ activeRule.estrellas.cantidad }} entre {{ activeRule.estrellas.min }} y {{ activeRule.estrellas.max }})
        </label>
        <div class="grid grid-cols-2 gap-3 max-w-xs">
          <input
            v-for="(_, idx) in stars"
            :key="idx"
            v-model="stars[idx]"
            type="number"
            :min="activeRule.estrellas.min"
            :max="activeRule.estrellas.max"
            :placeholder="`E${idx + 1}`"
            class="w-full text-center px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-amber-300 dark:border-amber-700 text-base font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
          >
        </div>
      </div>
    </div>

    <!-- Prize Table -->
    <div class="space-y-2.5">
      <div class="flex items-center justify-between">
        <span class="text-xs font-bold uppercase tracking-wide text-gray-700 dark:text-gray-300">
          Tabla de premios por categoría (opcional si aún no se conoce)
        </span>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div
          v-for="cat in prizeCategories"
          :key="cat.id"
          class="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800"
        >
          <span class="text-xs font-bold text-gray-800 dark:text-gray-200 shrink-0">
            {{ cat.label }}
          </span>
          <div class="relative w-32">
            <input
              v-model="prizeInputs[cat.id]"
              type="text"
              inputmode="decimal"
              placeholder="Sin importe"
              class="w-full pl-2.5 pr-6 py-1.5 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-bold text-right text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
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
    <div class="flex items-center justify-end gap-2 pt-2">
      <UButton
        v-if="initialDraw"
        type="button"
        color="neutral"
        variant="ghost"
        label="Cancelar edición"
        @click="emit('cancel')"
      />
      <UButton
        type="submit"
        color="primary"
        icon="i-heroicons-check"
        :loading="isSaving"
        :label="initialDraw ? 'Actualizar Sorteo' : 'Guardar Sorteo'"
      />
    </div>
  </form>
</template>
