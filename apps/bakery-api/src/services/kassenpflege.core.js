'use strict'

/**
 * Kassenpflege-Liste (TASK-098): reine Logik. Die Liste selbst rechnet hq
 * (`data/reports/scripts/kassenpflege.py --json`); hier wird sie geprüft und
 * mit den abgehakten Punkten zusammengeführt.
 *
 * Ein Punkt gilt als erledigt, solange `wert` (Kassen- und hq-Wert) so ist
 * wie beim Abhaken. Ändert sich einer der beiden Werte, ist er wieder offen.
 */

/** Arten mit Auftrag („in der Kasse ändern/anlegen“): abhakbar, zählen als offen. */
const AUFGABEN = ['hq_geaendert', 'preis', 'hq_fehlt']

const ARTEN = ['hq_geaendert', 'preis', 'hq_fehlt', 'kasse_ohne_hq', 'unklar']

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value, limit) {
  return typeof value === 'string' ? value.slice(0, limit) : ''
}

/** Die JSON-Ausgabe des Skripts prüfen; unbrauchbar → null. */
function parseListe(raw) {
  let data = raw
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (!isRecord(data) || !Array.isArray(data.punkte)) return null
  const punkte = []
  for (const p of data.punkte) {
    if (
      !isRecord(p) ||
      !ARTEN.includes(p.art) ||
      typeof p.key !== 'string' ||
      !p.key ||
      p.key.length > 120 ||
      typeof p.wert !== 'string' ||
      p.wert.length > 200
    )
      return null
    punkte.push({ ...p, titel: text(p.titel, 500) })
  }
  const kd = Array.isArray(data.kassendaten) ? data.kassendaten : []
  return {
    stand: text(data.stand, 10) || null,
    kassendaten: { von: kd[0] ?? null, bis: kd[1] ?? null },
    punkte,
  }
}

/**
 * @param liste Ergebnis von parseListe
 * @param erledigt Map key → { wert, erledigtAm, erledigtVon }
 * @returns { offen, erledigt, zurKenntnis } - zurKenntnis: kasse_ohne_hq und unklar, ohne Haken; erledigt nur Punkte, die noch in der Liste
 *   stehen und deren Wert gleich geblieben ist
 */
function zusammenfuehren(liste, erledigt) {
  const offen = []
  const done = []
  const zurKenntnis = []
  for (const p of liste.punkte) {
    if (!AUFGABEN.includes(p.art)) {
      zurKenntnis.push(p)
      continue
    }
    const e = erledigt.get(p.key)
    if (e && e.wert === p.wert) done.push({ ...p, ...e })
    else offen.push(p)
  }
  return { offen, erledigt: done, zurKenntnis }
}

module.exports = { AUFGABEN, ARTEN, parseListe, zusammenfuehren }
