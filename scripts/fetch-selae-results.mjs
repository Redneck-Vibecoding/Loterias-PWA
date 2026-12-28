// Script de extracción oficial de resultados SELAE para Loterías PWA.
// Obtiene y normaliza los últimos 10 sorteos celebrados de LNAC, LAPR, BONO y EMIL
// con fusión incremental, respaldo RSS y protección anti-corrupción.

import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export const JUEGOS_SOPORTADOS = ['LNAC', 'LAPR', 'BONO', 'EMIL']
export const LIMITE_HISTORICO = 10
export const DIAS_VENTANA_CONSULTA = 55

const CABECERAS_NAVEGADOR = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/xml, application/xml, */*;q=0.8',
  'Accept-Language': 'es-ES,es;q=0.9',
  'Referer': 'https://www.loteriasyapuestas.es/'
}

const RUTAS_RSS = {
  LNAC: '/es/loteria-nacional/.formatoRSS',
  LAPR: '/es/la-primitiva/resultados/.formatoRSS',
  BONO: '/es/bonoloto/resultados/.formatoRSS',
  EMIL: '/es/euromillones/resultados/.formatoRSS'
}

// Public Spanish fallback pages verified to be allowed by each site's robots.txt.
// IMPORTANT: Never fetch date-specific combinacionganadora.com /*/resultados/YYYY-MM-DD/ URLs.
export const CLOUD_FALLBACK_URLS = {
  LNAC: {
    rtve: 'https://www.rtve.es/loterias/loteria-nacional/',
    elPais: 'https://servicios.elpais.com/sorteos/loteria-nacional/index.html',
    combinacionGanadoraHistory: 'https://www.combinacionganadora.com/loteria-nacional/resultados/',
    combinacionGanadoraLatest: 'https://www.combinacionganadora.com/loteria-nacional/',
    combinacionGanadoraNavidad: 'https://www.combinacionganadora.com/loteria-navidad/',
    combinacionGanadoraNino: 'https://www.combinacionganadora.com/loteria-nino/',
    rtveNavidadBlockBase: 'https://www.rtve.es/loterias/loteria-navidad/'
  },
  LAPR: {
    rtve: 'https://www.rtve.es/loterias/loteria-primitiva/',
    elPais: 'https://servicios.elpais.com/sorteos/primitiva/index.html',
    combinacionGanadoraHistory: 'https://www.combinacionganadora.com/primitiva/resultados/',
    combinacionGanadoraLatest: 'https://www.combinacionganadora.com/primitiva/'
  },
  BONO: {
    rtve: 'https://www.rtve.es/loterias/bonoloto/',
    elPais: 'https://servicios.elpais.com/sorteos/bonoloto/index.html',
    combinacionGanadoraHistory: 'https://www.combinacionganadora.com/bonoloto/resultados/',
    combinacionGanadoraLatest: 'https://www.combinacionganadora.com/bonoloto/'
  },
  EMIL: {
    rtve: 'https://www.rtve.es/loterias/euromillones/',
    elPais: 'https://servicios.elpais.com/sorteos/euromillones/index.html',
    combinacionGanadoraHistory: 'https://www.combinacionganadora.com/euromillones/resultados/',
    combinacionGanadoraLatest: 'https://www.combinacionganadora.com/euromillones/'
  }
}

const CLOUD_HTML_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'es-ES,es;q=0.9'
}

const PREMIOS_ESTANDAR_LNAC = {
  jueves: {
    precioDecimo: 3,
    premios: {
      '1': 30000,
      '2': 6000,
      aprox_1: 1200,
      aprox_2: 747,
      centena_1: 30,
      centena_2: 15,
      term_4_1: 75,
      term_3_1: 15,
      term_2_1: 6,
      extraccion_4: 75,
      extraccion_3: 15,
      extraccion_2: 6,
      reintegro: 3
    }
  },
  sabado: {
    precioDecimo: 6,
    premios: {
      '1': 60000,
      '2': 12000,
      aprox_1: 1000,
      aprox_2: 554,
      centena_1: 30,
      centena_2: 30,
      term_3_1: 30,
      term_2_1: 12,
      extraccion_4: 150,
      extraccion_3: 30,
      extraccion_2: 12,
      reintegro: 6
    }
  },
  navidad: {
    precioDecimo: 20,
    premios: {
      '1': 400000,
      '2': 125000,
      '3': 50000,
      '4': 20000,
      '5': 6000,
      aprox_1: 2000,
      aprox_2: 1250,
      aprox_3: 960,
      centena_1: 100,
      centena_2: 100,
      centena_3: 100,
      centena_4: 100,
      term_2_1: 100,
      term_2_2: 100,
      term_2_3: 100,
      pedrea: 100,
      reintegro: 20
    }
  },
  nino: {
    precioDecimo: 20,
    premios: {
      '1': 200000,
      '2': 75000,
      '3': 25000,
      aprox_1: 1000,
      aprox_2: 500,
      aprox_3: 310,
      centena_1: 100,
      centena_2: 100,
      centena_3: 100,
      term_3_1: 100,
      term_3_2: 100,
      term_2_1: 100,
      extraccion_4: 350,
      extraccion_3: 100,
      extraccion_2: 40,
      reintegro: 20
    }
  }
}

const MESES_ES = {
  enero: '01',
  febrero: '02',
  marzo: '03',
  abril: '04',
  mayo: '05',
  junio: '06',
  julio: '07',
  agosto: '08',
  septiembre: '09',
  setiembre: '09',
  octubre: '10',
  noviembre: '11',
  diciembre: '12'
}

const redondear2 = (valor) => Math.round(valor * 100) / 100

const quitarAcentos = (texto) =>
  String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const esperar = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Convierte importes en formato español o inglés (p. ej. "103.412,97 €", "103412,97", "121726.45") a número.
 */
export function parseSpanishDecimal(valor) {
  if (typeof valor === 'number') {
    return Number.isFinite(valor) ? redondear2(valor) : null
  }
  if (typeof valor !== 'string') return null

  const limpio = valor
    .replace(/&euro;|€/gi, '')
    .replace(/\s+/g, '')
    .trim()

  if (!limpio) return null

  let normalizado = limpio
  if (limpio.includes(',') && limpio.includes('.')) {
    normalizado = limpio.replace(/\./g, '').replace(',', '.')
  } else if (limpio.includes(',')) {
    normalizado = limpio.replace(',', '.')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(limpio)) {
    normalizado = limpio.replace(/\./g, '')
  }

  const num = Number(normalizado)
  return Number.isFinite(num) ? redondear2(num) : null
}

const formatearFechaSelae = (fecha) => fecha.toISOString().slice(0, 10).replace(/-/g, '')

const extraerFechaIso = (raw) => {
  if (typeof raw !== 'string') return null
  const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : null
}

const obtenerDiaSemanaEs = (fechaIso) => {
  const [y, m, d] = fechaIso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
  return dias[dt.getUTCDay()] || ''
}

const extraerNumerosCombinacion = (combinacion) => {
  if (typeof combinacion !== 'string') return null

  const compMatch = combinacion.match(/C\s*\(\s*(\d+)\s*\)/i)
  const reintMatch = combinacion.match(/R\s*\(\s*(\d+)\s*\)/i)
  const base = combinacion
    .replace(/C\s*\(\s*\d+\s*\)/gi, ' ')
    .replace(/R\s*\(\s*\d+\s*\)/gi, ' ')

  const tokens = base.match(/\d+/g)
  if (!tokens) return null

  return {
    valores: tokens.map(t => Number.parseInt(t, 10)),
    complementario: compMatch?.[1] ? Number.parseInt(compMatch[1], 10) : undefined,
    reintegro: reintMatch?.[1] ? Number.parseInt(reintMatch[1], 10) : undefined
  }
}

const normalizarCategoriaPrimitiva = (item) => {
  const cat = Number(item?.categoria)
  const tipo = quitarAcentos(String(item?.tipo ?? '')).toLowerCase()

  if (cat === 1 || tipo.includes('especial')) return 'especial'
  if (cat === 2 || /^1[ªa°]/.test(tipo)) return '1'
  if (cat === 3 || /^2[ªa°]/.test(tipo)) return '2'
  if (cat === 4 || /^3[ªa°]/.test(tipo)) return '3'
  if (cat === 5 || /^4[ªa°]/.test(tipo)) return '4'
  if (cat === 6 || /^5[ªa°]/.test(tipo)) return '5'
  if (cat === 7 || tipo.includes('reintegro')) return 'reintegro'
  return null
}

const normalizarCategoriaBonoloto = (item) => {
  const cat = Number(item?.categoria)
  const tipo = quitarAcentos(String(item?.tipo ?? '')).toLowerCase()

  if (cat === 1 || /^1[ªa°]/.test(tipo)) return '1'
  if (cat === 2 || /^2[ªa°]/.test(tipo)) return '2'
  if (cat === 3 || /^3[ªa°]/.test(tipo)) return '3'
  if (cat === 4 || /^4[ªa°]/.test(tipo)) return '4'
  if (cat === 5 || /^5[ªa°]/.test(tipo)) return '5'
  if (cat === 6 || tipo.includes('reintegro')) return 'reintegro'
  return null
}

const normalizarCategoriaEuromillones = (item) => {
  const cat = Number(item?.categoria)
  if (Number.isInteger(cat) && cat >= 1 && cat <= 13) {
    return String(cat)
  }
  const tipo = quitarAcentos(String(item?.tipo ?? '')).toLowerCase()
  const match = tipo.match(/^(\d{1,2})[ªa°]/)
  if (match) {
    const n = Number(match[1])
    if (n >= 1 && n <= 13) return String(n)
  }
  return null
}

const mapearEscrutinio = (escrutinio, resolverCategoria) => {
  if (!Array.isArray(escrutinio)) return []
  const premios = []
  const vistos = new Set()

  for (const fila of escrutinio) {
    const categoria = resolverCategoria(fila)
    if (!categoria || vistos.has(categoria)) continue
    vistos.add(categoria)

    const importe = parseSpanishDecimal(fila?.premio)
    const ganadoresNum = Number(fila?.ganadores)
    premios.push({
      categoria,
      importe,
      ...(Number.isInteger(ganadoresNum) && ganadoresNum >= 0 ? { acertantes: ganadoresNum } : {})
    })
  }
  return premios
}

const clasificarTipoSorteoLnac = (raw, fechaIso, precioDecimo) => {
  const nombreNorm = quitarAcentos(String(raw?.nombre ?? '')).toUpperCase()
  const dia = quitarAcentos(String(raw?.dia_semana ?? obtenerDiaSemanaEs(fechaIso))).toLowerCase()

  if (
    raw?.tipoSorteo === 'navidad'
    || nombreNorm.includes('NAVIDAD')
    || fechaIso.endsWith('-12-22')
  ) {
    return 'navidad'
  }
  if (
    raw?.tipoSorteo === 'nino'
    || nombreNorm.includes('NINO')
    || fechaIso.endsWith('-01-06')
  ) {
    return 'nino'
  }
  if (
    raw?.tipoSorteo === 'extraordinario'
    || nombreNorm.includes('EXTRAORDINARIO')
    || nombreNorm.includes('ESPECIAL')
    || (typeof precioDecimo === 'number' && precioDecimo > 6)
    || (dia !== 'jueves' && dia !== 'sabado')
  ) {
    return 'extraordinario'
  }
  if (raw?.tipoSorteo === 'J' || raw?.tipoSorteo === 'jueves' || dia === 'jueves' || precioDecimo === 3) {
    return 'jueves'
  }
  return 'sabado'
}

const extraerListaCifrasLnac = (lista, longitud) => {
  if (!Array.isArray(lista)) return []
  const patron = new RegExp(`^\\d{${longitud}}$`)
  const vistos = new Set()
  const out = []

  for (const item of lista) {
    const raw = typeof item === 'string' ? item.trim() : String(item?.decimo ?? '').trim()
    const padded = /^\d+$/.test(raw) && raw.length <= longitud ? raw.padStart(longitud, '0') : raw
    if (patron.test(padded) && !vistos.has(padded)) {
      vistos.add(padded)
      out.push(padded)
    }
  }
  return out
}

