import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { Sorteo } from '../types/sorteo'
import { idSorteo } from '../utils/comprobacion/comprobar'
import { sorteosRepo } from '../utils/sorteosRepo'

export const useSorteosStore = defineStore('sorteos', () => {
  const porId = ref<Record<string, Sorteo>>({})
  const cargado = ref(false)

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

  return { lista, cargado, cargar, guardar, borrar, buscar }
})
