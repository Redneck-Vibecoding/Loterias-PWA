import type { ReglaJuego } from './reglas'
import type { Apuesta, Sorteo } from '../../types/sorteo'

const entero = (n: unknown): n is number => Number.isInteger(n)

const FIVE_DIGITS_RE = /^\d{5}$/
const FOUR_DIGITS_RE = /^\d{4}$/
const THREE_DIGITS_RE = /^\d{3}$/
const TWO_DIGITS_RE = /^\d{2}$/

function validateNationalExtractions(
  values: string[] | undefined,
  pattern: RegExp,
  label: string,
): string[] {
  if (!values) return []
  const errors: string[] = []
  if (values.some((val) => typeof val !== 'string' || !pattern.test(val))) {
    errors.push(`Sorteo: ${label} con formato inválido`)
  }
  return errors
}

function validarSeleccion(
  valores: number[] | undefined,
  cantidad: number,
  min: number,
  max: number,
  etiqueta: string,
): string[] {
  if (!valores || valores.length !== cantidad) {
    return [`${etiqueta}: se esperaban ${cantidad} valores`]
  }
  const errores: string[] = []
  if (valores.some((n) => !entero(n) || n < min || n > max)) {
    errores.push(`${etiqueta}: valores fuera de rango ${min}-${max}`)
  }
  if (new Set(valores).size !== valores.length) {
    errores.push(`${etiqueta}: valores repetidos`)
  }
  return errores
}

export function validarApuesta(a: Apuesta, regla: ReglaJuego, i: number): string[] {
  const p = `Apuesta ${i + 1}`

  if (regla.id === 'nacional') {
    const errores: string[] = []
    if (!a.numeroNacional || !FIVE_DIGITS_RE.test(a.numeroNacional)) {
      errores.push(`${p}: el número de Lotería Nacional debe tener 5 cifras`)
    }
    if (a.fraccion !== undefined && (!entero(a.fraccion) || a.fraccion < 1 || a.fraccion > 10)) {
      errores.push(`${p}: fracción inválida (1-10)`)
    }
    if (a.serie !== undefined && (!entero(a.serie) || a.serie < 1 || a.serie > 999)) {
      errores.push(`${p}: serie inválida (1-999)`)
    }
    if (a.decimos !== undefined && (!entero(a.decimos) || a.decimos < 1)) {
      errores.push(`${p}: número de décimos inválido (>= 1)`)
    }
    return errores
  }

  const errores = validarSeleccion(
    a.numeros, regla.numeros.cantidad, regla.numeros.min, regla.numeros.max,
    `${p} números`,
  )
  if (a.numeros && a.numeros.length > regla.numeros.cantidad) {
    errores.push(`${p}: apuestas múltiples no soportadas todavía`)
  }
  if (regla.estrellas) {
    errores.push(
      ...validarSeleccion(
        a.estrellas, regla.estrellas.cantidad, regla.estrellas.min,
        regla.estrellas.max, `${p} estrellas`,
      ),
    )
  }
  return errores
}

export function validarSorteo(s: Sorteo, regla: ReglaJuego): string[] {
  if (regla.id === 'nacional') {
    const d = s.nacional
    if (!d) {
      return ['Sorteo: faltan los datos de Lotería Nacional']
    }
    const errores: string[] = []
    if (!d.primerPremio || !FIVE_DIGITS_RE.test(d.primerPremio)) {
      errores.push('Sorteo: el 1º premio debe tener exactamente 5 cifras')
    }
    if (d.segundoPremio !== undefined && d.segundoPremio !== '') {
      if (!FIVE_DIGITS_RE.test(d.segundoPremio)) {
        errores.push('Sorteo: el 2º premio debe tener exactamente 5 cifras')
      } else if (d.segundoPremio === d.primerPremio) {
        errores.push('Sorteo: el 2º premio no puede coincidir con el 1º premio')
      }
    }
    if (d.tercerPremio !== undefined && d.tercerPremio !== '') {
      if (!FIVE_DIGITS_RE.test(d.tercerPremio)) {
        errores.push('Sorteo: el 3º premio debe tener exactamente 5 cifras')
      } else if (d.tercerPremio === d.primerPremio || d.tercerPremio === d.segundoPremio) {
        errores.push('Sorteo: el 3º premio no puede coincidir con el 1º o 2º premio')
      }
    }
    const hasFrac = d.fraccionEspecial !== undefined
    const hasSerie = d.serieEspecial !== undefined
    if (hasFrac !== hasSerie) {
      errores.push('Sorteo: el premio especial requiere fracción y serie')
    } else if (hasFrac && hasSerie) {
      if (!entero(d.fraccionEspecial) || d.fraccionEspecial < 1 || d.fraccionEspecial > 10) {
        errores.push('Sorteo: fracción especial inválida (1-10)')
      }
      if (!entero(d.serieEspecial) || d.serieEspecial < 1 || d.serieEspecial > 999) {
        errores.push('Sorteo: serie especial inválida (1-999)')
      }
    }
    errores.push(
      ...validateNationalExtractions(d.cuartosPremios, FIVE_DIGITS_RE, 'cuartos premios'),
      ...validateNationalExtractions(d.quintosPremios, FIVE_DIGITS_RE, 'quintos premios'),
      ...validateNationalExtractions(d.pedreas, FIVE_DIGITS_RE, 'pedreas'),
      ...validateNationalExtractions(d.extracciones4, FOUR_DIGITS_RE, 'extracciones de 4 cifras'),
      ...validateNationalExtractions(d.extracciones3, THREE_DIGITS_RE, 'extracciones de 3 cifras'),
      ...validateNationalExtractions(d.extracciones2, TWO_DIGITS_RE, 'extracciones de 2 cifras'),
    )
    if (!Array.isArray(d.reintegros) || d.reintegros.length > 3) {
      errores.push('Sorteo: máximo 3 reintegros permitidos (0-9)')
    } else {
      if (d.reintegros.some((r) => !entero(r) || r < 0 || r > 9)) {
        errores.push('Sorteo: reintegros inválidos (0-9)')
      }
      if (new Set(d.reintegros).size !== d.reintegros.length) {
        errores.push('Sorteo: reintegros repetidos')
      }
    }
    if (d.precioDecimo !== undefined && (typeof d.precioDecimo !== 'number' || !Number.isFinite(d.precioDecimo) || d.precioDecimo <= 0)) {
      errores.push('Sorteo: precio por décimo inválido')
    }
    return errores
  }

  const errores = validarSeleccion(
    s.numeros, regla.numeros.cantidad, regla.numeros.min, regla.numeros.max,
    'Sorteo números',
  )
  if (regla.complementario) {
    const c = s.complementario
    if (!entero(c) || c < regla.numeros.min || c > regla.numeros.max) {
      errores.push('Sorteo: complementario inválido')
    } else if (s.numeros?.includes(c)) {
      errores.push('Sorteo: el complementario no puede estar entre los números')
    }
  }
  if (regla.reintegro && (!entero(s.reintegro) || s.reintegro < 0 || s.reintegro > 9)) {
    errores.push('Sorteo: reintegro inválido (0-9)')
  }
  if (regla.estrellas) {
    errores.push(
      ...validarSeleccion(
        s.estrellas, regla.estrellas.cantidad, regla.estrellas.min,
        regla.estrellas.max, 'Sorteo estrellas',
      ),
    )
  }
  return errores
}
