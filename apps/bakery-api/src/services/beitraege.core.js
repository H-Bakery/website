/**
 * Beiträge (TASK-101): die reine Logik - Arten, Kanäle, Statusübergänge,
 * Einstellungen, Prüfungen und Medien-Erkennung. Abhängigkeitsfreies CommonJS
 * (Konvention der `*.core.js`); API, Tests und Verwaltung fragen nur hierher.
 *
 * Ein Beitrag ist ein Entwurf für Social-Media-Kanäle. Den Text schreibt der
 * Marketing-Agent (oder eine Person), **freigeben** darf ihn nur ein Mensch
 * mit einer der eingestellten Rollen - der Agent nie.
 *
 *   entwurf ──freigeben──▶ freigegeben ──Job──▶ geplant ──▶ veroeffentlicht
 *      │  ▲                    │                   │  └────▶ fehler ─erneut─▶ freigegeben
 *      │  └──zurueckziehen─────┘                   └ (Job gestorben: Lease → freigegeben)
 *      └──verwerfen──▶ verworfen   (auch aus freigegeben und fehler)
 */

'use strict'

const waCore = require('./whatsapp-antworten.core')

const ARTEN = Object.freeze([
  'morgengruss',
  'verkaufsstart',
  'angebot',
  'ausverkauf',
  'story',
  'sonstiges',
])

const ART_LABELS = Object.freeze({
  morgengruss: 'Morgengruß',
  verkaufsstart: 'Verkaufsstart',
  angebot: 'Angebot des Tages',
  ausverkauf: 'Ausverkauf',
  story: 'Story',
  sonstiges: 'Sonstiges',
})

const KANAELE = Object.freeze(['whatsapp', 'instagram', 'facebook'])

const KANAL_LABELS = Object.freeze({
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
})

const STATUS = Object.freeze([
  'entwurf',
  'freigegeben',
  'geplant',
  'veroeffentlicht',
  'fehler',
  'verworfen',
])

const STATUS_LABELS = Object.freeze({
  entwurf: 'Entwurf',
  freigegeben: 'Freigegeben',
  geplant: 'Wird veröffentlicht',
  veroeffentlicht: 'Veröffentlicht',
  fehler: 'Fehler',
  verworfen: 'Verworfen',
})

/** Aktion → { von: [Status], nach: Status }. `geplant` setzt nur der Job. */
const UEBERGAENGE = Object.freeze({
  freigeben: { von: ['entwurf'], nach: 'freigegeben' },
  zurueckziehen: { von: ['freigegeben'], nach: 'entwurf' },
  verwerfen: { von: ['entwurf', 'freigegeben', 'fehler'], nach: 'verworfen' },
  erneut: { von: ['fehler'], nach: 'freigegeben' },
})

/** Rollen, die überhaupt freigeben können (der Inhaber immer, ohne Einstellung). */
const FREIGABE_WAHL = Object.freeze(['backstube', 'verkauf'])

/** Kanäle, die öffentlich ausgespielt werden (Meta). */
const OEFFENTLICH = Object.freeze(['instagram', 'facebook'])

const LIMITS = Object.freeze({
  /** Bilder werden auf diese Kantenlänge verkleinert. */
  bildKante: 1600,
  bildBytes: 15 * 1024 * 1024,
  videoBytes: 100 * 1024 * 1024,
  videoSekunden: 60,
  textZeichen: 2200,
  titelZeichen: 120,
  notizZeichen: 280,
  medienProBeitrag: 10,
  /** Ein Auftrag, der länger als das in `geplant` hängt, gilt als verloren. */
  leaseMs: 10 * 60 * 1000,
  /** Zeitplan: höchstens so weit voraus. In die Vergangenheit nur bis `veraltetMs`. */
  planVorausTage: 60,
  ausverkaufProdukte: 20,
  /** Ist die geplante Zeit länger her, wird nicht mehr veröffentlicht („abgelaufen“). */
  veraltetMs: 2 * 60 * 60 * 1000,
  /** Automatische Freigabe: nur diese Arten, höchstens so viele je Tag, frühestens so lange nach Anlage. */
  autoArten: Object.freeze(['morgengruss', 'verkaufsstart']),
  autoTageslimit: 5,
  autoWartenMs: 5 * 60 * 1000,
  /** Ein Kanal-Adapter, der länger braucht, gilt als fehlgeschlagen. */
  adapterTimeoutMs: 2 * 60 * 1000,
  /** Offene Anlässe verfallen nach so vielen Tagen. */
  anlassTage: 7,
  /** Medien ohne Beitrag und ohne offenen Anlass werden nach so vielen Tagen gelöscht. */
  medienAufraeumenTage: 14,
  /** Upload je Nutzer und Tag (Bytes). */
  medienTagesBytes: 500 * 1024 * 1024,
  /** Medien des Agenten (gerenderte Videos) je Tag, alle zusammen. */
  agentMedienTagesBytes: 300 * 1024 * 1024,
})

