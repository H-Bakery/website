'use strict'

// Die von den PAP verwendete Teilmenge von java.math.BigDecimal.
// Wert = Koeffizient × 10^(-Skala). Die Skala darf negativ sein.

const ROUND_UP = 0
const ROUND_DOWN = 1
const ROUND_HALF_UP = 4
const POW10 = (exponent) => 10n ** BigInt(exponent)

function roundedQuotient(numerator, denominator, mode) {
  if (mode !== ROUND_UP && mode !== ROUND_DOWN && mode !== ROUND_HALF_UP) {
    throw new RangeError('Unbekannter Rundungsmodus im PAP.')
  }
  const quotient = numerator / denominator
  const remainder = numerator % denominator
  if (remainder === 0n || mode === ROUND_DOWN) return quotient
  const absRemainder = remainder < 0n ? -remainder : remainder
  if (mode === ROUND_UP || absRemainder * 2n >= denominator) {
    return quotient + (numerator < 0n ? -1n : 1n)
  }
  return quotient
}

function greatestCommonDivisor(a, b) {
  while (b !== 0n) {
    const remainder = a % b
    a = b
    b = remainder
  }
  return a < 0n ? -a : a
}

class BigDecimal {
  // Keine #privaten Felder: die Babel-Konfiguration der Frontend-Tests
  // (bakery-management, bakery-landing) übersetzt sie nicht.

  constructor(coefficient, scale) {
    this._coefficient = coefficient
    this._scale = scale
  }

  static ZERO = new BigDecimal(0n, 0)
  static ONE = new BigDecimal(1n, 0)
  static TEN = new BigDecimal(10n, 0)
  static ROUND_UP = ROUND_UP
  static ROUND_DOWN = ROUND_DOWN
  static ROUND_HALF_UP = ROUND_HALF_UP

  static _parse(text) {
    const [, sign, whole, fraction = '', exponent = '0'] =
      /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text)
    return new BigDecimal(
      BigInt(sign + whole + fraction),
      fraction.length - Number(exponent)
    )
  }

  /** Dezimale PAP-Eingaben dürfen als Zahl oder dezimale Zeichenfolge vorliegen. */
  static from(value, name) {
    if (typeof value === 'string' && /^[+-]?\d+(?:\.\d+)?$/.test(value)) {
      return BigDecimal._parse(value)
    }
    if (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      (!Number.isInteger(value) || Number.isSafeInteger(value))
    ) {
      return BigDecimal._parse(String(value))
    }
    throw new TypeError(`PAP-Eingabe ${name} muss eine Dezimalzahl sein.`)
  }

  // Java-Überladungen valueOf(long) und valueOf(double) getrennt aufrufbar
  // halten, da JavaScript z. B. 1 und 1.0 als dieselbe Zahl darstellt.
  static valueOf(value) {
    if (typeof value === 'bigint' || Number.isInteger(value)) {
      return new BigDecimal(BigInt(value), 0)
    }
    return BigDecimal.valueOfDouble(value)
  }

  /**
   * Konvertiert endliche JavaScript-Zahlen über ihre kurze Dezimaldarstellung.
   * Java-kompatibel für die Dezimalkonstanten des PAP 2026 und Faktoren von
   * 0,001 bis 1 mit bis zu drei Nachkommastellen. Bei anderen Werten,
   * insbesondere subnormalen, können Dezimalwert und Skala von Java abweichen.
   * @param {number} value
   * @throws {TypeError} Bei NaN oder ±Infinity.
   */
  static valueOfDouble(value) {
    if (!Number.isFinite(value)) throw new TypeError('Ungültiger double-Wert.')
    const abs = Math.abs(value)
    if (abs !== 0 && (abs < 0.001 || abs >= 10000000)) {
      const [mantissa, exponent] = value.toExponential().split('e')
      return BigDecimal._parse(
        `${mantissa.includes('.') ? mantissa : mantissa + '.0'}e${exponent}`
      )
    }
    return BigDecimal._parse(
      Number.isInteger(value) ? `${value}.0` : String(value)
    )
  }

  scale() {
    return this._scale
  }

  _atScale(scale) {
    return this._coefficient * POW10(scale - this._scale)
  }

  add(other) {
    const scale = Math.max(this._scale, other._scale)
    return new BigDecimal(this._atScale(scale) + other._atScale(scale), scale)
  }

  subtract(other) {
    const scale = Math.max(this._scale, other._scale)
    return new BigDecimal(this._atScale(scale) - other._atScale(scale), scale)
  }

  multiply(other) {
    return new BigDecimal(
      this._coefficient * other._coefficient,
      this._scale + other._scale
    )
  }

  divide(other, scale, mode) {
    let numerator = this._coefficient
    let denominator = other._coefficient
    if (denominator === 0n) throw new RangeError('Division durch null im PAP.')
    if (denominator < 0n) {
      numerator = -numerator
      denominator = -denominator
    }
    const preferredScale = this._scale - other._scale
    if (scale === undefined) {
      return BigDecimal._divideExactly(numerator, denominator, preferredScale)
    }

    const shift = scale - preferredScale
    if (shift >= 0) numerator *= POW10(shift)
    else denominator *= POW10(-shift)
    return new BigDecimal(roundedQuotient(numerator, denominator, mode), scale)
  }

  static _divideExactly(numerator, denominator, preferredScale) {
    const divisor = greatestCommonDivisor(numerator, denominator)
    numerator /= divisor
    denominator /= divisor

    // Ein gekürzter Bruch hat genau dann eine endliche Dezimaldarstellung,
    // wenn sein Nenner nur die Primfaktoren 2 und 5 enthält.
    let twos = 0
    let fives = 0
    while (denominator % 2n === 0n) {
      denominator /= 2n
      twos++
    }
    while (denominator % 5n === 0n) {
      denominator /= 5n
      fives++
    }
    if (denominator !== 1n) {
      throw new RangeError('Nicht abbrechende Dezimaldivision im PAP.')
    }
    const extra = Math.max(twos, fives)
    return new BigDecimal(
      numerator * 2n ** BigInt(extra - twos) * 5n ** BigInt(extra - fives),
      preferredScale + extra
    )
  }

  setScale(scale, mode) {
    if (scale >= this._scale) return new BigDecimal(this._atScale(scale), scale)
    return new BigDecimal(
      roundedQuotient(this._coefficient, POW10(this._scale - scale), mode),
      scale
    )
  }

  compareTo(other) {
    const scale = Math.max(this._scale, other._scale)
    const left = this._atScale(scale)
    const right = other._atScale(scale)
    if (left === right) return 0
    return left < right ? -1 : 1
  }

  longValue() {
    return BigInt.asIntN(64, this.setScale(0, ROUND_DOWN)._coefficient)
  }

  toSafeInteger() {
    const whole = this.setScale(0, ROUND_DOWN)
    const number = Number(whole._coefficient)
    if (!Number.isSafeInteger(number) || this.compareTo(whole) !== 0) {
      throw new RangeError(
        'PAP-Ausgabe liegt nicht in ganzen, sicheren Cent vor.'
      )
    }
    return number
  }
}

module.exports = { BigDecimal }
