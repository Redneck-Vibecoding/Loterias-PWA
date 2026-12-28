<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import DrawJsonImport from '~/components/comprobacion/DrawJsonImport.vue'
import DrawResultForm from '~/components/comprobacion/DrawResultForm.vue'
import ProposalsPanel from '~/components/comprobacion/ProposalsPanel.vue'
import { useTicketVerification } from '~/composables/useTicketVerification'
import type { LotteryTicket } from '~/stores/lottery'
import type { JuegoComprobable, Sorteo } from '~/types/sorteo'
import { REGLAS } from '~/utils/comprobacion/reglas'

const {
  draws,
  proposals,
  withoutResult,
  futureCount,
  uncollectedPrizes,
  expiringSoonPrizes,
  isSyncingOfficial,
  isCheckingPrizes,
  isOfflineMode,
  officialUpdatedAt,
  officialExtrasById,
  officialFeedByGame,
  hasPendingVerification,
  pendingVerificationCount,
  initialize,
  syncOfficialResults,
  syncOfficialResultsIfStale,
  applyAutomaticVerification,
  verifyTicketsNow,
  confirmProposal,
  deleteDrawResult,
  markPrizeCollected
} = useTicketVerification()

const toast = useToast()

type ActiveTab = 'proposals' | 'load' | 'history'
const activeTab = ref<ActiveTab>('proposals')
const loadMode = ref<'manual' | 'json'>('manual')

const editingDraw = ref<Sorteo | null>(null)
const prefillGame = ref<JuegoComprobable | null>(null)
const prefillDate = ref<string | null>(null)

const isTicketModalOpen = ref(false)
const ticketToEdit = ref<LotteryTicket | null>(null)

const OFFICIAL_GAME_TABS: { id: JuegoComprobable, code: string, label: string }[] = [
  { id: 'nacional', code: 'LNAC', label: 'Lotería Nacional' },
  { id: 'primitiva', code: 'LAPR', label: 'La Primitiva' },
  { id: 'bonoloto', code: 'BONO', label: 'Bonoloto' },
  { id: 'euromillones', code: 'EMIL', label: 'Euromillones' }
]

const selectedOfficialGame = ref<JuegoComprobable>('nacional')
const selectedOfficialDate = ref<string>('')

const officialDrawsForGame = computed(() => officialFeedByGame.value[selectedOfficialGame.value] ?? [])

watch(
  [selectedOfficialGame, officialDrawsForGame],
  ([newGame, list], prev) => {
    if (!list.length) {
      selectedOfficialDate.value = ''
      return
    }
    const oldGame = prev?.[0]
    if (newGame !== oldGame || !list.some(d => d.fecha === selectedOfficialDate.value)) {
      selectedOfficialDate.value = list[0]!.fecha
    }
  },
  { immediate: true }
)

const selectedOfficialDraw = computed<Sorteo | null>(() => {
  const list = officialDrawsForGame.value
  if (!list.length) return null
  return list.find(d => d.fecha === selectedOfficialDate.value) ?? list[0] ?? null
})

const selectedOfficialMeta = computed(() => {
  if (!selectedOfficialDraw.value) return undefined
  return officialExtrasById.value[selectedOfficialDraw.value.id]
})

const formattedUpdatedAt = computed(() => {
  if (!officialUpdatedAt.value) return null
  const parsed = new Date(officialUpdatedAt.value)
  if (Number.isNaN(parsed.getTime())) return officialUpdatedAt.value
  return parsed.toLocaleString('es-ES', {
    dateStyle: 'short',
    timeStyle: 'short'
  })
})

const formatDrawOptionLabel = (draw: Sorteo, idx: number): string => {
  const meta = officialExtrasById.value[draw.id]
  const partes = [draw.fecha]
  if (meta?.diaSemana) partes.push(meta.diaSemana)
  if (draw.juego === 'nacional' && meta?.tipoSorteo) {
    partes.push(meta.tipoSorteo)
  }
  if (idx === 0) partes.push('Más reciente')
  return partes.join(' · ')
}

