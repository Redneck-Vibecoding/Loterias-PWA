import { describe, expect, it } from 'vitest'
import type { Sorteo } from '~/types/sorteo'
import { sorteosRepo } from '~/utils/sorteosRepo'

const buildDraw = (overrides: Partial<Sorteo> = {}): Sorteo => ({
  id: 'primitiva:2026-11-21',
  juego: 'primitiva',
  fecha: '2026-11-21',
  numeros: [5, 12, 18, 27, 34, 45],
  complementario: 9,
  reintegro: 3,
  premios: [{ categoria: '5', importe: 8 }],
  origen: 'manual',
  actualizadoEn: '2026-11-21T21:30:00.000Z',
  ...overrides
})

describe('sorteosRepo', () => {
  it('lists, saves, updates, and deletes draws in IndexedDB', async () => {
    expect(await sorteosRepo.listar()).toEqual([])

    const firstDraw = buildDraw()
    const secondDraw = buildDraw({
      id: 'bonoloto:2026-11-22',
      juego: 'bonoloto',
      fecha: '2026-11-22'
    })

    await sorteosRepo.guardar(firstDraw)
    await sorteosRepo.guardar(secondDraw)

    const initialList = await sorteosRepo.listar()
    expect(initialList).toHaveLength(2)

    const updatedDraw = buildDraw({
      premios: [{ categoria: '5', importe: 12 }]
    })
    await sorteosRepo.guardar(updatedDraw)

    const afterUpdate = await sorteosRepo.listar()
    expect(afterUpdate.find(s => s.id === firstDraw.id)?.premios[0]?.importe).toBe(12)

    await sorteosRepo.borrar(firstDraw.id)
    const afterDelete = await sorteosRepo.listar()
    expect(afterDelete.map(s => s.id)).toEqual([secondDraw.id])
  })
})
