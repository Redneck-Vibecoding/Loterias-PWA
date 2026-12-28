import { computed, defineComponent, onMounted, ref, unref, watch } from 'vue'
import { vi } from 'vitest'
import { getUiPreference, setUiPreference } from '~/utils/appDatabase'

export interface ToastPayload {
  title?: string
  description?: string
  color?: string
  icon?: string
  duration?: number
  actions?: Array<{
    label: string
    icon?: string
    onClick?: () => void
  }>
}

export const UButtonStub = defineComponent({
  name: 'UButton',
  props: {
    label: { type: String, default: '' },
    type: { type: String, default: 'button' },
    disabled: { type: Boolean, default: false },
    loading: { type: Boolean, default: false },
    icon: { type: String, default: '' },
    title: { type: String, default: '' }
  },
  template: '<button :type="type" :disabled="disabled || loading" :title="title"><slot>{{ label }}</slot></button>'
})

export const UIconStub = defineComponent({
  name: 'UIcon',
  props: {
    name: { type: String, default: '' }
  },
  template: '<span class="u-icon" :data-icon="name" />'
})

export const UBadgeStub = defineComponent({
  name: 'UBadge',
  props: {
    label: { type: String, default: '' },
    color: { type: String, default: '' },
    variant: { type: String, default: '' }
  },
  template: '<span class="u-badge" :data-color="color"><slot>{{ label }}</slot></span>'
})

export const UAlertStub = defineComponent({
  name: 'UAlert',
  props: {
    title: { type: String, default: '' },
    description: { type: String, default: '' },
    color: { type: String, default: '' },
    actions: {
      type: Array as () => Array<{ label: string, onClick?: () => void }>,
      default: () => []
    }
  },
  template: `
    <div class="u-alert" :data-color="color">
      <div v-if="title" class="u-alert-title">{{ title }}</div>
      <slot name="description">
        <p v-if="description" class="u-alert-description">{{ description }}</p>
      </slot>
      <div v-if="actions.length" class="u-alert-actions">
        <button
          v-for="(action, idx) in actions"
          :key="idx"
          type="button"
          class="u-alert-action"
          @click="action.onClick?.()"
        >
          {{ action.label }}
        </button>
      </div>
    </div>
  `
})

export const UDropdownMenuStub = defineComponent({
  name: 'UDropdownMenu',
  props: {
    items: {
      type: Array as () => Array<Array<{ label: string, onSelect?: () => void }>>,
      default: () => []
    }
  },
  template: `
    <div class="u-dropdown">
      <slot />
      <div class="u-dropdown-items">
        <template v-for="(group, gIdx) in items" :key="gIdx">
          <button
            v-for="(item, iIdx) in group"
            :key="gIdx + '-' + iIdx"
            type="button"
            class="u-dropdown-item"
            @click="item.onSelect?.()"
          >
            {{ item.label }}
          </button>
        </template>
      </div>
    </div>
  `
})

export const NuxtLinkStub = defineComponent({
  name: 'NuxtLink',
  props: {
    to: { type: [String, Object], default: '/' }
  },
  template: '<a :href="typeof to === \'string\' ? to : \'#\'"><slot /></a>'
})

export const ClientOnlyStub = defineComponent({
  name: 'ClientOnly',
  template: '<slot />'
})

export const nuxtUiStubs = {
  UButton: UButtonStub,
  UIcon: UIconStub,
  UBadge: UBadgeStub,
  UAlert: UAlertStub,
  UDropdownMenu: UDropdownMenuStub,
  NuxtLink: NuxtLinkStub,
  ClientOnly: ClientOnlyStub,
  Teleport: true
}

export interface NuxtAutoImportMocks {
  toastAdd: ReturnType<typeof vi.fn<(payload: ToastPayload) => void>>
  navigateTo: ReturnType<typeof vi.fn<(to: string) => Promise<void>>>
  pwa: {
    showInstallPrompt: boolean
    offlineReady: boolean
    needRefresh: boolean
    install: ReturnType<typeof vi.fn<() => Promise<void>>>
    updateServiceWorker: ReturnType<typeof vi.fn<() => Promise<void>>>
  }
  runtimeConfig: {
    public: Record<string, unknown>
  }
}

const AUTO_IMPORT_KEYS = [
  'ref',
  'computed',
  'watch',
  'onMounted',
  'unref',
  'useToast',
  'useNuxtApp',
  'useRuntimeConfig',
  'useRoute',
  'useRouter',
  'navigateTo',
  'getUiPreference',
  'setUiPreference'
] as const

const savedAutoImports = new Map<string, { existed: boolean, value: unknown }>()

export function installNuxtAutoImportMocks(
  overrides: {
    pwa?: Partial<NuxtAutoImportMocks['pwa']>
    runtimeConfig?: { public?: Record<string, unknown> }
    route?: { path?: string }
  } = {}
): NuxtAutoImportMocks {
  const globalScope = globalThis as Record<string, unknown>

  if (savedAutoImports.size === 0) {
    for (const key of AUTO_IMPORT_KEYS) {
      savedAutoImports.set(key, {
        existed: Object.hasOwn(globalScope, key),
        value: globalScope[key]
      })
    }
  }

  const toastAdd = vi.fn<(payload: ToastPayload) => void>()
  const navigateToMock = vi.fn<(to: string) => Promise<void>>(async () => {})
  const pwa = {
    showInstallPrompt: false,
    offlineReady: false,
    needRefresh: false,
    install: vi.fn<() => Promise<void>>(async () => {}),
    updateServiceWorker: vi.fn<() => Promise<void>>(async () => {}),
    ...overrides.pwa
  }
  const runtimeConfig = {
    public: {
      appVersion: '1.6.2',
      appReleaseDate: '2026-12-17',
      appChangelog: [],
      ...overrides.runtimeConfig?.public
    }
  }
  const route = {
    path: overrides.route?.path ?? '/'
  }
  const router = {
    push: vi.fn(async () => {}),
    replace: vi.fn(async () => {})
  }

  globalScope.ref = ref
  globalScope.computed = computed
  globalScope.watch = watch
  globalScope.onMounted = onMounted
  globalScope.unref = unref
  globalScope.useToast = () => ({ add: toastAdd })
  globalScope.useNuxtApp = () => ({ $pwa: pwa })
  globalScope.useRuntimeConfig = () => runtimeConfig
  globalScope.useRoute = () => route
  globalScope.useRouter = () => router
  globalScope.navigateTo = navigateToMock
  globalScope.getUiPreference = getUiPreference
  globalScope.setUiPreference = setUiPreference

  return { toastAdd, navigateTo: navigateToMock, pwa, runtimeConfig }
}

export function restoreNuxtAutoImportMocks(): void {
  const globalScope = globalThis as Record<string, unknown>
  for (const [key, entry] of savedAutoImports.entries()) {
    if (entry.existed) {
      globalScope[key] = entry.value
    } else {
      Reflect.deleteProperty(globalScope, key)
    }
  }
  savedAutoImports.clear()
}

export const defaultComponentMocks = {
  $t: (key: string) => key
}
