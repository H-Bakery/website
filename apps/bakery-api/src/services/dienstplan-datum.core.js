'use strict'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isValidDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Den Tag bei Bedarf auf den letzten Tag des Zielmonats kürzen. */
function addMonths(date, n) {
  const target = new Date(`${date.slice(0, 7)}-01T12:00:00Z`)
  target.setUTCMonth(target.getUTCMonth() + n + 1, 0)
  target.setUTCDate(Math.min(Number(date.slice(8)), target.getUTCDate()))
  return target.toISOString().slice(0, 10)
}

function listDates(from, to) {
  const out = []
  if (!isValidDate(from) || !isValidDate(to) || from > to) return out
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

/** Liegt `date` in der Beschäftigungszeit (Eintritt/Austritt, je optional)? */
function withinEmployment(date, entryDate, exitDate) {
  if (isValidDate(entryDate) && date < entryDate) return false
  if (isValidDate(exitDate) && date > exitDate) return false
  return true
}

module.exports = {
  isValidDate,
  addDays,
  addMonths,
  listDates,
  withinEmployment,
}
