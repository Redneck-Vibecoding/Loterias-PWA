import type { JuegoComprobable } from '../../types/sorteo'

export interface ReglaCategoria {
  id: string
  etiqueta: string
  aciertos: number
  /** Exige acertar el complementario. */
  complementario?: boolean
  /** Exige acertar el reintegro. */
  reintegro?: boolean
  /** Nº exacto de estrellas acertadas (Euromillones). */
  estrellas?: number
}

export interface ReglaJuego {
  id: JuegoComprobable
  numeros: { cantidad: number; min: number; max: number }
  complementario: boolean
  reintegro: boolean
  estrellas?: { cantidad: number; min: number; max: number }
  /** Importe devuelto si se acierta el reintegro (precio de una apuesta). */
  importeReintegro?: number
  caducidadMeses: number
  /**
   * Orden importante: gana la PRIMERA categoría que encaje, así que van de
   * más específica a menos (p. ej. '5+C' antes que '5').
   */
  categorias: ReglaCategoria[]
}

const euro = (id: string, aciertos: number, estrellas: number): ReglaCategoria => ({
  id,
  etiqueta: `${aciertos}+${estrellas}`,
  aciertos,
  estrellas,
})

export const REGLAS: Record<JuegoComprobable, ReglaJuego> = {
  primitiva: {
    id: 'primitiva',
    numeros: { cantidad: 6, min: 1, max: 49 },
    complementario: true,
    reintegro: true,
    importeReintegro: 1,
    caducidadMeses: 3,
    categorias: [
      // Supuesto: 6 aciertos + reintegro paga la categoría Especial (no la 1ª).
      // Verifícalo contra la tabla de premios del sorteo.
      { id: 'especial', etiqueta: 'Especial (6+R)', aciertos: 6, reintegro: true },
      { id: '1', etiqueta: '1ª (6)', aciertos: 6 },
      { id: '2', etiqueta: '2ª (5+C)', aciertos: 5, complementario: true },
      { id: '3', etiqueta: '3ª (5)', aciertos: 5 },
      { id: '4', etiqueta: '4ª (4)', aciertos: 4 },
      { id: '5', etiqueta: '5ª (3)', aciertos: 3 },
    ],
  },
  bonoloto: {
    id: 'bonoloto',
    numeros: { cantidad: 6, min: 1, max: 49 },
    complementario: true,
    reintegro: true,
    importeReintegro: 0.5,
    caducidadMeses: 3,
    categorias: [
      { id: '1', etiqueta: '1ª (6)', aciertos: 6 },
      { id: '2', etiqueta: '2ª (5+C)', aciertos: 5, complementario: true },
      { id: '3', etiqueta: '3ª (5)', aciertos: 5 },
      { id: '4', etiqueta: '4ª (4)', aciertos: 4 },
      { id: '5', etiqueta: '5ª (3)', aciertos: 3 },
    ],
  },
  euromillones: {
    id: 'euromillones',
    numeros: { cantidad: 5, min: 1, max: 50 },
    complementario: false,
    reintegro: false,
    estrellas: { cantidad: 2, min: 1, max: 12 },
    caducidadMeses: 3,
    categorias: [
      euro('1', 5, 2), euro('2', 5, 1), euro('3', 5, 0), euro('4', 4, 2),
      euro('5', 4, 1), euro('6', 3, 2), euro('7', 4, 0), euro('8', 2, 2),
      euro('9', 3, 1), euro('10', 3, 0), euro('11', 1, 2), euro('12', 2, 1),
      euro('13', 2, 0),
    ],
  },
}

export const esJuegoComprobable = (j: string): j is JuegoComprobable =>
  Object.hasOwn(REGLAS, j)
