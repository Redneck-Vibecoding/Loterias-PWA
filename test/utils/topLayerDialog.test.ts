// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  canTransitionDisplay,
  closeTopLayerDialog,
  isPointerOutsideDialog,
  resetTopLayerSupportCache,
  supportsDialogClosedBy,
  supportsTopLayerExit
} from '~/utils/topLayerDialog'

describe('topLayerDialog utility', () => {
  afterEach(() => {
    resetTopLayerSupportCache()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('returns false for canTransitionDisplay when CSS.supports is missing or returns false', () => {
    const origCss = window.CSS
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { supports: vi.fn(() => false) }
    })

    expect(canTransitionDisplay()).toBe(false)
    // Cached result avoids calling CSS.supports again until cache reset
    expect(canTransitionDisplay()).toBe(false)

    resetTopLayerSupportCache()
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: undefined
    })
    expect(canTransitionDisplay()).toBe(false)

    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: origCss
    })
  })

  it('probes element transition and caches true when computed display stays block during transition', () => {
    const origCss = window.CSS
    const origGetComputedStyle = window.getComputedStyle
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { supports: vi.fn(() => true) }
    })

    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ display: 'block' } as CSSStyleDeclaration))

    expect(canTransitionDisplay()).toBe(true)
    expect(supportsTopLayerExit()).toBe(true)

    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: origCss
    })
    window.getComputedStyle = origGetComputedStyle
  })

  it('detects closedBy property support on HTMLDialogElement.prototype', () => {
    const hasClosedBy = 'closedBy' in HTMLDialogElement.prototype
    expect(supportsDialogClosedBy()).toBe(hasClosedBy)
  })

  it('checks pointer coordinates against dialog bounding rect', () => {
    const dialog = document.createElement('dialog')
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      right: 500,
      top: 80,
      bottom: 480,
      width: 400,
      height: 400,
      x: 100,
      y: 80,
      toJSON: () => ({})
    })

    expect(isPointerOutsideDialog({ clientX: 50, clientY: 200 }, dialog)).toBe(true)
    expect(isPointerOutsideDialog({ clientX: 550, clientY: 200 }, dialog)).toBe(true)
    expect(isPointerOutsideDialog({ clientX: 250, clientY: 20 }, dialog)).toBe(true)
    expect(isPointerOutsideDialog({ clientX: 250, clientY: 520 }, dialog)).toBe(true)
    expect(isPointerOutsideDialog({ clientX: 250, clientY: 200 }, dialog)).toBe(false)

    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({})
    })
    expect(isPointerOutsideDialog({ clientX: 10, clientY: 10 }, dialog)).toBe(false)
  })

  it('closes immediately when top-layer exit transitions are supported and skips when already closed', async () => {
    const origCss = window.CSS
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { supports: vi.fn(() => true) }
    })
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ display: 'block' } as CSSStyleDeclaration))

    const dialog = document.createElement('dialog')
    const closeSpy = vi.fn(() => {
      dialog.open = false
    })
    dialog.close = closeSpy

    // Closed dialog is a no-op
    dialog.open = false
    await closeTopLayerDialog(dialog)
    expect(closeSpy).not.toHaveBeenCalled()

    // Open dialog closes immediately
    dialog.open = true
    await closeTopLayerDialog(dialog)
    expect(closeSpy).toHaveBeenCalledTimes(1)
    expect(dialog.hasAttribute('data-closing')).toBe(false)

    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: origCss
    })
  })

  it('waits for exit animations with data-closing fallback when top-layer exit is unsupported', async () => {
    const origCss = window.CSS
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { supports: vi.fn(() => false) }
    })

    const dialog = document.createElement('dialog')
    dialog.open = true
    const closeSpy = vi.fn(() => {
      dialog.open = false
    })
    dialog.close = closeSpy

    let resolveAnim!: () => void
    const finishedPromise = new Promise<Animation>((resolve) => {
      resolveAnim = () => resolve({} as Animation)
    })
    dialog.getAnimations = vi.fn(() => [{ finished: finishedPromise } as Animation])

    const closing = closeTopLayerDialog(dialog)
    expect(dialog.hasAttribute('data-closing')).toBe(true)
    expect(closeSpy).not.toHaveBeenCalled()

    // Calling again while already closing is ignored
    await closeTopLayerDialog(dialog)
    expect(closeSpy).not.toHaveBeenCalled()

    resolveAnim()
    await closing

    expect(dialog.hasAttribute('data-closing')).toBe(false)
    expect(closeSpy).toHaveBeenCalledTimes(1)

    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: origCss
    })
  })
})
