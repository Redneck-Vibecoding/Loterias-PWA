// @vitest-environment happy-dom
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type ListenerFn = () => void

const createEventTargetStub = () => {
  const listeners = new Map<string, ListenerFn[]>()
  return {
    addEventListener: vi.fn((event: string, cb: ListenerFn) => {
      const list = listeners.get(event) ?? []
      list.push(cb)
      listeners.set(event, list)
    }),
    dispatch(event: string) {
      for (const cb of listeners.get(event) ?? []) {
        cb()
      }
    }
  }
}

describe('pwa-update.client plugin', () => {
  const globalScope = globalThis as Record<string, unknown>
  const originalServiceWorkerDescriptor = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
  const originalLocation = window.location

  let stateMap: Map<string, ReturnType<typeof ref>>
  let reloadMock: ReturnType<typeof vi.fn>

  const registeredDocListeners: Array<{ type: string, listener: EventListenerOrEventListenerObject }> = []
  const registeredWinListeners: Array<{ type: string, listener: EventListenerOrEventListenerObject }> = []

  beforeEach(() => {
    vi.useFakeTimers()
    stateMap = new Map()
    reloadMock = vi.fn()

    Object.defineProperty(window, 'location', {
      value: { ...originalLocation, reload: reloadMock },
      configurable: true
    })

    const origDocAdd = document.addEventListener.bind(document)
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
      registeredDocListeners.push({ type, listener })
      return origDocAdd(type, listener, options)
    })

    const origWinAdd = window.addEventListener.bind(window)
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      registeredWinListeners.push({ type, listener })
      return origWinAdd(type, listener, options)
    })

    globalScope.defineNuxtPlugin = <T>(fn: T) => fn
    globalScope.useState = <T>(key: string, init: () => T) => {
      if (!stateMap.has(key)) {
        stateMap.set(key, ref(init()))
      }
      return stateMap.get(key)
    }
  })

  afterEach(() => {
    for (const entry of registeredDocListeners.splice(0)) {
      document.removeEventListener(entry.type, entry.listener)
    }
    for (const entry of registeredWinListeners.splice(0)) {
      window.removeEventListener(entry.type, entry.listener)
    }
    if (originalServiceWorkerDescriptor) {
      Object.defineProperty(navigator, 'serviceWorker', originalServiceWorkerDescriptor)
    } else {
      delete (navigator as unknown as Record<string, unknown>).serviceWorker
    }
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      configurable: true
    })
    delete globalScope.defineNuxtPlugin
    delete globalScope.useState
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('exits safely when serviceWorker is unsupported', async () => {
    delete (navigator as unknown as Record<string, unknown>).serviceWorker

    const pluginModule = await import('~/plugins/pwa-update.client')
    const plugin = pluginModule.default as unknown as () => void
    expect(() => plugin()).not.toThrow()
    expect(stateMap.size).toBe(0)
  })

  it('checks for updates on ready/resume/pageshow/online, exposes swCheckUpdate, posts SKIP_WAITING, and reloads once on controllerchange', async () => {
    const swContainer = createEventTargetStub()
    const installingWorker = {
      state: 'installing',
      ...createEventTargetStub()
    }
    const waitingWorker = {
      postMessage: vi.fn()
    }
    const updateMock = vi.fn().mockResolvedValue(undefined)
    const registration = {
      waiting: null as typeof waitingWorker | null,
      installing: installingWorker,
      update: updateMock,
      ...createEventTargetStub()
    }

    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        controller: {},
        ready: Promise.resolve(registration),
        addEventListener: swContainer.addEventListener
      },
      configurable: true
    })

    const pluginModule = await import('~/plugins/pwa-update.client')
    const plugin = pluginModule.default as unknown as () => void
    plugin()

    await Promise.resolve()
    await Promise.resolve()

    const updateAvailable = stateMap.get('swUpdateAvailable')!
    const triggerUpdate = stateMap.get('swUpdateTrigger')!
    const checkUpdate = stateMap.get('swCheckUpdate')!
    expect(updateAvailable.value).toBe(false)
    expect(updateMock).toHaveBeenCalledTimes(1)

    // Visibility change inside 30s cooldown is throttled
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
    expect(updateMock).toHaveBeenCalledTimes(1)

    // After cooldown expires, visibilitychange triggers update()
    await vi.advanceTimersByTimeAsync(31_000)
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
    expect(updateMock).toHaveBeenCalledTimes(2)

    // iOS bfcache pageshow (persisted=true) and online force update() immediately
    const pageshowEvent = new Event('pageshow')
    Object.defineProperty(pageshowEvent, 'persisted', { value: true })
    window.dispatchEvent(pageshowEvent)
    await Promise.resolve()
    expect(updateMock).toHaveBeenCalledTimes(3)

    window.dispatchEvent(new Event('online'))
    await Promise.resolve()
    expect(updateMock).toHaveBeenCalledTimes(4)

    // Manual swCheckUpdate triggers update() and reports 'updated' while installing
    const checkRes = await (checkUpdate.value as () => Promise<string>)()
    expect(updateMock).toHaveBeenCalledTimes(5)
    expect(checkRes).toBe('updated')

    // Simulate installing worker reaching installed state while controller exists
    installingWorker.state = 'installed'
    installingWorker.dispatch('statechange')
    expect(updateAvailable.value).toBe(true)

    // Controllerchange reloads once even if dispatched repeatedly
    swContainer.dispatch('controllerchange')
    swContainer.dispatch('controllerchange')
    expect(reloadMock).toHaveBeenCalledTimes(1)

    // Triggering update posts SKIP_WAITING to waiting worker and schedules fallback reload
    registration.waiting = waitingWorker
    registration.dispatch('updatefound')
    ;(triggerUpdate.value as () => void)()
    expect(waitingWorker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })

    await vi.advanceTimersByTimeAsync(100)
    expect(reloadMock).toHaveBeenCalledTimes(2)
  })
})
