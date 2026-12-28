<script setup lang="ts">
import type { PeriodFilter, PeriodType } from '~/utils/lotteryPeriods'
import {
  generateRecentWeeks,
  getIsoWeekString
} from '~/utils/lotteryPeriods'

const props = defineProps<{
  ticketDates?: string[]
}>()

const filter = defineModel<PeriodFilter>('modelValue', {
  default: () => ({
    type: 'week',
    week: getIsoWeekString(new Date())
  })
})

const currentYear = new Date().getFullYear()
const currentMonth = new Date().getMonth() + 1

const availableWeeks = computed(() => generateRecentWeeks(props.ticketDates || []))

const monthsList = [
  { value: 0, label: 'Todo el año' },
  { value: 1, label: 'Enero' },
  { value: 2, label: 'Febrero' },
  { value: 3, label: 'Marzo' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Mayo' },
  { value: 6, label: 'Junio' },
  { value: 7, label: 'Julio' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Septiembre' },
  { value: 10, label: 'Octubre' },
  { value: 11, label: 'Noviembre' },
  { value: 12, label: 'Diciembre' }
]

const yearsList = computed(() => {
  const years = [currentYear, currentYear - 1, currentYear - 2, currentYear - 3]
  return years
})

const setPeriodType = (type: PeriodType) => {
  if (type === 'week') {
    filter.value = {
      type: 'week',
      week: filter.value.week || getIsoWeekString(new Date())
    }
  } else if (type === 'month') {
    filter.value = {
      type: 'month',
      year: filter.value.year || currentYear,
      month: filter.value.month || currentMonth
    }
  } else if (type === 'year') {
    filter.value = {
      type: 'year',
      year: filter.value.year || currentYear
    }
  } else if (type === 'all') {
    filter.value = {
      type: 'all'
    }
  } else if (type === 'custom') {
    const today = new Date().toISOString().slice(0, 10)
    filter.value = {
      type: 'custom',
      startDate: filter.value.startDate || today,
      endDate: filter.value.endDate || today
    }
  }
}
</script>

<template>
  <div class="w-full max-w-full min-w-0 overflow-x-clip rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-3 sm:p-4 shadow-xs space-y-3">
    <!-- Period Type Tabs -->
    <div class="flex flex-wrap items-stretch gap-1.5 w-full">
      <button
        type="button"
        class="flex-1 min-w-[calc(33.333%-0.375rem)] sm:flex-initial justify-center px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
        :class="filter.type === 'week'
          ? 'bg-brand-600 text-white shadow-xs'
          : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'"
        @click="setPeriodType('week')"
      >
        <span class="flex items-center justify-center gap-1.5">
          <UIcon name="i-heroicons-calendar" class="size-3.5 shrink-0" />
          Semanal
        </span>
      </button>

      <button
        type="button"
        class="flex-1 min-w-[calc(33.333%-0.375rem)] sm:flex-initial justify-center px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
        :class="filter.type === 'month'
          ? 'bg-brand-600 text-white shadow-xs'
          : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'"
        @click="setPeriodType('month')"
      >
        <span class="flex items-center justify-center gap-1.5">
          <UIcon name="i-heroicons-calendar-days" class="size-3.5 shrink-0" />
          Mensual
        </span>
      </button>

      <button
        type="button"
        class="flex-1 min-w-[calc(33.333%-0.375rem)] sm:flex-initial justify-center px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
        :class="filter.type === 'year'
          ? 'bg-brand-600 text-white shadow-xs'
          : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'"
        @click="setPeriodType('year')"
      >
        <span class="flex items-center justify-center gap-1.5">
          <UIcon name="i-heroicons-clock" class="size-3.5 shrink-0" />
          Anual
        </span>
      </button>

      <button
        type="button"
        class="flex-1 min-w-[calc(50%-0.25rem)] sm:flex-initial justify-center px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
        :class="filter.type === 'all'
          ? 'bg-brand-600 text-white shadow-xs'
          : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'"
        @click="setPeriodType('all')"
      >
        <span class="flex items-center justify-center gap-1.5">
          <UIcon name="i-heroicons-archive-box" class="size-3.5 shrink-0" />
          Todo el Histórico
        </span>
      </button>

      <button
        type="button"
        class="flex-1 min-w-[calc(50%-0.25rem)] sm:flex-initial justify-center px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
        :class="filter.type === 'custom'
          ? 'bg-brand-600 text-white shadow-xs'
          : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'"
        @click="setPeriodType('custom')"
      >
        <span class="flex items-center justify-center gap-1.5">
          <UIcon name="i-heroicons-adjustments-horizontal" class="size-3.5 shrink-0" />
          Rango
        </span>
      </button>
    </div>

    <!-- Period Sub-controls -->
    <div class="pt-1 flex flex-wrap items-center gap-3 w-full min-w-0">
      <!-- Week selector -->
      <div v-if="filter.type === 'week'" class="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full min-w-0">
        <label class="text-xs text-gray-500 dark:text-gray-400 font-semibold shrink-0">
          Semana:
        </label>
        <select
          v-model="filter.week"
          class="w-full min-w-0 max-w-full sm:w-72 min-h-11 sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
        >
          <option v-for="w in availableWeeks" :key="w.value" :value="w.value">
            {{ w.label }}
          </option>
        </select>
      </div>

      <!-- Month & Year selector -->
      <div v-else-if="filter.type === 'month'" class="grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto min-w-0">
        <select
          v-model.number="filter.month"
          class="w-full min-w-0 max-w-full min-h-11 sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
        >
          <option v-for="m in monthsList" :key="m.value" :value="m.value">
            {{ m.label }}
          </option>
        </select>

        <select
          v-model.number="filter.year"
          class="w-full min-w-0 max-w-full min-h-11 sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
        >
          <option v-for="y in yearsList" :key="y" :value="y">
            {{ y }}
          </option>
        </select>
      </div>

      <!-- Year only selector -->
      <div v-else-if="filter.type === 'year'" class="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0">
        <label class="text-xs text-gray-500 dark:text-gray-400 font-semibold shrink-0">Año:</label>
        <select
          v-model.number="filter.year"
          class="w-full min-w-0 max-w-full sm:w-auto min-h-11 sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
        >
          <option v-for="y in yearsList" :key="y" :value="y">
            {{ y }}
          </option>
        </select>
      </div>

      <!-- Custom Date range selector -->
      <div v-else-if="filter.type === 'custom'" class="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0">
        <div class="flex flex-col gap-1 w-full min-w-0">
          <label for="period-filter-start-date" class="text-xs font-semibold text-gray-500 dark:text-gray-400">
            Desde:
          </label>
          <input
            id="period-filter-start-date"
            v-model="filter.startDate"
            type="date"
            class="w-full min-w-0 max-w-full min-h-11 px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>
        <div class="flex flex-col gap-1 w-full min-w-0">
          <label for="period-filter-end-date" class="text-xs font-semibold text-gray-500 dark:text-gray-400">
            Hasta:
          </label>
          <input
            id="period-filter-end-date"
            v-model="filter.endDate"
            type="date"
            class="w-full min-w-0 max-w-full min-h-11 px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
        </div>
      </div>

      <!-- All time summary badge -->
      <div v-else-if="filter.type === 'all'" class="text-xs text-gray-500 dark:text-gray-400">
        Mostrando todas las apuestas registradas desde el inicio
      </div>
    </div>
  </div>
</template>
