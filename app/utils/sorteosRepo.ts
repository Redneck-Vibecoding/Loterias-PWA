import type { Sorteo } from '../types/sorteo'

/**
 * Base de datos SEPARADA de la de boletos: así no necesitas subir la versión
 * ni migrar tu esquema actual. Si prefieres una sola BD, mueve el
 * onupgradeneeded a tu capa existente.
 */
const DB = 'lotocontrol-sorteos'
const STORE = 'sorteos'

const abrir = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: 'id' })
      store.createIndex('juego', 'juego')
      store.createIndex('fecha', 'fecha')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

const tx = async <T>(modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await abrir()
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, modo)
    const r = fn(t.objectStore(STORE))
    t.oncomplete = () => { db.close(); resolve(r.result) }
    t.onerror = () => { db.close(); reject(t.error) }
  })
}

export const sorteosRepo = {
  listar: () => tx<Sorteo[]>('readonly', (s) => s.getAll()),
  guardar: (sorteo: Sorteo) => tx('readwrite', (s) => s.put(sorteo)),
  borrar: (id: string) => tx('readwrite', (s) => s.delete(id)),
}
