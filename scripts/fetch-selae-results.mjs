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
    nombreNorm.includes('EXTRAORDINARIO')
    || nombreNorm.includes('ESPECIAL')
    || (typeof precioDecimo === 'number' && precioDecimo > 6)
  ) {
    return 'extraordinario'
  }
  if (raw?.tipoSorteo === 'J' || dia === 'jueves' || precioDecimo === 3) {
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
      else if (tipo.includes('reintegro')) asignar('reintegro', imp)
    }
  }

  // Completar categorías secundarias oficiales en sorteos ordinarios de jueves (3 €) y sábado (6 €)
  const plantilla = tipoSorteo === 'jueves'
    ? PREMIOS_ESTANDAR_LNAC.jueves
    : (tipoSorteo === 'sabado' && (!precioDecimo || precioDecimo === 6) ? PREMIOS_ESTANDAR_LNAC.sabado : null)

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
      // Si el 2º premio es inválido o coincide con el 1º, se descarta el campo opcional para no bloquear el sorteo
      return null
    }

    const fraccionRaw = raw.premioEspecial?.fraccion ?? raw.fraccionEspecial
    const serieRaw = raw.premioEspecial?.serie ?? raw.serieEspecial
    const fraccion = Number.isInteger(Number(fraccionRaw)) ? Number(fraccionRaw) : undefined
    const serie = Number.isInteger(Number(serieRaw)) ? Number(serieRaw) : undefined
    const tieneEspecialValido =
      fraccion !== undefined && fraccion >= 1 && fraccion <= 10
      && serie !== undefined && serie >= 1 && serie <= 999

    const precioDecimo = typeof raw.precioDecimo === 'number' && Number.isFinite(raw.precioDecimo) && raw.precioDecimo > 0
      ? redondear2(raw.precioDecimo)
      : undefined

    const tipoSorteo = clasificarTipoSorteoLnac(raw, fecha, precioDecimo)
    const nombre = String(raw.nombre ?? '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || undefined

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

const combinarSorteos = (existente, entrante) => {
  if (!existente) return entrante

  // Si el entrante proviene de RSS sin tabla de premios completa, conservamos datos más ricos existentes
  const premiosExistentes = Array.isArray(existente.premios) ? existente.premios : []
  const premiosEntrantes = Array.isArray(entrante.premios) ? entrante.premios : []
  const premios = premiosEntrantes.length >= premiosExistentes.length ? premiosEntrantes : premiosExistentes

  return {
    ...existente,
    ...entrante,
    premios
  }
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

const decodificarEntidadesHtml = (texto) =>
  texto
    .replace(/&ordf;/gi, 'ª')
    .replace(/&ordm;/gi, 'º')
    .replace(/&oacute;/gi, 'ó')
    .replace(/&iacute;/gi, 'í')
    .replace(/&aacute;/gi, 'á')
    .replace(/&eacute;/gi, 'é')
    .replace(/&uacute;/gi, 'ú')
    .replace(/&euro;/gi, '€')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const extraerFechaDesdeTextoRss = (texto) => {
  const match = quitarAcentos(texto).toLowerCase().match(/(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{4})/)
  if (!match) return null
  const mes = MESES_ES[match[2]]
  if (!mes) return null
  return `${match[3]}-${mes}-${match[1].padStart(2, '0')}`
}

const extraerTablaRssPremios = (descripcion, resolverCategoria) => {
  const filas = [...descripcion.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
  const premios = []
  const vistos = new Set()

  for (let i = 0; i < filas.length; i++) {
    const celdas = [...filas[i][1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(c => decodificarEntidadesHtml(c[1]))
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
    const titulo = decodificarEntidadesHtml(bloque.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '')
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

  let ultimoError
  for (let intento = 1; intento <= reintentos; intento++) {
    try {
      const res = await fetchImpl(url, {
        headers: CABECERAS_NAVEGADOR,
        signal: AbortSignal.timeout(timeoutMs)
      })
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} al consultar ${url}`)
      }
      return res
    } catch (error) {
      ultimoError = error
      if (intento < reintentos) {
        const esperaMs = 600 * (2 ** (intento - 1))
        await esperar(esperaMs)
      }
    }
  }
  throw ultimoError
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
        juegosFallidos += 1
        console.error(`[SELAE][${juego}] Error también en RSS (${errorRss.message}). Se conserva el histórico anterior (${listaPrevia.length}/${LIMITE_HISTORICO}).`)
        nuevoContenedor[juego] = listaPrevia.slice(0, LIMITE_HISTORICO)
        resumen[juego] = { nuevos: 0, actualizados: 0, total: nuevoContenedor[juego].length, estado: 'error' }
        continue
      }
    }

    const fusion = mergeDrawHistory(listaPrevia, entrantes, LIMITE_HISTORICO)
    nuevoContenedor[juego] = fusion.sorteos
    resumen[juego] = {
      nuevos: fusion.nuevos,
      actualizados: fusion.actualizados,
      total: fusion.sorteos.length,
      estado: origenJuego
    }
    console.log(
      `[SELAE][${juego}] (${origenJuego.toUpperCase()}) +${fusion.nuevos} nuevos, ${fusion.actualizados} actualizados -> ${fusion.sorteos.length}/${LIMITE_HISTORICO} sorteos almacenados.`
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

  const payloadFinal = {
    updatedAt: ahora.toISOString(),
    source: 'SELAE (loteriasyapuestas.es)',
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
