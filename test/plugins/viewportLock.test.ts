// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

function createMultiTouchEvent(type: 'touchstart' | 'touchmove', touchCount: number): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  const touches = Array.from({ length: touchCount }, () => ({ clientX: 100, clientY: 100 }))
  Object.defineProperty(event, 'touches', { value: touches })
  return event
}

describe('03.viewport-lock.client plugin', () => {
  const globalScope = globalThis as Record<string, unknown>
  let hadDefineNuxtPlugin = false
  let originalDefineNuxtPlugin: unknown

  beforeEach(() => {
    hadDefineNuxtPlugin = Object.hasOwn(globalScope, 'defineNuxtPlugin')
    originalDefineNuxtPlugin = globalScope.defineNuxtPlugin
    globalScope.defineNuxtPlugin = <T>(fn: T) => fn
  })

  afterEach(() => {
    if (hadDefineNuxtPlugin) {
      globalScope.defineNuxtPlugin = originalDefineNuxtPlugin
    } else {
      Reflect.deleteProperty(globalScope, 'defineNuxtPlugin')
    }
  })

  it('prevents gesture events and multi-touch events while allowing single-touch events', async () => {
    const { registerViewportZoomLock } = await import('~/plugins/03.viewport-lock.client')
    const cleanup = registerViewportZoomLock(document)

    try {
      for (const gestureType of ['gesturestart', 'gesturechange', 'gestureend']) {
        const gestureEvent = new Event(gestureType, { bubbles: true, cancelable: true })
        document.dispatchEvent(gestureEvent)
        expect(gestureEvent.defaultPrevented).toBe(true)
      }

      const pinchStart = createMultiTouchEvent('touchstart', 2)
      document.dispatchEvent(pinchStart)
      expect(pinchStart.defaultPrevented).toBe(true)

      const pinchMove = createMultiTouchEvent('touchmove', 2)
      document.dispatchEvent(pinchMove)
      expect(pinchMove.defaultPrevented).toBe(true)

      const singleStart = createMultiTouchEvent('touchstart', 1)
      document.dispatchEvent(singleStart)
      expect(singleStart.defaultPrevented).toBe(false)

      const singleMove = createMultiTouchEvent('touchmove', 1)
      document.dispatchEvent(singleMove)
      expect(singleMove.defaultPrevented).toBe(false)
    } finally {
      cleanup()
    }
  })

  it('removes all listeners on cleanup', async () => {
    const { registerViewportZoomLock } = await import('~/plugins/03.viewport-lock.client')
    const cleanup = registerViewportZoomLock(document)
    cleanup()

    for (const gestureType of ['gesturestart', 'gesturechange', 'gestureend']) {
      const gestureEvent = new Event(gestureType, { bubbles: true, cancelable: true })
      document.dispatchEvent(gestureEvent)
      expect(gestureEvent.defaultPrevented).toBe(false)
    }

    const pinchStart = createMultiTouchEvent('touchstart', 2)
    document.dispatchEvent(pinchStart)
    expect(pinchStart.defaultPrevented).toBe(false)

    const pinchMove = createMultiTouchEvent('touchmove', 2)
    document.dispatchEvent(pinchMove)
    expect(pinchMove.defaultPrevented).toBe(false)
  })
})
