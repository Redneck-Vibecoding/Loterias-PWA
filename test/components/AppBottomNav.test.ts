// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import AppBottomNav from '~/components/AppBottomNav.vue'
import { APP_NAV_TABS } from '~/utils/navigationTabs'
import { nuxtUiStubs } from '../helpers/nuxtComponentMocks'

describe('AppBottomNav.vue', () => {
  it('renders semantic navigation with all 5 tabs, icons, and invokes onNavigate on normal click', async () => {
    const onNavigate = vi.fn()
    const wrapper = mount(AppBottomNav, {
      props: {
        links: APP_NAV_TABS,
        onNavigate
      },
      global: {
        stubs: nuxtUiStubs
      }
    })

    const nav = wrapper.find('nav')
    expect(nav.exists()).toBe(true)
    expect(nav.attributes('aria-label')).toBe('Navegación principal')

    const anchors = wrapper.findAll('a')
    expect(anchors).toHaveLength(5)

    const labels = anchors.map(a => a.text())
    expect(labels).toEqual(['Inicio', 'Boletos', 'Sorteos', 'Estadísticas', 'Ajustes'])
    expect(anchors.map(a => a.attributes('href'))).toEqual([
      '/',
      '/tickets',
      '/sorteos',
      '/statistics',
      '/settings'
    ])

    await anchors[2]!.trigger('click', { button: 0 })
    expect(onNavigate).toHaveBeenCalledWith('/sorteos')

    // Modified click (e.g. ctrl/meta) is not intercepted
    onNavigate.mockClear()
    await anchors[1]!.trigger('click', { button: 0, ctrlKey: true })
    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('highlights activeIndex with aria-current and positions the sliding indicator from scrollProgress', () => {
    const wrapper = mount(AppBottomNav, {
      props: {
        links: APP_NAV_TABS,
        activeIndex: 2,
        scrollProgress: 1.5
      },
      global: {
        stubs: nuxtUiStubs
      }
    })

    const anchors = wrapper.findAll('a')
    expect(anchors[2]!.attributes('aria-current')).toBe('page')
    expect(anchors[0]!.attributes('aria-current')).toBeUndefined()

    const indicator = wrapper.find('[data-testid="bottom-nav-indicator"]')
    expect(indicator.exists()).toBe(true)
    expect(indicator.attributes('style')).toContain('width: 20%')
    expect(indicator.attributes('style')).toContain('translateX(150%)')
  })
})
