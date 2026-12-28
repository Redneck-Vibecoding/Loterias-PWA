import type {
  DatosSorteoNacional,
  JuegoComprobable,
  PremioCategoria,
  Sorteo
} from '../../types/sorteo'
import { sorteosRepo } from '../sorteosRepo'
import { NACIONAL_PRIZE_PRESETS } from './reglas'

export type CodigoJuegoSelae = 'LNAC' | 'LAPR' | 'BONO' | 'EMIL'

export const SELAE_GAME_MAP: Record<CodigoJuegoSelae, JuegoComprobable> = {
  LNAC: 'nacional',
  LAPR: 'primitiva',
  BONO: 'bonoloto',
  EMIL: 'euromillones'
}

export interface ResultadoBaseSelae {
  id: string
  id_sorteo?: string
  fecha: string
  dia_semana?: string
  premios?: PremioCategoria[]
}

export interface ResultadoLnac extends ResultadoBaseSelae {
  nombre?: string
  tipoSorteo?: 'jueves' | 'sabado' | 'extraordinario' | 'navidad' | 'nino' | string
  precioDecimo?: number
  primerPremio: string
  segundoPremio?: string
  tercerPremio?: string
  cuartosPremios?: string[]
  quintosPremios?: string[]
  pedreas?: string[]
  fraccionEspecial?: number
  serieEspecial?: number
  extracciones4?: string[]
  extracciones3?: string[]
  extracciones2?: string[]
  reintegros: number[]
}

export interface ResultadoLapr extends ResultadoBaseSelae {
  numeros: number[]
  complementario: number
  reintegro: number
  joker?: string
  bote?: number
}

export interface ResultadoBono extends ResultadoBaseSelae {
  numeros: number[]
  complementario: number
  reintegro: number
  bote?: number
}

export interface ResultadoEmil extends ResultadoBaseSelae {
  numeros: number[]
  estrellas: number[]
  millon?: string
  bote?: number
}

export interface ResultadosSelaeFile {
  updatedAt: string
  source?: string
  status?: 'ok' | 'partial' | 'error'
  LNAC?: ResultadoLnac[]
  LAPR?: ResultadoLapr[]
  BONO?: ResultadoBono[]
  EMIL?: ResultadoEmil[]
}

export interface DrawExtraMeta {
  idSorteoSelae?: string
  diaSemana?: string
  nombre?: string
  tipoSorteo?: string
  joker?: string
  millon?: string
  bote?: number
}

export interface ParsedSelaeFeed {
  updatedAt: string | null
  status: 'ok' | 'partial' | 'error'
  draws: Sorteo[]
  byGame: Record<JuegoComprobable, Sorteo[]>
  extrasById: Record<string, DrawExtraMeta>
}

/**
 * Interfaz intercambiable de origen de resultados de sorteos.
 * Permite combinar IndexedDB local con el JSON estático actualizado por GitHub Actions.
 */
export interface DrawResultSource {
  id: string
  label: string
  loadDraws: () => Promise<Sorteo[]>
}

export const localDrawSource: DrawResultSource = {
  id: 'local-indexeddb',
  label: 'Almacenamiento local (IndexedDB)',
  loadDraws: () => sorteosRepo.listar()
}

const CODIGOS_SELAE: CodigoJuegoSelae[] = ['LNAC', 'LAPR', 'BONO', 'EMIL']

const normalizarPremios = (rawPremios: unknown): PremioCategoria[] => {
  if (!Array.isArray(rawPremios)) return []
  return rawPremios
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    .map(p => ({
      categoria: String(p.categoria ?? '').trim(),
      importe: p.importe === null || p.importe === undefined ? null : Number(p.importe),
      acertantes: typeof p.acertantes === 'number' ? p.acertantes : undefined
    }))
    .filter(p => p.categoria.length > 0 && (p.importe === null || Number.isFinite(p.importe)))
}

/**
 * Convierte un elemento normalizado de `resultados.json` al modelo `Sorteo` del comprobador.
 */
