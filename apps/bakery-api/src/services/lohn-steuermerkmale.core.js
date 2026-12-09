'use strict'

function decimal(value, min, max, places) {
  return (
    typeof value === 'number' &&
    value >= min &&
    value <= max &&
    Number(value.toFixed(places)) === value
  )
}

const isBoolean = (value) => typeof value === 'boolean'
const MAX_PROFILE_CENTS = 10_000_000
const maxProfileEuros = (MAX_PROFILE_CENTS / 100).toLocaleString('de-DE')
const isCents = (value) =>
  Number.isInteger(value) && value >= 0 && value <= MAX_PROFILE_CENTS

const rules = {
  taxClass: [
    (value) => decimal(value, 1, 6, 0),
    'Bitte gib eine Steuerklasse von 1 bis 6 an.',
  ],
  factor: [
    (value, fields) => fields.taxClass === 4 && decimal(value, 0.001, 0.999, 3),
    'Der Faktor ist nur bei Steuerklasse 4 möglich. Gib einen Wert von 0,001 bis 0,999 mit höchstens drei Nachkommastellen an.',
  ],
  childAllowances: [
    (value) => decimal(value, 0, 10, 1) && Number.isInteger(value * 2),
    'Bitte gib Kinderfreibeträge von 0 bis 10 in halben Schritten an.',
  ],
  churchTax: [isBoolean, 'Bitte wähle bei Kirchensteuerpflicht Ja oder Nein.'],
  healthInsurance: [
    (value) => value === 'gesetzlich' || value === 'privat',
    'Bitte wähle, ob die Person gesetzlich oder privat krankenversichert ist.',
  ],
  kvAdditionalRate: [
    (value) => decimal(value, 0, 5, 2),
    'Bitte gib den Zusatzbeitrag von 0 bis 5 Prozent mit höchstens zwei Nachkommastellen an.',
  ],
  pvChildless: [
    isBoolean,
    'Bitte wähle beim Kinderlosenzuschlag Ja oder Nein.',
  ],
  pvChildrenUnder25: [
    // Gezählt werden alle Kinder unter 25, auch wenn der Abschlag gedeckelt ist.
    (value) => decimal(value, 0, 10, 0),
    'Bitte gib für Kinder unter 25 eine ganze Zahl von 0 bis 10 an.',
  ],
  rvExemptMinijob: [
    isBoolean,
    'Bitte wähle bei der Befreiung von der Rentenversicherung Ja oder Nein.',
  ],
  minijobFlatTax: [
    isBoolean,
    'Bitte wähle bei der Minijob-Pauschsteuer Ja oder Nein.',
  ],
  monthlyAllowanceCents: [
    isCents,
    `Der Monatsfreibetrag muss zwischen 0 und ${maxProfileEuros} € liegen und auf ganze Cent genau sein.`,
  ],
  otherMinijobCents: [
    isCents,
    `Der Betrag für den anderen Minijob muss zwischen 0 und ${maxProfileEuros} € liegen und auf ganze Cent genau sein.`,
  ],
}

const TAX_PROFILE_FIELDS = Object.freeze(Object.keys(rules))

function checkTaxProfile(fields) {
  if (Object.keys(fields).some((field) => !Object.hasOwn(rules, field))) {
    return {
      field: null,
      message: 'Die Anfrage enthält ein unbekanntes Steuer- oder SV-Merkmal.',
    }
  }
  for (const [field, [valid, message]] of Object.entries(rules)) {
    const value = fields[field]
    if (value != null && !valid(value, fields)) return { field, message }
  }
  return null
}

module.exports = { TAX_PROFILE_FIELDS, checkTaxProfile }