const MEDIEN_TYPEN = Object.freeze({
  'image/jpeg': 'bild',
  'image/png': 'bild',
  'image/webp': 'bild',
  'video/mp4': 'video',
  'video/quicktime': 'video',
})

const MENGEN = Object.freeze(['wenig', 'ausverkauft'])
const MENGE_LABELS = Object.freeze({
  wenig: 'nur noch wenig',
  ausverkauft: 'ausverkauft',
})

const SETTINGS_KEY = 'beitraege_einstellungen'

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// ------------------------------------------------------------ Einstellungen

function defaultSettings() {
  return {
    kanaele: { whatsapp: true, instagram: false, facebook: false },
    // feste Zeit je Art (Berlin), wenn ein Entwurf keinen eigenen Zeitpunkt hat
    zeiten: {
      morgengruss: '06:00',
      verkaufsstart: '07:00',
      angebot: '08:00',
      ausverkauf: null,
      story: null,
      sonstiges: null,
    },
    freigabeRollen: ['backstube', 'verkauf'],
    // Wer Beiträge für Instagram/Facebook (öffentlich) freigeben darf; der
    // Inhaber immer, die anderen nur, wenn er sie hier einträgt.
    freigabeRollenOeffentlich: ['inhaber'],
    // Dürfen Morgengruß/Verkaufsstart ohne Mensch auf die öffentlichen Kanäle?
    autoOeffentlich: { instagram: false, facebook: false },
    freigabeNoetig: {
      morgengruss: true,
      verkaufsstart: true,
      angebot: true,
      ausverkauf: true,
      story: true,
      sonstiges: true,
    },
    aktionen: [],
  }
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

function isRealDay(value) {
  if (typeof value !== 'string' || !DAY.test(value)) return false
  const d = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

function bad(message) {
  return { ok: false, message }
}

/**
 * Prüft und ergänzt eine Einstellung. `raw` darf Teile weglassen (Standard);
 * Unbekanntes in `kanaele`/`zeiten`/`freigabeNoetig` ist ein Fehler.
 */
function normalizeSettings(raw) {
  const out = defaultSettings()
  if (raw === undefined || raw === null) return { ok: true, settings: out }
  if (!isPlainObject(raw)) return bad('Die Einstellungen sind ungültig.')

  if (raw.kanaele !== undefined) {
    if (!isPlainObject(raw.kanaele)) return bad('Die Kanäle sind ungültig.')
    for (const [key, value] of Object.entries(raw.kanaele)) {
      if (!KANAELE.includes(key) || typeof value !== 'boolean') {
        return bad(`Der Kanal „${key}“ ist ungültig.`)
      }
      out.kanaele[key] = value
    }
  }
  if (raw.zeiten !== undefined) {
    if (!isPlainObject(raw.zeiten)) return bad('Die Zeiten sind ungültig.')
    for (const [key, value] of Object.entries(raw.zeiten)) {
      if (!ARTEN.includes(key)) return bad(`Die Art „${key}“ ist unbekannt.`)
      if (value !== null && !(typeof value === 'string' && TIME.test(value))) {
        return bad(`Die Zeit für ${ART_LABELS[key]} ist ungültig (HH:MM).`)
      }
      out.zeiten[key] = value
    }
  }
  if (raw.freigabeRollen !== undefined) {
    if (
      !Array.isArray(raw.freigabeRollen) ||
      raw.freigabeRollen.some((r) => !FREIGABE_WAHL.includes(r))
    ) {
      return bad(
        'Freigeben können Backstube und Verkauf (und immer der Inhaber).'
      )
    }
    out.freigabeRollen = FREIGABE_WAHL.filter((r) =>
      raw.freigabeRollen.includes(r)
    )
  }
  if (raw.freigabeRollenOeffentlich !== undefined) {
    if (
      !Array.isArray(raw.freigabeRollenOeffentlich) ||
      raw.freigabeRollenOeffentlich.some(
        (r) => !['inhaber', ...FREIGABE_WAHL].includes(r)
      )
    ) {
      return bad(
        'Für Instagram und Facebook können Backstube und Verkauf freigeben (und immer der Inhaber).'
      )
    }
    out.freigabeRollenOeffentlich = ['inhaber', ...FREIGABE_WAHL].filter(
      (r) => r === 'inhaber' || raw.freigabeRollenOeffentlich.includes(r)
    )
  }
  if (raw.autoOeffentlich !== undefined) {
    if (!isPlainObject(raw.autoOeffentlich)) {
      return bad('Die Einstellung „automatisch öffentlich“ ist ungültig.')
    }
    for (const [key, value] of Object.entries(raw.autoOeffentlich)) {
      if (!OEFFENTLICH.includes(key) || typeof value !== 'boolean') {
        return bad(`Die Einstellung für „${key}“ ist ungültig.`)
      }
      out.autoOeffentlich[key] = value
    }
  }
  if (raw.freigabeNoetig !== undefined) {
    if (!isPlainObject(raw.freigabeNoetig)) {
      return bad('Die Freigabe-Einstellung ist ungültig.')
    }
    for (const [key, value] of Object.entries(raw.freigabeNoetig)) {
      if (!ARTEN.includes(key) || typeof value !== 'boolean') {
        return bad(`Die Freigabe-Einstellung für „${key}“ ist ungültig.`)
      }
      if (value === false && !LIMITS.autoArten.includes(key)) {
        return bad(
          `Für ${
            ART_LABELS[key]
          } ist die Freigabe immer nötig (ohne Freigabe nur ${LIMITS.autoArten
            .map((a) => ART_LABELS[a])
            .join(' und ')}).`
        )
      }
      out.freigabeNoetig[key] = value
    }
  }
  if (raw.aktionen !== undefined) {
    if (!Array.isArray(raw.aktionen) || raw.aktionen.length > 20) {
      return bad('Es sind höchstens 20 Aktionen möglich.')
    }
    const aktionen = []
    for (const item of raw.aktionen) {
      if (!isPlainObject(item)) return bad('Eine Aktion ist ungültig.')
      const titel = typeof item.titel === 'string' ? item.titel.trim() : ''
      const text = typeof item.text === 'string' ? item.text.trim() : ''
      if (titel === '' || titel.length > 80) {
        return bad('Eine Aktion braucht einen Titel (höchstens 80 Zeichen).')
      }
      if (text.length > 280) {
        return bad('Der Text einer Aktion ist höchstens 280 Zeichen lang.')
      }
      const von = item.von ?? null
      const bis = item.bis ?? null
      for (const day of [von, bis]) {
        if (day !== null && !isRealDay(day)) {
          return bad('Das Datum einer Aktion ist ungültig (JJJJ-MM-TT).')
        }
      }
      if (von && bis && von > bis) {
        return bad('Bei einer Aktion liegt „von“ nach „bis“.')
      }
      aktionen.push({ titel, text, von, bis })
    }
    out.aktionen = aktionen
  }
  return { ok: true, settings: out }
}

/** Aktionen, die an `date` laufen (ohne Datum = immer). */
function aktionenAm(settings, date) {
  return (settings.aktionen || []).filter(
    (a) => (!a.von || a.von <= date) && (!a.bis || a.bis >= date)
  )
}

// ----------------------------------------------------------------- Rollen

/** Darf `role` Beiträge freigeben, ändern und verwerfen? Inhaber immer. */
function canApprove(role, settings) {
  if (role === 'inhaber') return true
  const roles =
    settings && settings.freigabeRollen ? settings.freigabeRollen : []
  if (role === 'backstubenleiter') return roles.includes('backstube')
  return roles.includes(role)
}

/** Darf `role` diesen Beitrag freigeben? Mit Instagram/Facebook gilt die strengere Liste. */
function canApprovePost(role, settings, kanaele) {
  if (!canApprove(role, settings)) return false
  if (!(kanaele || []).some((k) => OEFFENTLICH.includes(k))) return true
  if (role === 'inhaber') return true
  const roles =
    settings && settings.freigabeRollenOeffentlich
      ? settings.freigabeRollenOeffentlich
      : ['inhaber']
  if (role === 'backstubenleiter') return roles.includes('backstube')
  return roles.includes(role)
}

// -------------------------------------------------------- Status & Zeitplan

function transition(status, action) {
  const rule = UEBERGAENGE[action]
  if (!rule) return null
  return rule.von.includes(status) ? rule.nach : null
}

/** Wartet der Beitrag auf den Job und ist seine Zeit da? */
function isDue(beitrag, now) {
  if (beitrag.status !== 'freigegeben') return false
  if (!beitrag.geplantFuer) return true
  return new Date(beitrag.geplantFuer).getTime() <= now.getTime()
}

/** Der Berliner Zeitpunkt `date` `HH:MM` als Date (Sommerzeit-fest). */
function berlinInstant(date, time) {
  const guess = Date.parse(`${date}T${time}:00Z`)
  for (const offsetMinutes of [120, 60]) {
    const t = new Date(guess - offsetMinutes * 60 * 1000)
    const parts = waCore.berlinParts(t)
    if (parts.date === date && parts.time === time) return t
  }
  return new Date(guess - 60 * 60 * 1000)
}

/**
 * Feste Zeit der Art an `date`, oder `null`. Liegt sie schon hinter `now`,
 * wird nie eine vergangene Zeit gesetzt: dann `now` + 5 Minuten.
 */
function defaultPlanTime(settings, art, date, now) {
  const time = settings.zeiten ? settings.zeiten[art] : null
  if (!time) return null
  const t = berlinInstant(date, time)
  if (now && t.getTime() < now.getTime()) {
    return new Date(now.getTime() + LIMITS.autoWartenMs)
  }
  return t
}

/** Ist die geplante Zeit mehr als `veraltetMs` vorbei? */
function isStale(beitrag, now) {
  if (!beitrag.geplantFuer) return false
  return (
    new Date(beitrag.geplantFuer).getTime() < now.getTime() - LIMITS.veraltetMs
  )
}

/**
 * Darf der Beitrag der Art ohne Menschen freigegeben werden? Nur
 * Morgengruß/Verkaufsstart, nur wenn der Inhaber „Freigabe nötig: nein“
 * gewählt hat und nie mit einem Anlass (`anlassId`) und nie mit Medien: nur ein reiner Agent-Text.
 */
function autoFreigabeErlaubt(settings, art, kontext) {
  const k = kontext || {}
  const auto = settings.autoOeffentlich || {}
  return (
    LIMITS.autoArten.includes(art) &&
    settings.freigabeNoetig[art] === false &&
    // nur reine Agent-Texte: ein Anlass (Upload/Meldung von Mitarbeitenden) oder
    // ein Medium bräuchte sonst Inhalte ungesehen im Kanal
    (k.anlassId === null || k.anlassId === undefined) &&
    (!Array.isArray(k.medien) || k.medien.length === 0) &&
    // Öffentliche Kanäle nur, wenn der Inhaber das je Kanal ausdrücklich erlaubt hat.
    (Array.isArray(k.kanaele) ? k.kanaele : [])
      .filter((c) => OEFFENTLICH.includes(c))
      .every((c) => auto[c] === true)
  )
}

function checkPlanTime(value, now) {
  if (value === null) return { ok: true, value: null }
  const t = typeof value === 'string' ? new Date(value) : null
  if (!t || Number.isNaN(t.getTime())) {
    return bad('Der Zeitpunkt ist ungültig.')
  }
  const min = now.getTime() - LIMITS.veraltetMs
  const max = now.getTime() + LIMITS.planVorausTage * 86400000
  if (t.getTime() < min || t.getTime() > max) {
    return bad(
      `Der Zeitpunkt darf höchstens 2 Stunden zurückliegen und höchstens ${LIMITS.planVorausTage} Tage voraus liegen.`
    )
  }
  return { ok: true, value: t }
}

// -------------------------------------------------------- Texte & Entwürfe

// Steuerzeichen außer Zeilenumbruch und Tab raus (Text geht an andere Dienste).
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

function cleanText(value) {
  return String(value).replace(/\r\n?/g, '\n').replace(CONTROL, '').trim()
}

function normalizeKanaele(value) {
  if (!Array.isArray(value) || value.length === 0) {
    return bad('Bitte mindestens einen Kanal angeben.')
  }
  const out = []
  for (const k of value) {
    if (!KANAELE.includes(k)) return bad(`Der Kanal „${k}“ ist unbekannt.`)
    if (!out.includes(k)) out.push(k)
  }
  return { ok: true, value: KANAELE.filter((k) => out.includes(k)) }
}

/** `texte`: je Kanal ein Text; jeder gewählte Kanal braucht einen. */
function normalizeTexte(value, kanaele) {
  if (!isPlainObject(value)) return bad('Bitte einen Text je Kanal angeben.')
  const out = {}
  for (const [key, raw] of Object.entries(value)) {
    if (!KANAELE.includes(key)) return bad(`Der Kanal „${key}“ ist unbekannt.`)
    if (typeof raw !== 'string') return bad('Ein Text ist ungültig.')
    const text = cleanText(raw)
    if (text.length > LIMITS.textZeichen) {
      return bad(`Ein Text ist höchstens ${LIMITS.textZeichen} Zeichen lang.`)
    }
    if (text !== '') out[key] = text
  }
  for (const k of kanaele) {
    if (!out[k]) return bad(`Für ${KANAL_LABELS[k]} fehlt der Text.`)
  }
  // Texte für nicht gewählte Kanäle fallen weg.
  for (const k of Object.keys(out)) if (!kanaele.includes(k)) delete out[k]
  return { ok: true, value: out }
}

function normalizeMedienIds(value) {
  if (value === undefined || value === null) return { ok: true, value: [] }
  if (
    !Array.isArray(value) ||
    value.length > LIMITS.medienProBeitrag ||
    value.some((id) => !Number.isInteger(id) || id <= 0)
  ) {
    return bad(
      `Medien: höchstens ${LIMITS.medienProBeitrag} gültige Kennungen.`
    )
  }
  return { ok: true, value: [...new Set(value)] }
}

function normalizeTitel(value) {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null }
  }
  if (typeof value !== 'string') return bad('Der Titel ist ungültig.')
  const titel = cleanText(value)
  if (titel.length > LIMITS.titelZeichen) {
    return bad(`Der Titel ist höchstens ${LIMITS.titelZeichen} Zeichen lang.`)
  }
  return { ok: true, value: titel || null }
}

