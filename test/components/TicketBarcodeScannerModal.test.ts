// @vitest-environment happy-dom
import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TicketBarcodeScannerModal from '~/components/TicketBarcodeScannerModal.vue'
import { defaultComponentMocks, nuxtUiStubs } from '../helpers/nuxtComponentMocks'

const mocks = vi.hoisted(() => ({
  detectFromImageMock: vi.fn(),
  setPureOverridesMock: vi.fn(),
  setVqrOverridesMock: vi.fn()
}))

vi.mock('barcode-detector/pure', () => ({
  BarcodeDetector: vi.fn().mockImplementation(() => ({
    detect: vi.fn().mockResolvedValue([])
  })),
  setZXingModuleOverrides: (...args: unknown[]) => mocks.setPureOverridesMock(...args)
}))

vi.mock('~/utils/barcode', async () => {
  const actual = await vi.importActual<typeof import('~/utils/barcode')>('~/utils/barcode')
  return {
    ...actual,
    detectBarcodesFromImage: (...args: unknown[]) => mocks.detectFromImageMock(...args)
  }
})

vi.mock('vue-qrcode-reader', async () => {
  const { defineComponent, h } = await import('vue')
  const QrcodeStream = defineComponent({
    name: 'QrcodeStream',
    props: {
      constraints: { type: Object, required: true },
      formats: { type: Array, required: true },
      torch: { type: Boolean, default: false },
      track: { type: Function, default: undefined }
    },
    emits: ['detect', 'camera-on', 'error'],
    setup(props) {
      return () => h('div', {
        'data-testid': 'qrcode-stream-stub',
        'data-constraints': JSON.stringify(props.constraints)
      })
    }
  })
  return {
    QrcodeStream,
    setZXingModuleOverrides: (...args: unknown[]) => mocks.setVqrOverridesMock(...args)
  }
})

vi.mock('~/composables/useScanFeedback', () => ({
  useScanFeedback: () => ({
    initAudio: vi.fn(),
    triggerFeedback: vi.fn()
  })
}))

describe('TicketBarcodeScannerModal.vue', () => {
  beforeEach(() => {
    mocks.detectFromImageMock.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('configures local WASM overrides for both barcode-detector and vue-qrcode-reader', () => {
    mount(TicketBarcodeScannerModal, {
      props: { open: true },
      global: { stubs: { ...nuxtUiStubs, Teleport: true }, mocks: defaultComponentMocks }
    })

    expect(mocks.setPureOverridesMock).toHaveBeenCalled()
    expect(mocks.setVqrOverridesMock).toHaveBeenCalled()
  })

  it('steps down HD constraints on OverconstrainedError before showing camera error', async () => {
    const wrapper = mount(TicketBarcodeScannerModal, {
      props: { open: true },
      global: { stubs: { ...nuxtUiStubs, Teleport: true }, mocks: defaultComponentMocks }
    })
    const getStream = () => wrapper.findComponent({ name: 'QrcodeStream' })

    expect(getStream().props('constraints')).toEqual({
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 720 }
    })

    getStream().vm.$emit('error', { name: 'OverconstrainedError' })
    await flushPromises()
    expect(getStream().props('constraints')).toEqual({ facingMode: 'environment' })
    expect(wrapper.text()).not.toContain('no es compatible con las restricciones')

    getStream().vm.$emit('error', { name: 'OverconstrainedError' })
    await flushPromises()
    expect(getStream().props('constraints')).toEqual({})
    expect(wrapper.text()).not.toContain('no es compatible con las restricciones')

    getStream().vm.$emit('error', { name: 'OverconstrainedError' })
    await flushPromises()
    expect(wrapper.text()).toContain('no es compatible con las restricciones')
  })

  it('emits detected payload from live camera and updates ready status indicator', async () => {
    const wrapper = mount(TicketBarcodeScannerModal, {
      props: { open: true },
      global: { stubs: { ...nuxtUiStubs, Teleport: true }, mocks: defaultComponentMocks }
    })
    const getStream = () => wrapper.findComponent({ name: 'QrcodeStream' })

    expect(wrapper.text()).toContain('Iniciando cámara…')

    getStream().vm.$emit('camera-on', { torch: true })
    await flushPromises()
    expect(wrapper.text()).toContain('Cámara activa')
    expect(wrapper.text()).toContain('Linterna')

    getStream().vm.$emit('detect', [{ rawValue: ' A=123;P=456 ', format: 'qr_code' }])
    await flushPromises()
    expect(wrapper.emitted('detected')?.[0]).toEqual([
      { rawValue: 'A=123;P=456', format: 'qr_code' }
    ])
  })

  it('scans barcode from selected image file and shows warning when none found', async () => {
    const wrapper = mount(TicketBarcodeScannerModal, {
      props: { open: true },
      global: { stubs: { ...nuxtUiStubs, Teleport: true }, mocks: defaultComponentMocks }
    })

    const fileInput = wrapper.find('input[type="file"]')
    const fakeFile = new File(['png-bytes'], 'ticket.png', { type: 'image/png' })
    Object.defineProperty(fileInput.element, 'files', { value: [fakeFile], configurable: true })

    mocks.detectFromImageMock.mockResolvedValueOnce([])
    await fileInput.trigger('change')
    await flushPromises()
    expect(wrapper.text()).toContain('No se encontró ningún código de barras o QR')

    mocks.detectFromImageMock.mockResolvedValueOnce([{ rawValue: '84123456789012345678', format: 'code_128' }])
    await fileInput.trigger('change')
    await flushPromises()
    expect(wrapper.emitted('detected')?.[0]).toEqual([
      { rawValue: '84123456789012345678', format: 'code_128' }
    ])
  })
})
