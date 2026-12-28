<script setup lang="ts">
import { ref } from 'vue'
import type { EnrichedProposal, PendingWithoutResult } from '~/composables/useTicketVerification'
import type { LotteryTicket } from '~/stores/lottery'
import type { JuegoComprobable, ResultadoApuesta } from '~/types/sorteo'
import { REGLAS } from '~/utils/comprobacion/reglas'
import { getTicketDrawDates } from '~/utils/ticketDates'

defineProps<{
  proposals: EnrichedProposal[]
  withoutResult: PendingWithoutResult[]
  futureCount: number
}>()

const emit = defineEmits<{
  (e: 'confirm', ticketId: string, manualPrize?: number, drawDate?: string): void
  (e: 'editTicket', ticket: LotteryTicket): void
  (e: 'loadDraw', game: JuegoComprobable, date: string): void
}>()

const manualPrizeInputs = ref<Record<string, string>>({})

const getMultiDrawLabel = (proposal: EnrichedProposal): string | null => {
  const dates = getTicketDrawDates(proposal.ticket)
  if (dates.length <= 1) return null
  const idx = dates.indexOf(proposal.draw.fecha)
  if (idx === -1) return `${dates.length} sorteos`
  return `Sorteo ${idx + 1}/${dates.length}`
}

const STATUS_META: Record<string, { label: string, color: 'success' | 'info' | 'neutral' | 'warning' | 'primary' }> = {
  premiado: { label: 'Premiado', color: 'success' },
  reintegro: { label: 'Reintegro', color: 'info' },
  no_premiado: { label: 'No premiado', color: 'neutral' },
  revisar: { label: 'A revisar', color: 'warning' },
  pendiente: { label: 'Pendiente', color: 'primary' }
}

const getCategoryLabel = (game: JuegoComprobable, categoryId: string | null): string => {
  if (!categoryId) return 'Sin premio'
  if (categoryId === 'reintegro') return 'Reintegro'
  const found = REGLAS[game].categorias.find(c => c.id === categoryId)
  return found ? `Cat. ${found.etiqueta}` : `Cat. ${categoryId}`
}

const getCategoriesSummary = (game: JuegoComprobable, res: ResultadoApuesta): string => {
  const cats = res.categorias && res.categorias.length > 0
    ? res.categorias
    : (res.categoria ? [res.categoria] : [])
  if (cats.length === 0) return 'Sin premio'

  const counts = new Map<string, number>()
  for (const cat of cats) {
    counts.set(cat, (counts.get(cat) ?? 0) + 1)
  }

  return Array.from(counts.entries())
    .map(([cat, count]) => {
      const base = cat === 'reintegro'
        ? 'Reintegro'
        : (REGLAS[game].categorias.find(c => c.id === cat)?.etiqueta ?? `Cat. ${cat}`)
      return count > 1 ? `${base} ×${count}` : base
    })
    .join(' + ')
}

const formatBetResult = (game: JuegoComprobable, res: ResultadoApuesta): string => {
  if (game === 'nacional') {
    const decimos = res.decimos ?? 1
    const unitLabel = decimos > 1 ? `${decimos} décimos` : '1 décimo'
    return (res.categorias?.length ?? 0) > 0
      ? `${unitLabel} · ${res.categorias!.length} premio(s)`
      : `${unitLabel} · Sin coincidencias`
  }
  if (REGLAS[game].estrellas) {
    return `${res.aciertos} aciertos + ${res.estrellas} estr.`
  }
  return `${res.aciertos} aciertos${res.complementario ? ' + C' : ''}`
}

const handleConfirmClick = (proposal: EnrichedProposal) => {
  const { result, ticket, checkable, draw } = proposal
  const isMultiDraw = getTicketDrawDates(ticket).length > 1
  if (result.importePendiente) {
    const raw = (manualPrizeInputs.value[checkable.id] ?? '').trim().replace(',', '.')
    const parsed = raw ? Number(raw) : Number.NaN
    if (isMultiDraw) {
      emit('confirm', ticket.id, parsed, draw.fecha)
    } else {
      emit('confirm', ticket.id, parsed)
    }
    return
  }
  if (isMultiDraw) {
    emit('confirm', ticket.id, undefined, draw.fecha)
  } else {
    emit('confirm', ticket.id)
  }
}
</script>