// ---------------------------------------------------------- Ausverkauf

/** Prüft die Meldung „Ausverkauf“; `known(id)` liefert den Namen oder `null`. */
function normalizeAusverkauf(body, known) {
  if (!isPlainObject(body)) return bad('Die Meldung ist ungültig.')
  const list = body.produkte
  if (
    !Array.isArray(list) ||
    list.length === 0 ||
    list.length > LIMITS.ausverkaufProdukte
  ) {
    return bad('Bitte mindestens ein Produkt angeben.')
  }
  const produkte = []
  for (const item of list) {
    if (!isPlainObject(item) || typeof item.productId !== 'string') {
      return bad('Ein Produkt ist ungültig.')
    }
    const name = known(item.productId)
    if (!name) return bad('Ein Produkt ist nicht im Sortiment.')
    const menge = item.menge ?? 'ausverkauft'
    if (!MENGEN.includes(menge)) return bad('Die Menge ist ungültig.')
    if (produkte.some((p) => p.productId === item.productId)) continue
    produkte.push({ productId: item.productId, name, menge })
  }
  const ab = body.ab ?? null
  if (ab !== null && !(typeof ab === 'string' && TIME.test(ab))) {
    return bad('Die Uhrzeit ist ungültig (HH:MM).')
  }
  let rabattProzent = body.rabattProzent ?? null
  if (rabattProzent !== null) {
    if (
      !Number.isInteger(rabattProzent) ||
      rabattProzent < 5 ||
      rabattProzent > 70
    ) {
      return bad('Der Rabatt liegt zwischen 5 und 70 Prozent.')
    }
  }
  rabattProzent = rabattProzent === undefined ? null : rabattProzent
  let notiz = null
  if (body.notiz !== undefined && body.notiz !== null) {
    if (typeof body.notiz !== 'string') return bad('Die Notiz ist ungültig.')
    notiz = oneLine(body.notiz).slice(0, LIMITS.notizZeichen) || null
  }
  return { ok: true, value: { produkte, ab, rabattProzent, notiz } }
}

