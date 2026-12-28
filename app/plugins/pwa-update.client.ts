const UPDATE_AVAILABLE_STATE = 'swUpdateAvailable'
const UPDATE_TRIGGER_STATE = 'swUpdateTrigger'
const UPDATE_CHECK_STATE = 'swCheckUpdate'
const UPDATE_CHECK_COOLDOWN_MS = 30_000

export type SwUpdateCheckResult = 'updated' | 'up-to-date' | 'unsupported'

const setWaitingListener = (registration: ServiceWorkerRegistration, onUpdate: () => void) => {
  if (!registration.installing) return
  const worker = registration.installing
  worker.addEventListener('statechange', () => {
    if (worker.state === 'installed' && navigator.serviceWorker.controller) {
      onUpdate()
    }
  })
}

export default defineNuxtPlugin(() => {
  if (!import.meta.client || !('serviceWorker' in navigator)) {
    return
  }

  const updateAvailable = useState<boolean>(UPDATE_AVAILABLE_STATE, () => false)
  const triggerUpdate = useState<(() => void) | null>(UPDATE_TRIGGER_STATE, () => null)
  const checkUpdateState = useState<(() => Promise<SwUpdateCheckResult>) | null>(UPDATE_CHECK_STATE, () => null)

  let currentRegistration: ServiceWorkerRegistration | null = null
  const hadInitialController = Boolean(navigator.serviceWorker.controller)
  let hasReloadedFromControllerChange = false
  let lastUpdateCheckAt = 0

  const highlightUpdate = () => {
    updateAvailable.value = true
  }

  const refreshController = () => {
    if (hasReloadedFromControllerChange) return
    if (updateAvailable.value || hadInitialController) {
      hasReloadedFromControllerChange = true
      window.location.reload()
    }
  }

  const checkForUpdate = async (force = false): Promise<SwUpdateCheckResult> => {
    if (!currentRegistration || typeof currentRegistration.update !== 'function') {
      return 'unsupported'
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'up-to-date'
    }
    const now = Date.now()
    if (!force && lastUpdateCheckAt > 0 && (now - lastUpdateCheckAt) < UPDATE_CHECK_COOLDOWN_MS) {
      return updateAvailable.value ? 'updated' : 'up-to-date'
    }
    lastUpdateCheckAt = now

    try {
      await currentRegistration.update()
    } catch {
      return updateAvailable.value ? 'updated' : 'up-to-date'
    }

    if (currentRegistration.waiting) {
      highlightUpdate()
      return 'updated'
    }
    if (currentRegistration.installing || updateAvailable.value) {
      return 'updated'
    }
    return 'up-to-date'
  }

  navigator.serviceWorker.addEventListener('controllerchange', refreshController)

  const watchRegistration = (registration: ServiceWorkerRegistration) => {
    currentRegistration = registration
    if (registration.waiting) {
      highlightUpdate()
    }
    registration.addEventListener('updatefound', () => setWaitingListener(registration, highlightUpdate))
    setWaitingListener(registration, highlightUpdate)
    void checkForUpdate(true)
  }

  navigator.serviceWorker.ready.then(watchRegistration)

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate()
      }
    })
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pageshow', (event) => {
      if ((event as PageTransitionEvent).persisted) {
        void checkForUpdate(true)
      }
    })
    window.addEventListener('online', () => {
      void checkForUpdate(true)
    })
  }

  checkUpdateState.value = () => checkForUpdate(true)

  triggerUpdate.value = () => {
    if (currentRegistration?.waiting) {
      currentRegistration.waiting.postMessage({ type: 'SKIP_WAITING' })
    }

    // Always force reload as a fallback, even if waiting worker is gone or skipped already
    setTimeout(() => {
      window.location.reload()
    }, 100)
  }
})
