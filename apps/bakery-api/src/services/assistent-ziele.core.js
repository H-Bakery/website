'use strict'

/**
 * Feste Ziele des Assistenten in der Verwaltung (TASK-096): Seiten und Stellen,
 * auf die er zeigen darf. Das Modell wählt nur eine **ID + Parameter**; die URL
 * baut `buildZielUrl()` aus dieser Tabelle - nie ein vom Modell geschriebener
 * Pfad. Ungültiges wird verworfen, nie „repariert“.
 *
 * Abhängigkeitsfrei (wie die anderen `*.core.js`): API (Werkzeuge, Seitensuche)
 * und Verwaltung (Prüfung vor dem Anzeigen des Sprungknopfs) laden dieselbe
 * Datei. Drift-Test (`assistentZiele.spec.ts` in der Verwaltung): jeder `path`
 * ist eine Seite, für den Inhaber und im Pilot erlaubt, jeder `anker` kommt im
 * Code als `data-assist-anker` vor.
 *
 * Parameter-Arten: `datum` (JJJJ-MM-TT, echtes Datum), `monat` (JJJJ-MM).
 * `{name}` im Pfad ersetzt den Parameter, `query` hängt ihn als Suchparameter an.
 */

const PARAM_TYPES = {
  datum: (value) => isRealDate(value),
  monat: (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= '2000-01',
}

function isRealDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false
  const [y, m, d] = value.split('-').map(Number)
  if (y < 2000 || y > 2100) return false
  const date = new Date(Date.UTC(y, m - 1, d))
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  )
}

/**
 * Die Ziele. `rollen`: wer den Sprungknopf sieht (v1: nur `inhaber`).
 * `suchwoerter` füttern die Seitensuche ohne Modell.
 */