const construirPremiosLnac = (raw, tipoSorteo, precioDecimo) => {
  const mapa = new Map()

  const asignar = (categoria, importe) => {
    if (typeof importe === 'number' && Number.isFinite(importe) && importe >= 0 && !mapa.has(categoria)) {
      mapa.set(categoria, redondear2(importe))
    }
  }

  // En LNAC de SELAE, .prize y premioEspecial.premio vienen en céntimos de euro por décimo.
  if (typeof raw?.premioEspecial?.premio === 'number' && raw.premioEspecial.premio > 0) {
    asignar('especial', raw.premioEspecial.premio / 100)
  }
  if (typeof raw?.primerPremio?.prize === 'number' && raw.primerPremio.prize > 0) {
    asignar('1', raw.primerPremio.prize / 100)
  }
  if (typeof raw?.segundoPremio?.prize === 'number' && raw.segundoPremio.prize > 0) {
    asignar('2', raw.segundoPremio.prize / 100)
  }
  if (typeof raw?.tercerPremio?.prize === 'number' && raw.tercerPremio.prize > 0) {
    asignar('3', raw.tercerPremio.prize / 100)
  }

  const p4Mayor = raw?.cuartosPremios?.[0]?.prize
  if (typeof p4Mayor === 'number' && p4Mayor > 0) asignar('4', p4Mayor / 100)

  const p5Mayor = raw?.quintosPremios?.[0]?.prize
  if (typeof p5Mayor === 'number' && p5Mayor > 0) asignar('5', p5Mayor / 100)

  const p4 = raw?.extraccionesDeCuatroCifras?.[0]?.prize
  if (typeof p4 === 'number' && p4 > 0) asignar('extraccion_4', p4 / 100)

  const p3 = raw?.extraccionesDeTresCifras?.[0]?.prize
  if (typeof p3 === 'number' && p3 > 0) asignar('extraccion_3', p3 / 100)

  const p2 = raw?.extraccionesDeDosCifras?.[0]?.prize
  if (typeof p2 === 'number' && p2 > 0) asignar('extraccion_2', p2 / 100)

  const pReint = raw?.reintegros?.[0]?.prize
  if (typeof pReint === 'number' && pReint > 0) asignar('reintegro', pReint / 100)

  // Respaldo con escrutinio oficial si faltara algún importe mayor
  if (Array.isArray(raw?.escrutinio)) {
    for (const fila of raw.escrutinio) {
      const tipo = quitarAcentos(String(fila?.tipo ?? '')).toLowerCase()
      const imp = parseSpanishDecimal(fila?.premio)
      if (imp === null || imp <= 0) continue
      if (tipo.includes('especial')) asignar('especial', imp)
      else if (/^1/.test(tipo)) asignar('1', imp)
      else if (/^2/.test(tipo)) asignar('2', imp)
      else if (/^3|tercer/.test(tipo)) asignar('3', imp)
      else if (/^4|cuarto/.test(tipo)) asignar('4', imp)
      else if (/^5|quinto/.test(tipo)) asignar('5', imp)
      else if (tipo.includes('pedrea')) asignar('pedrea', imp)
      else if (tipo.includes('reintegro')) asignar('reintegro', imp)
    }
  }

  // Completar categorías oficiales estándar en jueves (3 €), sábado (6 €), Navidad (20 €) y El Niño (20 €)
  const plantilla = tipoSorteo === 'navidad'
    ? PREMIOS_ESTANDAR_LNAC.navidad
    : (tipoSorteo === 'nino'
        ? PREMIOS_ESTANDAR_LNAC.nino
        : (tipoSorteo === 'jueves'
            ? PREMIOS_ESTANDAR_LNAC.jueves
            : (tipoSorteo === 'sabado' && (!precioDecimo || precioDecimo === 6) ? PREMIOS_ESTANDAR_LNAC.sabado : null)))

  if (plantilla) {
    for (const [cat, importe] of Object.entries(plantilla.premios)) {
      asignar(cat, importe)
    }
  } else if (typeof precioDecimo === 'number' && precioDecimo > 0) {
    asignar('reintegro', precioDecimo)
  }

  return Array.from(mapa.entries()).map(([categoria, importe]) => ({ categoria, importe }))
}

/**
 * Normaliza y valida un sorteo crudo de SELAE para cualquiera de los 4 juegos permitidos.
 * Devuelve null si no supera la validación estricta de esquema.
 */
