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
  const isPlus = isRecord(data) && Object.hasOwn(data, 'plus')
  if (isPlus && !Array.isArray(data.plus)) return invalid
  const list = isPlus ? data.plus : data
  const rows = Array.isArray(list)
    ? list.map((value) => [value?.plu, value])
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
    const produkt = isPlus ? value.kassenname : value.produkt
    const gruppe = isPlus ? value.warengruppe : value.gruppe
    const sammel = isPlus ? value.sammeltaste : value.sammel
    const unsicher = isPlus ? value.unsicher : undefined
    if (
      (produkt !== undefined && typeof produkt !== 'string') ||
      (gruppe !== undefined &&
        !(isPlus && gruppe === null) &&
        typeof gruppe !== 'string') ||
      (sammel !== undefined && typeof sammel !== 'boolean') ||
      (unsicher !== undefined && typeof unsicher !== 'boolean')
    )
      return invalid
    entries.set(plu, {
      produkt: produkt?.trim() || null,
      gruppe: gruppe?.trim() || null,
      sammel,
      ...(isPlus
        ? {
            unsicher: unsicher === true,
            hatProduktzuordnung:
              Array.isArray(value.produkte) &&
              value.produkte.some((id) => typeof id === 'string' && id.trim()),
          }
        : {}),
    })
  }
  return { status: 'ok', entries, ...(isPlus ? { format: 'plus' } : {}) }
}

module.exports = { loadPluProdukte }