const getOfficialPrizeLabel = (game: JuegoComprobable, categoria: string): string => {
  if (categoria === 'reintegro') return 'Reintegro'
  const regla = REGLAS[game].categorias.find(c => c.id === categoria)
  return regla ? regla.etiqueta : `Cat. ${categoria}`
}

const formatEuroAmount = (amount: number | null | undefined): string => {
  if (amount === null || amount === undefined) return 'Pendiente'
  return `${amount.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
}

onMounted(async () => {
  await initialize()
  await syncOfficialResultsIfStale()
  await applyAutomaticVerification()
})

const handleVerifyPrizes = async () => {
  const summary = await verifyTicketsNow({ forceSync: true })
  const totalWinners = summary.wonCount + summary.refundCount
  if (totalWinners > 0) {
    toast.add({
      title: `¡${totalWinners} ${totalWinners === 1 ? 'boleto premiado detectado' : 'boletos premiados detectados'}!`,
      description: `Premios encontrados: ${summary.totalPrizeFound.toFixed(2)} € (${summary.checkedCount} comprobado(s)).`,
      color: 'success',
      icon: 'i-heroicons-trophy'
    })
    return
  }
  if (summary.checkedCount > 0) {
    toast.add({
      title: 'Comprobación completada',
      description: `Se han comprobado ${summary.checkedCount} boleto(s) sin premios nuevos.`,
      color: 'info',
      icon: 'i-heroicons-check-circle'
    })
    return
  }
  toast.add({
    title: hasPendingVerification.value ? 'Comprobación pendiente' : 'Comprobación al día',
    description: hasPendingVerification.value
      ? `Quedan ${pendingVerificationCount.value} boleto(s) por comprobar o revisar.`
      : 'Todos tus boletos comprobables están actualizados.',
    color: hasPendingVerification.value ? 'warning' : 'success',
    icon: hasPendingVerification.value ? 'i-heroicons-exclamation-circle' : 'i-heroicons-check-circle'
  })
}

const handleLoadDrawFromMissing = (game: JuegoComprobable, date: string) => {
  editingDraw.value = null
  prefillGame.value = game
  prefillDate.value = date
  loadMode.value = 'manual'
  activeTab.value = 'load'
}

const handleDrawSaved = () => {
  editingDraw.value = null
  prefillGame.value = null
  prefillDate.value = null
  activeTab.value = 'proposals'
}

const handleEditDraw = (draw: Sorteo) => {
  editingDraw.value = draw
  loadMode.value = 'manual'
  activeTab.value = 'load'
}

const handleDeleteDraw = async (id: string) => {
  if (confirm('¿Eliminar este resultado de sorteo guardado?')) {
    await deleteDrawResult(id)
    toast.add({ title: 'Sorteo eliminado', color: 'info' })
  }
}

const handleConfirmProposal = async (ticketId: string, manualPrize?: number, drawDate?: string) => {
  const res = await confirmProposal(ticketId, { manualPrize, drawDate })
  if (!res.ok) {
    toast.add({
      title: 'No se pudo confirmar',
      description: res.error,
      color: 'error'
    })
    return
  }

  toast.add({
    title: 'Boleto actualizado',
    description: 'El resultado ha sido confirmado y aplicado al boleto.',
    color: 'success'
  })
}

const handleEditTicket = (ticket: LotteryTicket) => {
  ticketToEdit.value = ticket
  isTicketModalOpen.value = true
}

const GAME_LABELS: Record<JuegoComprobable, string> = {
  primitiva: 'La Primitiva',
  bonoloto: 'Bonoloto',
  euromillones: 'Euromillones',
  nacional: 'Lotería Nacional'
}
</script>

<template>
  <div class="space-y-6">
    <!-- Top Blue Header Banner -->
    <div class="rounded-3xl lottery-gradient-header text-white p-6 sm:p-8 shadow-xl relative overflow-hidden">
      <div class="absolute -right-8 -bottom-8 size-48 rounded-full bg-white/10 blur-2xl pointer-events-none" />
      <div class="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span class="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-white/20 text-white">
            Comprobador SELAE (Local)
          </span>
          <h1 class="text-2xl sm:text-3xl font-black tracking-tight text-white mt-1.5">
            Sorteos y Comprobación
          </h1>
          <p class="text-sm text-blue-100 mt-1 max-w-xl">
            Carga los resultados de Primitiva, Bonoloto, Euromillones y Lotería Nacional y confirma los premios de tus boletos pendientes sin enviar datos fuera del dispositivo.
          </p>
        </div>

        <div class="flex flex-col sm:items-end gap-2.5 shrink-0">
          <div class="flex flex-wrap items-center sm:justify-end gap-2">
            <UButton
              color="primary"
              variant="solid"
              size="md"
              icon="i-heroicons-plus"
              label="Cargar Sorteo"
              class="bg-white text-brand-900 hover:bg-blue-50 font-bold shadow-lg"
              @click="() => { editingDraw = null; activeTab = 'load' }"
            />
          </div>

          <div class="flex flex-wrap items-center sm:justify-end gap-2">
            <UButton
              data-testid="sorteos-verify-prizes-btn"
              size="md"
              icon="i-heroicons-clipboard-document-check"
              label="Comprobar premios"
              :loading="isCheckingPrizes || isSyncingOfficial"
              class="bg-white/15 hover:bg-white/25 text-white border border-white/30 backdrop-blur-xs font-semibold"
              @click="handleVerifyPrizes"
            />
            <span
              data-testid="sorteos-verification-status"
              role="status"
              aria-live="polite"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border shadow-xs"
              :class="hasPendingVerification
                ? 'bg-red-600/95 border-red-300/70 text-white'
                : 'bg-emerald-600/95 border-emerald-300/70 text-white'"
            >
              <UIcon
                :name="hasPendingVerification ? 'i-heroicons-exclamation-circle' : 'i-heroicons-check-circle'"
                class="size-4 shrink-0"
              />
              <span v-if="hasPendingVerification">
                Comprobación pendiente ({{ pendingVerificationCount }})
              </span>
              <span v-else>
                Comprobación al día
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Quick Status Counters -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <div class="rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 shadow-xs">
        <span class="block text-[11px] font-bold uppercase text-gray-400">Por confirmar</span>
        <span class="text-2xl font-black text-brand-600 dark:text-brand-400 mt-1 block">
          {{ proposals.length }}
        </span>
      </div>

      <div class="rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 shadow-xs">
        <span class="block text-[11px] font-bold uppercase text-gray-400">Sin resultado</span>
        <span class="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1 block">
          {{ withoutResult.length }}
        </span>
      </div>

      <div class="rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 shadow-xs">
        <span class="block text-[11px] font-bold uppercase text-gray-400">Sorteos guardados</span>
        <span class="text-2xl font-black text-gray-900 dark:text-white mt-1 block">
          {{ draws.length }}
        </span>
      </div>

      <div class="rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 shadow-xs">
        <span class="block text-[11px] font-bold uppercase text-gray-400">Premios sin cobrar</span>
        <span class="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 block">
          {{ uncollectedPrizes.length }}
        </span>
      </div>
    </div>

    <!-- Expiring / Uncollected Prize Warnings -->
    <div v-if="uncollectedPrizes.length > 0" class="rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 sm:p-5 shadow-xs space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <UIcon
            name="i-heroicons-exclamation-triangle"
            class="size-5 shrink-0"
            :class="expiringSoonPrizes.length > 0 ? 'text-amber-500' : 'text-emerald-500'"
          />
          <h2 class="text-sm font-black text-gray-900 dark:text-white">
            Premios pendientes de cobro ({{ uncollectedPrizes.length }})
          </h2>
        </div>
        <span class="text-[11px] text-gray-400">Plazo aprox. SELAE: 3 meses desde el día siguiente</span>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
          v-for="item in uncollectedPrizes"
          :key="item.ticket.id"
          class="p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-2 min-w-0"
          :class="item.claim.isExpired
            ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
            : (item.claim.isExpiringSoon
              ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
              : 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/50')"
        >
          <div class="min-w-0">
            <span class="text-xs font-black text-gray-900 dark:text-white block truncate">
              {{ item.ticket.title }} · {{ item.ticket.prize.toFixed(2) }} €
            </span>
            <span
              class="text-[11px] font-semibold block"
              :class="item.claim.isExpired ? 'text-rose-700 dark:text-rose-300' : (item.claim.isExpiringSoon ? 'text-amber-700 dark:text-amber-300' : 'text-gray-500 dark:text-gray-400')"
            >
              Límite aprox.: {{ item.claim.deadlineDate }}
              <template v-if="item.claim.isExpired"> (Plazo superado)</template>
              <template v-else-if="item.claim.isExpiringSoon"> (¡Quedan {{ item.claim.daysRemaining }} días!)</template>
              <template v-else> ({{ item.claim.daysRemaining }} días restantes)</template>
            </span>
          </div>

          <UButton
            size="xs"
            color="primary"
            variant="subtle"
            icon="i-heroicons-check-badge"
            label="Marcar cobrado"
            class="shrink-0"
            @click="markPrizeCollected(item.ticket.id, true)"
          />
        </div>
      </div>
    </div>

    <!-- Resultados Oficiales SELAE (Últimos 10 sorteos) -->
    <section
      aria-label="Resultados oficiales SELAE"
      class="rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 sm:p-6 shadow-xs space-y-4"
    >
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 class="text-base sm:text-lg font-black text-gray-900 dark:text-white">
            Resultados Oficiales SELAE
          </h2>
          <p class="text-xs text-gray-500 dark:text-gray-400">
            Histórico automático de los últimos 10 sorteos celebrados (LNAC, LAPR, BONO y EMIL).
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span
            v-if="formattedUpdatedAt"
            data-testid="official-updated-at"
            class="text-[11px] font-medium text-gray-500 dark:text-gray-400"
          >
            Última actualización: {{ formattedUpdatedAt }}
          </span>
          <UButton
            size="xs"
            color="primary"
            variant="subtle"
            icon="i-heroicons-arrow-path"
            label="Actualizar"
            :loading="isSyncingOfficial"
            @click="syncOfficialResults()"
          />
        </div>
      </div>

      <!-- Aviso de modo sin conexión -->
      <UAlert
        v-if="isOfflineMode"
        data-testid="offline-results-alert"
        color="warning"
        variant="soft"
        icon="i-heroicons-exclamation-triangle"
        title="Modo sin conexión"
        description="Estás consultando los últimos 10 sorteos guardados en la caché local de tu dispositivo."
      />

      <!-- Selector estricto de los 4 juegos -->
      <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="tab in OFFICIAL_GAME_TABS"
            :key="tab.id"
            type="button"
            class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
            :class="selectedOfficialGame === tab.id
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'"
            @click="selectedOfficialGame = tab.id"
          >
            {{ tab.label }}
          </button>
        </div>

        <!-- Desplegable de los últimos 10 sorteos -->
        <div class="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full lg:w-auto min-w-0">
          <label for="official-draw-select" class="text-xs font-bold text-gray-500 dark:text-gray-400 shrink-0">
            Sorteo ({{ officialDrawsForGame.length }}/10):
          </label>
          <select
            id="official-draw-select"
            v-model="selectedOfficialDate"
            aria-label="Seleccionar sorteo histórico"
            class="w-full min-w-0 max-w-full sm:w-auto sm:min-w-[220px] min-h-11 sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
            <option
              v-for="(item, idx) in officialDrawsForGame"
              :key="item.id"
              :value="item.fecha"
            >
              {{ formatDrawOptionLabel(item, idx) }}
            </option>
          </select>
        </div>
      </div>

      <!-- Detalle del sorteo seleccionado -->
      <div
        v-if="selectedOfficialDraw"
        class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold uppercase bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200">
                {{ GAME_LABELS[selectedOfficialDraw.juego] }}
              </span>
              <span class="text-sm font-black text-gray-900 dark:text-white">
                {{ selectedOfficialDraw.fecha }}
              </span>
              <span v-if="selectedOfficialMeta?.diaSemana" class="text-xs text-gray-500 dark:text-gray-400 capitalize">
                ({{ selectedOfficialMeta.diaSemana }})
              </span>
            </div>
            <p v-if="selectedOfficialMeta?.nombre" class="text-xs font-semibold text-gray-600 dark:text-gray-300 mt-1">
              {{ selectedOfficialMeta.nombre }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span
              v-if="selectedOfficialMeta?.bote"
              class="px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 text-xs font-black"
            >
              Bote: {{ formatEuroAmount(selectedOfficialMeta.bote) }}
            </span>
            <span
              v-if="selectedOfficialDraw.juego === 'nacional' && selectedOfficialDraw.nacional?.precioDecimo"
              class="px-2.5 py-1 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-xs font-bold"
            >
              Décimo: {{ selectedOfficialDraw.nacional.precioDecimo }} €
            </span>
          </div>
        </div>

        <!-- Lotería Nacional -->
        <div v-if="selectedOfficialDraw.juego === 'nacional' && selectedOfficialDraw.nacional" class="space-y-3">
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="px-3 py-1.5 rounded-xl bg-brand-600 text-white font-mono text-sm font-black tracking-widest">
              1º: {{ selectedOfficialDraw.nacional.primerPremio }}
            </div>
            <div
              v-if="selectedOfficialDraw.nacional.segundoPremio"
              class="px-3 py-1.5 rounded-xl bg-blue-100 dark:bg-blue-900/60 text-blue-900 dark:text-blue-100 font-mono text-sm font-black tracking-widest"
            >
              2º: {{ selectedOfficialDraw.nacional.segundoPremio }}
            </div>
            <div
              v-if="selectedOfficialDraw.nacional.tercerPremio"
              class="px-3 py-1.5 rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-900 dark:text-indigo-100 font-mono text-sm font-black tracking-widest"
            >
              3º: {{ selectedOfficialDraw.nacional.tercerPremio }}
            </div>
            <div
              v-if="selectedOfficialDraw.nacional.fraccionEspecial !== undefined && selectedOfficialDraw.nacional.serieEspecial !== undefined"
              class="px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 text-xs font-bold"
            >
              Premio Especial: Frac. {{ selectedOfficialDraw.nacional.fraccionEspecial }} · Serie {{ selectedOfficialDraw.nacional.serieEspecial }}
            </div>
            <div
              v-if="selectedOfficialDraw.nacional.reintegros.length"
              class="px-2.5 py-1 rounded-xl bg-cyan-100 dark:bg-cyan-900/50 text-cyan-900 dark:text-cyan-200 text-xs font-bold"
            >
              Reintegros: {{ selectedOfficialDraw.nacional.reintegros.join(', ') }}
            </div>
          </div>

          <div
            v-if="selectedOfficialDraw.nacional.cuartosPremios?.length || selectedOfficialDraw.nacional.quintosPremios?.length || selectedOfficialDraw.nacional.pedreas?.length"
            class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs font-mono text-gray-700 dark:text-gray-200 break-words min-w-0"
          >
            <div v-if="selectedOfficialDraw.nacional.cuartosPremios?.length" class="min-w-0 break-words">
              <strong class="font-sans text-gray-800 dark:text-gray-100">4º premios:</strong>
              {{ selectedOfficialDraw.nacional.cuartosPremios.join(', ') }}
            </div>
            <div v-if="selectedOfficialDraw.nacional.quintosPremios?.length" class="sm:col-span-2 min-w-0 break-words">
              <strong class="font-sans text-gray-800 dark:text-gray-100">5º premios:</strong>
              {{ selectedOfficialDraw.nacional.quintosPremios.join(', ') }}
            </div>
            <div v-if="selectedOfficialDraw.nacional.pedreas?.length" class="min-w-0 break-words">
              <strong class="font-sans text-gray-800 dark:text-gray-100">Pedrea:</strong>
              {{ selectedOfficialDraw.nacional.pedreas.length }} números
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono text-gray-600 dark:text-gray-300 break-words min-w-0">
            <div v-if="selectedOfficialDraw.nacional.extracciones4?.length" class="min-w-0 break-words">
              <strong class="font-sans text-gray-700 dark:text-gray-200">4 cifras:</strong>
              {{ selectedOfficialDraw.nacional.extracciones4.join(', ') }}
            </div>
            <div v-if="selectedOfficialDraw.nacional.extracciones3?.length" class="min-w-0 break-words">
              <strong class="font-sans text-gray-700 dark:text-gray-200">3 cifras:</strong>
              {{ selectedOfficialDraw.nacional.extracciones3.join(', ') }}
            </div>
            <div v-if="selectedOfficialDraw.nacional.extracciones2?.length" class="min-w-0 break-words">
              <strong class="font-sans text-gray-700 dark:text-gray-200">2 cifras:</strong>
              {{ selectedOfficialDraw.nacional.extracciones2.join(', ') }}
            </div>
          </div>
        </div>

        <!-- Primitiva / Bonoloto / Euromillones -->
        <div v-else class="flex flex-wrap items-center gap-2">
          <span
            v-for="num in selectedOfficialDraw.numeros"
            :key="`off-${selectedOfficialDraw.id}-${num}`"
            class="size-8 rounded-full bg-brand-600 text-white flex items-center justify-center text-xs font-black shadow-xs"
          >
            {{ String(num).padStart(2, '0') }}
          </span>

          <span
            v-if="selectedOfficialDraw.complementario !== undefined"
            class="px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-xs font-bold"
          >
            C: {{ String(selectedOfficialDraw.complementario).padStart(2, '0') }}
          </span>

          <span
            v-if="selectedOfficialDraw.reintegro !== undefined"
            class="px-2.5 py-1 rounded-full bg-cyan-100 dark:bg-cyan-900/60 text-cyan-800 dark:text-cyan-200 text-xs font-bold"
          >
            R: {{ selectedOfficialDraw.reintegro }}
          </span>

          <span
            v-for="star in selectedOfficialDraw.estrellas || []"
            :key="`off-s-${selectedOfficialDraw.id}-${star}`"
            class="size-8 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center text-xs font-black shadow-xs"
          >
            ★{{ String(star).padStart(2, '0') }}
          </span>

          <span
            v-if="selectedOfficialMeta?.joker"
            class="px-2.5 py-1 rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 font-mono text-xs font-bold"
          >
            Joker: {{ selectedOfficialMeta.joker }}
          </span>

          <span
            v-if="selectedOfficialMeta?.millon"
            class="px-2.5 py-1 rounded-xl bg-purple-100 dark:bg-purple-900/60 text-purple-800 dark:text-purple-200 font-mono text-xs font-bold"
          >
            El Millón: {{ selectedOfficialMeta.millon }}
          </span>
        </div>

        <!-- Tabla compacta de premios / escrutinio -->
        <div v-if="selectedOfficialDraw.premios.length > 0" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/60">
          <div
            v-for="premio in selectedOfficialDraw.premios"
            :key="`off-p-${selectedOfficialDraw.id}-${premio.categoria}`"
            class="px-2.5 py-1.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-[11px]"
          >
            <span class="font-bold text-gray-500 dark:text-gray-400 block truncate">
              {{ getOfficialPrizeLabel(selectedOfficialDraw.juego, premio.categoria) }}
            </span>
            <span class="font-black text-gray-900 dark:text-white">
              {{ formatEuroAmount(premio.importe) }}
            </span>
          </div>
        </div>
      </div>

      <div v-else class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 text-xs text-gray-500 dark:text-gray-400 text-center">
        No hay resultados oficiales disponibles todavía para {{ GAME_LABELS[selectedOfficialGame] }}.
      </div>
    </section>

    <!-- Navigation Tabs -->
    <div class="flex flex-wrap items-stretch gap-2 w-full">
      <button
        type="button"
        class="flex-1 sm:flex-initial text-center px-3 sm:px-4 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer"
        :class="activeTab === 'proposals'
          ? 'bg-brand-600 text-white shadow-xs'
          : 'bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-800'"
        @click="activeTab = 'proposals'"
      >
        Comprobar ({{ proposals.length }})
      </button>

      <button
        type="button"
        class="flex-1 sm:flex-initial text-center px-3 sm:px-4 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer"
        :class="activeTab === 'load'
          ? 'bg-brand-600 text-white shadow-xs'
          : 'bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-800'"
        @click="activeTab = 'load'"
      >
        {{ editingDraw ? 'Editar Sorteo' : 'Cargar Resultados' }}
      </button>

      <button
        type="button"
        class="flex-1 sm:flex-initial text-center px-3 sm:px-4 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer"
        :class="activeTab === 'history'
          ? 'bg-brand-600 text-white shadow-xs'
          : 'bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-800'"
        @click="activeTab = 'history'"
      >
        Sorteos Guardados ({{ draws.length }})
      </button>
    </div>

    <!-- TAB 1: PROPOSALS -->
    <ProposalsPanel
      v-if="activeTab === 'proposals'"
      :proposals="proposals"
      :without-result="withoutResult"
      :future-count="futureCount"
      @confirm="handleConfirmProposal"
      @edit-ticket="handleEditTicket"
      @load-draw="handleLoadDrawFromMissing"
    />

    <!-- TAB 2: LOAD RESULTS (MANUAL OR JSON) -->
    <div
      v-else-if="activeTab === 'load'"
      class="rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-5 sm:p-6 shadow-xs space-y-5"
    >
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 dark:border-gray-800 pb-4">
        <div>
          <h2 class="text-base sm:text-lg font-black text-gray-900 dark:text-white">
            {{ editingDraw ? `Editar sorteo (${GAME_LABELS[editingDraw.juego]} · ${editingDraw.fecha})` : 'Cargar Resultado Oficial' }}
          </h2>
          <p class="text-xs text-gray-500 dark:text-gray-400">
            Introduce los números ganadores manualmente o importa un archivo JSON.
          </p>
        </div>

        <div v-if="!editingDraw" class="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl">
          <button
            type="button"
            class="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all"
            :class="loadMode === 'manual' ? 'bg-white dark:bg-gray-900 text-brand-600 shadow-xs' : 'text-gray-500'"
            @click="loadMode = 'manual'"
          >
            Manual
          </button>
          <button
            type="button"
            class="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all"
            :class="loadMode === 'json' ? 'bg-white dark:bg-gray-900 text-brand-600 shadow-xs' : 'text-gray-500'"
            @click="loadMode = 'json'"
          >
            Importar JSON
          </button>
        </div>
      </div>

      <DrawResultForm
        v-if="loadMode === 'manual' || editingDraw"
        :initial-draw="editingDraw"
        :prefill-game="prefillGame"
        :prefill-date="prefillDate"
        @saved="handleDrawSaved"
        @cancel="() => { editingDraw = null; activeTab = 'history' }"
      />

      <DrawJsonImport
        v-else
        @imported="() => { activeTab = 'proposals' }"
      />
    </div>

    <!-- TAB 3: SAVED DRAWS -->
    <div v-else class="space-y-4">
      <div
        v-if="draws.length === 0"
        class="p-10 text-center rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 space-y-3"
      >
        <UIcon name="i-heroicons-archive-box" class="size-10 text-gray-400 mx-auto" />
        <h3 class="text-sm font-bold text-gray-900 dark:text-white">
          Todavía no hay sorteos guardados
        </h3>
        <p class="text-xs text-gray-500 dark:text-gray-400">
          Carga tu primer resultado de Primitiva, Bonoloto, Euromillones o Lotería Nacional para comprobar tus resguardos.
        </p>
        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-plus"
          label="Cargar resultado"
          @click="activeTab = 'load'"
        />
      </div>

      <div v-else class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div
          v-for="draw in draws"
          :key="draw.id"
          class="rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 shadow-xs space-y-3"
        >
          <div class="flex items-start justify-between gap-2">
            <div>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold uppercase bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200">
                {{ GAME_LABELS[draw.juego] }}
              </span>
              <h3 class="text-base font-black text-gray-900 dark:text-white mt-1">
                Sorteo {{ draw.fecha }}
              </h3>
              <span class="text-[11px] text-gray-400">Origen: {{ draw.origen }}</span>
            </div>

            <div class="flex items-center gap-1">
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-heroicons-pencil-square"
                title="Editar sorteo"
                @click="handleEditDraw(draw)"
              />
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-heroicons-trash"
                title="Eliminar sorteo"
                @click="handleDeleteDraw(draw.id)"
              />
            </div>
          </div>

          <div v-if="draw.juego === 'nacional' && draw.nacional" class="space-y-2 text-xs">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2.5 py-1 rounded-xl bg-brand-600 text-white font-mono font-black tracking-wider">
                1º: {{ draw.nacional.primerPremio }}
              </span>
              <span
                v-if="draw.nacional.segundoPremio"
                class="px-2.5 py-1 rounded-xl bg-blue-100 dark:bg-blue-900/60 text-blue-900 dark:text-blue-100 font-mono font-black tracking-wider"
              >
                2º: {{ draw.nacional.segundoPremio }}
              </span>
              <span
                v-if="draw.nacional.tercerPremio"
                class="px-2.5 py-1 rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-900 dark:text-indigo-100 font-mono font-black tracking-wider"
              >
                3º: {{ draw.nacional.tercerPremio }}
              </span>
              <span
                v-if="draw.nacional.fraccionEspecial !== undefined && draw.nacional.serieEspecial !== undefined"
                class="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 font-bold"
              >
                Especial: F{{ draw.nacional.fraccionEspecial }} · S{{ draw.nacional.serieEspecial }}
              </span>
              <span
                v-if="draw.nacional.reintegros.length > 0"
                class="px-2 py-0.5 rounded-full bg-cyan-100 dark:bg-cyan-900/60 text-cyan-800 dark:text-cyan-200 font-bold"
              >
                R: {{ draw.nacional.reintegros.join(', ') }}
              </span>
            </div>

            <div class="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono text-gray-500 dark:text-gray-400">
              <span v-if="draw.nacional.cuartosPremios?.length">4º: {{ draw.nacional.cuartosPremios.join(', ') }}</span>
              <span v-if="draw.nacional.quintosPremios?.length">5º: {{ draw.nacional.quintosPremios.join(', ') }}</span>
              <span v-if="draw.nacional.pedreas?.length">Pedrea: {{ draw.nacional.pedreas.length }} núm.</span>
              <span v-if="draw.nacional.extracciones4?.length">4 cif.: {{ draw.nacional.extracciones4.join(', ') }}</span>
              <span v-if="draw.nacional.extracciones3?.length">3 cif.: {{ draw.nacional.extracciones3.join(', ') }}</span>
              <span v-if="draw.nacional.extracciones2?.length">2 cif.: {{ draw.nacional.extracciones2.join(', ') }}</span>
            </div>
          </div>

          <div v-else class="flex flex-wrap items-center gap-1.5">
            <span
              v-for="num in draw.numeros"
              :key="`d-${draw.id}-${num}`"
              class="size-7 rounded-full bg-brand-600 text-white flex items-center justify-center text-xs font-black"
            >
              {{ String(num).padStart(2, '0') }}
            </span>

            <span
              v-if="draw.complementario !== undefined"
              class="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-xs font-bold"
            >
              C: {{ draw.complementario }}
            </span>

            <span
              v-if="draw.reintegro !== undefined"
              class="px-2 py-0.5 rounded-full bg-cyan-100 dark:bg-cyan-900/60 text-cyan-800 dark:text-cyan-200 text-xs font-bold"
            >
              R: {{ draw.reintegro }}
            </span>

            <span
              v-for="star in draw.estrellas || []"
              :key="`ds-${draw.id}-${star}`"
              class="size-7 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center text-xs font-black"
            >
              ★{{ star }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Ticket edit modal for 'revisar' tickets -->
    <TicketFormModal
      v-model:open="isTicketModalOpen"
      :initial-data="ticketToEdit"
    />
  </div>
</template>