export function normalizeSelaeDraw(gameCode, raw) {
  if (!JUEGOS_SOPORTADOS.includes(gameCode) || !raw || typeof raw !== 'object') {
    return null
  }

  const fecha = extraerFechaIso(raw.fecha_sorteo ?? raw.fecha)
  if (!fecha) return null

  const idSorteoSelae = raw.id_sorteo ? String(raw.id_sorteo).trim() : undefined
  const id = `${gameCode}_${fecha}`
  const diaSemana = raw.dia_semana ? String(raw.dia_semana).trim().toLowerCase() : obtenerDiaSemanaEs(fecha)

  if (gameCode === 'LNAC') {
    const p1Raw = String(raw.primerPremio?.decimo ?? raw.primerPremio ?? '').trim()
    const primerPremio = /^\d{1,5}$/.test(p1Raw) ? p1Raw.padStart(5, '0') : ''
    if (!/^\d{5}$/.test(primerPremio)) return null

    const p2Raw = String(raw.segundoPremio?.decimo ?? raw.segundoPremio ?? '').trim()
    const segundoPremio = /^\d{1,5}$/.test(p2Raw) ? p2Raw.padStart(5, '0') : undefined
    if (segundoPremio !== undefined && (!/^\d{5}$/.test(segundoPremio) || segundoPremio === primerPremio)) {
      // Si el 2º premio es inválido o coincide con el 1º, se descarta el sorteo inválido
      return null
    }

    const p3Raw = String(raw.tercerPremio?.decimo ?? raw.tercerPremio ?? '').trim()
    const tercerPremioCandidate = /^\d{1,5}$/.test(p3Raw) ? p3Raw.padStart(5, '0') : undefined
    const tercerPremio = tercerPremioCandidate
      && tercerPremioCandidate !== primerPremio
      && tercerPremioCandidate !== segundoPremio
      ? tercerPremioCandidate
      : undefined

    const fraccionRaw = raw.premioEspecial?.fraccion ?? raw.fraccionEspecial
    const serieRaw = raw.premioEspecial?.serie ?? raw.serieEspecial
    const fraccion = Number.isInteger(Number(fraccionRaw)) ? Number(fraccionRaw) : undefined
    const serie = Number.isInteger(Number(serieRaw)) ? Number(serieRaw) : undefined
    const tieneEspecialValido =
      fraccion !== undefined && fraccion >= 1 && fraccion <= 10
      && serie !== undefined && serie >= 1 && serie <= 999

    const rawPrecioDecimo = typeof raw.precioDecimo === 'number' && Number.isFinite(raw.precioDecimo) && raw.precioDecimo > 0
      ? redondear2(raw.precioDecimo)
      : undefined

    const tipoSorteo = clasificarTipoSorteoLnac(raw, fecha, rawPrecioDecimo)
    const precioDecimo = rawPrecioDecimo ?? ((tipoSorteo === 'navidad' || tipoSorteo === 'nino') ? 20 : undefined)
    const nombre = String(raw.nombre ?? '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || undefined

    const cuartosPremios = extraerListaCifrasLnac(raw.cuartosPremios, 5)
    const quintosPremios = extraerListaCifrasLnac(raw.quintosPremios, 5)
    const pedreas = extraerListaCifrasLnac(raw.pedreas, 5)
    const extracciones4 = extraerListaCifrasLnac(raw.extraccionesDeCuatroCifras ?? raw.extracciones4, 4)
    const extracciones3 = extraerListaCifrasLnac(raw.extraccionesDeTresCifras ?? raw.extracciones3, 3)
    const extracciones2 = extraerListaCifrasLnac(raw.extraccionesDeDosCifras ?? raw.extracciones2, 2)

    const reintegrosCrudos = Array.isArray(raw.reintegros)
      ? raw.reintegros
        .map(r => Number(typeof r === 'object' ? r?.decimo : r))
        .filter(n => Number.isInteger(n) && n >= 0 && n <= 9)
      : []

    const p1UltimaCifra = Number(primerPremio.slice(-1))
    const reintegros = Array.from(new Set(reintegrosCrudos.length > 0 ? reintegrosCrudos : [p1UltimaCifra])).slice(0, 3)

    const premios = Array.isArray(raw.premios)
      ? raw.premios
      : construirPremiosLnac(raw, tipoSorteo, precioDecimo)

    return {
      id,
      ...(idSorteoSelae ? { id_sorteo: idSorteoSelae } : {}),
      fecha,
      dia_semana: diaSemana,
      ...(nombre ? { nombre } : {}),
      tipoSorteo,
      ...(precioDecimo !== undefined ? { precioDecimo } : {}),
      primerPremio,
      ...(segundoPremio ? { segundoPremio } : {}),
      ...(tercerPremio ? { tercerPremio } : {}),
      ...(cuartosPremios.length > 0 ? { cuartosPremios } : {}),
      ...(quintosPremios.length > 0 ? { quintosPremios } : {}),
      ...(pedreas.length > 0 ? { pedreas } : {}),
      ...(tieneEspecialValido ? { fraccionEspecial: fraccion, serieEspecial: serie } : {}),
      extracciones4,
      extracciones3,
      extracciones2,
      reintegros,
      premios
    }
  }

  const parsedComb = extraerNumerosCombinacion(raw.combinacion)
  const bote = parseSpanishDecimal(raw.premio_bote ?? raw.bote)

  if (gameCode === 'LAPR' || gameCode === 'BONO') {
    const numeros = Array.isArray(raw.numeros) ? raw.numeros.map(Number) : (parsedComb?.valores.slice(0, 6) ?? [])
    const complementario = raw.complementario !== undefined ? Number(raw.complementario) : parsedComb?.complementario
    const reintegro = raw.reintegro !== undefined ? Number(raw.reintegro) : parsedComb?.reintegro

    if (
      numeros.length !== 6
      || numeros.some(n => !Number.isInteger(n) || n < 1 || n > 49)
      || new Set(numeros).size !== 6
    ) {
      return null
    }
    if (!Number.isInteger(complementario) || complementario < 1 || complementario > 49 || numeros.includes(complementario)) {
      return null
    }
    if (!Number.isInteger(reintegro) || reintegro < 0 || reintegro > 9) {
      return null
    }

    const premios = Array.isArray(raw.premios)
      ? raw.premios
      : mapearEscrutinio(
        raw.escrutinio,
        gameCode === 'LAPR' ? normalizarCategoriaPrimitiva : normalizarCategoriaBonoloto
      )

    const jokerRaw = typeof raw.joker === 'string'
      ? raw.joker.trim()
      : (typeof raw.joker?.combinacion === 'string' ? raw.joker.combinacion.trim() : '')
    const joker = gameCode === 'LAPR' && /^\d{7}$/.test(jokerRaw) ? jokerRaw : undefined

    return {
      id,
      ...(idSorteoSelae ? { id_sorteo: idSorteoSelae } : {}),
      fecha,
      dia_semana: diaSemana,
      numeros,
      complementario,
      reintegro,
      ...(joker ? { joker } : {}),
      ...(bote !== null && bote > 0 ? { bote } : {}),
      premios
    }
  }

  if (gameCode === 'EMIL') {
    const numeros = Array.isArray(raw.numeros) ? raw.numeros.map(Number) : (parsedComb?.valores.slice(0, 5) ?? [])
    const estrellas = Array.isArray(raw.estrellas) ? raw.estrellas.map(Number) : (parsedComb?.valores.slice(5, 7) ?? [])

    if (
      numeros.length !== 5
      || numeros.some(n => !Number.isInteger(n) || n < 1 || n > 50)
      || new Set(numeros).size !== 5
    ) {
      return null
    }
    if (
      estrellas.length !== 2
      || estrellas.some(n => !Number.isInteger(n) || n < 1 || n > 12)
      || new Set(estrellas).size !== 2
    ) {
      return null
    }

    const millonRaw = typeof raw.millon === 'string'
      ? raw.millon.trim()
      : (typeof raw.millon?.combinacion === 'string' ? raw.millon.combinacion.trim() : '')
    const millon = millonRaw || undefined
    const premios = Array.isArray(raw.premios)
      ? raw.premios
      : mapearEscrutinio(raw.escrutinio, normalizarCategoriaEuromillones)

    return {
      id,
      ...(idSorteoSelae ? { id_sorteo: idSorteoSelae } : {}),
      fecha,
      dia_semana: diaSemana,
      numeros,
      estrellas,
      ...(millon ? { millon } : {}),
      ...(bote !== null && bote > 0 ? { bote } : {}),
      premios
    }
  }

  return null
}

const countPricedEntries = (list) =>
  Array.isArray(list)
    ? list.filter(item => typeof item?.importe === 'number' && Number.isFinite(item.importe)).length
    : 0

const pickNonEmptyString = (preferred, fallback) => {
  if (typeof preferred === 'string' && preferred.trim().length > 0) return preferred.trim()
  if (typeof fallback === 'string' && fallback.trim().length > 0) return fallback.trim()
  return undefined
}

const pickPositiveNumber = (preferred, fallback) => {
  if (typeof preferred === 'number' && Number.isFinite(preferred) && preferred > 0) return preferred
  if (typeof fallback === 'number' && Number.isFinite(fallback) && fallback > 0) return fallback
  return undefined
}

const pickRicherArray = (existingArr, incomingArr) => {
  const a = Array.isArray(existingArr) ? existingArr : []
  const b = Array.isArray(incomingArr) ? incomingArr : []
  if (b.length > a.length) return b
  if (a.length > b.length) return a
  return b.length > 0 ? b : a
}

const arePrizesEquivalent = (listA, listB) => {
  if (!Array.isArray(listA) || !Array.isArray(listB) || listA.length !== listB.length) {
    return false
  }
  const mapA = new Map()
  for (const item of listA) {
    if (!item || !item.categoria) continue
    mapA.set(item.categoria, `${item.importe ?? 'null'}:${item.acertantes ?? ''}`)
  }
  if (mapA.size !== listB.length) return false
  for (const item of listB) {
    if (!item || !item.categoria) return false
    if (mapA.get(item.categoria) !== `${item.importe ?? 'null'}:${item.acertantes ?? ''}`) {
      return false
    }
  }
  return true
}

const combinarSorteos = (existente, entrante) => {
  if (!existente) return entrante
  if (!entrante) return existente

  const premiosExistentes = Array.isArray(existente.premios) ? existente.premios : []
  const premiosEntrantes = Array.isArray(entrante.premios) ? entrante.premios : []
  const pricedExistentes = countPricedEntries(premiosExistentes)
  const pricedEntrantes = countPricedEntries(premiosEntrantes)

  let premios
  if (pricedEntrantes > pricedExistentes) {
    premios = premiosEntrantes
  } else if (pricedExistentes > pricedEntrantes) {
    premios = premiosExistentes
  } else if (arePrizesEquivalent(premiosExistentes, premiosEntrantes)) {
    premios = premiosExistentes
  } else {
    premios = premiosEntrantes.length >= premiosExistentes.length ? premiosEntrantes : premiosExistentes
  }

  const idSorteo = pickNonEmptyString(entrante.id_sorteo, existente.id_sorteo)
  const nombre = pickNonEmptyString(entrante.nombre, existente.nombre)
  const precioDecimo = pickPositiveNumber(entrante.precioDecimo, existente.precioDecimo)

  let tipoSorteo
  const isNavidad = existente.tipoSorteo === 'navidad'
    || entrante.tipoSorteo === 'navidad'
    || (typeof entrante.fecha === 'string' && entrante.fecha.endsWith('-12-22'))
    || (typeof existente.fecha === 'string' && existente.fecha.endsWith('-12-22'))
  const isNino = !isNavidad && (
    existente.tipoSorteo === 'nino'
    || entrante.tipoSorteo === 'nino'
    || (typeof entrante.fecha === 'string' && entrante.fecha.endsWith('-01-06'))
    || (typeof existente.fecha === 'string' && existente.fecha.endsWith('-01-06'))
  )

  if (isNavidad) {
    tipoSorteo = 'navidad'
  } else if (isNino) {
    tipoSorteo = 'nino'
  } else if (
    (typeof precioDecimo === 'number' && precioDecimo > 6)
    || existente.tipoSorteo === 'extraordinario'
    || entrante.tipoSorteo === 'extraordinario'
  ) {
    tipoSorteo = 'extraordinario'
  } else {
    tipoSorteo = pickNonEmptyString(entrante.tipoSorteo, existente.tipoSorteo)
  }

  const segundoPremio = pickNonEmptyString(entrante.segundoPremio, existente.segundoPremio)
  const tercerPremio = pickNonEmptyString(entrante.tercerPremio, existente.tercerPremio)
  const hasIncomingSpecial = entrante.fraccionEspecial !== undefined && entrante.serieEspecial !== undefined
  const hasExistingSpecial = existente.fraccionEspecial !== undefined && existente.serieEspecial !== undefined
  const fraccionEspecial = hasIncomingSpecial
    ? entrante.fraccionEspecial
    : (hasExistingSpecial ? existente.fraccionEspecial : undefined)
  const serieEspecial = hasIncomingSpecial
    ? entrante.serieEspecial
    : (hasExistingSpecial ? existente.serieEspecial : undefined)

  const joker = pickNonEmptyString(entrante.joker, existente.joker)
  const millon = pickNonEmptyString(entrante.millon, existente.millon)
  const bote = pickPositiveNumber(entrante.bote, existente.bote)

  const merged = {
    ...existente,
    ...entrante,
    premios
  }

  if (idSorteo !== undefined) merged.id_sorteo = idSorteo
  if (nombre !== undefined) merged.nombre = nombre
  if (tipoSorteo !== undefined) merged.tipoSorteo = tipoSorteo
  if (precioDecimo !== undefined) merged.precioDecimo = precioDecimo
  if (segundoPremio !== undefined) merged.segundoPremio = segundoPremio
  if (tercerPremio !== undefined) merged.tercerPremio = tercerPremio
  if (Array.isArray(existente.cuartosPremios) || Array.isArray(entrante.cuartosPremios)) {
    merged.cuartosPremios = pickRicherArray(existente.cuartosPremios, entrante.cuartosPremios)
  }
  if (Array.isArray(existente.quintosPremios) || Array.isArray(entrante.quintosPremios)) {
    merged.quintosPremios = pickRicherArray(existente.quintosPremios, entrante.quintosPremios)
  }
  if (Array.isArray(existente.pedreas) || Array.isArray(entrante.pedreas)) {
    merged.pedreas = pickRicherArray(existente.pedreas, entrante.pedreas)
  }
  if (fraccionEspecial !== undefined && serieEspecial !== undefined) {
    merged.fraccionEspecial = fraccionEspecial
    merged.serieEspecial = serieEspecial
  } else {
    delete merged.fraccionEspecial
    delete merged.serieEspecial
  }
  if (Array.isArray(existente.extracciones4) || Array.isArray(entrante.extracciones4)) {
    merged.extracciones4 = pickRicherArray(existente.extracciones4, entrante.extracciones4)
  }
  if (Array.isArray(existente.extracciones3) || Array.isArray(entrante.extracciones3)) {
    merged.extracciones3 = pickRicherArray(existente.extracciones3, entrante.extracciones3)
  }
  if (Array.isArray(existente.extracciones2) || Array.isArray(entrante.extracciones2)) {
    merged.extracciones2 = pickRicherArray(existente.extracciones2, entrante.extracciones2)
  }
  if (Array.isArray(existente.reintegros) || Array.isArray(entrante.reintegros)) {
    merged.reintegros = pickRicherArray(existente.reintegros, entrante.reintegros)
  }
  if (joker !== undefined) merged.joker = joker
  if (millon !== undefined) merged.millon = millon
  if (bote !== undefined) merged.bote = bote

  return merged
}

/**
 * Fusiona sorteos previos y entrantes evitando duplicados por fecha/id,
 * ordena del más reciente al más antiguo y limita a `limite` elementos.
 */
export function mergeDrawHistory(previos = [], entrantes = [], limite = LIMITE_HISTORICO) {
  const porFechaPrevio = new Map()
  for (const item of previos) {
    if (item && typeof item.fecha === 'string') {
      porFechaPrevio.set(item.fecha, item)
    }
  }

  const porFecha = new Map(porFechaPrevio)

  for (const item of entrantes) {
    if (!item || typeof item.fecha !== 'string') continue
    const anterior = porFecha.get(item.fecha)
    if (!anterior) {
      porFecha.set(item.fecha, item)
    } else {
      porFecha.set(item.fecha, combinarSorteos(anterior, item))
    }
  }

  const ordenados = Array.from(porFecha.values())
    .sort((a, b) => {
      const cmpFecha = b.fecha.localeCompare(a.fecha)
      return cmpFecha !== 0 ? cmpFecha : String(b.id).localeCompare(String(a.id))
    })
    .slice(0, limite)

  let nuevos = 0
  let actualizados = 0
  for (const item of ordenados) {
    const anterior = porFechaPrevio.get(item.fecha)
    if (!anterior) nuevos += 1
    else if (JSON.stringify(anterior) !== JSON.stringify(item)) actualizados += 1
  }

  return {
    sorteos: ordenados,
    nuevos,
    actualizados
  }
}

const decodeHtmlEntities = (text) =>
  String(text ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&ordf;/gi, 'ª')
    .replace(/&ordm;/gi, 'º')
    .replace(/&aacute;/gi, 'á')
    .replace(/&eacute;/gi, 'é')
    .replace(/&iacute;/gi, 'í')
    .replace(/&oacute;/gi, 'ó')
    .replace(/&uacute;/gi, 'ú')
    .replace(/&Aacute;/g, 'Á')
    .replace(/&Eacute;/g, 'É')
    .replace(/&Iacute;/g, 'Í')
    .replace(/&Oacute;/g, 'Ó')
    .replace(/&Uacute;/g, 'Ú')
    .replace(/&ntilde;/gi, 'ñ')
    .replace(/&Ntilde;/g, 'Ñ')
    .replace(/&uuml;/gi, 'ü')
    .replace(/&Uuml;/g, 'Ü')
    .replace(/&euro;/gi, '€')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const parseSpanishMonthDate = (text) => {
  const match = quitarAcentos(decodeHtmlEntities(text))
    .toLowerCase()
    .match(/(\d{1,2})\s+(?:de\s+)?([a-z]+)\s+(?:de\s+)?(\d{4})/)
  if (!match) return null
  const month = MESES_ES[match[2]]
  if (!month) return null
  return `${match[3]}-${month}-${match[1].padStart(2, '0')}`
}

const parseWinnersCount = (rawWinners) => {
  const cleaned = String(rawWinners ?? '').replace(/\./g, '').trim()
  if (!/^\d+$/.test(cleaned)) return undefined
  const parsed = Number.parseInt(cleaned, 10)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined
}

const parsePrizeAmount = (rawAmount) => {
  const trimmed = String(rawAmount ?? '').trim()
  if (!trimmed || trimmed === '-') return null
  return parseSpanishDecimal(trimmed)
}

const extractTableRows = (tableHtml) => {
  const tbodyMatch = tableHtml.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)
  const scope = tbodyMatch ? tbodyMatch[1] : tableHtml
  const rows = []

  for (const rowMatch of scope.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const rowHtml = rowMatch[1]
    if (!/<td[\s>]/i.test(rowHtml)) continue
    const cells = [...rowHtml.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)]
      .map(cell => decodeHtmlEntities(cell[1]))
    if (cells.length > 0) {
      rows.push(cells)
    }
  }

  return rows
}

