const SHARED_CHANGE_DEBOUNCE_MS = 4_000

export default defineNuxtPlugin((nuxtApp) => {
  if (!import.meta.client) return

  const lotteryStore = useLotteryStore()
  const {
    isConnected,
    isConfigured,
    isLinked,
    isSyncing,
    hasPendingLocalChanges,
    syncSettings,
    restoreSession,
    loadStartupReconnectPromptPreference,
    preloadGoogleAuth,
    syncNow,
    syncIfReady
  } = useSharedDriveSync()

  let debounceTimer: ReturnType<typeof setTimeout> | null = null

  const buildSharedFingerprint = (): string => {
    const sharedTickets = lotteryStore.tickets
      .filter(ticket => Boolean(ticket.shared))
      .map(ticket => ({
        id: ticket.id,
        title: ticket.title,
        organization: ticket.organization,
        game: ticket.game,
        date: ticket.date,
        drawDate: ticket.drawDate,
        drawDates: ticket.drawDates,
        drawResults: ticket.drawResults,
        numbers: ticket.numbers,
        betsCount: ticket.betsCount,
        barcode: ticket.barcode,
        cost: ticket.cost,
        status: ticket.status,
        prize: ticket.prize,
        verified: ticket.verified,
        collected: ticket.collected,
        collectedAt: ticket.collectedAt,
        notes: ticket.notes,
        ticketPhotoId: ticket.ticketPhotoId,
        ticketPhotoName: ticket.ticketPhotoName,
        ticketPhotoSize: ticket.ticketPhotoSize,
        sharedBy: ticket.sharedBy,
        sharedUpdatedBy: ticket.sharedUpdatedBy,
        updatedAt: ticket.updatedAt
      }))
      .sort((a, b) => a.id.localeCompare(b.id))

    const tombstones = lotteryStore.sharedTombstones
      .toSorted((a, b) => a.id.localeCompare(b.id))

    return JSON.stringify({ sharedTickets, tombstones })
  }

  const scheduleDebouncedSync = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer)
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      if (!syncSettings.value.enabled || !isLinked.value || !isConnected.value || isSyncing.value) {
        return
      }
      void nuxtApp.runWithContext(() => syncNow({ interactiveAuth: false }))
    }, SHARED_CHANGE_DEBOUNCE_MS)
  }

  // Clear any legacy sessionStorage token and check in-memory Google session on boot.
  // If Drive sync is already linked and enabled without a live in-memory session,
  // restoreSession() flags needsReconnect cleanly.
  const restored = restoreSession()
  void nuxtApp.runWithContext(() => loadStartupReconnectPromptPreference?.())
  if (restored && syncSettings.value.enabled && isLinked.value) {
    void nuxtApp.runWithContext(() => syncIfReady({ minIntervalMs: 0 }))
  } else if (!restored && syncSettings.value.enabled && isLinked.value && isConfigured?.value) {
    void nuxtApp.runWithContext(() => preloadGoogleAuth?.())
  }

  watch(buildSharedFingerprint, (nextFingerprint, previousFingerprint) => {
    if (!lotteryStore.isLoaded) return
    if (nextFingerprint === previousFingerprint) return
    if (isSyncing.value) return

    hasPendingLocalChanges.value = true
    if (syncSettings.value.enabled && isLinked.value && isConnected.value) {
      scheduleDebouncedSync()
    }
  })

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      void nuxtApp.runWithContext(() => syncIfReady())
    }
  }

  const handleOnline = () => {
    void nuxtApp.runWithContext(() => syncIfReady())
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnline)
  }
})
