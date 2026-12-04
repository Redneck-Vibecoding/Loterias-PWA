import type {
  BoletoComprobable,
  ResultadoApuesta,
  ResultadoComprobacion,
  Sorteo,
} from '../../types/sorteo'
import { REGLAS, esJuegoComprobable, type ReglaJuego } from './reglas'
import { validarApuesta, validarSorteo } from './validar'

export const idSorteo = (juego: string, fecha: string) => `${juego}:${fecha}`

const contar = (a: number[], b: number[]) => {
  const s = new Set(b)
  return a.filter((n) => s.has(n)).length
}

const vacio = (b: BoletoComprobable, sorteoId: string | null): ResultadoComprobacion => ({
  boletoId: b.id,
  sorteoId,
  estado: 'pendiente',
  premioTotal: 0,
  importePendiente: false,
  reintegro: false,
  apuestas: [],
  errores: [],
  avisos: [],
  requiereConfirmacion: false,
})

function evaluarApuesta(
  idx: number,
  b: BoletoComprobable,
  s: Sorteo,
  regla: ReglaJuego,
): ResultadoApuesta {
  const a = b.apuestas[idx]!
  const aciertos = contar(a.numeros, s.numeros)
  const comp = regla.complementario && s.complementario !== undefined
    ? a.numeros.includes(s.complementario)
    : false
  const estrellas = regla.estrellas ? contar(a.estrellas ?? [], s.estrellas ?? []) : 0
  const reintegroOk = regla.reintegro && b.reintegro !== undefined
    && b.reintegro === s.reintegro

  const cat = regla.categorias.find(
    (c) =>
      c.aciertos === aciertos
      && (!c.complementario || comp)
      && (!c.reintegro || reintegroOk)
      && (c.estrellas === undefined || c.estrellas === estrellas),
  )

  const importe = cat
    ? (s.premios.find((p) => p.categoria === cat.id)?.importe ?? null)
    : null

  return { indice: idx, aciertos, complementario: comp, estrellas, categoria: cat?.id ?? null, importe }
}

/**
 * Función pura: compara un boleto con un sorteo. No toca estado ni almacenamiento.
 * Sin sorteo => 'pendiente'. Datos incoherentes => 'revisar' (nunca adivina).
 */
export function comprobarBoleto(
  boleto: BoletoComprobable,
  sorteo?: Sorteo | null,
): ResultadoComprobacion {
  const res = vacio(boleto, sorteo?.id ?? null)

  if (!esJuegoComprobable(boleto.juego)) {
    res.estado = 'revisar'
    res.errores.push(`Juego no soportado: ${boleto.juego}`)
    return res
  }
  if (!sorteo) return res

  const regla = REGLAS[boleto.juego]
  if (sorteo.juego !== boleto.juego || sorteo.fecha !== boleto.fechaSorteo) {
    res.errores.push('El sorteo no corresponde al juego/fecha del boleto')
  }
  if (!boleto.apuestas.length) res.errores.push('El boleto no tiene apuestas')
  boleto.apuestas.forEach((a, i) => res.errores.push(...validarApuesta(a, regla, i)))
  res.errores.push(...validarSorteo(sorteo, regla))

  if (res.errores.length) {
    res.estado = 'revisar'
    return res
  }

  if (regla.reintegro && boleto.reintegro === undefined) {
    res.avisos.push('Boleto sin reintegro: no se puede comprobar')
  }

  res.apuestas = boleto.apuestas.map((_, i) => evaluarApuesta(i, boleto, sorteo, regla))

  let total = 0
  for (const r of res.apuestas) {
    if (!r.categoria) continue
    if (r.importe === null) res.importePendiente = true
    else total += r.importe
  }

  res.reintegro = regla.reintegro
    && boleto.reintegro !== undefined
    && boleto.reintegro === sorteo.reintegro
  if (res.reintegro) {
    const imp = sorteo.premios.find((p) => p.categoria === 'reintegro')?.importe
      ?? regla.importeReintegro
    if (imp === undefined) res.importePendiente = true
    else total += imp
  }

  res.premioTotal = Math.round(total * 100) / 100
  const hayCategoria = res.apuestas.some((r) => r.categoria)
  res.estado = hayCategoria ? 'premiado' : res.reintegro ? 'reintegro' : 'no_premiado'
  res.requiereConfirmacion = !boleto.verificado || sorteo.origen === 'ocr'
  return res
}
