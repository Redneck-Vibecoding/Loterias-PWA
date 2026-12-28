import { watch } from 'vue'
import { getActivePinia } from 'pinia'
import { useDriveSyncStore } from '~/stores/driveSync'

const AUTO_SYNC_CHECK_INTERVAL_MS = 60 * 60 * 1000

export default defineNuxtPlugin((nuxtApp) => {
  if (!import.meta.client) return

  const {
    isOfflineMode,
    syncOfficialResults,
    syncOfficialResultsIfStale,
    applyAutomaticVerification
  } = useTicketVerification()

  const runVerification = async () => {
    if (typeof applyAutomaticVerification === 'function') {
      await applyAutomaticVerification()
    }
  }

  const triggerStaleSync = () => {
    void nuxtApp.runWithContext(async () => {
      await syncOfficialResultsIfStale()
      await runVerification()
    })
  }

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      triggerStaleSync()
    }
  }

  const handleOnline = () => {
    isOfflineMode.value = false
    void nuxtApp.runWithContext(async () => {
      await syncOfficialResults()
      await runVerification()
    })
  }

  const handleOffline = () => {
    isOfflineMode.value = true
  }

  // Trigger non-blocking initial sync and prize check on app boot regardless of entry route
  triggerStaleSync()

  if (getActivePinia()) {
    const driveSyncStore = useDriveSyncStore()
    watch(
      () => driveSyncStore.lastSummary,
      (summary) => {
        if (!summary) return
        void nuxtApp.runWithContext(async () => {
          await syncOfficialResultsIfStale()
          await runVerification()
        })
      }
    )
  }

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
