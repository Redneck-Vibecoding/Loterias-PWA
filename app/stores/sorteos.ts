import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { Sorteo } from '../types/sorteo'
import { idSorteo } from '../utils/comprobacion/comprobar'
import type { DrawExtraMeta } from '../utils/comprobacion/fuente'
import { sorteosRepo } from '../utils/sorteosRepo'

export interface AutoVerificationSummary {
  checkedCount: number
  wonCount: number
  refundCount: number
  lostCount: number
  upgradedCount: number
  skippedReviewCount: number
  pendingWithoutResultCount: number
  totalPrizeFound: number
  ranAt: string
}

export const useSorteosStore = defineStore('sorteos', () => {
  const porId = ref<Record<string, Sorteo>>({})
  const cargado = ref(false)
  const isSyncingOfficial = ref(false)
  const isCheckingPrizes = ref(false)
  const isOfflineMode = ref(typeof navigator !== 'undefined' ? navigator.onLine === false : false)
  const officialUpdatedAt = ref<string | null>(null)
  const officialStatus = ref<'ok' | 'partial' | 'error' | 'offline' | null>(null)
  const officialExtrasById = ref<Record<string, DrawExtraMeta>>({})
  const lastSyncAttemptAt = ref<number>(0)
  const lastVerificationAt = ref<string | null>(null)
  const lastVerificationSummary = ref<AutoVerificationSummary | null>(null)

  const lista = computed(() => Object.values(porId.value))

  async function cargar() {
    if (cargado.value) return
    for (const s of await sorteosRepo.listar()) porId.value[s.id] = s
    cargado.value = true
  }

  async function guardar(datos: Omit<Sorteo, 'id' | 'actualizadoEn'>) {
    const sorteo: Sorteo = {
      ...datos,
      id: idSorteo(datos.juego, datos.fecha),
      actualizadoEn: new Date().toISOString(),
    }
    await sorteosRepo.guardar(sorteo)
    porId.value[sorteo.id] = sorteo
    return sorteo
  }

  async function borrar(id: string) {
    await sorteosRepo.borrar(id)
    const { [id]: _removed, ...rest } = porId.value
    porId.value = rest
  }

  const buscar = (juego: string, fecha: string) => porId.value[idSorteo(juego, fecha)]

  return {
    lista,
    cargado,
    isSyncingOfficial,
    isCheckingPrizes,
    isOfflineMode,
    officialUpdatedAt,
    officialStatus,
    officialExtrasById,
    lastSyncAttemptAt,
    lastVerificationAt,
    lastVerificationSummary,
    cargar,
    guardar,
    borrar,
    buscar
  }
})