const resolveLnacTableCategory = (rawLabel) => {
  const label = quitarAcentos(decodeHtmlEntities(rawLabel))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

  if (!label) return null
  if (label.includes('especial')) return 'especial'
  if (label.includes('pedrea')) return 'pedrea'
  if (/anterior\s+y\s+posterior.*(?:1|primer)/.test(label) || /aproximacion.*(?:1|primer)/.test(label)) {
    return 'aprox_1'
  }
  if (/anterior\s+y\s+posterior.*(?:2|segundo)/.test(label) || /aproximacion.*(?:2|segundo)/.test(label)) {
    return 'aprox_2'
  }
  if (/anterior\s+y\s+posterior.*(?:3|tercer)/.test(label) || /aproximacion.*(?:3|tercer)/.test(label)) {
    return 'aprox_3'
  }
  if (/centena.*(?:1|primer)/.test(label)) return 'centena_1'
  if (/centena.*(?:2|segundo)/.test(label)) return 'centena_2'
  if (/centena.*(?:3|tercer)/.test(label)) return 'centena_3'
  if (/centena.*(?:4|cuarto)/.test(label)) return 'centena_4'
  if (/(?:cuatro|4)\s+ultimas\s+cifras.*(?:1|primer)/.test(label)) return 'term_4_1'
  if (/(?:tres|3)\s+ultimas\s+cifras.*(?:1|primer)/.test(label)) return 'term_3_1'
  if (/(?:tres|3)\s+ultimas\s+cifras.*(?:2|segundo)/.test(label)) return 'term_3_2'
  if (/(?:dos|2)\s+ultimas\s+cifras.*(?:1|primer)/.test(label)) return 'term_2_1'
  if (/(?:dos|2)\s+ultimas\s+cifras.*(?:2|segundo)/.test(label)) return 'term_2_2'
  if (/(?:dos|2)\s+ultimas\s+cifras.*(?:3|tercer)/.test(label)) return 'term_2_3'
  if (/(?:cuatro|4)\s+ultimas\s+cifras/.test(label) || /extraccion\s+de\s+4\s+cifras/.test(label)) {
    return 'extraccion_4'
  }
  if (/(?:tres|3)\s+ultimas\s+cifras/.test(label) || /extraccion\s+de\s+3\s+cifras/.test(label)) {
    return 'extraccion_3'
  }
  if (/(?:dos|2)\s+ultimas\s+cifras/.test(label) || /extraccion\s+de\s+2\s+cifras/.test(label)) {
    return 'extraccion_2'
  }
  if (label.includes('reintegro')) return 'reintegro'
  if (label.includes('primer premio') || /^1(?:er|º|°|o)?\s+premio/.test(label)) return '1'
  if (label.includes('segundo premio') || /^2(?:do|º|°|o)?\s+premio/.test(label)) return '2'
  if (label.includes('tercer premio') || /^3(?:er|º|°|o)?\s+premio/.test(label)) return '3'
  if (label.includes('cuarto premio') || label.includes('cuartos premios') || /^4(?:to|º|°|o)?\s+premio/.test(label)) return '4'
  if (label.includes('quinto premio') || label.includes('quintos premios') || /^5(?:to|º|°|o)?\s+premio/.test(label)) return '5'
  return null
}

const resolveFallbackCategory = (gameCode, rawCategory) => {
  const norm = quitarAcentos(String(rawCategory ?? '')).toLowerCase().trim()
  if (!norm) return null

  if (gameCode === 'LAPR') {
    if (norm.includes('especial')) return 'especial'
    if (norm.includes('reintegro')) return 'reintegro'
    const numMatch = norm.match(/^(\d{1,2})(?=\D|$)/)
    if (numMatch) {
      const num = Number(numMatch[1])
      if (num >= 1 && num <= 5) return String(num)
    }
    return null
  }

  if (gameCode === 'BONO') {
    if (norm.includes('reintegro')) return 'reintegro'
    const numMatch = norm.match(/^(\d{1,2})(?=\D|$)/)
    if (numMatch) {
      const num = Number(numMatch[1])
      if (num >= 1 && num <= 5) return String(num)
    }
    return null
  }

  if (gameCode === 'EMIL') {
    const numMatch = norm.match(/^(\d{1,2})(?=\D|$)/)
    if (numMatch) {
      const num = Number(numMatch[1])
      if (num >= 1 && num <= 13) return String(num)
    }
    return null
  }

  if (gameCode === 'LNAC') {
    return resolveLnacTableCategory(norm)
  }

  return null
}

const mergeLnacStandardPrizes = (parsedPrizesMap, tipoSorteo, precioDecimo) => {
  if (tipoSorteo === 'navidad') {
    // Navidad per-décimo prize amounts are fixed by SELAE; avoid 10x per-serie scraping errors.
    return Object.entries(PREMIOS_ESTANDAR_LNAC.navidad.premios).map(([categoria, importe]) => ({ categoria, importe }))
  }

  if (tipoSorteo === 'nino') {
    const mergedMap = new Map()
    const p1 = parsedPrizesMap.get('1')
    const divisor = typeof p1 === 'number' && p1 >= 1000000 ? 10 : 1
    for (const [cat, amount] of parsedPrizesMap.entries()) {
      mergedMap.set(cat, redondear2(amount / divisor))
    }
    for (const [cat, amount] of Object.entries(PREMIOS_ESTANDAR_LNAC.nino.premios)) {
      if (!mergedMap.has(cat)) {
        mergedMap.set(cat, amount)
      }
    }
    return Array.from(mergedMap.entries()).map(([categoria, importe]) => ({ categoria, importe }))
  }

  const isStandardOrdinary =
    tipoSorteo === 'jueves'
    || (tipoSorteo === 'sabado' && (!precioDecimo || precioDecimo === 6))

  const standardPrizes = construirPremiosLnac({ precioDecimo }, tipoSorteo, precioDecimo)
  if (isStandardOrdinary) {
    // Secondary LNAC prizes on ordinary Thursday (3 €) and Saturday (6 €) draws are fixed by SELAE;
    // only override 1st, 2nd, or especial from scraped tables so third-party typos cannot alter them.
    const mergedMap = new Map()
    for (const item of standardPrizes) {
      mergedMap.set(item.categoria, item.importe)
    }
    for (const cat of ['especial', '1', '2']) {
      if (parsedPrizesMap.has(cat)) {
        mergedMap.set(cat, parsedPrizesMap.get(cat))
      }
    }
    return Array.from(mergedMap.entries()).map(([categoria, importe]) => ({ categoria, importe }))
  }

  const mergedMap = new Map(parsedPrizesMap)
  for (const item of standardPrizes) {
    if (!mergedMap.has(item.categoria)) {
      mergedMap.set(item.categoria, item.importe)
    }
  }
  return Array.from(mergedMap.entries()).map(([categoria, importe]) => ({ categoria, importe }))
}

const parseEscrutinioTable = (tableHtml, gameCode, options = {}) => {
  const isEuromillones = gameCode === 'EMIL'
  const minColumns = isEuromillones ? 4 : 3
  const rows = extractTableRows(tableHtml)
  const prizes = []
  const seenCategories = new Set()

  for (const cells of rows) {
    if (cells.length < minColumns) continue
    const categoria = resolveFallbackCategory(gameCode, cells[0])
    if (!categoria || seenCategories.has(categoria)) continue
    seenCategories.add(categoria)

    const winnersCell = isEuromillones ? cells[options.spainWinnersIndex ?? 2] : cells[1]
    const amountCell = isEuromillones ? cells[3] : cells[2]
    const importe = parsePrizeAmount(amountCell)
    const acertantes = parseWinnersCount(winnersCell)

    prizes.push({
      categoria,
      importe,
      ...(acertantes !== undefined ? { acertantes } : {})
    })
  }

  return prizes
}

const parseLnacPrizeTable = (tableHtml, fechaIso) => {
  const rows = extractTableRows(tableHtml)
  const parsedMap = new Map()

  for (const cells of rows) {
    if (cells.length < 2) continue
    const categoria = resolveLnacTableCategory(cells[0])
    if (!categoria || parsedMap.has(categoria)) continue

    const amountCell = cells.length >= 3 ? cells[2] : cells[1]
    const importe = parsePrizeAmount(amountCell)
    if (importe === null || importe < 0) continue
    parsedMap.set(categoria, importe)
  }

  if (parsedMap.size === 0) {
    return { premios: [], precioDecimo: undefined }
  }

  const refundAmount = parsedMap.get('reintegro')
  const precioDecimo = typeof refundAmount === 'number' && refundAmount > 0 ? refundAmount : undefined
  const tipoSorteo = clasificarTipoSorteoLnac({ precioDecimo }, fechaIso, precioDecimo)
  const premios = mergeLnacStandardPrizes(parsedMap, tipoSorteo, precioDecimo)

  return { premios, precioDecimo }
}

const extractFiveDigitTokens = (ddHtml, liValues) => {
  if (liValues.length > 0) {
    return liValues
      .map(v => v.replace(/\D+/g, ''))
      .filter(v => /^\d{1,5}$/.test(v))
      .map(v => v.padStart(5, '0'))
  }
  const text = decodeHtmlEntities(ddHtml)
  const matches = text.match(/\b\d{1,2}\.?\d{3}\b/g) ?? text.match(/\b\d{5}\b/g) ?? []
  return matches
    .map(m => m.replace(/\D+/g, ''))
    .filter(v => /^\d{1,5}$/.test(v))
    .map(v => v.padStart(5, '0'))
}

/**
 * Parses a public Combinación Ganadora page (latest draw page or /resultados/ listing).
 * Only the first escrutinioTable per block is parsed so auxiliary Joker/Millón tables are ignored.
 */
