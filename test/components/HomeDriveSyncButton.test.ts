// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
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

const mockVerificationState = {
  proposals: ref<unknown[]>([]),
  expiringSoonPrizes: ref<unknown[]>([]),
  isCheckingPrizes: ref(false),
  isSyncingOfficial: ref(false),
  hasPendingVerification: ref(false),
  pendingVerificationCount: ref(0),
  winningTickets: ref<Array<{ id: string, status: string, prize: number, collected?: boolean }>>([]),
  uncollectedWinningTickets: ref<Array<{ id: string, status: string, prize: number, collected?: boolean }>>([]),
  winningTotalAmount: ref(0),
  uncollectedWinningTotalAmount: ref(0),
  verifyTicketsNow: vi.fn(async () => ({
    checkedCount: 0,
    wonCount: 0,
    refundCount: 0,
    lostCount: 0,
    upgradedCount: 0,
    skippedReviewCount: 0,
    pendingWithoutResultCount: 0,
    totalPrizeFound: 0,
    ranAt: '2026-12-28T12:00:00.000Z'
  }))
}

describe('index.vue home Drive reconnect/sync button and prize verification banner', () => {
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
    globalScope.useTicketVerification = () => mockVerificationState

    mockSyncState.isLinked.value = false
    mockSyncState.isConnected.value = false
    mockSyncState.isConfigured.value = true
    mockSyncState.isAuthorizing.value = false
    mockSyncState.isSyncing.value = false
    mockSyncState.hasPendingLocalChanges.value = false
    mockSyncState.needsPickerAuthorization.value = false
    mockSyncState.lastError.value = null
    mockSyncState.syncNow.mockReset().mockResolvedValue(null)

    mockVerificationState.proposals.value = []
    mockVerificationState.expiringSoonPrizes.value = []
    mockVerificationState.isCheckingPrizes.value = false
    mockVerificationState.isSyncingOfficial.value = false
    mockVerificationState.hasPendingVerification.value = false
    mockVerificationState.pendingVerificationCount.value = 0
    mockVerificationState.winningTickets.value = []
    mockVerificationState.uncollectedWinningTickets.value = []
    mockVerificationState.winningTotalAmount.value = 0
    mockVerificationState.uncollectedWinningTotalAmount.value = 0
    mockVerificationState.verifyTicketsNow.mockReset().mockResolvedValue({
      checkedCount: 0,
      wonCount: 0,
      refundCount: 0,
      lostCount: 0,
      upgradedCount: 0,
      skippedReviewCount: 0,
      pendingWithoutResultCount: 0,
      totalPrizeFound: 0,
      ranAt: '2026-12-28T12:00:00.000Z'
    })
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

  it('renders Comprobar premios button, green up-to-date pill, red pending pill, and invokes verifyTicketsNow', async () => {
    const wrapper = mountHome()
    const statusPill = wrapper.get('[data-testid="home-verification-status"]')
    expect(statusPill.text()).toContain('Comprobación al día')
    expect(statusPill.classes().some(c => c.includes('emerald'))).toBe(true)
    expect(wrapper.find('[data-testid="home-winning-indicator"]').exists()).toBe(false)

    mockVerificationState.hasPendingVerification.value = true
    mockVerificationState.pendingVerificationCount.value = 3
    await wrapper.vm.$nextTick()
    expect(statusPill.text()).toContain('Comprobación pendiente (3)')
    expect(statusPill.classes().some(c => c.includes('red'))).toBe(true)

    mockVerificationState.verifyTicketsNow.mockResolvedValueOnce({
      checkedCount: 2,
      wonCount: 1,
      refundCount: 0,
      lostCount: 1,
      upgradedCount: 0,
      skippedReviewCount: 0,
      pendingWithoutResultCount: 0,
      totalPrizeFound: 100,
      ranAt: '2026-12-28T12:00:00.000Z'
    })

    const verifyBtn = wrapper.get('[data-testid="home-verify-prizes-btn"]')
    await verifyBtn.trigger('click')
    expect(mockVerificationState.verifyTicketsNow).toHaveBeenCalledWith({ forceSync: true })
    expect(mocks.toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      title: '¡1 boleto premiado detectado!',
      color: 'success'
    }))
  })

  it('shows visual winning ticket indicator for uncollected and collected winners', async () => {
    const wrapper = mountHome()

    mockVerificationState.winningTickets.value = [{ id: 't1', status: 'won', prize: 120, collected: false }]
    mockVerificationState.uncollectedWinningTickets.value = [{ id: 't1', status: 'won', prize: 120, collected: false }]
    mockVerificationState.winningTotalAmount.value = 120
    mockVerificationState.uncollectedWinningTotalAmount.value = 120
    await wrapper.vm.$nextTick()

    const indicator = wrapper.get('[data-testid="home-winning-indicator"]')
    expect(indicator.text()).toContain('¡Enhorabuena! Tienes 1 boleto premiado')
    expect(indicator.text()).toContain('120.00 € sin cobrar')
    expect(indicator.text()).toContain('Ver premiados')

    mockVerificationState.uncollectedWinningTickets.value = []
    mockVerificationState.uncollectedWinningTotalAmount.value = 0
    await wrapper.vm.$nextTick()
    expect(indicator.text()).toContain('1 boleto premiado · 120.00 € cobrados')
  })
})