/** Fremdtext: Zeilenumbrüche und Mehrfach-Leerzeichen werden zu einem Leerzeichen. */
function oneLine(value) {
  return cleanText(value)
    .replace(/\s*\n\s*/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
}

function normalizeNotiz(value) {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null }
  }
  if (typeof value !== 'string') return bad('Die Notiz ist ungültig.')
  const notiz = oneLine(value)
  if (notiz.length > LIMITS.notizZeichen) {
    return bad(`Die Notiz ist höchstens ${LIMITS.notizZeichen} Zeichen lang.`)
  }
  return { ok: true, value: notiz || null }
}

// ------------------------------------------------------------ Medien

/** Bildformat an den ersten Bytes (der Header des Clients zählt nicht). */
function detectImage(buffer) {
  if (buffer.length < 12) return null
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    return 'image/png'
  }
  if (
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp'
  }
  return null
}

/** MP4/MOV: beginnt mit einer `ftyp`-Box. */
function isMp4(buffer) {
  return (
    buffer.length > 16 && buffer.subarray(4, 8).toString('latin1') === 'ftyp'
  )
}

/**
 * Dauer in Sekunden aus der `mvhd`-Box (MP4/MOV), oder `null`, wenn sie fehlt
 * oder unlesbar ist. Läuft die Box-Kette ab, ohne zu springen, über die
 * obersten Boxen und `moov`.
 */