export function mapSelaeDrawToSorteo(
  gameCode: CodigoJuegoSelae,
  item: unknown,
  updatedAt?: string
): { sorteo: Sorteo, meta: DrawExtraMeta } | null {
  if (!item || typeof item !== 'object') return null
  const rec = item as Record<string, unknown>
  const fecha = typeof rec.fecha === 'string' ? rec.fecha.trim() : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null

  const juego = SELAE_GAME_MAP[gameCode]
  const id = `${juego}:${fecha}`
  const actualizadoEn = updatedAt || new Date().toISOString()
  const premios = normalizarPremios(rec.premios)

  const meta: DrawExtraMeta = {
    idSorteoSelae: typeof rec.id_sorteo === 'string' ? rec.id_sorteo : undefined,
    diaSemana: typeof rec.dia_semana === 'string' ? rec.dia_semana : undefined,
    nombre: typeof rec.nombre === 'string' ? rec.nombre : undefined,
    tipoSorteo: typeof rec.tipoSorteo === 'string' ? rec.tipoSorteo : undefined,
    joker: typeof rec.joker === 'string' ? rec.joker : undefined,
    millon: typeof rec.millon === 'string' ? rec.millon : undefined,
    bote: typeof rec.bote === 'number' && Number.isFinite(rec.bote) ? rec.bote : undefined
  }

  if (gameCode === 'LNAC') {
    const primerPremio = typeof rec.primerPremio === 'string' ? rec.primerPremio.trim() : ''
    if (!/^\d{5}$/.test(primerPremio)) return null

    const segundoRaw = typeof rec.segundoPremio === 'string' ? rec.segundoPremio.trim() : ''
    const segundoPremio = /^\d{5}$/.test(segundoRaw) ? segundoRaw : undefined
    const tercerRaw = typeof rec.tercerPremio === 'string' ? rec.tercerPremio.trim() : ''
    const tercerPremio = /^\d{5}$/.test(tercerRaw) ? tercerRaw : undefined
    const filterFiveDigits = (value: unknown): string[] | undefined => {
      if (!Array.isArray(value)) return undefined
      const filtered = value.map(item => String(item).trim()).filter(token => /^\d{5}$/.test(token))
      return filtered.length > 0 ? filtered : undefined
    }
    const cuartosPremios = filterFiveDigits(rec.cuartosPremios)
    const quintosPremios = filterFiveDigits(rec.quintosPremios)
    const pedreas = filterFiveDigits(rec.pedreas)
    const rawTipoSorteo = typeof rec.tipoSorteo === 'string' ? rec.tipoSorteo.trim() : undefined

    const isNavidadDraw = rawTipoSorteo === 'navidad'
      || fecha.endsWith('-12-22')
      || Boolean(cuartosPremios?.length || quintosPremios?.length || pedreas?.length)

    let resolvedPremios = premios
    if (isNavidadDraw) {
      const seen = new Set(premios.map(p => p.categoria))
      const missing: PremioCategoria[] = []
      for (const [categoria, importe] of Object.entries(NACIONAL_PRIZE_PRESETS.navidad.premios)) {
        if (!seen.has(categoria)) {
          missing.push({ categoria, importe })
        }
      }
      if (missing.length > 0) {
        resolvedPremios = [...premios, ...missing]
      }
    }

    const tipoSorteo = isNavidadDraw ? 'navidad' : rawTipoSorteo

    const nacional: DatosSorteoNacional = {
      ...(tipoSorteo ? { tipoSorteo } : {}),
      primerPremio,
      segundoPremio,
      ...(tercerPremio ? { tercerPremio } : {}),
      ...(cuartosPremios ? { cuartosPremios } : {}),
      ...(quintosPremios ? { quintosPremios } : {}),
      ...(pedreas ? { pedreas } : {}),
      fraccionEspecial: typeof rec.fraccionEspecial === 'number' ? rec.fraccionEspecial : undefined,
      serieEspecial: typeof rec.serieEspecial === 'number' ? rec.serieEspecial : undefined,
      extracciones4: Array.isArray(rec.extracciones4) ? rec.extracciones4.map(String) : [],
      extracciones3: Array.isArray(rec.extracciones3) ? rec.extracciones3.map(String) : [],
      extracciones2: Array.isArray(rec.extracciones2) ? rec.extracciones2.map(String) : [],
      reintegros: Array.isArray(rec.reintegros) ? rec.reintegros.map(Number).filter(Number.isInteger) : [],
      precioDecimo: typeof rec.precioDecimo === 'number' ? rec.precioDecimo : undefined
    }

    const numeros = [
      Number(primerPremio),
      ...(segundoPremio ? [Number(segundoPremio)] : []),
      ...(tercerPremio ? [Number(tercerPremio)] : [])
    ]

    return {
      sorteo: {
        id,
        juego,
        fecha,
        numeros,
        nacional,
        premios: resolvedPremios,
        origen: 'remoto',
        actualizadoEn
      },
      meta: tipoSorteo && !meta.tipoSorteo ? { ...meta, tipoSorteo } : meta
    }
  }

  const numeros = Array.isArray(rec.numeros) ? rec.numeros.map(Number) : []

  if (gameCode === 'LAPR' || gameCode === 'BONO') {
    const complementario = rec.complementario !== undefined ? Number(rec.complementario) : undefined
    const reintegro = rec.reintegro !== undefined ? Number(rec.reintegro) : undefined
    return {
      sorteo: {
        id,
        juego,
        fecha,
        numeros,
        complementario,
        reintegro,
        premios,
        origen: 'remoto',
        actualizadoEn
      },
      meta
    }
  }

  const estrellas = Array.isArray(rec.estrellas) ? rec.estrellas.map(Number) : []
  return {
    sorteo: {
      id,
      juego,
      fecha,
      numeros,
      estrellas,
      premios,
      origen: 'remoto',
      actualizadoEn
    },
    meta
  }
}

