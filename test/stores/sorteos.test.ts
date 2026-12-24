import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSorteosStore } from '~/stores/sorteos'
import { sorteosRepo } from '~/utils/sorteosRepo'

describe('useSorteosStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('loads draws once from IndexedDB, saves new draws, looks them up, and deletes them', async () => {
    await sorteosRepo.guardar({
      id: 'bonoloto:2026-11-20',
      juego: 'bonoloto',
      fecha: '2026-11-20',
      numeros: [1, 2, 3, 4, 5, 6],
      complementario: 7,
      reintegro: 8,
      premios: [],
      origen: 'remoto',
      actualizadoEn: '2026-11-20T21:30:00.000Z'
    })

    const store = useSorteosStore()
    expect(store.cargado).toBe(false)
    expect(store.lista).toEqual([])

    const listSpy = vi.spyOn(sorteosRepo, 'listar')
    await store.cargar()
    await store.cargar()

    expect(listSpy).toHaveBeenCalledTimes(1)
    expect(store.cargado).toBe(true)
    expect(store.buscar('bonoloto', '2026-11-20')?.numeros).toEqual([1, 2, 3, 4, 5, 6])

    const saved = await store.guardar({
      juego: 'primitiva',
      fecha: '2026-11-21',
      numeros: [5, 12, 18, 27, 34, 45],
      complementario: 9,
      reintegro: 3,
      premios: [{ categoria: '5', importe: 8 }],
      origen: 'manual'
    })

    expect(saved.id).toBe('primitiva:2026-11-21')
    expect(store.lista).toHaveLength(2)
    expect(store.buscar('primitiva', '2026-11-21')).toEqual(saved)

    await store.borrar(saved.id)
    expect(store.buscar('primitiva', '2026-11-21')).toBeUndefined()
    expect(store.lista).toHaveLength(1)

    const reloadedRepo = await sorteosRepo.listar()
    expect(reloadedRepo.map(s => s.id)).toEqual(['bonoloto:2026-11-20'])
  })
})
