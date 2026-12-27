// @vitest-environment happy-dom
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TicketCropperModal from '~/components/TicketCropperModal.vue'
import { defaultComponentMocks, nuxtUiStubs } from '../helpers/nuxtComponentMocks'

const mocks = vi.hoisted(() => ({
  toBlobMock: vi.fn()
}))

vi.mock('vue-advanced-cropper/dist/style.css', () => ({}))

vi.mock('vue-advanced-cropper', async () => {
  const { defineComponent, h } = await import('vue')
  const Cropper = defineComponent({
    name: 'Cropper',
    props: {
      src: { type: String, default: null },
      defaultSize: { type: [Function, Object], default: undefined },
      defaultPosition: { type: [Function, Object], default: undefined },
      canvas: { type: Object, default: undefined },
      stencilProps: { type: Object, default: undefined }
    },
    setup(_, { expose }) {
      expose({
        getResult: () => ({
          canvas: {
            toBlob: (callback: BlobCallback, type?: string, quality?: number) => {
              mocks.toBlobMock(callback, type, quality)
            }
          }
        })
      })
      return () => h('div', { 'data-testid': 'cropper-stub' })
    }
  })
  return { Cropper }
})

describe('TicketCropperModal.vue', () => {
  beforeEach(() => {
    mocks.toBlobMock.mockReset()
    vi.stubGlobal('ref', ref)
  })

  it('defaults cropper stencil to full image size and top-left origin with high-res canvas', () => {
    const wrapper = mount(TicketCropperModal, {
      props: {
        open: true,
        src: 'data:image/png;base64,ZmFrZQ=='
      },
      global: {
        stubs: { ...nuxtUiStubs, USwitch: true, Teleport: true },
        mocks: defaultComponentMocks
      }
    })

    const cropper = wrapper.findComponent({ name: 'Cropper' })
    const defaultSize = cropper.props('defaultSize') as (params: { imageSize: { width: number, height: number } }) => { width: number, height: number }
    const defaultPosition = cropper.props('defaultPosition') as () => { left: number, top: number }

    expect(defaultSize({ imageSize: { width: 1200, height: 1800 } })).toEqual({
      width: 1200,
      height: 1800
    })
    expect(defaultPosition()).toEqual({ left: 0, top: 0 })
    expect(cropper.props('canvas')).toEqual({
      maxWidth: 2400,
      maxHeight: 2400,
      imageSmoothingQuality: 'high'
    })
  })

  it('exports a lossless PNG blob on confirm and closes the modal', async () => {
    const fakeBlob = new Blob(['png-bytes'], { type: 'image/png' })
    mocks.toBlobMock.mockImplementation((callback: BlobCallback) => {
      callback(fakeBlob)
    })

    const wrapper = mount(TicketCropperModal, {
      props: {
        open: true,
        src: 'data:image/png;base64,ZmFrZQ=='
      },
      global: {
        stubs: { ...nuxtUiStubs, USwitch: true, Teleport: true },
        mocks: defaultComponentMocks
      }
    })

    const confirmBtn = wrapper.findAll('button').find(btn => btn.text().includes('ticket_crop_confirm'))
    expect(confirmBtn).toBeDefined()

    await confirmBtn!.trigger('click')
    await flushPromises()

    expect(mocks.toBlobMock).toHaveBeenCalledTimes(1)
    expect(mocks.toBlobMock.mock.calls[0]?.[1]).toBe('image/png')
    expect(mocks.toBlobMock.mock.calls[0]?.[2]).toBeUndefined()
    expect(wrapper.emitted('confirm')).toEqual([[fakeBlob, true]])
    expect(wrapper.emitted('update:open')).toEqual([[false]])
  })
})
