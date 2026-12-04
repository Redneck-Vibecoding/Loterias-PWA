import type { BoletoComprobable, ResultadoComprobacion, Sorteo } from '../../types/sorteo'
import { comprobarBoleto, idSorteo } from './comprobar'
import { REGLAS, esJuegoComprobable } from './reglas'

export interface ResultadoLote {
  /** Boletos con sorteo disponible y su propuesta (aún sin aplicar). */
  propuestas: ResultadoComprobacion[]
  /** Fecha ya llegada pero sin resultado cargado: pedir al usuario. */
  sinResultado: BoletoComprobable[]
  /** Sorteos futuros: nada que hacer. */
  futuros: number
}

/** `hoy` en formato YYYY-MM-DD (pásalo desde fuera para poder testear). */
export function evaluarPendientes(
  boletos: BoletoComprobable[],
  sorteos: Sorteo[],
  hoy: string,
): ResultadoLote {
  const porId = new Map(sorteos.map((s) => [s.id, s]))
  const out: ResultadoLote = { propuestas: [], sinResultado: [], futuros: 0 }

  for (const b of boletos) {
    if (!esJuegoComprobable(b.juego)) continue
    if (b.estadoActual && b.estadoActual !== 'pendiente') continue
    if (b.fechaSorteo > hoy) {
      out.futuros++
      continue
    }
    const s = porId.get(idSorteo(b.juego, b.fechaSorteo))
    if (s) out.propuestas.push(comprobarBoleto(b, s))
    else out.sinResultado.push(b)
  }
  return out
}

/**
 * Aproximación: día siguiente al sorteo + N meses. Contrasta el plazo real
 * de cada juego antes de mostrarlo como fecha firme.
 */
export function fechaLimiteCobroAprox(juego: string, fechaSorteo: string): string | null {
  if (!esJuegoComprobable(juego)) return null
  const [y, m, d] = fechaSorteo.split('-').map(Number)
  const dt = new Date(Date.UTC(y!, m! - 1, d! + 1))
  dt.setUTCMonth(dt.getUTCMonth() + REGLAS[juego].caducidadMeses)
  return dt.toISOString().slice(0, 10)
}
