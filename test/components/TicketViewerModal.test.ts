// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TicketViewerModal from '~/components/TicketViewerModal.vue'
import { defaultComponentMocks, nuxtUiStubs } from '../helpers/nuxtComponentMocks'

describe('TicketViewerModal.vue', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('does not render modal when closed, src is null, or src is unsafe', () => {
    const closed = mount(TicketViewerModal, {
      props: { open: false, src: 'data:image/jpeg;base64,SGVsbG8h', title: 'Bonoloto' },
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })
    expect(closed.find('img').exists()).toBe(false)

    const noSrc = mount(TicketViewerModal, {
      props: { open: true, src: null, title: 'Bonoloto' },
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })
    expect(noSrc.find('img').exists()).toBe(false)

    for (const unsafeSrc of [
      'javascript:alert(1)',
      'data:image/svg+xml;base64,PHN2Zy8+',
      'https://evil.example/ticket.png'
    ]) {
      const unsafe = mount(TicketViewerModal, {
        props: { open: true, src: unsafeSrc, title: 'Bonoloto' },
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      })
      expect(unsafe.find('img').exists()).toBe(false)
    }
  })

  it('renders image, downloads with sanitized title filename, and closes on close button click', async () => {
    const clickMock = vi.fn()
    const origCreateElement = document.createElement.bind(document)
    let createdAnchor: HTMLAnchorElement | null = null

    vi.spyOn(document, 'createElement').mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const el = origCreateElement(tagName, options)
      if (tagName.toLowerCase() === 'a') {
        createdAnchor = el as HTMLAnchorElement
        createdAnchor.click = clickMock
      }
      return el
    })

    const wrapper = mount(TicketViewerModal, {
      props: {
        open: true,
        src: 'data:image/jpeg;base64,SGVsbG8h',
        title: 'Primitiva Sabado'
      },
      global: {
        stubs: nuxtUiStubs,
        mocks: defaultComponentMocks
      }
    })

    const img = wrapper.find('img')
    expect(img.exists()).toBe(true)
    expect(img.attributes('src')).toBe('data:image/jpeg;base64,SGVsbG8h')
    expect(img.attributes('alt')).toBe('Primitiva Sabado')

    await wrapper.find('button[title="Descargar imagen"]').trigger('click')
    expect(createdAnchor).not.toBeNull()
    expect(createdAnchor!.href).toBe('data:image/jpeg;base64,SGVsbG8h')
    expect(createdAnchor!.download).toBe('boleto-Primitiva-Sabado.jpg')
    expect(clickMock).toHaveBeenCalledTimes(1)

    await wrapper.find('button[title="Cerrar"]').trigger('click')
    expect(wrapper.emitted('update:open')?.[0]).toEqual([false])
  })
})
