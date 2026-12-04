import type { ReglaJuego } from './reglas'
import type { Apuesta, Sorteo } from '../../types/sorteo'

const entero = (n: unknown): n is number => Number.isInteger(n)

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