export function parseCombinacionGanadoraPage(gameCode, html) {
  if (!JUEGOS_SOPORTADOS.includes(gameCode) || typeof html !== 'string' || !html) {
    return []
  }

  const blocks = html.split(/<div\s+class=["']gameSummaryBlock["']/i).slice(1)
  const results = []

  for (const block of blocks) {
    const dateMatch = block.match(/<span\s+class=["']sk_fontSize11\s+[^"']+["'][^>]*>([^<]+)<\/span>/i)
    const fecha = dateMatch ? parseSpanishMonthDate(dateMatch[1]) : null
    if (!fecha) continue

    const boteMatch = block.match(/Bote:\s*<strong>([\d.,]+)<\/strong>/i)
    const bote = boteMatch ? parseSpanishDecimal(boteMatch[1]) : null

    const firstTableMatch = block.match(/<table\s+class=["']escrutinioTable["'][^>]*>([\s\S]*?)<\/table>/i)

    if (gameCode === 'LNAC') {
      let primerPremio = ''
      let segundoPremio
      let tercerPremio
      let cuartosPremios = []
      let quintosPremios = []
      let fraccionEspecial
      let serieEspecial
      let extracciones4 = []
      let extracciones3 = []
      let extracciones2 = []
      let reintegros = []

      for (const dlPair of block.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)) {
        const label = quitarAcentos(decodeHtmlEntities(dlPair[1])).toLowerCase().trim()
        const ddHtml = dlPair[2]
        const liValues = [...ddHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
          .map(li => decodeHtmlEntities(li[1]).replace(/[.\s]/g, ''))
          .filter(Boolean)

        if (label.includes('primer premio')) {
          const rawVal = (liValues[0] ?? decodeHtmlEntities(ddHtml)).replace(/[.\s]/g, '')
          const digitsMatch = rawVal.match(/\d{1,5}/)
          if (digitsMatch) primerPremio = digitsMatch[0]
        } else if (label.includes('segundo premio')) {
          const rawVal = (liValues[0] ?? decodeHtmlEntities(ddHtml)).replace(/[.\s]/g, '')
          const digitsMatch = rawVal.match(/\d{1,5}/)
          if (digitsMatch) segundoPremio = digitsMatch[0]
        } else if (label.includes('tercer premio')) {
          const rawVal = (liValues[0] ?? decodeHtmlEntities(ddHtml)).replace(/[.\s]/g, '')
          const digitsMatch = rawVal.match(/\d{1,5}/)
          if (digitsMatch) tercerPremio = digitsMatch[0]
        } else if (label.includes('cuarto premio') || label.includes('cuartos premios')) {
          cuartosPremios = [...cuartosPremios, ...extractFiveDigitTokens(ddHtml, liValues)]
        } else if (label.includes('quinto premio') || label.includes('quintos premios')) {
          quintosPremios = [...quintosPremios, ...extractFiveDigitTokens(ddHtml, liValues)]
        } else if (label === 'serie') {
          const num = Number.parseInt(decodeHtmlEntities(ddHtml).replace(/\D+/g, ''), 10)
          if (Number.isInteger(num)) serieEspecial = num
        } else if (label === 'fraccion') {
          const num = Number.parseInt(decodeHtmlEntities(ddHtml).replace(/\D+/g, ''), 10)
          if (Number.isInteger(num)) fraccionEspecial = num
        } else if (label.includes('ultimas 4 cifras')) {
          extracciones4 = liValues.length > 0 ? liValues : (decodeHtmlEntities(ddHtml).match(/\d{4}/g) ?? [])
        } else if (label.includes('ultimas 3 cifras')) {
          extracciones3 = liValues.length > 0 ? liValues : (decodeHtmlEntities(ddHtml).match(/\d{3}/g) ?? [])
        } else if (label.includes('ultimas 2 cifras')) {
          extracciones2 = liValues.length > 0 ? liValues : (decodeHtmlEntities(ddHtml).match(/\d{2}/g) ?? [])
        } else if (label.includes('reintegro')) {
          const tokens = liValues.length > 0 ? liValues : (decodeHtmlEntities(ddHtml).match(/\d/g) ?? [])
          reintegros = tokens.map(v => Number.parseInt(v, 10)).filter(n => Number.isInteger(n) && n >= 0 && n <= 9)
        }
      }

      if (!primerPremio) continue

      const tableInfo = firstTableMatch
        ? parseLnacPrizeTable(firstTableMatch[0], fecha)
        : { premios: [], precioDecimo: undefined }

      const normalized = normalizeSelaeDraw('LNAC', {
        fecha_sorteo: fecha,
        primerPremio,
        ...(segundoPremio ? { segundoPremio } : {}),
        ...(tercerPremio ? { tercerPremio } : {}),
        ...(cuartosPremios.length > 0 ? { cuartosPremios } : {}),
        ...(quintosPremios.length > 0 ? { quintosPremios } : {}),
        ...(fraccionEspecial !== undefined && serieEspecial !== undefined
          ? { fraccionEspecial, serieEspecial }
          : {}),
        ...(tableInfo.precioDecimo !== undefined ? { precioDecimo: tableInfo.precioDecimo } : {}),
        extracciones4,
        extracciones3,
        extracciones2,
        reintegros,
        premios: tableInfo.premios
      })
      if (normalized) results.push(normalized)
      continue
    }

    const ulMatch = block.match(/<ul\s+class=["'][^"']*\bnumbers\b[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i)
    if (!ulMatch) continue

    if (gameCode === 'LAPR' || gameCode === 'BONO') {
      const numeros = []
      let complementario
      let reintegro

      for (const liMatch of ulMatch[1].matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/gi)) {
        const attrs = liMatch[1] ?? ''
        const inner = liMatch[2] ?? ''
        if (/\bdata-extra\b/i.test(attrs)) {
          const compMatch = inner.match(/(?:title=["']Complementario["'][^>]*>|>?\s*C\s*<\/span>)\s*(\d+)/i)
          const reintMatch = inner.match(/(?:title=["']Reintegro["'][^>]*>|>?\s*R\s*<\/span>)\s*(\d+)/i)
          if (compMatch) complementario = Number.parseInt(compMatch[1], 10)
          else if (reintMatch) reintegro = Number.parseInt(reintMatch[1], 10)
        } else {
          const digits = decodeHtmlEntities(inner).replace(/\D+/g, '')
          if (digits) numeros.push(Number.parseInt(digits, 10))
        }
      }

      const jokerMatch = gameCode === 'LAPR'
        ? block.match(/<dt[^>]*>\s*Joker\s*<\/dt>\s*<dd[^>]*>\s*(\d{7})\s*<\/dd>/i)
        : null
      const premios = firstTableMatch ? parseEscrutinioTable(firstTableMatch[0], gameCode) : []

      const normalized = normalizeSelaeDraw(gameCode, {
        fecha_sorteo: fecha,
        numeros,
        complementario,
        reintegro,
        ...(jokerMatch ? { joker: jokerMatch[1] } : {}),
        ...(bote !== null && bote > 0 ? { bote } : {}),
        premios
      })
      if (normalized) results.push(normalized)
      continue
    }

    if (gameCode === 'EMIL') {
      const numeros = []
      const estrellas = []

      for (const liMatch of ulMatch[1].matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/gi)) {
        const attrs = liMatch[1] ?? ''
        const inner = liMatch[2] ?? ''
        if (/\bdata-extra\b/i.test(attrs)) {
          const starMatch = inner.match(/(?:title=["']Estrellas?["'][^>]*>|>?\s*E\s*<\/span>)\s*(\d+)/i)
            ?? decodeHtmlEntities(inner).match(/(\d+)/)
          if (starMatch) estrellas.push(Number.parseInt(starMatch[1], 10))
        } else {
          const digits = decodeHtmlEntities(inner).replace(/\D+/g, '')
          if (digits) numeros.push(Number.parseInt(digits, 10))
        }
      }

      const millonMatch = block.match(/<dt[^>]*>\s*Mill(?:ó|o|&oacute;)n\s*<\/dt>\s*<dd[^>]*>\s*([A-Z0-9]+)\s*<\/dd>/i)
      const premios = firstTableMatch
        ? parseEscrutinioTable(firstTableMatch[0], 'EMIL', { spainWinnersIndex: 2 })
        : []

      const normalized = normalizeSelaeDraw('EMIL', {
        fecha_sorteo: fecha,
        numeros,
        estrellas,
        ...(millonMatch ? { millon: millonMatch[1] } : {}),
        ...(bote !== null && bote > 0 ? { bote } : {}),
        premios
      })
      if (normalized) results.push(normalized)
    }
  }

  return results
}

const extractElPaisModuleHtml = (block, moduleClass) => {
  const match = block.match(new RegExp(`<div\\s+class=["']${moduleClass}["'][^>]*>([\\s\\S]*?)<\\/div>`, 'i'))
  return match ? match[1] : ''
}

const extractListNumbers = (htmlFragment) =>
  [...htmlFragment.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map(m => decodeHtmlEntities(m[1]).replace(/\D+/g, ''))
    .filter(Boolean)
    .map(v => Number.parseInt(v, 10))

/**
 * Parses a public El País Loteria results page (10 recent draws with exact-cent prizes).
 */
export function parseElPaisPage(gameCode, html) {
  if (!JUEGOS_SOPORTADOS.includes(gameCode) || typeof html !== 'string' || !html) {
    return []
  }

  const blocks = html.split(/<div\s+class=["']caja sorteo/i).slice(1)
  const results = []

  for (const block of blocks) {
    const dateMatch = block.match(/<div\s+class=["']fecha["'][^>]*>[^<]*?(\d{2})\/(\d{2})\/(\d{4})<\/div>/i)
    if (!dateMatch) continue
    const fecha = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`

    if (gameCode === 'LNAC') {
      const mod1 = decodeHtmlEntities(extractElPaisModuleHtml(block, 'modulo1')).replace(/[.\s]/g, '')
      const mod2 = decodeHtmlEntities(extractElPaisModuleHtml(block, 'modulo2')).replace(/[.\s]/g, '')
      const mod3 = decodeHtmlEntities(extractElPaisModuleHtml(block, 'modulo3'))

      const p1Match = mod1.match(/\d{5}/)
      if (!p1Match) continue
      const p2Match = mod2.match(/\d{5}/)
      const reintegros = [...mod3.matchAll(/\d/g)].map(m => Number.parseInt(m[0], 10))

      const normalized = normalizeSelaeDraw('LNAC', {
        fecha_sorteo: fecha,
        primerPremio: p1Match[0],
        ...(p2Match ? { segundoPremio: p2Match[0] } : {}),
        reintegros,
        premios: []
      })
      if (normalized) results.push(normalized)
      continue
    }

    const premiosBlock = block.match(/<div\s+class=["']premios["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? ''
    const tableMatch = premiosBlock.match(/<table[^>]*>([\s\S]*?)<\/table>/i)

    if (gameCode === 'LAPR' || gameCode === 'BONO') {
      const numeros = extractListNumbers(extractElPaisModuleHtml(block, 'modulo1'))
      const mod2Html = extractElPaisModuleHtml(block, 'modulo2')
      const mod3Html = extractElPaisModuleHtml(block, 'modulo3')
      const mod2Nums = extractListNumbers(mod2Html)
      const mod3Nums = extractListNumbers(mod3Html)

      let complementario
      let reintegro
      for (const [modHtml, modNums] of [[mod3Html, mod3Nums], [mod2Html, mod2Nums]]) {
        if (modNums.length === 0) continue
        if (/complementario/i.test(modHtml)) complementario = modNums[0]
        else if (/reintegro/i.test(modHtml)) reintegro = modNums[0]
      }
      if (complementario === undefined && !/reintegro/i.test(mod3Html)) complementario = mod3Nums[0]
      if (reintegro === undefined && !/complementario/i.test(mod2Html)) reintegro = mod2Nums[0]

      const premios = tableMatch ? parseEscrutinioTable(tableMatch[0], gameCode) : []

      const normalized = normalizeSelaeDraw(gameCode, {
        fecha_sorteo: fecha,
        numeros,
        complementario,
        reintegro,
        premios
      })
      if (normalized) results.push(normalized)
      continue
    }

    if (gameCode === 'EMIL') {
      const numeros = extractListNumbers(extractElPaisModuleHtml(block, 'modulo1'))
      const estrellas = extractListNumbers(extractElPaisModuleHtml(block, 'modulo2'))
      const premios = tableMatch
        ? parseEscrutinioTable(tableMatch[0], 'EMIL', { spainWinnersIndex: 2 })
        : []

      const normalized = normalizeSelaeDraw('EMIL', {
        fecha_sorteo: fecha,
        numeros,
        estrellas,
        premios
      })
      if (normalized) results.push(normalized)
    }
  }

  return results
}

/**
 * Parses a public RTVE Loterías page (authoritative dates, SELAE id_sorteo, Joker, Millón,
 * and whole-euro LNAC prize tables; LAPR/BONO/EMIL prizes are omitted because RTVE truncates cents).
 */
export function parseRtvePage(gameCode, html) {
  if (!JUEGOS_SOPORTADOS.includes(gameCode) || typeof html !== 'string' || !html) {
    return []
  }

  const parts = html.split(/<li\s+id=['"](?:lnac|lapr|bono|emil)_(\d{8})['"]/i)
  const results = []

  for (let i = 1; i + 1 < parts.length; i += 2) {
    const ymd = parts[i]
    const body = parts[i + 1]
    const fecha = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`
    const idSorteo = body.match(/idsorteo=(\d+)/i)?.[1]

    const mainBox = body.match(/<main\s+class=["']mainBox["'][^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? ''
    const auxBox = body.match(/<section\s+class=["']auxBox["'][^>]*>([\s\S]*?)<\/section>/i)?.[1] ?? ''
    const xtraBox = body.match(/<div\s+class=["']xtraBox["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? ''

    if (gameCode === 'LNAC') {
      let primerPremio = ''
      let segundoPremio

      for (const liMatch of mainBox.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
        const liText = quitarAcentos(decodeHtmlEntities(liMatch[1])).toLowerCase()
        const strongVal = liMatch[1].match(/<strong[^>]*>([\d.]+)<\/strong>/i)?.[1]?.replace(/\./g, '')
        if (!strongVal) continue
        if (liText.includes('primer premio')) primerPremio = strongVal
        else if (liText.includes('segundo premio')) segundoPremio = strongVal
      }

      if (!primerPremio) continue

      let fraccionEspecial
      let serieEspecial
      const especialBlock = auxBox.match(/<ul\s+class=["']especial["'][^>]*>([\s\S]*?)<\/ul>/i)?.[1] ?? ''
      if (especialBlock) {
        const fracMatch = especialBlock.match(/Fracci(?:ón|o|&oacute;)n[\s\S]*?<strong[^>]*>(\d+)<\/strong>/i)
        const serieMatch = especialBlock.match(/Serie[\s\S]*?<strong[^>]*>(\d+)<\/strong>/i)
        if (fracMatch) fraccionEspecial = Number.parseInt(fracMatch[1], 10)
        if (serieMatch) serieEspecial = Number.parseInt(serieMatch[1], 10)
      }

      const reintegros = []
      const auxWithoutEspecial = especialBlock ? auxBox.replace(especialBlock, '') : auxBox
      for (const liMatch of auxWithoutEspecial.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
        const digitMatch = liMatch[1].match(/<strong[^>]*>(\d+)<\/strong>/i)
        if (digitMatch) {
          reintegros.push(Number.parseInt(digitMatch[1], 10))
        }
      }

      const lnacTableMatch = body.match(/<table[^>]*data-game=["']LNAC["'][^>]*>([\s\S]*?)<\/table>/i)
      const tableInfo = lnacTableMatch
        ? parseLnacPrizeTable(lnacTableMatch[0], fecha)
        : { premios: [], precioDecimo: undefined }

      const normalized = normalizeSelaeDraw('LNAC', {
        ...(idSorteo ? { id_sorteo: idSorteo } : {}),
        fecha_sorteo: fecha,
        primerPremio,
        ...(segundoPremio ? { segundoPremio } : {}),
        ...(fraccionEspecial !== undefined && serieEspecial !== undefined
          ? { fraccionEspecial, serieEspecial }
          : {}),
        ...(tableInfo.precioDecimo !== undefined ? { precioDecimo: tableInfo.precioDecimo } : {}),
        reintegros,
        premios: tableInfo.premios
      })
      if (normalized) results.push(normalized)
      continue
    }

    if (gameCode === 'LAPR' || gameCode === 'BONO') {
      const numeros = [...mainBox.matchAll(/<strong[^>]*>(\d+)<\/strong>/gi)]
        .map(m => Number.parseInt(m[1], 10))

      let complementario
      let reintegro
      for (const liMatch of auxBox.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
        const liHtml = liMatch[1]
        const valMatch = liHtml.match(/<strong[^>]*>(\d+)<\/strong>/i)
        if (!valMatch) continue
        if (/Complementario|>\s*C\s*<\/abbr>/i.test(liHtml)) {
          complementario = Number.parseInt(valMatch[1], 10)
        } else if (/Reintegro|>\s*R\s*<\/abbr>/i.test(liHtml)) {
          reintegro = Number.parseInt(valMatch[1], 10)
        }
      }

      const jokerMatch = gameCode === 'LAPR' && /joker/i.test(xtraBox)
        ? xtraBox.match(/<strong[^>]*>(\d{7})<\/strong>/i)
        : null

      // Intentionally keep premios empty from RTVE for LAPR/BONO because RTVE truncates cents.
      const normalized = normalizeSelaeDraw(gameCode, {
        ...(idSorteo ? { id_sorteo: idSorteo } : {}),
        fecha_sorteo: fecha,
        numeros,
        complementario,
        reintegro,
        ...(jokerMatch ? { joker: jokerMatch[1] } : {}),
        premios: []
      })
      if (normalized) results.push(normalized)
      continue
    }

    if (gameCode === 'EMIL') {
      const numeros = [...mainBox.matchAll(/<strong[^>]*>(\d+)<\/strong>/gi)]
        .map(m => Number.parseInt(m[1], 10))
      const estrellas = [...auxBox.matchAll(/<strong[^>]*>(\d+)<\/strong>/gi)]
        .map(m => Number.parseInt(m[1], 10))
      const millonMatch = /mill/i.test(xtraBox)
        ? xtraBox.match(/<strong[^>]*>([A-Z0-9]+)<\/strong>/i)
        : null

      // Intentionally keep premios empty from RTVE for EMIL because RTVE truncates cents.
      const normalized = normalizeSelaeDraw('EMIL', {
        ...(idSorteo ? { id_sorteo: idSorteo } : {}),
        fecha_sorteo: fecha,
        numeros,
        estrellas,
        ...(millonMatch ? { millon: millonMatch[1] } : {}),
        premios: []
      })
      if (normalized) results.push(normalized)
    }
  }

  return results
}

const isoDateToUtcDays = (isoDate) => {
  const match = String(isoDate ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  return Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86400000)
}

/**
 * Aligns LNAC candidate draw dates within ±1 day to authoritative draws (previo, RTVE, El País)
 * when primerPremio (and segundoPremio if both are present) matches exactly.
 */
export function snapLnacDatesToAuthoritative(candidateDraws, authoritativeDraws) {
  if (!Array.isArray(candidateDraws)) return []
  if (!Array.isArray(authoritativeDraws) || authoritativeDraws.length === 0) return candidateDraws

  const byFirstPrize = new Map()
  for (const auth of authoritativeDraws) {
    if (!auth || typeof auth !== 'object' || typeof auth.fecha !== 'string' || !auth.primerPremio) continue
    const list = byFirstPrize.get(auth.primerPremio) ?? []
    list.push(auth)
    byFirstPrize.set(auth.primerPremio, list)
  }

  return candidateDraws.map((candidate) => {
    if (!candidate || typeof candidate !== 'object' || typeof candidate.fecha !== 'string' || !candidate.primerPremio) {
      return candidate
    }
    const candidatesAuth = byFirstPrize.get(candidate.primerPremio)
    if (!candidatesAuth) return candidate

    const candidateDays = isoDateToUtcDays(candidate.fecha)
    if (candidateDays === null) return candidate

    const matchedAuth = candidatesAuth.find((auth) => {
      const authDays = isoDateToUtcDays(auth.fecha)
      if (authDays === null || Math.abs(candidateDays - authDays) > 1) return false
      if (candidate.segundoPremio && auth.segundoPremio && candidate.segundoPremio !== auth.segundoPremio) {
        return false
      }
      return true
    })

    if (!matchedAuth) return candidate

    const snappedDia = matchedAuth.dia_semana || obtenerDiaSemanaEs(matchedAuth.fecha)
    const snapped = {
      ...candidate,
      id: `LNAC_${matchedAuth.fecha}`,
      fecha: matchedAuth.fecha,
      dia_semana: snappedDia
    }

    const snappedDiaNorm = quitarAcentos(snappedDia).toLowerCase()
    if (matchedAuth.tipoSorteo === 'navidad' || matchedAuth.fecha.endsWith('-12-22')) {
      snapped.tipoSorteo = 'navidad'
    } else if (matchedAuth.tipoSorteo === 'nino' || matchedAuth.fecha.endsWith('-01-06')) {
      snapped.tipoSorteo = 'nino'
    } else if (candidate.tipoSorteo && (matchedAuth.tipoSorteo === 'extraordinario' || (snappedDiaNorm !== 'jueves' && snappedDiaNorm !== 'sabado'))) {
      snapped.tipoSorteo = 'extraordinario'
    }

    return snapped
  })
}

const extraerFechaDesdeTextoRss = (texto) => {
  return parseSpanishMonthDate(texto)
}

const extraerTablaRssPremios = (descripcion, resolverCategoria) => {
  const filas = [...descripcion.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
  const premios = []
  const vistos = new Set()

  for (let i = 0; i < filas.length; i++) {
    const celdas = [...filas[i][1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(c => decodeHtmlEntities(c[1]))
    if (celdas.length < 3) continue
    const categoria = resolverCategoria({ categoria: i, tipo: celdas[0] })
    if (!categoria || vistos.has(categoria)) continue
    vistos.add(categoria)

    const importe = parseSpanishDecimal(celdas[2])
    const ganadores = Number.parseInt(celdas[1].replace(/\./g, ''), 10)
    premios.push({
      categoria,
      importe,
      ...(Number.isInteger(ganadores) && ganadores >= 0 ? { acertantes: ganadores } : {})
    })
  }
  return premios
}

/**
 * Parsea un feed RSS oficial de SELAE como respaldo si el endpoint JSON falla.
 */
export function parseRssFallback(gameCode, xmlText) {
  if (!xmlText || typeof xmlText !== 'string') return []
  const items = [...xmlText.matchAll(/<item>([\s\S]*?)<\/item>/gi)]
  const resultados = []

  for (const match of items) {
    const bloque = match[1]
    const titulo = decodeHtmlEntities(bloque.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '')
    const cdata = bloque.match(/<!\[CDATA\[([\s\S]*?)\]\]>/i)?.[1]
      ?? bloque.match(/<description>([\s\S]*?)<\/description>/i)?.[1]
      ?? ''
    const fecha = extraerFechaDesdeTextoRss(`${titulo} ${cdata}`)
    if (!fecha) continue

    if (gameCode === 'LNAC') {
      const numMatch = cdata.match(/n(?:&uacute;|u)mero\s*<strong>(\d{5})<\/strong>/i)
      if (!numMatch) continue
      const fracMatch = cdata.match(/Fracci(?:&oacute;|o)n\s*(\d+)/i)
      const serieMatch = cdata.match(/Serie\s*(\d+)/i)
      const normalizado = normalizeSelaeDraw('LNAC', {
        fecha_sorteo: fecha,
        primerPremio: { decimo: numMatch[1] },
        ...(fracMatch && serieMatch
          ? {
              premioEspecial: {
                numero: numMatch[1],
                fraccion: Number(fracMatch[1]),
                serie: Number(serieMatch[1])
              }
            }
          : {}),
        reintegros: [{ decimo: numMatch[1].slice(-1) }]
      })
      if (normalizado) resultados.push(normalizado)
      continue
    }

    if (gameCode === 'LAPR' || gameCode === 'BONO') {
      const combMatch = cdata.match(/<b>([\d\s-]+)<\/b>[\s\S]*?C\((\d+)\)[\s\S]*?R\((\d+)\)/i)
      if (!combMatch) continue
      const jokerMatch = cdata.match(/J\((\d{7})\)/i)
      const premios = extraerTablaRssPremios(
        cdata,
        gameCode === 'LAPR' ? normalizarCategoriaPrimitiva : normalizarCategoriaBonoloto
      )
      const normalizado = normalizeSelaeDraw(gameCode, {
        fecha_sorteo: fecha,
        combinacion: `${combMatch[1]} C(${combMatch[2]}) R(${combMatch[3]})`,
        ...(jokerMatch ? { joker: jokerMatch[1] } : {}),
        premios
      })
      if (normalizado) resultados.push(normalizado)
      continue
    }

    if (gameCode === 'EMIL') {
      const combMatch = cdata.match(/<b>([\d\s-]+)<\/b>\s*Estrellas:\s*<b>([\d\s-]+)<\/b>/i)
      if (!combMatch) continue
      const millonMatch = cdata.match(/Mill(?:&oacute;|o)n:\s*<b>([A-Z0-9]+)<\/b>/i)
      const premios = extraerTablaRssPremios(cdata, normalizarCategoriaEuromillones)
      const normalizado = normalizeSelaeDraw('EMIL', {
        fecha_sorteo: fecha,
        combinacion: `${combMatch[1]} - ${combMatch[2]}`,
        ...(millonMatch ? { millon: millonMatch[1] } : {}),
        premios
      })
      if (normalizado) resultados.push(normalizado)
    }
  }

  return resultados
}

async function fetchConReintentos(url, opciones = {}) {
  const reintentos = opciones.retries ?? 3
  const timeoutMs = opciones.timeoutMs ?? 15000
  const fetchImpl = opciones.fetchImpl ?? fetch
  const headers = opciones.headers ?? CABECERAS_NAVEGADOR

  let ultimoError
  for (let intento = 1; intento <= reintentos; intento++) {
    try {
      const res = await fetchImpl(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs)
      })
      if (!res.ok) {
        const httpErr = new Error(`HTTP ${res.status} al consultar ${url}`)
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          httpErr.nonRetryable = true
        }
        throw httpErr
      }
      return res
    } catch (error) {
      ultimoError = error
      if (error?.nonRetryable || intento >= reintentos) {
        break
      }
      const esperaMs = 600 * (2 ** (intento - 1))
      await esperar(esperaMs)
    }
  }
  throw ultimoError
}

async function readResponseTextWithCharset(response) {
  if (typeof response.arrayBuffer === 'function') {
    const buffer = await response.arrayBuffer()
    const contentType = response.headers?.get?.('content-type') ?? ''
    const charsetMatch = contentType.match(/charset=([^;\s]+)/i)
    const charset = charsetMatch?.[1]?.toLowerCase() ?? 'utf-8'
    if (charset === 'iso-8859-1' || charset === 'latin1' || charset === 'latin-1' || charset === 'windows-1252') {
      return new TextDecoder('iso-8859-1').decode(buffer)
    }
    return new TextDecoder('utf-8').decode(buffer)
  }
  return await response.text()
}

const isDateInWindow = (date, startMonth, startDay, endMonth, endDay) => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false
  const md = (date.getUTCMonth() + 1) * 100 + date.getUTCDate()
  const start = startMonth * 100 + startDay
  const end = endMonth * 100 + endDay
  return start <= end ? (md >= start && md <= end) : (md >= start || md <= end)
}

/**
 * Computes the expected non-pedrea per-décimo prize for a 5-digit Navidad number.
 */
export function computeExpectedNavidadNonPedreaPrize(numStr, draw) {
  if (!/^\d{5}$/.test(numStr) || !draw || typeof draw !== 'object') return 0
  const p1 = typeof draw.primerPremio === 'string' && /^\d{5}$/.test(draw.primerPremio) ? draw.primerPremio : ''
  if (!p1) return 0
  const p2 = typeof draw.segundoPremio === 'string' && /^\d{5}$/.test(draw.segundoPremio) ? draw.segundoPremio : ''
  const p3 = typeof draw.tercerPremio === 'string' && /^\d{5}$/.test(draw.tercerPremio) ? draw.tercerPremio : ''
  const cuartos = Array.isArray(draw.cuartosPremios) ? draw.cuartosPremios.filter(q => /^\d{5}$/.test(q)) : []
  const quintos = new Set(Array.isArray(draw.quintosPremios) ? draw.quintosPremios.filter(q => /^\d{5}$/.test(q)) : [])
  const premios = PREMIOS_ESTANDAR_LNAC.navidad.premios

  const num = Number(numStr)
  let total = 0
  let exactFirst = false

  if (numStr === p1) {
    exactFirst = true
    total += premios['1']
  } else {
    const p1Num = Number(p1)
    if (num === (p1Num + 99999) % 100000 || num === (p1Num + 1) % 100000) total += premios.aprox_1
    if (numStr.slice(0, 3) === p1.slice(0, 3)) total += premios.centena_1
    if (numStr.slice(3) === p1.slice(3)) total += premios.term_2_1
  }

  if (p2) {
    if (numStr === p2) {
      total += premios['2']
    } else {
      const p2Num = Number(p2)
      if (num === (p2Num + 99999) % 100000 || num === (p2Num + 1) % 100000) total += premios.aprox_2
      if (numStr.slice(0, 3) === p2.slice(0, 3)) total += premios.centena_2
      if (numStr.slice(3) === p2.slice(3)) total += premios.term_2_2
    }
  }

  if (p3) {
    if (numStr === p3) {
      total += premios['3']
    } else {
      const p3Num = Number(p3)
      if (num === (p3Num + 99999) % 100000 || num === (p3Num + 1) % 100000) total += premios.aprox_3
      if (numStr.slice(0, 3) === p3.slice(0, 3)) total += premios.centena_3
      if (numStr.slice(3) === p3.slice(3)) total += premios.term_2_3
    }
  }

  if (cuartos.includes(numStr)) total += premios['4']
  for (const q of cuartos) {
    if (numStr !== q && numStr.slice(0, 3) === q.slice(0, 3)) total += premios.centena_4
  }

  if (quintos.has(numStr)) total += premios['5']

  if (!exactFirst && numStr.slice(-1) === p1.slice(-1)) {
    total += premios.reintegro
  }

  return total
}

/**
 * Parses an RTVE Navidad 5000-number HTML block (e.g. Loteria_05000.shtml).
 * Extracts { numero, flag, seriesAmount } rows.
 */
export function parseRtveNavidadBlockHtml(html) {
  if (typeof html !== 'string' || !html) return []
  const rows = []
  const seen = new Set()

  for (const rowMatch of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const inner = rowMatch[1]
    const majorNumMatch = inner.match(/<b[^>]*\bclass=["'][^"']*\bn\b[^"']*["'][^>]*>([\s\S]*?)<\/b>/i)
    const majorPrizeMatch = inner.match(/<b[^>]*\bclass=["'][^"']*\bp\b[^"']*["'][^>]*>([\s\S]*?)<\/b>/i)
    if (majorNumMatch && majorPrizeMatch) {
      const numRaw = decodeHtmlEntities(majorNumMatch[1]).replace(/[.\s]/g, '')
      const seriesAmount = parseSpanishDecimal(decodeHtmlEntities(majorPrizeMatch[1]))
      if (/^\d{1,5}$/.test(numRaw) && seriesAmount !== null && seriesAmount > 0) {
        const numero = numRaw.padStart(5, '0')
        if (!seen.has(numero)) {
          seen.add(numero)
          rows.push({ numero, flag: 'MAJOR', seriesAmount })
        }
      }
      continue
    }

    const cells = [...inner.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)]
      .map(cell => decodeHtmlEntities(cell[1]))
    if (cells.length < 3) continue

    const numRaw = cells[0].replace(/[.\s]/g, '')
    if (!/^\d{1,5}$/.test(numRaw)) continue
    const numero = numRaw.padStart(5, '0')
    if (seen.has(numero)) continue

    const flag = cells[1].trim().toUpperCase()
    const seriesAmount = parseSpanishDecimal(cells[2])
    if (seriesAmount === null || seriesAmount <= 0) continue

    seen.add(numero)
    rows.push({ numero, flag, seriesAmount })
  }

  return rows
}

async function fetchRtveNavidadPedreas(draw, blockBaseUrl, options = {}) {
  if (!draw || !/^\d{5}$/.test(draw.primerPremio || '') || !blockBaseUrl) {
    return null
  }
  const normalizedBase = blockBaseUrl.endsWith('/') ? blockBaseUrl : `${blockBaseUrl}/`
  const fetchHtml = async (url) => {
    const res = await fetchConReintentos(url, {
      retries: Math.max(1, options.retries ?? 2),
      timeoutMs: options.timeoutMs ?? 15000,
      fetchImpl: options.fetchImpl ?? fetch,
      headers: CLOUD_HTML_HEADERS
    })
    return await readResponseTextWithCharset(res)
  }

  const p1BlockStart = Math.floor(Number(draw.primerPremio) / 5000) * 5000
  const verifyUrl = `${normalizedBase}Loteria_${String(p1BlockStart).padStart(5, '0')}.shtml`
  let verifyRows = []
  try {
    verifyRows = parseRtveNavidadBlockHtml(await fetchHtml(verifyUrl))
  } catch (error) {
    console.warn(`[SELAE][LNAC] RTVE Navidad verification block failed (${error.message}).`)
    return null
  }

  const p1Row = verifyRows.find(row => row.numero === draw.primerPremio)
  if (!p1Row || p1Row.seriesAmount < 4000000) {
    console.warn(`[SELAE][LNAC] RTVE Navidad block did not verify Gordo ${draw.primerPremio}; skipping pedreas.`)
    return null
  }

  const allBlockStarts = Array.from({ length: 20 }, (_, i) => i * 5000)
  const blockRowsMap = new Map([[p1BlockStart, verifyRows]])
  const remainingStarts = allBlockStarts.filter(start => start !== p1BlockStart)

  const concurrency = 4
  for (let i = 0; i < remainingStarts.length; i += concurrency) {
    const batch = remainingStarts.slice(i, i + concurrency)
    const results = await Promise.allSettled(
      batch.map(async (start) => {
        const url = `${normalizedBase}Loteria_${String(start).padStart(5, '0')}.shtml`
        const html = await fetchHtml(url)
        return { start, rows: parseRtveNavidadBlockHtml(html) }
      })
    )
    for (const entry of results) {
      if (entry.status === 'fulfilled') {
        blockRowsMap.set(entry.value.start, entry.value.rows)
      }
    }
  }

  if (blockRowsMap.size < 20) {
    console.warn(`[SELAE][LNAC] Only fetched ${blockRowsMap.size}/20 RTVE Navidad blocks; skipping incomplete pedreas.`)
    return null
  }

  const exactMajor = new Set([
    draw.primerPremio,
    ...(draw.segundoPremio ? [draw.segundoPremio] : []),
    ...(draw.tercerPremio ? [draw.tercerPremio] : []),
    ...(Array.isArray(draw.cuartosPremios) ? draw.cuartosPremios : []),
    ...(Array.isArray(draw.quintosPremios) ? draw.quintosPremios : [])
  ])

  const pedreasSet = new Set()
  for (const rows of blockRowsMap.values()) {
    for (const row of rows) {
      if (exactMajor.has(row.numero)) continue
      const expected = computeExpectedNavidadNonPedreaPrize(row.numero, draw)
      const perDecimo = Math.round(row.seriesAmount / 10)
      if ((/^[A-Z]+$/.test(row.flag) && row.flag.includes('P')) || (perDecimo - expected) >= 100) {
        pedreasSet.add(row.numero)
      }
    }
  }

  if (pedreasSet.size < 1700 || pedreasSet.size > 1850) {
    console.warn(`[SELAE][LNAC] Unexpected pedrea count (${pedreasSet.size}); skipping pedreas update.`)
    return null
  }

  return Array.from(pedreasSet).sort()
}

async function fetchCloudFallbackDraws(gameCode, previousDraws, options = {}) {
  const { timeoutMs, retries, fetchImpl, cloudUrls, now } = options
  const defaultUrls = CLOUD_FALLBACK_URLS[gameCode]
  const overrideUrls = cloudUrls?.[gameCode] ?? {}
  const urls = {
    rtve: overrideUrls.rtve !== undefined ? overrideUrls.rtve : defaultUrls.rtve,
    elPais: overrideUrls.elPais !== undefined ? overrideUrls.elPais : defaultUrls.elPais,
    combinacionGanadoraHistory: overrideUrls.combinacionGanadoraHistory !== undefined
      ? overrideUrls.combinacionGanadoraHistory
      : defaultUrls.combinacionGanadoraHistory,
    combinacionGanadoraLatest: overrideUrls.combinacionGanadoraLatest !== undefined
      ? overrideUrls.combinacionGanadoraLatest
      : defaultUrls.combinacionGanadoraLatest,
    combinacionGanadoraNavidad: overrideUrls.combinacionGanadoraNavidad !== undefined
      ? overrideUrls.combinacionGanadoraNavidad
      : defaultUrls.combinacionGanadoraNavidad,
    combinacionGanadoraNino: overrideUrls.combinacionGanadoraNino !== undefined
      ? overrideUrls.combinacionGanadoraNino
      : defaultUrls.combinacionGanadoraNino
  }

  const fetchHtml = async (url) => {
    const res = await fetchConReintentos(url, {
      retries: Math.max(1, retries),
      timeoutMs,
      fetchImpl,
      headers: CLOUD_HTML_HEADERS
    })
    return await readResponseTextWithCharset(res)
  }

  let rtveDraws = []
  let elPaisDraws = []
  let cgHistoryDraws = []
  let cgLatestDraws = []
  let cgNavidadDraws = []
  let cgNinoDraws = []

  if (urls.rtve) {
    try {
      const html = await fetchHtml(urls.rtve)
      rtveDraws = parseRtvePage(gameCode, html)
    } catch (error) {
      console.warn(`[SELAE][${gameCode}] Cloud fallback RTVE failed (${error.message}).`)
    }
  }

  if (urls.elPais) {
    try {
      const html = await fetchHtml(urls.elPais)
      elPaisDraws = parseElPaisPage(gameCode, html)
    } catch (error) {
      console.warn(`[SELAE][${gameCode}] Cloud fallback El País failed (${error.message}).`)
    }
  }

  const authoritativeLnacDraws = gameCode === 'LNAC'
    ? [...previousDraws, ...rtveDraws, ...elPaisDraws]
    : []

  if (urls.combinacionGanadoraHistory) {
    try {
      const html = await fetchHtml(urls.combinacionGanadoraHistory)
      const parsed = parseCombinacionGanadoraPage(gameCode, html)
      cgHistoryDraws = gameCode === 'LNAC'
        ? snapLnacDatesToAuthoritative(parsed, authoritativeLnacDraws)
        : parsed
    } catch (error) {
      console.warn(`[SELAE][${gameCode}] Cloud fallback Combinación Ganadora history failed (${error.message}).`)
    }
  }

  if (urls.combinacionGanadoraLatest) {
    try {
      const html = await fetchHtml(urls.combinacionGanadoraLatest)
      const parsed = parseCombinacionGanadoraPage(gameCode, html)
      cgLatestDraws = gameCode === 'LNAC'
        ? snapLnacDatesToAuthoritative(parsed, authoritativeLnacDraws)
        : parsed
    } catch (error) {
      console.warn(`[SELAE][${gameCode}] Cloud fallback Combinación Ganadora latest failed (${error.message}).`)
    }
  }

  if (gameCode === 'LNAC') {
    const hasNavidadDraw = authoritativeLnacDraws.some(
      d => d?.tipoSorteo === 'navidad' || (typeof d?.fecha === 'string' && d.fecha.endsWith('-12-22'))
    )
    const inNavidadSeason = isDateInWindow(now, 12, 22, 2, 15)
    if (urls.combinacionGanadoraNavidad && (hasNavidadDraw || inNavidadSeason)) {
      try {
        const html = await fetchHtml(urls.combinacionGanadoraNavidad)
        const parsed = parseCombinacionGanadoraPage('LNAC', html)
        cgNavidadDraws = snapLnacDatesToAuthoritative(parsed, authoritativeLnacDraws)
      } catch (error) {
        console.warn(`[SELAE][LNAC] Cloud fallback Combinación Ganadora Navidad failed (${error.message}).`)
      }
    }

    const hasNinoDraw = authoritativeLnacDraws.some(
      d => d?.tipoSorteo === 'nino' || (typeof d?.fecha === 'string' && d.fecha.endsWith('-01-06'))
    )
    const inNinoSeason = isDateInWindow(now, 1, 6, 3, 1)
    if (urls.combinacionGanadoraNino && (hasNinoDraw || inNinoSeason)) {
      try {
        const html = await fetchHtml(urls.combinacionGanadoraNino)
        const parsed = parseCombinacionGanadoraPage('LNAC', html)
        cgNinoDraws = snapLnacDatesToAuthoritative(parsed, authoritativeLnacDraws)
      } catch (error) {
        console.warn(`[SELAE][LNAC] Cloud fallback Combinación Ganadora El Niño failed (${error.message}).`)
      }
    }
  }

  // Ordered deterministically so mergeDrawHistory folds precision cleanly:
  // RTVE -> El País -> CG /resultados/ -> CG / latest -> CG Navidad -> CG El Niño.
  return [...rtveDraws, ...elPaisDraws, ...cgHistoryDraws, ...cgLatestDraws, ...cgNavidadDraws, ...cgNinoDraws]
}

async function leerArchivoPrevio(rutaArchivo) {
  try {
    const contenido = await fs.readFile(rutaArchivo, 'utf8')
    const parsed = JSON.parse(contenido)
    if (!parsed || typeof parsed !== 'object') return null
    return parsed
  } catch {
    return null
  }
}

/**
 * Ejecuta la obtención completa de los 4 sorteos SELAE, fusiona el histórico
 * de hasta 10 sorteos por juego y guarda `resultados.json` de forma segura.
 */
export async function fetchSelaeResults(config = {}) {
  const rutaSalida = path.resolve(config.outPath ?? 'public/resultados.json')
  const baseUrl = (config.baseUrl ?? 'https://www.loteriasyapuestas.es').replace(/\/+$/, '')
  const timeoutMs = config.timeoutMs ?? 15000
  const retries = config.retries ?? 3
  const fetchImpl = config.fetchImpl ?? fetch
  const ahora = config.now ?? new Date()
  const enableCloudFallback = config.enableCloudFallback ?? true
  const cloudUrls = config.cloudUrls

  const fechaFin = formatearFechaSelae(ahora)
  const fechaInicio = formatearFechaSelae(new Date(ahora.getTime() - DIAS_VENTANA_CONSULTA * 86400000))

  const previo = await leerArchivoPrevio(rutaSalida)
  const nuevoContenedor = {}
  const resumen = {}
  let juegosExitosos = 0
  let juegosFallidos = 0

  for (const juego of JUEGOS_SOPORTADOS) {
    const listaPrevia = Array.isArray(previo?.[juego]) ? previo[juego] : []
    const urlJson = `${baseUrl}/servicios/buscadorSorteos?game_id=${juego}&celebrados=true&num=15&fechaInicioInclusiva=${fechaInicio}&fechaFinInclusiva=${fechaFin}`

    let entrantes = []
    let origenJuego = 'json'

    try {
      const respuesta = await fetchConReintentos(urlJson, { retries, timeoutMs, fetchImpl })
      const crudos = await respuesta.json()
      if (!Array.isArray(crudos)) {
        throw new Error(`Respuesta JSON inesperada para ${juego}`)
      }

      entrantes = crudos
        .map(item => normalizeSelaeDraw(juego, item))
        .filter(Boolean)

      if (entrantes.length === 0) {
        throw new Error(`La respuesta JSON de ${juego} no contiene sorteos válidos`)
      }
      juegosExitosos += 1
    } catch (errorJson) {
      console.warn(`[SELAE][${juego}] Fallo en endpoint JSON (${errorJson.message}). Intentando respaldo RSS...`)
      try {
        const urlRss = `${baseUrl}${RUTAS_RSS[juego]}`
        const resRss = await fetchConReintentos(urlRss, { retries: Math.max(1, retries - 1), timeoutMs, fetchImpl })
        const xml = await resRss.text()
        entrantes = parseRssFallback(juego, xml)
        if (entrantes.length === 0) {
          throw new Error(`El RSS de ${juego} no devolvió sorteos válidos`)
        }
        origenJuego = 'rss'
        juegosExitosos += 1
      } catch (errorRss) {
        if (enableCloudFallback) {
          console.warn(`[SELAE][${juego}] Fallo en RSS (${errorRss.message}). Intentando respaldo público español...`)
          entrantes = await fetchCloudFallbackDraws(juego, listaPrevia, {
            timeoutMs,
            retries: Math.max(1, retries - 1),
            fetchImpl,
            cloudUrls,
            now: ahora
          })
          if (entrantes.length > 0) {
            origenJuego = 'cloud'
            juegosExitosos += 1
          }
        }

        if (entrantes.length === 0) {
          juegosFallidos += 1
          console.error(`[SELAE][${juego}] Error también en RSS/respaldo (${errorRss.message}). Se conserva el histórico anterior (${listaPrevia.length}/${LIMITE_HISTORICO}).`)
          nuevoContenedor[juego] = listaPrevia.slice(0, LIMITE_HISTORICO)
          resumen[juego] = { nuevos: 0, actualizados: 0, total: nuevoContenedor[juego].length, estado: 'error' }
          continue
        }
      }
    }

    const fusion = mergeDrawHistory(listaPrevia, entrantes, LIMITE_HISTORICO)
    let sorteosFinales = fusion.sorteos
    let actualizados = fusion.actualizados

    if (juego === 'LNAC' && enableCloudFallback) {
      const lnacOverrides = cloudUrls?.LNAC ?? {}
      const navidadUrl = lnacOverrides.combinacionGanadoraNavidad !== undefined
        ? lnacOverrides.combinacionGanadoraNavidad
        : CLOUD_FALLBACK_URLS.LNAC.combinacionGanadoraNavidad
      const pedreaBaseUrl = lnacOverrides.rtveNavidadBlockBase !== undefined
        ? lnacOverrides.rtveNavidadBlockBase
        : CLOUD_FALLBACK_URLS.LNAC.rtveNavidadBlockBase

      for (let idx = 0; idx < sorteosFinales.length; idx++) {
        let draw = sorteosFinales[idx]
        const isNavidadDraw = draw?.tipoSorteo === 'navidad'
          || (typeof draw?.fecha === 'string' && draw.fecha.endsWith('-12-22'))
        if (!isNavidadDraw) continue

        if ((!draw.tercerPremio || !Array.isArray(draw.quintosPremios) || draw.quintosPremios.length === 0) && navidadUrl) {
          try {
            const resNav = await fetchConReintentos(navidadUrl, {
              retries: Math.max(1, retries - 1),
              timeoutMs,
              fetchImpl,
              headers: CLOUD_HTML_HEADERS
            })
            const parsedNav = parseCombinacionGanadoraPage('LNAC', await readResponseTextWithCharset(resNav))
            const snappedNav = snapLnacDatesToAuthoritative(parsedNav, [draw])
            const matchedNav = snappedNav.find(item => item.fecha === draw.fecha)
            if (matchedNav) {
              draw = combinarSorteos(draw, matchedNav)
              sorteosFinales = sorteosFinales.slice()
              sorteosFinales[idx] = draw
              actualizados += 1
            }
          } catch (error) {
            console.warn(`[SELAE][LNAC] Navidad detail enrichment failed (${error.message}).`)
          }
        }

        if ((!Array.isArray(draw.pedreas) || draw.pedreas.length < 1700) && pedreaBaseUrl) {
          const pedreas = await fetchRtveNavidadPedreas(draw, pedreaBaseUrl, {
            timeoutMs,
            retries: Math.max(1, retries - 1),
            fetchImpl
          })
          if (pedreas) {
            draw = { ...draw, pedreas }
            sorteosFinales = sorteosFinales.slice()
            sorteosFinales[idx] = draw
            actualizados += 1
          }
        }
      }
    }

    nuevoContenedor[juego] = sorteosFinales
    resumen[juego] = {
      nuevos: fusion.nuevos,
      actualizados,
      total: sorteosFinales.length,
      estado: origenJuego
    }
    console.log(
      `[SELAE][${juego}] (${origenJuego.toUpperCase()}) +${fusion.nuevos} nuevos, ${actualizados} actualizados -> ${sorteosFinales.length}/${LIMITE_HISTORICO} sorteos almacenados.`
    )
  }

  // Protección anti-corrupción global: si fallaron los 4 juegos y ya existe archivo previo, no sobrescribir
  if (juegosExitosos === 0 && previo) {
    console.warn('[SELAE] Ningún juego pudo actualizarse; se conserva intacto el archivo resultados.json existente.')
    return { escrito: false, motivo: 'todos-fallaron', resumen }
  }

  const datosPreviosComparables = previo
    ? Object.fromEntries(JUEGOS_SOPORTADOS.map(j => [j, Array.isArray(previo[j]) ? previo[j] : []]))
    : null

  const estadoGlobal = juegosFallidos === 0 ? 'ok' : (juegosExitosos > 0 ? 'partial' : 'error')

  if (
    datosPreviosComparables
    && JSON.stringify(datosPreviosComparables) === JSON.stringify(nuevoContenedor)
    && previo.status === estadoGlobal
  ) {
    console.log('[SELAE] Sin cambios en los últimos 10 sorteos de los 4 juegos. No se modifica resultados.json.')
    return { escrito: false, motivo: 'sin-cambios', resumen }
  }

  const allSucceededViaSelae = JUEGOS_SOPORTADOS.every(
    game => resumen[game]?.estado === 'json' || resumen[game]?.estado === 'rss'
  )

  const payloadFinal = {
    updatedAt: ahora.toISOString(),
    source: allSucceededViaSelae
      ? 'SELAE (loteriasyapuestas.es)'
      : 'SELAE (respaldo público: RTVE, El País, Combinación Ganadora)',
    status: estadoGlobal,
    LNAC: nuevoContenedor.LNAC,
    LAPR: nuevoContenedor.LAPR,
    BONO: nuevoContenedor.BONO,
    EMIL: nuevoContenedor.EMIL
  }

  await fs.mkdir(path.dirname(rutaSalida), { recursive: true })
  const archivoTemporal = `${rutaSalida}.tmp-${process.pid}`
  await fs.writeFile(archivoTemporal, `${JSON.stringify(payloadFinal)}\n`, 'utf8')
  await fs.rename(archivoTemporal, rutaSalida)

  const stats = await fs.stat(rutaSalida)
  console.log(`[SELAE] Guardado ${rutaSalida} (${(stats.size / 1024).toFixed(2)} KB, estado=${estadoGlobal}).`)

  return { escrito: true, ruta: rutaSalida, tamanoBytes: stats.size, payload: payloadFinal, resumen }
}

const parsearArgsCli = (argv) => {
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--out' && argv[i + 1]) opts.outPath = argv[++i]
    else if (arg === '--base-url' && argv[i + 1]) opts.baseUrl = argv[++i]
    else if (arg === '--timeout-ms' && argv[i + 1]) opts.timeoutMs = Number(argv[++i])
    else if (arg === '--retries' && argv[i + 1]) opts.retries = Number(argv[++i])
  }
  return opts
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  fetchSelaeResults(parsearArgsCli(process.argv.slice(2)))
    .catch((err) => {
      console.error('[SELAE] Error fatal en la extracción:', err)
      process.exitCode = 1
    })
}