<template>
  <div class="space-y-6">
    <!-- Proposals awaiting user review / confirmation -->
    <div class="space-y-4">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-base sm:text-lg font-black text-gray-900 dark:text-white">
            Propuestas de comprobación ({{ proposals.length }})
          </h2>
          <p class="text-xs text-gray-500 dark:text-gray-400">
            Revisa los aciertos y confirma antes de actualizar tus boletos.
          </p>
        </div>

        <UBadge
          v-if="futureCount > 0"
          color="primary"
          variant="subtle"
          :label="`${futureCount} sorteo(s) futuro(s)`"
        />
      </div>

      <!-- Empty proposals state -->
      <div
        v-if="proposals.length === 0"
        class="p-8 text-center rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 space-y-2"
      >
        <UIcon name="i-heroicons-clipboard-document-check" class="size-10 text-brand-400 mx-auto" />
        <h3 class="text-sm font-bold text-gray-900 dark:text-white">
          No hay propuestas pendientes de confirmar
        </h3>
        <p class="text-xs text-gray-500 dark:text-gray-400 max-w-md mx-auto">
          Registra un boleto pendiente de Primitiva, Bonoloto, Euromillones o Lotería Nacional y carga el resultado del sorteo para comprobarlo automáticamente.
        </p>
      </div>

      <!-- Proposal Cards -->
      <div v-else class="space-y-4">
        <div
          v-for="item in proposals"
          :key="item.checkable.id"
          class="rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-4 sm:p-5 shadow-xs space-y-4"
          :class="{
            'ring-1 ring-emerald-500/30': item.result.estado === 'premiado',
            'ring-1 ring-amber-500/40': item.result.estado === 'revisar' || item.result.requiereConfirmacion
          }"
        >
          <!-- Header -->
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="px-2 py-0.5 rounded-md text-[11px] font-bold uppercase bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200">
                  {{ item.ticket.gameName }}
                </span>
                <span class="text-xs text-gray-500 dark:text-gray-400">
                  Sorteo: {{ item.draw.fecha }}
                </span>
                <span
                  v-if="getMultiDrawLabel(item)"
                  class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
                >
                  {{ getMultiDrawLabel(item) }}
                </span>
              </div>
              <h3 class="text-base font-bold text-gray-900 dark:text-white mt-1">
                {{ item.ticket.title }}
              </h3>
            </div>

            <div class="flex items-center gap-2">
              <UBadge
                :label="STATUS_META[item.result.estado]?.label || item.result.estado"
                :color="STATUS_META[item.result.estado]?.color || 'neutral'"
                variant="solid"
                size="sm"
              />
              <span
                v-if="item.result.estado === 'premiado' || item.result.estado === 'reintegro'"
                class="text-sm font-black text-emerald-600 dark:text-emerald-400"
              >
                {{ item.result.premioTotal.toFixed(2) }} €
              </span>
            </div>
          </div>

          <!-- OCR / Unverified Warning -->
          <UAlert
            v-if="item.result.requiereConfirmacion && item.result.estado !== 'revisar'"
            color="warning"
            variant="soft"
            icon="i-heroicons-exclamation-circle"
            title="Requiere confirmación manual"
            description="Los números proceden de OCR o no han sido verificados. Comprueba que coinciden con tu resguardo antes de confirmar."
          />

          <!-- Validation Errors (estado === 'revisar') -->
          <UAlert
            v-if="item.result.errores.length > 0"
            color="error"
            variant="soft"
            icon="i-heroicons-exclamation-triangle"
            title="Datos incoherentes: revisar boleto o sorteo"
          >
            <template #description>
              <ul class="list-disc list-inside text-xs space-y-0.5 mt-1">
                <li v-for="err in item.result.errores" :key="err">{{ err }}</li>
              </ul>
            </template>
          </UAlert>

          <!-- Avisos (e.g. missing reintegro) -->
          <UAlert
            v-if="item.result.avisos.length > 0"
            color="info"
            variant="soft"
            icon="i-heroicons-information-circle"
          >
            <template #description>
              <ul class="list-disc list-inside text-xs space-y-0.5">
                <li v-for="av in item.result.avisos" :key="av">{{ av }}</li>
              </ul>
            </template>
          </UAlert>

          <!-- Per-bet breakdown with highlighted matched numbers -->
          <div v-if="item.result.apuestas.length > 0" class="space-y-2">
            <div
              v-for="apRes in item.result.apuestas"
              :key="apRes.indice"
              class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
            >
              <div class="space-y-1.5">
                <div class="flex items-center gap-2 text-[11px] font-bold text-gray-500 dark:text-gray-400">
                  <span>{{ item.draw.juego === 'nacional' ? `Décimo ${apRes.indice + 1}` : `Apuesta ${apRes.indice + 1}` }}</span>
                  <span>·</span>
                  <span>{{ formatBetResult(item.draw.juego, apRes) }}</span>
                </div>

                <!-- Lotería Nacional décimo breakdown -->
                <div v-if="item.draw.juego === 'nacional'" class="space-y-1.5">
                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      class="px-3 py-1 rounded-xl font-mono text-sm font-black tracking-widest"
                      :class="(apRes.categorias?.length ?? 0) > 0
                        ? 'bg-emerald-500 text-white shadow-xs'
                        : 'bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200'"
                    >
                      {{ item.checkable.apuestas[apRes.indice]?.numeroNacional || '—' }}
                    </span>
                    <span
                      v-if="item.checkable.apuestas[apRes.indice]?.fraccion !== undefined"
                      class="px-2 py-0.5 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-[11px] font-bold text-gray-700 dark:text-gray-300"
                    >
                      Frac. {{ item.checkable.apuestas[apRes.indice]?.fraccion }}
                    </span>
                    <span
                      v-if="item.checkable.apuestas[apRes.indice]?.serie !== undefined"
                      class="px-2 py-0.5 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-[11px] font-bold text-gray-700 dark:text-gray-300"
                    >
                      Serie {{ item.checkable.apuestas[apRes.indice]?.serie }}
                    </span>
                    <span
                      v-if="(apRes.decimos ?? 1) > 1"
                      class="px-2 py-0.5 rounded-lg bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200 text-[11px] font-bold"
                    >
                      ×{{ apRes.decimos }} décimos
                    </span>
                  </div>

                  <p v-if="item.draw.nacional" class="text-[11px] text-gray-500 dark:text-gray-400 font-mono">
                    1º: {{ item.draw.nacional.primerPremio }}
                    <template v-if="item.draw.nacional.segundoPremio"> · 2º: {{ item.draw.nacional.segundoPremio }}</template>
                    <template v-if="item.draw.nacional.tercerPremio"> · 3º: {{ item.draw.nacional.tercerPremio }}</template>
                    <template v-if="item.draw.nacional.cuartosPremios?.length"> · 4º: {{ item.draw.nacional.cuartosPremios.join(', ') }}</template>
                    <template v-if="item.draw.nacional.quintosPremios?.length"> · 5º: {{ item.draw.nacional.quintosPremios.join(', ') }}</template>
                    <template v-if="item.draw.nacional.pedreas?.length"> · Pedrea: {{ item.draw.nacional.pedreas.length }} núm.</template>
                    <template v-if="item.draw.nacional.reintegros.length"> · R: {{ item.draw.nacional.reintegros.join(', ') }}</template>
                  </p>
                </div>

                <!-- Balls -->
                <div v-else class="flex flex-wrap items-center gap-1.5">
                  <span
                    v-for="num in item.checkable.apuestas[apRes.indice]?.numeros || []"
                    :key="`n-${apRes.indice}-${num}`"
                    class="size-7 rounded-full flex items-center justify-center text-xs font-black transition-colors"
                    :class="item.draw.numeros.includes(num)
                      ? 'bg-emerald-500 text-white shadow-xs'
                      : (item.draw.complementario === num
                        ? 'bg-amber-400 text-slate-950 shadow-xs'
                        : 'bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300')"
                  >
                    {{ String(num).padStart(2, '0') }}
                  </span>

                  <template v-if="item.checkable.apuestas[apRes.indice]?.estrellas?.length">
                    <span class="text-xs font-bold text-gray-400 mx-0.5">+</span>
                    <span
                      v-for="star in item.checkable.apuestas[apRes.indice]?.estrellas || []"
                      :key="`s-${apRes.indice}-${star}`"
                      class="size-7 rounded-full flex items-center justify-center text-xs font-black"
                      :class="(item.draw.estrellas || []).includes(star)
                        ? 'bg-amber-400 text-slate-950 shadow-xs'
                        : 'bg-white dark:bg-gray-900 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'"
                    >
                      ★{{ star }}
                    </span>
                  </template>
                </div>
              </div>

              <!-- Category & Prize -->
              <div class="text-left sm:text-right shrink-0">
                <span
                  class="text-xs font-bold block"
                  :class="apRes.categoria ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'"
                >
                  {{ item.draw.juego === 'nacional' ? getCategoriesSummary(item.draw.juego, apRes) : getCategoryLabel(item.draw.juego, apRes.categoria) }}
                </span>
                <span v-if="apRes.categoria && apRes.importe !== null" class="text-xs font-black text-gray-900 dark:text-white">
                  {{ apRes.importe.toFixed(2) }} €
                </span>
                <span v-else-if="apRes.categoria && apRes.importe === null" class="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  Importe pendiente
                </span>
              </div>
            </div>
          </div>

          <!-- Ticket Reintegro indicator -->
          <div
            v-if="item.checkable.reintegro !== undefined"
            class="flex items-center justify-between px-3 py-2 rounded-xl text-xs"
            :class="item.result.reintegro
              ? 'bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800 text-cyan-800 dark:text-cyan-200 font-bold'
              : 'bg-gray-50 dark:bg-gray-800/40 text-gray-500 dark:text-gray-400'"
          >
            <span>Reintegro del boleto: {{ item.checkable.reintegro }} (Sorteo: {{ item.draw.reintegro ?? '—' }})</span>
            <span>{{ item.result.reintegro ? '¡Acertado!' : 'Sin reintegro' }}</span>
          </div>

          <!-- Manual Prize Input when importePendiente is true -->
          <div
            v-if="item.result.importePendiente && item.result.estado !== 'revisar'"
            class="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-2"
          >
            <label class="block text-xs font-bold text-amber-900 dark:text-amber-200">
              Hay una categoría premiada sin importe en el sorteo. Introduce el premio total (€):
            </label>
            <div class="relative max-w-xs">
              <input
                v-model="manualPrizeInputs[item.checkable.id]"
                type="text"
                inputmode="decimal"
                placeholder="0.00"
                class="w-full pl-3 pr-8 py-2 rounded-xl bg-white dark:bg-gray-900 border border-amber-300 dark:border-amber-700 text-sm font-black text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
              >
              <span class="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold">€</span>
            </div>
          </div>

          <!-- Footer Actions -->
          <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-heroicons-pencil-square"
              label="Editar boleto"
              @click="emit('editTicket', item.ticket)"
            />
            <UButton
              v-if="item.result.estado !== 'revisar'"
              size="xs"
              color="primary"
              icon="i-heroicons-check"
              :label="item.result.requiereConfirmacion ? 'Confirmar resultado' : 'Aplicar resultado'"
              @click="handleConfirmClick(item)"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- Pending tickets missing draw results -->
    <div v-if="withoutResult.length > 0" class="space-y-3">
      <div>
        <h3 class="text-sm font-black text-gray-900 dark:text-white">
          Boletos pendientes sin resultado cargado ({{ withoutResult.length }})
        </h3>
        <p class="text-xs text-gray-500 dark:text-gray-400">
          La fecha del sorteo ya ha pasado pero todavía no tenemos los números oficiales guardados.
        </p>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
          v-for="missing in withoutResult"
          :key="missing.checkable.id"
          class="p-3.5 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3"
        >
          <div class="min-w-0">
            <span class="text-[11px] font-bold uppercase text-brand-600 dark:text-brand-400 block">
              {{ missing.ticket.gameName }} · {{ missing.checkable.fechaSorteo }}
            </span>
            <span class="text-sm font-bold text-gray-900 dark:text-white truncate block">
              {{ missing.ticket.title }}
            </span>
          </div>

          <UButton
            size="xs"
            color="primary"
            variant="subtle"
            icon="i-heroicons-plus"
            label="Cargar resultado"
            class="shrink-0"
            @click="emit('loadDraw', missing.checkable.juego as JuegoComprobable, missing.checkable.fechaSorteo)"
          />
        </div>
      </div>
    </div>
  </div>
</template>
