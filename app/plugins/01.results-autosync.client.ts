const AUTO_SYNC_CHECK_INTERVAL_MS = 60 * 60 * 1000

export default defineNuxtPlugin((nuxtApp) => {
  if (!import.meta.client) return

  const { isOfflineMode, syncOfficialResults, syncOfficialResultsIfStale } = useTicketVerification()

  const triggerStaleSync = () => {
    void nuxtApp.runWithContext(() => syncOfficialResultsIfStale())
  }

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      triggerStaleSync()
    }
  }

  const handleOnline = () => {
    isOfflineMode.value = false
    void nuxtApp.runWithContext(() => syncOfficialResults())
  }

  const handleOffline = () => {
    isOfflineMode.value = true
  }

  // Trigger non-blocking initial sync on app boot regardless of entry route
  triggerStaleSync()

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        triggerStaleSync()
      }
    }, AUTO_SYNC_CHECK_INTERVAL_MS)
  }
})
