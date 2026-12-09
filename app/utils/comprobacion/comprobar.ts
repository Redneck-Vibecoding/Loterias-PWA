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

function getNationalMatchPrecision(categories: string[]): number {
  if (categories.some((c) => c === 'especial' || c === '1' || c === '2')) return 5
  if (categories.some((c) => c === 'aprox_1' || c === 'aprox_2' || c === 'term_4_1' || c === 'extraccion_4')) return 4
  if (categories.some((c) => c === 'centena_1' || c === 'centena_2' || c === 'term_3_1' || c === 'extraccion_3')) return 3
  if (categories.some((c) => c === 'term_2_1' || c === 'extraccion_2')) return 2
  if (categories.includes('reintegro')) return 1
  return 0
}

function evaluateNationalTicket(
  boleto: BoletoComprobable,
  sorteo: Sorteo,
  regla: ReglaJuego,
  res: ResultadoComprobacion,
): ResultadoComprobacion {
  const d = sorteo.nacional!
  const p1Str = d.primerPremio
  const p1Num = Number(p1Str)
  const p2Str = d.segundoPremio && d.segundoPremio.length === 5 ? d.segundoPremio : undefined
  const p2Num = p2Str ? Number(p2Str) : undefined

  const p1LastDigit = Number(p1Str.slice(-1))
  const extraRefundDigits = Array.from(
    new Set((d.reintegros ?? []).filter((r) => r !== p1LastDigit)),
  )
  const hasConfiguredTerm4 = sorteo.premios.some(
    (p) => p.categoria === 'term_4_1' && p.importe !== null && p.importe > 0,
  )

  const resolveRefundAmount = (): number | null => {
    const explicit = sorteo.premios.find((p) => p.categoria === 'reintegro')?.importe
    if (explicit !== undefined) return explicit
    return d.precioDecimo ?? boleto.costeUnitario ?? regla.importeReintegro ?? null
  }

  let total = 0

  res.apuestas = boleto.apuestas.map((a, idx) => {
    const numStr = a.numeroNacional!
    const num = Number(numStr)
    const decimos = a.decimos && a.decimos > 0 ? a.decimos : 1
    const matchedCategories: string[] = []
    let matchedP1Line = false

    // 1st Prize line (exact match excludes derived approximations, centenas, terminations and 1st-derived refund).
    if (numStr === p1Str) {
      matchedP1Line = true
      const hasSpecialDraw = d.fraccionEspecial !== undefined && d.serieEspecial !== undefined
      if (hasSpecialDraw && a.fraccion === d.fraccionEspecial && a.serie === d.serieEspecial) {
        matchedCategories.push('especial')
      } else {
        matchedCategories.push('1')
        if (hasSpecialDraw && (a.fraccion === undefined || a.serie === undefined)) {
          res.avisos.push(
            `El décimo ${numStr} coincide con el 1º premio: verifica fracción y serie por si corresponde al Premio Especial.`,
          )
        }
      }
    } else {
      if (num === (p1Num + 99999) % 100000 || num === (p1Num + 1) % 100000) {
        matchedCategories.push('aprox_1')
      }
      if (numStr.slice(0, 3) === p1Str.slice(0, 3)) {
        matchedCategories.push('centena_1')
      }
      if (hasConfiguredTerm4 && numStr.slice(1) === p1Str.slice(1)) {
        matchedCategories.push('term_4_1')
        matchedP1Line = true
      } else if (numStr.slice(2) === p1Str.slice(2)) {
        matchedCategories.push('term_3_1')
        matchedP1Line = true
      } else if (numStr.slice(3) === p1Str.slice(3)) {
        matchedCategories.push('term_2_1')
        matchedP1Line = true
      }
    }

    // 2nd Prize line.
    if (p2Str && p2Num !== undefined) {
      if (numStr === p2Str) {
        matchedCategories.push('2')
      } else {
        if (num === (p2Num + 99999) % 100000 || num === (p2Num + 1) % 100000) {
          matchedCategories.push('aprox_2')
        }
        if (numStr.slice(0, 3) === p2Str.slice(0, 3)) {
          matchedCategories.push('centena_2')
        }
      }
    }

    // Independent extractions (cumulative).
    for (const ext4 of d.extracciones4 ?? []) {
      if (numStr.slice(1) === ext4) matchedCategories.push('extraccion_4')
    }
    for (const ext3 of d.extracciones3 ?? []) {
      if (numStr.slice(2) === ext3) matchedCategories.push('extraccion_3')
    }
    for (const ext2 of d.extracciones2 ?? []) {
      if (numStr.slice(3) === ext2) matchedCategories.push('extraccion_2')
    }

    // Refund (reintegro): 1st prize last digit (when not already awarded 1st-line termination/exact) or extra draw refunds.
    const ticketLastDigit = Number(numStr.slice(-1))
    if ((!matchedP1Line && ticketLastDigit === p1LastDigit) || extraRefundDigits.includes(ticketLastDigit)) {
      matchedCategories.push('reintegro')
      res.reintegro = true
    }

    let betUnitTotal = 0
    let betHasKnownAmount = false
    for (const cat of matchedCategories) {
      const amount = cat === 'reintegro'
        ? resolveRefundAmount()
        : (sorteo.premios.find((p) => p.categoria === cat)?.importe ?? null)
      if (amount === null) {
        res.importePendiente = true
      } else {
        betUnitTotal += amount
        betHasKnownAmount = true
      }
    }

    const betTotal = betHasKnownAmount ? Math.round(betUnitTotal * decimos * 100) / 100 : null
    if (betTotal !== null) {
      total += betTotal
    }

    return {
      indice: idx,
      aciertos: getNationalMatchPrecision(matchedCategories),
      complementario: false,
      estrellas: 0,
      categoria: matchedCategories[0] ?? null,
      categorias: matchedCategories,
      decimos,
      importe: betTotal,
    }
  })

  const hasMajorCategory = res.apuestas.some((r) =>
    (r.categorias ?? []).some((c) => c !== 'reintegro'),
  )
  res.premioTotal = Math.round(total * 100) / 100
  res.estado = hasMajorCategory ? 'premiado' : res.reintegro ? 'reintegro' : 'no_premiado'
  res.requiereConfirmacion = !boleto.verificado || sorteo.origen === 'ocr'
  return res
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

  if (boleto.juego === 'nacional') {
    return evaluateNationalTicket(boleto, sorteo, regla, res)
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
