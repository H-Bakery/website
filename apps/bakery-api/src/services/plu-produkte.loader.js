'use strict'

const fs = require('fs')
const { parseBackzettelYaml } = require('./backzettel-config.loader')

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function loadPluProdukte(file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    return {
      status: error.code === 'ENOENT' ? 'missing' : 'invalid',
      entries: null,
    }
  }
  const invalid = { status: 'invalid', entries: null }
  const parsed = parseBackzettelYaml(text)
  if (!parsed.ok) return invalid

  const data = parsed.data
  const rows = Array.isArray(data)
    ? data.map((value) => [value?.plu, value])
    : isRecord(data)
    ? Object.entries(data)
    : null
  if (!rows) return invalid

  const entries = new Map()
  for (const [rawPlu, value] of rows) {
    if (typeof rawPlu !== 'string' && typeof rawPlu !== 'number') return invalid
    const plu = String(rawPlu).trim()
    if (!/^\d+$/.test(plu) || !isRecord(value) || entries.has(plu))
      return invalid
    const { produkt, gruppe, sammel } = value
    if (
      [produkt, gruppe].some(
        (entry) => entry !== undefined && typeof entry !== 'string'
      ) ||
      (sammel !== undefined && typeof sammel !== 'boolean')
    )
      return invalid
    entries.set(plu, {
      produkt: produkt?.trim() || null,
      gruppe: gruppe?.trim() || null,
      sammel,
    })
  }
  return { status: 'ok', entries }
}

module.exports = { loadPluProdukte }
