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
  nacional: {
    id: 'nacional',
    numeros: { cantidad: 1, min: 0, max: 99999 },
    complementario: false,
    reintegro: true,
    importeReintegro: 6,
    caducidadMeses: 3,
    categorias: [
      { id: 'especial', etiqueta: 'Premio Especial (1º + Frac. + Serie)', aciertos: 5 },
      { id: '1', etiqueta: '1º Premio (5 cifras)', aciertos: 5 },
      { id: '2', etiqueta: '2º Premio (5 cifras)', aciertos: 5 },
      { id: '3', etiqueta: '3º Premio (5 cifras)', aciertos: 5 },
      { id: '4', etiqueta: '4º Premio (5 cifras)', aciertos: 5 },
      { id: '5', etiqueta: '5º Premio (5 cifras)', aciertos: 5 },
      { id: 'aprox_1', etiqueta: 'Aproximación 1º Premio', aciertos: 4 },
      { id: 'aprox_2', etiqueta: 'Aproximación 2º Premio', aciertos: 4 },
      { id: 'aprox_3', etiqueta: 'Aproximación 3º Premio', aciertos: 4 },
      { id: 'centena_1', etiqueta: 'Centena 1º Premio', aciertos: 3 },
      { id: 'centena_2', etiqueta: 'Centena 2º Premio', aciertos: 3 },
      { id: 'centena_3', etiqueta: 'Centena 3º Premio', aciertos: 3 },
      { id: 'centena_4', etiqueta: 'Centena 4º Premio', aciertos: 3 },
      { id: 'term_4_1', etiqueta: '4 últimas cifras 1º Premio', aciertos: 4 },
      { id: 'term_3_1', etiqueta: '3 últimas cifras 1º Premio', aciertos: 3 },
      { id: 'term_3_2', etiqueta: '3 últimas cifras 2º Premio', aciertos: 3 },
      { id: 'term_2_1', etiqueta: '2 últimas cifras 1º Premio', aciertos: 2 },
      { id: 'term_2_2', etiqueta: '2 últimas cifras 2º Premio', aciertos: 2 },
      { id: 'term_2_3', etiqueta: '2 últimas cifras 3º Premio', aciertos: 2 },
      { id: 'extraccion_4', etiqueta: 'Extracción de 4 cifras', aciertos: 4 },
      { id: 'extraccion_3', etiqueta: 'Extracción de 3 cifras', aciertos: 3 },
      { id: 'extraccion_2', etiqueta: 'Extracción de 2 cifras', aciertos: 2 },
      { id: 'pedrea', etiqueta: 'Pedrea (5 cifras)', aciertos: 5 },
    ],
  },
}

export type NacionalDrawPresetKey = 'jueves' | 'sabado' | 'especial' | 'navidad' | 'nino'

export interface NacionalPrizePreset {
  precioDecimo: number
  premios: Record<string, number>
}

/** Standard SELAE per-décimo prize tables for Lotería Nacional draws. */
export const NACIONAL_PRIZE_PRESETS: Record<NacionalDrawPresetKey, NacionalPrizePreset> = {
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
      reintegro: 3,
    },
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
      reintegro: 6,
    },
  },
  especial: {
    precioDecimo: 12,
    premios: {
      reintegro: 12,
    },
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
      reintegro: 20,
    },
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
      reintegro: 20,
    },
  },
}

export const esJuegoComprobable = (j: string): j is JuegoComprobable =>
  Object.hasOwn(REGLAS, j)
