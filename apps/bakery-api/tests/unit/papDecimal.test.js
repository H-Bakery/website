const { BigDecimal } = require('../../src/services/pap-decimal.core')

const { ROUND_UP, ROUND_DOWN, ROUND_HALF_UP, ONE, ZERO, TEN } = BigDecimal
const decimal = (value) => BigDecimal.from(value, 'Testwert')

test.each([
  ['1.5', ROUND_DOWN, 1],
  ['-1.5', ROUND_DOWN, -1],
  ['1.1', ROUND_UP, 2],
  ['-1.1', ROUND_UP, -2],
  ['1.5', ROUND_HALF_UP, 2],
  ['-1.5', ROUND_HALF_UP, -2],
  ['1.4999', ROUND_HALF_UP, 1],
  ['-1.4999', ROUND_HALF_UP, -1],
  ['-2.0', ROUND_UP, -2],
])('rundet %s mit Modus %i auf %i', (value, mode, expected) => {
  const rounded = decimal(value).setScale(0, mode)
  expect(rounded.toSafeInteger()).toBe(expected)
  expect(rounded.scale()).toBe(0)
})

test('exakte Division behält die bevorzugte Skala, soweit möglich', () => {
  const cases = [
    [decimal('2.00').divide(decimal('2')), '1', 2],
    [ONE.divide(decimal('8')), '0.125', 3],
    [ONE.divide(decimal('-40.0')), '-0.025', 3],
    [decimal('1000').setScale(-3, ROUND_DOWN).divide(decimal('2')), '500', -2],
    [ZERO.divide(decimal('2.00')), '0', -2],
  ]
  for (const [result, value, scale] of cases) {
    expect(result.compareTo(decimal(value))).toBe(0)
    expect(result.scale()).toBe(scale)
  }
  expect(() => ONE.divide(decimal('3'))).toThrow('Nicht abbrechende')
  expect(() => ONE.divide(ZERO)).toThrow('Division durch null')
})

test('Division mit Skala rundet auch bei negativem Nenner und negativer Skala', () => {
  const third = ONE.divide(decimal('-3'), 2, ROUND_UP)
  expect(third.compareTo(decimal('-0.34'))).toBe(0)
  expect(third.scale()).toBe(2)

  const half = decimal('15').divide(ONE, -1, ROUND_HALF_UP)
  expect(half.toSafeInteger()).toBe(20)
  expect(half.scale()).toBe(-1)

  const exact = ONE.divide(TEN, 4, ROUND_DOWN)
  expect(exact.compareTo(decimal('0.1'))).toBe(0)
  expect(exact.scale()).toBe(4)
})

test('addiert, subtrahiert und multipliziert dezimal mit Java-Skalen', () => {
  const sum = decimal('0.100').add(decimal('0.2'))
  expect(sum.compareTo(decimal('0.3'))).toBe(0)
  expect(sum.scale()).toBe(3)
  const difference = sum.subtract(decimal('0.31'))
  expect(difference.compareTo(decimal('-0.01'))).toBe(0)
  expect(difference.scale()).toBe(3)
  const product = difference.multiply(decimal('100.0'))
  expect(product.toSafeInteger()).toBe(-1)
  expect(product.scale()).toBe(4)
})

test.each([
  [0.001, '0.001', 3],
  [0.0025, '0.0025', 4],
  [0.912, '0.912', 3],
  [1, '1.0', 1],
  [0.0000001, '0.0000001', 8],
  [10000000, '10000000', -6],
])(
  'valueOf(double) verwendet die kurze Dezimaldarstellung für %s',
  (value, expected, scale) => {
    const result = BigDecimal.valueOfDouble(value)
    expect(result.compareTo(decimal(expected))).toBe(0)
    expect(result.scale()).toBe(scale)
  }
)

test.each([NaN, Infinity, -Infinity])(
  'valueOf(double) weist nicht endliche Werte ab (%p)',
  (value) => {
    expect(() => BigDecimal.valueOfDouble(value)).toThrow(TypeError)
  }
)

test('valueOf(double) verarbeitet subnormale Werte als Dezimalzahlen', () => {
  expect(BigDecimal.valueOfDouble(Number.MIN_VALUE).compareTo(ZERO)).toBe(1)
})

test('longValue schneidet Nachkommastellen ab und behält die unteren 64 Bit', () => {
  expect(decimal('-12.999').longValue()).toBe(-12n)
  expect(decimal('9223372036854775808').longValue()).toBe(-9223372036854775808n)
  expect(BigDecimal.valueOf(9223372036854775807n).scale()).toBe(0)
  expect(() => decimal('9007199254740992').toSafeInteger()).toThrow(RangeError)
  expect(() => decimal('0.1').toSafeInteger()).toThrow(RangeError)
})
