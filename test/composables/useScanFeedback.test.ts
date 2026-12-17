// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useScanFeedback } from '~/composables/useScanFeedback'

const createMockAudioContext = (initialState: AudioContextState = 'running') => {
  const oscillator = {
    type: 'sine',
    frequency: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn()
  }
  const gainNode = {
    gain: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn()
    },
    connect: vi.fn()
  }
  const resume = vi.fn().mockResolvedValue(undefined)

  const ctx = {
    state: initialState,
    currentTime: 10,
    destination: {},
    resume,
    createOscillator: vi.fn(() => oscillator),
    createGain: vi.fn(() => gainNode)
  }

  return { ctx, oscillator, gainNode, resume }
}

describe('useScanFeedback', () => {
  const originalAudioContext = window.AudioContext
  const originalWebkitAudioContext = window.webkitAudioContext
  const originalVibrate = navigator.vibrate

  beforeEach(() => {
    delete window.scanAudioContext
  })

  afterEach(() => {
    delete window.scanAudioContext
    Object.defineProperty(window, 'AudioContext', {
      value: originalAudioContext,
      configurable: true,
      writable: true
    })
    Object.defineProperty(window, 'webkitAudioContext', {
      value: originalWebkitAudioContext,
      configurable: true,
      writable: true
    })
    Object.defineProperty(navigator, 'vibrate', {
      value: originalVibrate,
      configurable: true,
      writable: true
    })
    vi.restoreAllMocks()
  })

  it('initializes AudioContext via standard or webkit fallback and resumes when suspended', async () => {
    const { ctx, resume } = createMockAudioContext('suspended')
    const WebkitAudioCtor = vi.fn(() => ctx)

    Object.defineProperty(window, 'AudioContext', { value: undefined, configurable: true, writable: true })
    Object.defineProperty(window, 'webkitAudioContext', { value: WebkitAudioCtor, configurable: true, writable: true })

    const { initAudio } = useScanFeedback()
    await initAudio()

    expect(WebkitAudioCtor).toHaveBeenCalledTimes(1)
    expect(window.scanAudioContext).toBe(ctx)
    expect(resume).toHaveBeenCalledTimes(1)
  })

  it('handles missing AudioContext and initialization errors without throwing', async () => {
    Object.defineProperty(window, 'AudioContext', { value: undefined, configurable: true, writable: true })
    Object.defineProperty(window, 'webkitAudioContext', { value: undefined, configurable: true, writable: true })

    const { initAudio } = useScanFeedback()
    await expect(initAudio()).resolves.toBeUndefined()

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    Object.defineProperty(window, 'AudioContext', {
      value: vi.fn(() => {
        throw new Error('Blocked audio')
      }),
      configurable: true,
      writable: true
    })

    await expect(initAudio()).resolves.toBeUndefined()
    expect(consoleSpy).toHaveBeenCalledTimes(1)
  })

  it('triggers haptic vibration and 880 Hz audio beep and survives audio errors', () => {
    const vibrateMock = vi.fn(() => true)
    Object.defineProperty(navigator, 'vibrate', {
      value: vibrateMock,
      configurable: true,
      writable: true
    })

    const { ctx, oscillator, gainNode } = createMockAudioContext('running')
    Object.defineProperty(window, 'AudioContext', {
      value: vi.fn(() => ctx),
      configurable: true,
      writable: true
    })

    const { triggerFeedback } = useScanFeedback()
    triggerFeedback()

    expect(vibrateMock).toHaveBeenCalledWith(200)
    expect(oscillator.type).toBe('sine')
    expect(oscillator.frequency.setValueAtTime).toHaveBeenCalledWith(880, 10)
    expect(gainNode.gain.setValueAtTime).toHaveBeenCalledWith(0.1, 10)
    expect(gainNode.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(0.001, 10.1)
    expect(oscillator.connect).toHaveBeenCalledWith(gainNode)
    expect(gainNode.connect).toHaveBeenCalledWith(ctx.destination)
    expect(oscillator.start).toHaveBeenCalledTimes(1)
    expect(oscillator.stop).toHaveBeenCalledWith(10.1)

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    ctx.createOscillator.mockImplementationOnce(() => {
      throw new Error('AudioNode error')
    })
    expect(() => triggerFeedback()).not.toThrow()
    expect(consoleSpy).toHaveBeenCalledTimes(1)
  })
})