function mp4DurationSeconds(buffer) {
  function scan(start, end, depth) {
    let pos = start
    while (pos + 8 <= end) {
      let size = buffer.readUInt32BE(pos)
      const type = buffer.subarray(pos + 4, pos + 8).toString('latin1')
      let header = 8
      if (size === 1) {
        if (pos + 16 > end) return null
        size = Number(buffer.readBigUInt64BE(pos + 8))
        header = 16
      } else if (size === 0) {
        size = end - pos
      }
      if (size < header || pos + size > end) return null
      if (type === 'mvhd') {
        const body = pos + header
        const version = buffer[body]
        if (version === 1) {
          if (body + 32 > end) return null
          const timescale = buffer.readUInt32BE(body + 20)
          const duration = Number(buffer.readBigUInt64BE(body + 24))
          return timescale > 0 ? duration / timescale : null
        }
        if (body + 20 > end) return null
        const timescale = buffer.readUInt32BE(body + 12)
        const duration = buffer.readUInt32BE(body + 16)
        return timescale > 0 ? duration / timescale : null
      }
      if (type === 'moov' && depth < 2) {
        const inner = scan(pos + header, pos + size, depth + 1)
        if (inner !== null) return inner
      }
      pos += size
    }
    return null
  }
  return scan(0, buffer.length, 0)
}

