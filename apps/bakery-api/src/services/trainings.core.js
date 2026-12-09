'use strict'

const { addDays, addMonths, isValidDate } = require('./dienstplan-datum.core')

// § 43 Abs. 1 IfSG: Die Bescheinigung darf bei Tätigkeitsbeginn höchstens drei Monate alt sein.
const IFSG_CERTIFICATE_MONTHS = 3
// § 43 Abs. 4 IfSG: Wiederholungsbelehrung alle zwei Jahre.
const IFSG_PERIOD_MONTHS = 24
// Betriebliches HACCP-Konzept: Hygieneschulung jährlich.
const HYGIENE_PERIOD_MONTHS = 12
const DUE_SOON_DAYS = 60
const REQUIRED_AREAS = ['verkauf', 'backstube']

const IFSG_KINDS = ['ifsg_erstbelehrung', 'ifsg_belehrung']
const TRAINING_KINDS = [...IFSG_KINDS, 'hygieneschulung', 'sonstige']

/** Neuester Eintrag bis zum Stichtag, unabhängig von der Reihenfolge. */
function latestDate(trainings, kinds, through) {
  let latest = null
  for (const { kind, date } of trainings) {
    if (kinds.includes(kind) && date <= through && (!latest || date > latest)) {
      latest = date
    }
  }
  return latest
}

function obligation(kind, last, months, today, soon) {
  if (!last) return { kind, last: null, due: null, state: 'offen' }
  const due = addMonths(last, months)
  const state = due < today ? 'ueberfaellig' : due <= soon ? 'bald' : 'ok'
  return { kind, last, due, state }
}

/**
 * Bereich und Eintritt stammen aus dem Profil. `today` ist der Berliner Kalendertag.
 * Pflicht (`required`) sind die Schulungen nur in Verkauf und Backstube (Vorgabe,
 * Inhaber bestätigt). In anderen Bereichen zeigt eine erfasste Schulung ihre
 * Fälligkeit, eine fehlende gilt aber nie als `offen`.
 */
function trainingStatus(employee, trainings, today) {
  const required = REQUIRED_AREAS.includes(employee.area)
  const soon = addDays(today, DUE_SOON_DAYS)
  const obligations = [
    obligation(
      'ifsg_belehrung',
      latestDate(trainings, IFSG_KINDS, today),
      IFSG_PERIOD_MONTHS,
      today,
      soon
    ),
    obligation(
      'hygieneschulung',
      latestDate(trainings, ['hygieneschulung'], today),
      HYGIENE_PERIOD_MONTHS,
      today,
      soon
    ),
  ].filter((entry) => required || entry.state !== 'offen')
  const warnings = []
  if (required && isValidDate(employee.entryDate)) {
    const through = employee.entryDate < today ? employee.entryDate : today
    const certificate = latestDate(trainings, ['ifsg_erstbelehrung'], through)
    if (
      certificate &&
      addMonths(certificate, IFSG_CERTIFICATE_MONTHS) < employee.entryDate
    ) {
      warnings.push({
        code: 'ifsg_certificate_too_old',
        message: 'Bescheinigung bei Arbeitsbeginn älter als 3 Monate',
      })
    }
  }
  const alert = ['ueberfaellig', 'bald', 'offen'].find((state) =>
    obligations.some((entry) => entry.state === state)
  )
  return { required, obligations, warnings, alert: alert ?? null }
}

module.exports = { TRAINING_KINDS, trainingStatus }