const ZIELE = Object.freeze([
  {
    id: 'heute',
    label: 'Heute',
    path: '/admin',
    beschreibung: 'Aufgaben des Tages: Backzettel, Vorbestellungen, Kasse',
    suchwoerter: ['start', 'übersicht', 'aufgaben', 'tag'],
    params: {},
    anker: ['heute-karten'],
  },
  {
    id: 'kasse_tage',
    label: 'Kasse: Abschlüsse',
    path: '/admin/reports',
    beschreibung:
      'Kassenabschlüsse der letzten Tage und Summen eines Zeitraums',
    suchwoerter: ['kasse', 'umsatz', 'abschluss', 'kassenbericht', 'bons'],
    params: {},
    anker: ['kasse-liste'],
  },
  {
    id: 'kassentag',
    label: 'Kassenabschluss {datum}',
    path: '/admin/reports/{datum}',
    beschreibung: 'Umsatz, Bons, Zahlarten und Stundenverlauf eines Tages',
    suchwoerter: ['kasse', 'umsatz', 'tag', 'bons', 'stunden', 'zahlarten'],
    params: { datum: 'datum' },
    anker: ['kasse-kennzahlen', 'kasse-stunden'],
  },
  {
    id: 'backzettel_tage',
    label: 'Backzettel',
    path: '/admin/backzettel',
    beschreibung: 'Tagesplan der Backstube: die nächsten Tage',
    suchwoerter: ['backzettel', 'backplan', 'backstube', 'plan', 'tagesplan'],
    params: {},
    anker: ['backzettel-tage'],
  },
  {
    id: 'backzettel_tag',
    label: 'Backzettel {datum}',
    path: '/admin/backzettel/{datum}',
    beschreibung: 'Backzettel eines Tages mit Mengen und Freigabe',
    suchwoerter: ['backzettel', 'backplan', 'mengen', 'freigabe'],
    params: { datum: 'datum' },
    anker: [],
  },
  {
    id: 'backliste',
    label: 'Backliste {datum}',
    path: '/admin/backzettel/{datum}/backen',
    beschreibung: 'Backliste eines Tages zum Abhaken',
    suchwoerter: ['backliste', 'backen', 'abhaken'],
    params: { datum: 'datum' },
    anker: [],
  },
  {
    id: 'vorbestellungen',
    label: 'Vorbestellungen',
    path: '/admin/preorders',
    beschreibung: 'Alle Vorbestellungen suchen, erfassen und nachsehen',
    suchwoerter: ['vorbestellung', 'bestellung', 'bestellungen', 'kunden'],
    params: {},
    anker: ['vorbestellungen-liste'],
  },
  {
    id: 'vorbestellungen_tag',
    label: 'Vorbestellungen am {datum}',
    path: '/admin/preorders/tag',
    query: { date: 'datum' },
    beschreibung: 'Summen der Vorbestellungen je Produkt für einen Abholtag',
    suchwoerter: ['vorbestellung', 'summen', 'abholtag', 'tagesübersicht'],
    params: { datum: 'datum' },
    anker: ['vorbestellungen-summen'],
  },
  {
    id: 'abholliste',
    label: 'Abholliste',
    path: '/admin/preorders/abholliste',
    beschreibung: 'Übergabe der Vorbestellungen im Laden, zum Drucken',
    suchwoerter: ['abholliste', 'abholung', 'übergabe', 'drucken'],
    params: {},
    anker: [],
  },
  {
    id: 'whatsapp_eingang',
    label: 'WhatsApp-Eingang',
    path: '/admin/preorders/eingang',
    beschreibung: 'Bestellwünsche aus WhatsApp, noch nicht übernommen',
    suchwoerter: ['whatsapp', 'eingang', 'nachrichten', 'bestellwunsch'],
    params: {},
    anker: ['eingang-offen'],
  },
  {
    id: 'rest_zaehlen',
    label: 'Rest am Abend zählen',
    path: '/admin/rest',
    beschreibung: 'Zählung bei Ladenschluss eintragen',
    suchwoerter: ['rest', 'zählen', 'ladenschluss', 'übrig'],
    params: {},
    anker: [],
  },
  {
    id: 'rest_auswertung',
    label: 'Rest-Auswertung',
    path: '/admin/rest/auswertung',
    beschreibung: 'Wie viel am Abend übrig blieb, je Posten',
    suchwoerter: ['rest', 'restquote', 'übrig', 'auswertung', 'retoure'],
    params: {},
    anker: ['rest-auswertung'],
  },
  {
    id: 'abgleich',
    label: 'Abgleich Produktion und Kasse',
    path: '/admin/abgleich',
    beschreibung: 'Gebacken gegen verkauft und Rest: Unterschiede je Posten',
    suchwoerter: ['abgleich', 'differenz', 'produktion', 'gebacken', 'schwund'],
    params: {},
    anker: ['abgleich-posten'],
  },
  {
    id: 'kennzahlen',
    label: 'Kennzahlen der Woche',
    path: '/admin/kennzahlen',
    beschreibung: 'Wochenkennzahlen mit Vorwoche, Trends und Experimenten',
    suchwoerter: ['kennzahlen', 'woche', 'trend', 'experiment', 'vorwoche'],
    params: {},
    anker: ['kennzahlen-kacheln'],
  },
  {
    id: 'dienstplan',
    label: 'Dienstplan',
    path: '/admin/dienstplan',
    query: { woche: 'datum' },
    beschreibung: 'Schichten, Urlaub und wer gerade im Laden ist',
    suchwoerter: [
      'dienstplan',
      'schicht',
      'schichten',
      'urlaub',
      'mitarbeiter',
      'personal',
      'anwesend',
      'wer ist da',
    ],
    params: { datum: 'datum' },
    optional: ['datum'],
    anker: ['wer-ist-da'],
  },
  {
    id: 'finanzen',
    label: 'Finanzen',
    path: '/admin/finance',
    beschreibung: 'Einnahmen und Ausgaben, Übersicht über mehrere Monate',
    suchwoerter: ['finanzen', 'einnahmen', 'ausgaben', 'konto', 'bank'],
    params: {},
    anker: ['finanzen-kennzahlen'],
  },
  {
    id: 'finanzen_monat',
    label: 'Finanzen {monat}',
    path: '/admin/finance/monat/{monat}',
    beschreibung: 'Monatsanalyse: Einnahmen und Ausgaben eines Monats',
    suchwoerter: [
      'finanzen',
      'monat',
      'einnahmen',
      'ausgaben',
      'monatsanalyse',
    ],
    params: { monat: 'monat' },
    anker: ['finanzen-monat-kennzahlen'],
  },
  {
    id: 'produkte',
    label: 'Produkte',
    path: '/admin/products',
    beschreibung: 'Sortiment und Preise',
    suchwoerter: ['produkte', 'sortiment', 'preise', 'artikel', 'preisliste'],
    params: {},
    anker: [],
  },
  {
    id: 'rezepte',
    label: 'Rezepte',
    path: '/admin/rezepte',
    beschreibung: 'Rezepte nachschlagen und ändern',
    suchwoerter: ['rezepte', 'rezept', 'zutaten', 'teig'],
    params: {},
    anker: [],
  },
  {
    id: 'hilfe',
    label: 'Hilfe',
    path: '/admin/hilfe',
    beschreibung: 'Anleitungen und Vordrucke',
    suchwoerter: ['hilfe', 'anleitung', 'vordruck', 'wie geht'],
    params: {},
    anker: [],
  },
])

