export interface AppNavTab {
  label: string
  icon: string
  to: string
}

export const APP_NAV_TABS: readonly AppNavTab[] = [
  {
    label: 'Inicio',
    icon: 'i-heroicons-home',
    to: '/'
  },
  {
    label: 'Boletos',
    icon: 'i-heroicons-ticket',
    to: '/tickets'
  },
  {
    label: 'Sorteos',
    icon: 'i-heroicons-clipboard-document-check',
    to: '/sorteos'
  },
  {
    label: 'Estadísticas',
    icon: 'i-heroicons-chart-bar',
    to: '/statistics'
  },
  {
    label: 'Ajustes',
    icon: 'i-heroicons-cog-6-tooth',
    to: '/settings'
  }
]

export function normalizeNavPath(path: string): string {
  const clean = path.split('?')[0]?.split('#')[0] || '/'
  if (clean.length > 1 && clean.endsWith('/')) {
    return clean.replace(/\/+$/, '') || '/'
  }
  return clean
}

export function getTabIndex(path: string, tabs: readonly AppNavTab[] = APP_NAV_TABS): number {
  const normalized = normalizeNavPath(path)
  return tabs.findIndex(tab => normalizeNavPath(tab.to) === normalized)
}
