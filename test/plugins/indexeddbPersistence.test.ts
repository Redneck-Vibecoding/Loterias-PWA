import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLotteryStore, type LotteryTicket } from '~/stores/lottery'
import { useSettingsStore } from '~/stores/settings'
import { useSorteosStore } from '~/stores/sorteos'
import {
  getTickets,
  setSettings,
  setSharedTombstones,
  setTickets
} from '~/utils/appDatabase'
import {
  getLotteryAttachment,
  saveLotteryAttachment
} from '~/utils/lotteryAttachments'
import { sorteosRepo } from '~/utils/sorteosRepo'

const buildTicket = (overrides: Partial<LotteryTicket> = {}): LotteryTicket => ({
  id: 'ticket-1',
  title: 'Primitiva',
  organization: 'onlae',
  game: 'primitiva',
  gameName: 'La Primitiva',
  date: '2026-11-21',
  cost: 1,
  prize: 0,
  status: 'pending',
  createdAt: '2026-11-21T10:00:00.000Z',
  updatedAt: '2026-11-21T10:00:00.000Z',
  ...overrides
})

describe('00.indexeddb-persistence.client plugin', () => {
  const globalScope = globalThis as Record<string, unknown>
  let scope: ReturnType<typeof effectScope> | null = null

  beforeEach(() => {
    setActivePinia(createPinia())
    globalScope.defineNuxtPlugin = <T>(fn: T) => fn
    globalScope.useLotteryStore = useLotteryStore
    globalScope.useSettingsStore = useSettingsStore
    globalScope.useSorteosStore = useSorteosStore
    globalScope.watch = watch
  })

  afterEach(() => {
    scope?.stop()
    scope = null
    delete globalScope.defineNuxtPlugin
    delete globalScope.useLotteryStore
    delete globalScope.useSettingsStore
    delete globalScope.useSorteosStore
    delete globalScope.watch
    vi.restoreAllMocks()
  })

  it('hydrates tickets, tombstones, normalized settings, and sorteos while cleaning legacy samples and watching mutations', async () => {
    await saveLotteryAttachment({
      id: 'ticket_photo:sample-1',
      dataUrl: 'data:image/jpeg;base64,SGVsbG8h'
    })
    await setTickets([
      buildTicket({ id: 'sample-1', ticketPhotoId: 'ticket_photo:sample-1' }),
      buildTicket({ id: 'real-1', title: 'Valid Ticket', ticketPhoto: 'data:image/jpeg;base64,SHOULDSTRIP' })
    ])
    await setSharedTombstones([
      { id: 't-del', deletedAt: '2026-11-20T10:00:00.000Z' }
    ])
    await setSettings({
      monthlyBudget: 95,
      defaultOrganization: 'once',
      currency: '€',
      googleDriveSync: {
        enabled: true,
        clientId: 'cid',
        apiKey: '',
        fileId: 'fid',
        fileName: '   ',
        includePhotos: false
      }
    })
    await sorteosRepo.guardar({
      id: 'primitiva:2026-11-21',
      juego: 'primitiva',
      fecha: '2026-11-21',
      numeros: [1, 2, 3, 4, 5, 6],
      complementario: 7,
      reintegro: 8,
      premios: [],
      origen: 'remoto',
      actualizadoEn: '2026-11-21T20:00:00.000Z'
    })

    const pluginModule = await import('~/plugins/00.indexeddb-persistence.client')
    const plugin = pluginModule.default as unknown as () => Promise<void>

    scope = effectScope()
    await scope.run(() => plugin())

    const lotteryStore = useLotteryStore()
    const settingsStore = useSettingsStore()
    const sorteosStore = useSorteosStore()

    expect(lotteryStore.isLoaded).toBe(true)
    expect(lotteryStore.tickets.map(t => t.id)).toEqual(['real-1'])
    expect(lotteryStore.sharedTombstones).toHaveLength(1)
    expect(await getLotteryAttachment('ticket_photo:sample-1')).toBeNull()

    expect(settingsStore.monthlyBudget).toBe(95)
    expect(settingsStore.defaultOrganization).toBe('once')
    expect(settingsStore.googleDriveSync.fileName).toBe('lotocontrol-compartidos.json')
    expect(sorteosStore.cargado).toBe(true)
    expect(sorteosStore.lista).toHaveLength(1)

    // Mutating tickets triggers the deep watcher and persists without inline ticketPhoto
    lotteryStore.tickets.push(
      buildTicket({ id: 'real-2', title: 'Added via mutation', ticketPhoto: 'data:image/jpeg;base64,QUJD' })
    )
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 20))

    const persisted = await getTickets()
    expect(persisted?.map(t => t.id)).toEqual(['real-1', 'real-2'])
    expect(persisted?.every(t => t.ticketPhoto === undefined)).toBe(true)
  })
})