const ZIEL_IDS = ZIELE.map((ziel) => ziel.id)

function findZiel(id) {
  return ZIELE.find((ziel) => ziel.id === id) || null
}

/** Formatiert JJJJ-MM-TT als `TT.MM.`, JJJJ-MM als `MM/JJJJ` - nur für Beschriftungen. */
function shortLabel(type, value) {
  if (type === 'datum') return `${value.slice(8, 10)}.${value.slice(5, 7)}.`
  return `${value.slice(5, 7)}/${value.slice(0, 4)}`
}

/**
 * Baut den Sprung: `{ ok: true, id, label, url, anker }` oder
 * `{ ok: false, reason }`. `params` sind die Werte je Parametername
 * (`{ datum: '2026-12-14' }`), `anker` ein Anker aus der Liste des Ziels
 * (Standard: der erste). Unbekannte ID, fehlender oder ungültiger Parameter,
 * unbekannter Anker = `ok: false`.
 */
function buildZielUrl(id, params = {}, anker = null) {
  const ziel = findZiel(id)
  if (!ziel) return { ok: false, reason: 'unknown_target' }
  const given = params && typeof params === 'object' ? params : {}
  for (const key of Object.keys(given)) {
    if (!(key in ziel.params)) return { ok: false, reason: 'unknown_param' }
  }
  const values = {}
  for (const [name, type] of Object.entries(ziel.params)) {
    const value = given[name]
    if (value === undefined || value === null || value === '') {
      if ((ziel.optional || []).includes(name)) continue
      return { ok: false, reason: 'missing_param' }
    }
    if (typeof value !== 'string' || !PARAM_TYPES[type](value))
      return { ok: false, reason: 'invalid_param' }
    values[name] = value
  }
  let chosen = null
  if (anker !== null && anker !== undefined && anker !== '') {
    if (!ziel.anker.includes(anker))
      return { ok: false, reason: 'unknown_anchor' }
    chosen = anker
  } else if (ziel.anker.length > 0) {
    chosen = ziel.anker[0]
  }
  let path = ziel.path
  for (const name of Object.keys(ziel.params)) {
    if (!path.includes(`{${name}}`)) continue
    if (values[name] === undefined)
      return { ok: false, reason: 'missing_param' }
    path = path.replace(`{${name}}`, values[name])
  }
  const query = []
  for (const [key, name] of Object.entries(ziel.query || {})) {
    if (values[name] !== undefined) query.push(`${key}=${values[name]}`)
  }
  if (chosen) query.push(`assist=${chosen}`)
  let label = ziel.label
  for (const [name, type] of Object.entries(ziel.params)) {
    if (values[name] !== undefined)
      label = label.replace(`{${name}}`, shortLabel(type, values[name]))
  }
  label = label.replace(/\s*\{[a-z]+\}/g, '')
  return {
    ok: true,
    id: ziel.id,
    label,
    url: query.length ? `${path}?${query.join('&')}` : path,
    anker: chosen,
  }
}

