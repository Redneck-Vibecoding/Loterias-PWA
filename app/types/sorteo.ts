/** Juegos con reglas de comprobación implementadas. */
export type JuegoComprobable = 'primitiva' | 'bonoloto' | 'euromillones' | 'nacional'

export type OrigenSorteo = 'manual' | 'ocr' | 'importado' | 'remoto'

export interface PremioCategoria {
  /** Debe coincidir con ReglaCategoria.id (p. ej. 'especial', '1', '2'...) */
  categoria: string
  /** Importe por apuesta ganadora. null = aún no conocido / sin rellenar. */
  importe: number | null
  acertantes?: number
}

/** Draw-specific winning data for Lotería Nacional. */
export interface DatosSorteoNacional {
  tipoSorteo?: 'jueves' | 'sabado' | 'extraordinario' | 'navidad' | 'nino' | string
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
  precioDecimo?: number
}

/** Resultado oficial de un sorteo. Se guarda aparte de los boletos. */
export interface Sorteo {
  /** `${juego}:${YYYY-MM-DD}` — ver idSorteo() */
  id: string
  juego: JuegoComprobable
  fecha: string
  numeros: number[]
  complementario?: number
  reintegro?: number
  estrellas?: number[]
  nacional?: DatosSorteoNacional
  premios: PremioCategoria[]
  origen: OrigenSorteo
  actualizadoEn: string
}

export interface Apuesta {
  numeros: number[]
  estrellas?: number[]
  numeroNacional?: string
  fraccion?: number
  serie?: number
  decimos?: number
}

/**
 * Vista mínima que necesita el comprobador. Crea un adaptador desde tu tipo
 * de boleto real.
 */
export interface BoletoComprobable {
  id: string
  /** Parent LotteryTicket id when one ticket expands into multiple draw checkables. */
  ticketId?: string
  /** Clave de juego ya normalizada (p. ej. 'primitiva'). Otros juegos se ignoran. */
  juego: string
  fechaSorteo: string
  apuestas: Apuesta[]
  /** Reintegro del boleto (0-9). Es del boleto, no de cada apuesta. */
  reintegro?: number
  /** Unit price per bet or décimo used as fallback for refund amount. */
  costeUnitario?: number
  /** false si los números vienen de OCR y el usuario no los ha confirmado. */
  verificado: boolean
  estadoActual?: string
}

export type EstadoComprobacion =
  | 'pendiente'
  | 'no_premiado'
  | 'reintegro'
  | 'premiado'
  | 'revisar'

export interface ResultadoApuesta {
  indice: number
  aciertos: number
  complementario: boolean
  estrellas: number
  categoria: string | null
  categorias?: string[]
  decimos?: number
  importe: number | null
}

export interface ResultadoComprobacion {
  boletoId: string
  sorteoId: string | null
  estado: EstadoComprobacion
  /** Suma de importes conocidos (incluye reintegro). */
  premioTotal: number
  /** true si hay categorías premiadas sin importe: pedir al usuario. */
  importePendiente: boolean
  reintegro: boolean
  apuestas: ResultadoApuesta[]
  errores: string[]
  avisos: string[]
  /** true => mostrar "Detectado, confirmar" en vez de aplicar directamente. */
  requiereConfirmacion: boolean
}