/**
 * Parsea el JSON estático `resultados.json` agrupando los últimos 10 sorteos por juego.
 */
export function parseResultadosFeed(payload: unknown): ParsedSelaeFeed {
  const byGame: Record<JuegoComprobable, Sorteo[]> = {
    nacional: [],
    primitiva: [],
    bonoloto: [],
    euromillones: []
  }
  const extrasById: Record<string, DrawExtraMeta> = {}
  const draws: Sorteo[] = []

  if (!payload || typeof payload !== 'object') {
    return { updatedAt: null, status: 'error', draws, byGame, extrasById }
  }

  const data = payload as ResultadosSelaeFile
  const updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : null
  const status = data.status === 'partial' || data.status === 'error' ? data.status : 'ok'

  for (const code of CODIGOS_SELAE) {
    const rawList = Array.isArray(data[code]) ? data[code]! : []
    const juego = SELAE_GAME_MAP[code]

    const mapped = rawList
      .map(item => mapSelaeDrawToSorteo(code, item, updatedAt ?? undefined))
      .filter((entry): entry is { sorteo: Sorteo, meta: DrawExtraMeta } => Boolean(entry))
      .sort((a, b) => b.sorteo.fecha.localeCompare(a.sorteo.fecha))
      .slice(0, 10)

    for (const entry of mapped) {
      byGame[juego].push(entry.sorteo)
      draws.push(entry.sorteo)
      extrasById[entry.sorteo.id] = entry.meta
    }
  }

  return { updatedAt, status, draws, byGame, extrasById }
}

const resolverUrlResultados = (feedUrl?: string): string => {
  if (feedUrl) return feedUrl
  try {
    const config = useRuntimeConfig()
    const base = config?.app?.baseURL || '/'
    const normalizedBase = base.endsWith('/') ? base : `${base}/`
    return `${normalizedBase}resultados.json`
  } catch {
    return './resultados.json'
  }
}

/**
 * Descarga `resultados.json` desde el mismo origen (compatible con Workbox NetworkFirst).
 */
export async function loadSelaeResultsFeed(feedUrl?: string): Promise<ParsedSelaeFeed> {
  const url = resolverUrlResultados(feedUrl)
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-cache'
  })
  if (!response.ok) {
    throw new Error(`Error HTTP ${response.status} al cargar ${url}`)
  }
  const payload = await response.json()
  return parseResultadosFeed(payload)
}

export const createSelaeStaticJsonSource = (feedUrl?: string): DrawResultSource => ({
  id: 'selae-static-json',
  label: 'Resultados oficiales SELAE (resultados.json)',
  loadDraws: async () => {
    const feed = await loadSelaeResultsFeed(feedUrl)
    return feed.draws
  }
})

export const selaeStaticJsonSource: DrawResultSource = createSelaeStaticJsonSource()