/**
 * Gehört `url` (`/pfad?x=y&assist=anker`) zu einem Ziel der Tabelle - Pfad,
 * Parameter, Suchparameter und Anker? Die Verwaltung prüft damit jeden Sprung
 * noch einmal, bevor sie den Knopf zeigt oder springt (Antwort der API gilt
 * nicht als vertrauenswürdig). Gibt `{ ok, id, anker }` zurück.
 */
function matchZielUrl(url) {
  if (typeof url !== 'string' || url.length > 300 || !url.startsWith('/'))
    return { ok: false }
  const [path, query = '', ...rest] = url.split('?')
  if (rest.length > 0 || url.includes('#') || /[\s\\%]/.test(url))
    return { ok: false }
  const pairs = query === '' ? [] : query.split('&')
  const found = {}
  for (const pair of pairs) {
    const eq = pair.indexOf('=')
    if (eq <= 0) return { ok: false }
    const key = pair.slice(0, eq)
    if (key in found) return { ok: false }
    found[key] = pair.slice(eq + 1)
  }
  for (const ziel of ZIELE) {
    const names = []
    const pattern = ziel.path.replace(/\{([a-z]+)\}/g, (_all, name) => {
      names.push(name)
      return '([^/?#]+)'
    })
    const match = new RegExp(`^${pattern}$`).exec(path)
    if (!match) continue
    const params = {}
    names.forEach((name, index) => {
      params[name] = match[index + 1]
    })
    const queryKeys = Object.keys(ziel.query || {})
    for (const key of Object.keys(found)) {
      if (key !== 'assist' && !queryKeys.includes(key)) return { ok: false }
    }
    for (const [key, name] of Object.entries(ziel.query || {})) {
      if (key in found) params[name] = found[key]
    }
    const built = buildZielUrl(ziel.id, params, found.assist ?? null)
    if (built.ok && built.url === url)
      return { ok: true, id: ziel.id, anker: built.anker }
    return { ok: false }
  }
  return { ok: false }
}

const STOPWORDS = new Set([
  'wie',
  'viele',
  'viel',
  'was',
  'wer',
  'wo',
  'wann',
  'ist',
  'sind',
  'die',
  'der',
  'das',
  'den',
  'dem',
  'und',
  'oder',
  'ich',
  'kann',
  'gibt',
  'mir',
  'mein',
  'meine',
  'zeig',
  'zeige',
  'bitte',
  'heute',
  'gestern',
  'mal',
  'von',
  'mit',
  'fuer',
  'auf',
  'den',
  'ein',
  'eine',
  'einen',
  'nach',
  'noch',
  'schon',
  'gibt',
])

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
}

/**
 * Seitensuche ohne Modell: Label, Beschreibung und Suchwörter. Ziele mit
 * Pflichtparameter (Datum, Monat) kommen nicht vor - die Suche kennt keine
 * Werte. Höchstens `limit` Treffer, bester zuerst; ohne Treffer eine leere Liste.
 */
function searchZiele(query, limit = 5) {
  const words = normalize(query)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !STOPWORDS.has(word))
  if (words.length === 0) return []
  const scored = []
  for (const ziel of ZIELE) {
    const required = Object.keys(ziel.params).filter(
      (name) => !(ziel.optional || []).includes(name)
    )
    if (required.length > 0) continue
    const label = normalize(ziel.label)
    const keywords = ziel.suchwoerter.map(normalize)
    const description = normalize(ziel.beschreibung)
    let score = 0
    for (const word of words) {
      if (label.includes(word)) score += 3
      if (keywords.some((k) => k.includes(word) || word.includes(k))) score += 2
      if (description.includes(word)) score += 1
    }
    if (score > 0) scored.push({ ziel, score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limit).map(({ ziel }) => {
    const built = buildZielUrl(ziel.id, {})
    return {
      id: ziel.id,
      label: built.ok ? built.label : ziel.label,
      beschreibung: ziel.beschreibung,
      url: built.ok ? built.url : ziel.path,
      anker: built.ok ? built.anker : null,
    }
  })
}

module.exports = {
  ZIELE,
  ZIEL_IDS,
  PARAM_TYPES,
  isRealDate,
  findZiel,
  buildZielUrl,
  matchZielUrl,
  searchZiele,
}
