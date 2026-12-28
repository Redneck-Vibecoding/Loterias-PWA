// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import IndexPage from '~/pages/index.vue'
import { useLotteryStore } from '~/stores/lottery'
import type { SharedSyncSummary } from '~/utils/googleDriveSync'
import {
  defaultComponentMocks,
  installNuxtAutoImportMocks,
  nuxtUiStubs,
  restoreNuxtAutoImportMocks,
  type NuxtAutoImportMocks
} from '../helpers/nuxtComponentMocks'

const mockSyncState = {
  isLinked: ref(false),
  isConnected: ref(false),
  isConfigured: ref(true),
  isAuthorizing: ref(false),
  isSyncing: ref(false),
  hasPendingLocalChanges: ref(false),
  needsPickerAuthorization: ref(false),
  lastError: ref<string | null>(null),
  syncNow: vi.fn<() => Promise<SharedSyncSummary | null>>(async () => null)
}

vi.mock('~/composables/useSharedDriveSync', () => ({
  useSharedDriveSync: () => mockSyncState
}))

describe('index.vue home Drive reconnect/sync button', () => {
  const globalScope = globalThis as Record<string, unknown>
  let mocks: NuxtAutoImportMocks
  let savedLotteryStore: { existed: boolean, value: unknown }
  let savedVerification: { existed: boolean, value: unknown }

  beforeEach(() => {
    setActivePinia(createPinia())
    mocks = installNuxtAutoImportMocks()

    savedLotteryStore = {
      existed: Object.hasOwn(globalScope, 'useLotteryStore'),
      value: globalScope.useLotteryStore
    }
    savedVerification = {
      existed: Object.hasOwn(globalScope, 'useTicketVerification'),
      value: globalScope.useTicketVerification
    }

    globalScope.useLotteryStore = useLotteryStore
    globalScope.useTicketVerification = () => ({
      proposals: computed(() => []),
      expiringSoonPrizes: computed(() => [])
    })

    mockSyncState.isLinked.value = false
    mockSyncState.isConnected.value = false
    mockSyncState.isConfigured.value = true
    mockSyncState.isAuthorizing.value = false
    mockSyncState.isSyncing.value = false
    mockSyncState.hasPendingLocalChanges.value = false
    mockSyncState.needsPickerAuthorization.value = false
    mockSyncState.lastError.value = null
    mockSyncState.syncNow.mockReset().mockResolvedValue(null)
  })

  afterEach(() => {
    restoreNuxtAutoImportMocks()
    if (savedLotteryStore.existed) {
      globalScope.useLotteryStore = savedLotteryStore.value
    } else {
      Reflect.deleteProperty(globalScope, 'useLotteryStore')
    }
    if (savedVerification.existed) {
      globalScope.useTicketVerification = savedVerification.value
    } else {
      Reflect.deleteProperty(globalScope, 'useTicketVerification')
    }
    vi.restoreAllMocks()
  })

  const mountHome = () =>
    mount(IndexPage, {
      global: {
        stubs: {
          ...nuxtUiStubs,
          PeriodFilterBar: true,
          TicketCard: true,
          TicketFormModal: true,
          CheckPrizeModal: true,
          TicketViewerModal: true
        },
        mocks: defaultComponentMocks
      }
    })

  it('hides Drive button when unlinked', () => {
    const wrapper = mountHome()
    expect(wrapper.text()).not.toContain('Reconectar Drive')
    expect(wrapper.text()).not.toContain('Sincronizar')
  })

  it('shows Reconectar Drive when linked and disconnected, calls syncNow, and emits success or Picker error toast', async () => {
    mockSyncState.isLinked.value = true
    mockSyncState.isConnected.value = false
    mockSyncState.syncNow.mockResolvedValueOnce({
      syncedAt: '2026-12-28T10:00:00.000Z',
      pulledCount: 2,
      pushedCount: 1,
      deletedLocalCount: 0,
      deletedRemoteCount: 0,
      skippedLargePhotos: 0,
      remoteUpdated: true,
      revision: 3
    })

    const wrapper = mountHome()
    const driveBtn = wrapper.findAll('button').find(btn => btn.text().includes('Reconectar Drive'))
    expect(driveBtn).toBeDefined()

    await driveBtn!.trigger('click')
    expect(mockSyncState.syncNow).toHaveBeenCalledWith({ interactiveAuth: true })
    expect(mocks.toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Sincronización completada',
      description: '+2 recibidos · ↑1 enviados',
      color: 'success'
    }))

    // Picker error surfaces warning toast with Abrir Ajustes action
    mockSyncState.needsPickerAuthorization.value = true
    mockSyncState.lastError.value = 'Selecciona con Google Picker'
    mockSyncState.syncNow.mockResolvedValueOnce(null)
    await driveBtn!.trigger('click')

    expect(mocks.toastAdd).toHaveBeenLastCalledWith(expect.objectContaining({
      title: 'Autorización necesaria con Google Picker',
      color: 'warning'
    }))
    const lastPayload = mocks.toastAdd.mock.calls.at(-1)?.[0]
    lastPayload?.actions?.[0]?.onClick?.()
    expect(mocks.navigateTo).toHaveBeenCalledWith('/settings')
  })

  it('shows Sincronizar and pending changes indicator when connected', () => {
    mockSyncState.isLinked.value = true
    mockSyncState.isConnected.value = true
    mockSyncState.hasPendingLocalChanges.value = true

    const wrapper = mountHome()
    const syncBtn = wrapper.findAll('button').find(btn => btn.text().includes('Sincronizar'))
    expect(syncBtn).toBeDefined()
    expect(syncBtn!.find('span[title="Cambios locales pendientes de sincronizar"]').exists()).toBe(true)
  })
})
