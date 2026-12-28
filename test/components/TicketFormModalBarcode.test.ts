// @vitest-environment happy-dom
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TicketFormModal from '~/components/TicketFormModal.vue'
import { useSorteosStore } from '~/stores/sorteos'
import {
  defaultComponentMocks,
  installNuxtAutoImportMocks,
  nuxtUiStubs,
  restoreNuxtAutoImportMocks
} from '../helpers/nuxtComponentMocks'

vi.mock('~/utils/comprobacion/fuente', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/utils/comprobacion/fuente')>()
  return {
    ...actual,
    loadSelaeResultsFeed: vi.fn().mockResolvedValue({
      updatedAt: null,
      status: 'ok',
      draws: [],
      byGame: {
        nacional: [],
        primitiva: [],
        bonoloto: [],
        euromillones: []
      },
      extrasById: {}
    })
  }
})

vi.mock('~/utils/ocr', () => ({
  recognizeTicketImage: vi.fn().mockResolvedValue('')
}))

vi.mock('~/utils/barcode', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/utils/barcode')>()
  return {
    ...actual,
    detectBarcodesFromImage: vi.fn().mockResolvedValue([])
  }
})

const TicketBarcodeScannerModalStub = {
  name: 'TicketBarcodeScannerModal',
  props: {
    open: { type: Boolean, default: false }
  },
  emits: ['update:open', 'detected'],
  template: '<div data-testid="barcode-scanner-stub" />'
}

const TicketCropperModalStub = {
  name: 'TicketCropperModal',
  props: {
    open: { type: Boolean, default: false },
    src: { type: String, default: null }
  },
  emits: ['update:open', 'confirm'],
  template: '<div data-testid="cropper-stub" />'
}

describe('TicketFormModal.vue barcode transfer', () => {
  beforeEach(() => {
    installNuxtAutoImportMocks()
    setActivePinia(createPinia())
  })

  afterEach(() => {
    restoreNuxtAutoImportMocks()
    vi.clearAllMocks()
  })

  it('populates game, multi-draw dates, multi-line numbers, and cost from a SELAE Primitiva QR', async () => {
    const wrapper = mount(TicketFormModal, {
      props: { open: true },
      global: {
        stubs: {
          ...nuxtUiStubs,
          USwitch: true,
          TicketBarcodeScannerModal: TicketBarcodeScannerModalStub,
          TicketCropperModal: TicketCropperModalStub
        },
        mocks: defaultComponentMocks
      }
    })

    await flushPromises()

    const scanner = wrapper.findComponent({ name: 'TicketBarcodeScannerModal' })
    scanner.vm.$emit('detected', {
      rawValue: 'A=9876543210;P=1;S=13202NOV26:3;W=1;.1=010304082728.2=010506134749;R=8;J=1234567;',
      format: 'qr_code'
    })
    await flushPromises()

    const gameSelect = wrapper.find('#ticket-game-select')
    expect((gameSelect.element as HTMLSelectElement).value).toBe('primitiva')

    const html = wrapper.html()
    expect(html).toContain('Quitar fecha 2026-11-02')
    expect(html).toContain('Quitar fecha 2026-11-05')
    expect(html).toContain('Quitar fecha 2026-11-07')

    const numbersTextarea = wrapper.find('#ticket-numbers-input')
    expect((numbersTextarea.element as HTMLTextAreaElement).value).toBe(
      '01 03 04 08 27 28\n01 05 06 13 47 49 (R: 8), Joker: 1234567'
    )

    const costInput = wrapper.find('input[inputmode="decimal"]')
    expect((costInput.element as HTMLInputElement).value).toBe('9.00')
  })

  it('populates Lotería Nacional draw date, numbers, and price from a 20-digit barcode using sorteosStore', async () => {
    const sorteosStore = useSorteosStore()
    await sorteosStore.guardar({
      juego: 'nacional',
      fecha: '2026-12-22',
      numeros: [12345],
      nacional: {
        primerPremio: '12345',
        extracciones4: [],
        extracciones3: [],
        extracciones2: [],
        reintegros: [5],
        precioDecimo: 20
      },
      premios: [],
      origen: 'remoto'
    })
    sorteosStore.officialExtrasById['nacional:2026-12-22'] = {
      idSorteoSelae: '1332409102'
    }

    const wrapper = mount(TicketFormModal, {
      props: { open: true },
      global: {
        stubs: {
          ...nuxtUiStubs,
          USwitch: true,
          TicketBarcodeScannerModal: TicketBarcodeScannerModalStub,
          TicketCropperModal: TicketCropperModalStub
        },
        mocks: defaultComponentMocks
      }
    })

    await flushPromises()

    const scanner = wrapper.findComponent({ name: 'TicketBarcodeScannerModal' })
    scanner.vm.$emit('detected', {
      rawValue: '11026031450042151234',
      format: 'code_128'
    })
    await flushPromises()

    const gameSelect = wrapper.find('#ticket-game-select')
    expect((gameSelect.element as HTMLSelectElement).value).toBe('nacional')

    const dateInput = wrapper.find('#ticket-draw-date-input')
    expect((dateInput.element as HTMLInputElement).value).toBe('2026-12-22')

    const numbersTextarea = wrapper.find('#ticket-numbers-input')
    expect((numbersTextarea.element as HTMLTextAreaElement).value).toBe('04215 Frac. 3 Serie 145')

    const costInput = wrapper.find('input[inputmode="decimal"]')
    expect((costInput.element as HTMLInputElement).value).toBe('20.00')
  })
})
