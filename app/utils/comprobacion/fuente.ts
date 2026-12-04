import type { Sorteo } from '../../types/sorteo'
import { sorteosRepo } from '../sorteosRepo'

/**
 * Interchangeable draw result source abstraction.
 * Allows swapping local IndexedDB storage with a future remote static JSON
 * feed (e.g. published by GitHub Actions) without changing verification logic.
 */
export interface DrawResultSource {
  id: string
  label: string
  loadDraws: () => Promise<Sorteo[]>
}

export const localDrawSource: DrawResultSource = {
  id: 'local-indexeddb',
  label: 'Almacenamiento local (IndexedDB)',
  loadDraws: () => sorteosRepo.listar()
}