/**
 * Dauer eines MP4/MOV aus einer Datei, ohne sie ganz zu lesen: die obersten
 * Boxen werden über ihre Längen abgelaufen, nur `moov` wird gelesen (höchstens
 * 32 MB). `fs` wird übergeben, damit der Kern ohne Importe auskommt.
 */
function mp4DurationFromFile(fs, file) {
  const fd = fs.openSync(file, 'r')
  try {
    const total = fs.fstatSync(fd).size
    const head = Buffer.alloc(16)
    let pos = 0
    while (pos + 8 <= total) {
      const n = fs.readSync(fd, head, 0, 16, pos)
      if (n < 8) return null
      let size = head.readUInt32BE(0)
      const type = head.subarray(4, 8).toString('latin1')
      let header = 8
      if (size === 1) {
        if (n < 16) return null
        size = Number(head.readBigUInt64BE(8))
        header = 16
      } else if (size === 0) {
        size = total - pos
      }
      if (size < header || pos + size > total) return null
      if (type === 'moov') {
        if (size > 32 * 1024 * 1024) return null
        const box = Buffer.alloc(size)
        fs.readSync(fd, box, 0, size, pos)
        return mp4DurationSeconds(box)
      }
      pos += size
    }
    return null
  } finally {
    fs.closeSync(fd)
  }
}

const MEDIEN_DATEI = /^[a-f0-9-]{36}\.(jpg|png|webp|mp4|mov)$/

module.exports = {
  ARTEN,
  ART_LABELS,
  KANAELE,
  KANAL_LABELS,
  STATUS,
  STATUS_LABELS,
  UEBERGAENGE,
  FREIGABE_WAHL,
  LIMITS,
  MEDIEN_TYPEN,
  MENGEN,
  MENGE_LABELS,
  SETTINGS_KEY,
  MEDIEN_DATEI,
  defaultSettings,
  normalizeSettings,
  aktionenAm,
  canApprove,
  transition,
  isDue,
  berlinInstant,
  defaultPlanTime,
  checkPlanTime,
  cleanText,
  normalizeKanaele,
  normalizeTexte,
  normalizeMedienIds,
  normalizeTitel,
  normalizeNotiz,
  normalizeAusverkauf,
  detectImage,
  isMp4,
  mp4DurationSeconds,
  mp4DurationFromFile,
  isStale,
  autoFreigabeErlaubt,
  canApprovePost,
  OEFFENTLICH,
  isRealDay,
}
