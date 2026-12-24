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

  beforeEach(() => {
    vi.useFakeTimers()
    stateMap = new Map()
    reloadMock = vi.fn()

    Object.defineProperty(window, 'location', {
      value: { ...originalLocation, reload: reloadMock },
      configurable: true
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

  it('detects waiting and installing updates, posts SKIP_WAITING, and reloads on controllerchange or fallback timeout', async () => {
    const swContainer = createEventTargetStub()
    const installingWorker = {
      state: 'installing',
      ...createEventTargetStub()
    }
    const waitingWorker = {
      postMessage: vi.fn()
    }
    const registration = {
      waiting: null as typeof waitingWorker | null,
      installing: installingWorker,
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
    expect(updateAvailable.value).toBe(false)

    // Simulate installing worker reaching installed state while controller exists
    installingWorker.state = 'installed'
    installingWorker.dispatch('statechange')
    expect(updateAvailable.value).toBe(true)

    // Controllerchange reloads when updateAvailable is true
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
