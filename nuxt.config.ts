// https://nuxt.com/docs/api/configuration/nuxt-config
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  buildChangelogFromGitLog,
  GIT_LOG_PRETTY_FORMAT,
  parseChangelogMarkdown,
  type ChangelogRelease
} from './app/utils/changelog'

const baseURL = process.env.NUXT_APP_BASE_URL || '/'

const getReleaseInfo = () => {
  let version = process.env.NUXT_PUBLIC_APP_VERSION || ''
  let releaseDate = process.env.NUXT_PUBLIC_APP_RELEASE_DATE || ''

  try {
    const changelogPath = new URL('./CHANGELOG.md', import.meta.url)
    if (fs.existsSync(changelogPath)) {
      const changelog = fs.readFileSync(changelogPath, 'utf8')
      const match = changelog.match(/#+\s+\[?(\d+\.\d+\.\d+)\]?.*?\((\d{4}-\d{2}-\d{2})\)/)
      if (match) {
        if (!version || version === '1.0.0') version = match[1] || ''
        if (!releaseDate) releaseDate = match[2] || ''
      }
    }
  } catch {
    // fallback if changelog cannot be accessed
  }

  if (!version) version = '1.0.0'
  if (!releaseDate) releaseDate = new Date().toISOString().slice(0, 10)

  return { version, releaseDate }
}

const getAppChangelog = (version: string, releaseDate: string): ChangelogRelease[] => {
  const repoRoot = fileURLToPath(new URL('.', import.meta.url))
  let isShallow = false
  let gitReleases: ChangelogRelease[] = []

  try {
    const shallowOutput = execFileSync(
      'git',
      ['rev-parse', '--is-shallow-repository'],
      { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim()
    isShallow = shallowOutput === 'true'
  } catch {
    // ignore shallow repository check failure
  }

  try {
    const rawLog = execFileSync(
      'git',
      ['log', '-n', '300', `--pretty=format:${GIT_LOG_PRETTY_FORMAT}`],
      { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    )
    gitReleases = buildChangelogFromGitLog(rawLog, {
      currentVersion: version,
      currentReleaseDate: releaseDate
    })
  } catch {
    // fallback when git history is unavailable
  }

  if (!isShallow && gitReleases.length > 0) {
    return gitReleases
  }

  try {
    const changelogPath = new URL('./CHANGELOG.md', import.meta.url)
    if (fs.existsSync(changelogPath)) {
      const markdown = fs.readFileSync(changelogPath, 'utf8')
      const markdownReleases = parseChangelogMarkdown(markdown)
      if (markdownReleases.length > 0) {
        return markdownReleases
      }
    }
  } catch {
    // fallback if CHANGELOG.md cannot be parsed
  }

  return gitReleases
}

const releaseInfo = getReleaseInfo()
const appChangelog = getAppChangelog(releaseInfo.version, releaseInfo.releaseDate)

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://accounts.google.com https://apis.google.com https://www.gstatic.com https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://www.googleapis.com https://accounts.google.com https://apis.google.com https://cdn.jsdelivr.net data: blob:",
  "frame-src https://accounts.google.com https://docs.google.com https://drive.google.com",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ')

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  future: {
    compatibilityVersion: 4,
  },
  runtimeConfig: {
    public: {
      appVersion: releaseInfo.version,
      appReleaseDate: releaseInfo.releaseDate,
      appChangelog,
      googleClientId: process.env.NUXT_PUBLIC_GOOGLE_CLIENT_ID || '',
      googleApiKey: process.env.NUXT_PUBLIC_GOOGLE_API_KEY || ''
    }
  },
  devtools: { enabled: true },
  ssr: false,

  app: {
    baseURL: baseURL,
    head: {
      title: 'LotoControl - Control de Loterías y Premios',
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: baseURL + 'icon.svg' },
        { rel: 'icon', type: 'image/png', sizes: '196x196', href: baseURL + 'favicon-196.png' },
        { rel: 'icon', type: 'image/x-icon', href: baseURL + 'favicon.ico' },
        { rel: 'apple-touch-icon', href: baseURL + 'apple-icon-180.png' },
        { rel: 'manifest', href: baseURL + 'manifest.webmanifest' }
      ],
      meta: [
        {
          name: 'viewport',
          content: 'width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover'
        },
        { name: 'theme-color', content: '#1d4ed8' },
        { name: 'msapplication-square70x70logo', content: baseURL + 'mstile-icon-128.png' },
        { name: 'msapplication-square150x150logo', content: baseURL + 'mstile-icon-270.png' },
        { name: 'msapplication-square310x310logo', content: baseURL + 'mstile-icon-558.png' },
        { name: 'msapplication-wide310x150logo', content: baseURL + 'mstile-icon-558-270.png' },
        { name: 'robots', content: 'noindex, nofollow' },
        { name: 'referrer', content: 'strict-origin-when-cross-origin' },
        ...(process.env.NODE_ENV === 'production'
          ? [{ 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy }]
          : [])
      ]
    }
  },

  css: ['./app/assets/css/main.css'],

  modules: [
    '@nuxt/ui',
    '@nuxtjs/color-mode',
    '@pinia/nuxt',
    '@vite-pwa/nuxt',
    '@nuxt/eslint',
    '@nuxtjs/i18n'
  ],

  nitro: {
    preset: 'github-pages',
    debug: process.env.NUXT_DEBUG === '1'
  },

  i18n: {
    langDir: 'locales',
    locales: [
      { code: 'es', language: 'es-ES', file: 'es.json' },
      { code: 'ca', language: 'ca-ES', file: 'ca.json' },
      { code: 'en', language: 'en-US', file: 'en.json' },
      { code: 'hi', language: 'hi-IN', file: 'hi.json' }
    ],
    defaultLocale: 'es',
    strategy: 'no_prefix',
    compilation: {
      strictMessage: false
    }
  },

  icon: {
    fallbackToApi: false,
    clientBundle: {
      scan: true,
      includeCustomCollections: true,
      sizeLimitKb: 256,
      icons: [
        'heroicons:chevron-left-20-solid',
        'heroicons:chevron-right-20-solid',
        'heroicons:chevron-up-20-solid',
        'heroicons:chevron-down-20-solid',
        'heroicons:chevron-left',
        'heroicons:chevron-right',
        'heroicons:chevron-up',
        'heroicons:chevron-down',
        'heroicons:archive-box-arrow-down',
        'heroicons:chart-bar',
        'heroicons:shopping-cart',
        'heroicons:shopping-bag',
        'heroicons:banknotes',
        'heroicons:calendar',
        'heroicons:cog-6-tooth',
        'heroicons:home',
        'heroicons:plus',
        'heroicons:camera',
        'heroicons:sparkles',
        'heroicons:tag',
        'heroicons:trash',
        'heroicons:pencil-square',
        'heroicons:arrow-trending-up',
        'heroicons:check-circle',
        'heroicons:exclamation-triangle',
        'heroicons:building-library',
        'heroicons:puzzle-piece',
        'heroicons:circle-stack',
        'heroicons:star',
        'heroicons:globe-europe-africa',
        'heroicons:ticket',
        'heroicons:gift',
        'heroicons:currency-euro',
        'heroicons:moon',
        'heroicons:trophy',
        'heroicons:shield-check',
        'heroicons:play',
        'heroicons:fire',
        'heroicons:squares-plus',
        'heroicons:calendar-days',
        'heroicons:bolt',
        'heroicons:cursor-arrow-rays',
        'heroicons:flag',
        'heroicons:user-group',
        'heroicons:globe-alt',
        'heroicons:clock',
        'heroicons:x-circle',
        'heroicons:arrow-path',
        'heroicons:photo',
        'heroicons:magnifying-glass',
        'heroicons:magnifying-glass-plus',
        'heroicons:arrow-down-tray',
        'heroicons:arrow-up-tray',
        'heroicons:arrow-trending-down',
        'heroicons:chart-pie',
        'heroicons:adjustments-horizontal',
        'heroicons:adjustments-vertical',
        'heroicons:server-stack',
        'heroicons:share',
        'heroicons:qr-code',
        'heroicons:clipboard-document-check',
        'heroicons:check-badge',
        'heroicons:exclamation-circle',
        'heroicons:information-circle',
        'heroicons:document-arrow-up',
        'heroicons:archive-box',
        'heroicons:check',
        'heroicons:arrow-right',
        'heroicons:ellipsis-vertical',
        'heroicons:x-mark',
        'heroicons:cloud',
        'heroicons:link',
        'heroicons:link-slash',
        'heroicons:user-plus',
        'heroicons:arrow-right-on-rectangle',
        'heroicons:lock-closed',
        'heroicons:document-plus',
        'heroicons:folder-open',
        'heroicons:arrow-top-right-on-square',
        'lucide:arrow-down',
        'lucide:arrow-left',
        'lucide:arrow-right',
        'lucide:arrow-up',
        'lucide:arrow-up-right',
        'lucide:check',
        'lucide:chevron-left',
        'lucide:chevron-right',
        'lucide:chevron-up',
        'lucide:chevron-down',
        'lucide:chevrons-right',
        'lucide:chevrons-left',
        'lucide:circle-alert',
        'lucide:circle-check',
        'lucide:circle-x',
        'lucide:copy',
        'lucide:copy-check',
        'lucide:ellipsis',
        'lucide:eye',
        'lucide:eye-off',
        'lucide:file',
        'lucide:folder',
        'lucide:folder-open',
        'lucide:hash',
        'lucide:info',
        'lucide:lightbulb',
        'lucide:loader-circle',
        'lucide:menu',
        'lucide:minus',
        'lucide:monitor',
        'lucide:moon',
        'lucide:panel-left-close',
        'lucide:panel-left-open',
        'lucide:plus',
        'lucide:refresh-cw',
        'lucide:rotate-ccw',
        'lucide:search',
        'lucide:square',
        'lucide:sun',
        'lucide:triangle-alert',
        'lucide:upload',
        'lucide:x',
        'logos:google-icon',
        'logos:github-icon'
      ]
    },
  },

  pwa: {
    registerType: 'autoUpdate',
    manifest: {
      scope: baseURL,
      start_url: baseURL,
      name: 'LotoControl - Control de Loterías y Premios',
      short_name: 'LotoControl',
      description: 'PWA para control de boletos de lotería del ONLAE, ONCE y otros con foto, estadísticas de gasto y balance de premios',
      background_color: '#0f172a',
      theme_color: '#1d4ed8',
      display: 'standalone',
      icons: [
        {
          src: 'manifest-icon-192.maskable.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any'
        },
        {
          src: 'manifest-icon-192.maskable.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'maskable'
        },
        {
          src: 'manifest-icon-512.maskable.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any'
        },
        {
          src: 'manifest-icon-512.maskable.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable'
        }
      ],
      screenshots: [
        {
          src: 'pwa-screenshots/mobile.png',
          sizes: '375x667',
          type: 'image/png',
          form_factor: 'narrow',
          label: 'Mobile'
        },
        {
          src: 'pwa-screenshots/desktop.png',
          sizes: '1152x648',
          type: 'image/png',
          form_factor: 'wide',
          label: 'Desktop'
        }
      ]
    },
    workbox: {
      cleanupOutdatedCaches: true,
      clientsClaim: true,
      skipWaiting: true,
      globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2,wasm}'],
      globIgnores: ['**/resultados.json'],
      runtimeCaching: [
        {
          urlPattern: /\/resultados\.json(?:\?.*)?$/,
          handler: 'NetworkFirst',
          options: {
            cacheName: 'selae-resultados-json',
            networkTimeoutSeconds: 3,
            expiration: {
              maxEntries: 4,
              maxAgeSeconds: 60 * 60 * 24 * 14
            },
            cacheableResponse: {
              statuses: [0, 200]
            }
          }
        }
      ]
    },
    client: {
      installPrompt: true,
      periodicSyncForUpdates: 1800,
    },
    devOptions: {
      enabled: false,
      suppressWarnings: true,
      navigateFallback: '/',
      type: 'module',
    },
  }
})