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
  if (categories.some((c) => c === 'especial' || c === '1' || c === '2' || c === '3' || c === '4' || c === '5' || c === 'pedrea')) return 5
  if (categories.some((c) => c === 'aprox_1' || c === 'aprox_2' || c === 'aprox_3' || c === 'term_4_1' || c === 'extraccion_4')) return 4
  if (categories.some((c) => c === 'centena_1' || c === 'centena_2' || c === 'centena_3' || c === 'centena_4' || c === 'term_3_1' || c === 'term_3_2' || c === 'extraccion_3')) return 3
  if (categories.some((c) => c === 'term_2_1' || c === 'term_2_2' || c === 'term_2_3' || c === 'extraccion_2')) return 2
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
  const p3Str = d.tercerPremio && d.tercerPremio.length === 5 ? d.tercerPremio : undefined
  const p3Num = p3Str ? Number(p3Str) : undefined
  const cuartosList = (d.cuartosPremios ?? []).filter((q) => q.length === 5)
  const quintosSet = new Set((d.quintosPremios ?? []).filter((q) => q.length === 5))
  const pedreasSet = new Set((d.pedreas ?? []).filter((p) => p.length === 5))

  const isNavidadDraw =
    d.tipoSorteo === 'navidad'
    || sorteo.fecha.endsWith('-12-22')
    || cuartosList.length > 0
    || quintosSet.size > 0
    || pedreasSet.size > 0
  const isNinoDraw = !isNavidadDraw && (d.tipoSorteo === 'nino' || sorteo.fecha.endsWith('-01-06'))

  const p1LastDigit = Number(p1Str.slice(-1))
  const extraRefundDigits = Array.from(
    new Set((d.reintegros ?? []).filter((r) => r !== p1LastDigit)),
  )
  const hasConfiguredCategory = (category: string) => sorteo.premios.some(
    (p) => p.categoria === category && p.importe !== null && p.importe > 0,
  )
  const hasConfiguredTerm4 = hasConfiguredCategory('term_4_1')
  const hasConfiguredTerm3_2 = isNinoDraw || hasConfiguredCategory('term_3_2')
  const hasConfiguredAprox3 = hasConfiguredCategory('aprox_3')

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
    let matchedP1Exact = false

    // 1st Prize line (exact match excludes derived approximations, centenas, terminations and 1st-derived refund).
    if (numStr === p1Str) {
      matchedP1Line = true
      matchedP1Exact = true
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
      if (isNavidadDraw) {
        // Navidad has no 4-digit or 3-digit termination prizes, and term_2_1 accumulates with reintegro.
        if (numStr.slice(3) === p1Str.slice(3)) {
          matchedCategories.push('term_2_1')
        }
      } else if (hasConfiguredTerm4 && numStr.slice(1) === p1Str.slice(1)) {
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
        if (isNavidadDraw && numStr.slice(3) === p2Str.slice(3)) {
          matchedCategories.push('term_2_2')
        }
        if (!isNavidadDraw && hasConfiguredTerm3_2 && numStr.slice(2) === p2Str.slice(2)) {
          matchedCategories.push('term_3_2')
        }
      }
    }

    // 3rd Prize line (Navidad & El Niño).
    if (p3Str && p3Num !== undefined) {
      if (numStr === p3Str) {
        matchedCategories.push('3')
      } else {
        if ((isNavidadDraw || hasConfiguredAprox3) && (num === (p3Num + 99999) % 100000 || num === (p3Num + 1) % 100000)) {
          matchedCategories.push('aprox_3')
        }
        if (numStr.slice(0, 3) === p3Str.slice(0, 3)) {
          matchedCategories.push('centena_3')
        }
        if (isNavidadDraw && numStr.slice(3) === p3Str.slice(3)) {
          matchedCategories.push('term_2_3')
        }
      }
    }

    if (isNavidadDraw) {
      // 4th Prizes & their centenas (cumulative).
      if (cuartosList.includes(numStr)) {
        matchedCategories.push('4')
      }
      for (const fourth of cuartosList) {
        if (numStr !== fourth && numStr.slice(0, 3) === fourth.slice(0, 3)) {
          matchedCategories.push('centena_4')
        }
      }

      // 5th Prizes.
      if (quintosSet.has(numStr)) {
        matchedCategories.push('5')
      }

      // Pedrea.
      if (pedreasSet.has(numStr)) {
        matchedCategories.push('pedrea')
      }
    } else {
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
    }

    // Refund (reintegro):
    // In Navidad, only the exact 1st prize suppresses reintegro; all other matching endings accumulate.
    const ticketLastDigit = Number(numStr.slice(-1))
    const suppressesRefund = isNavidadDraw ? matchedP1Exact : matchedP1Line
    if ((!suppressesRefund && ticketLastDigit === p1LastDigit) || extraRefundDigits.includes(ticketLastDigit)) {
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
