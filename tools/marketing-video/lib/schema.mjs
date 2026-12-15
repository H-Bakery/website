// JSON-Schema der Video-Vorlagen (TASK-103) - bewusst klein und ohne Abhaengigkeit.
// Jede Vorlage hat Felder mit Typ, Pflicht/optional und Maximallaenge (damit nichts aus dem Bild laeuft).
// Alle Texte und Zahlen kommen woertlich aus dem JSON: Es wird nichts berechnet oder formatiert.

import { realpathSync, statSync } from 'node:fs'
import { extname, isAbsolute, resolve, sep } from 'node:path'

export const FORMATE = {
  '9x16': { breite: 1080, hoehe: 1920, name: 'Story/Reel 9:16' },
  '4x5': { breite: 1080, hoehe: 1350, name: 'Feed 4:5' },
}

export const VIDEO_ENDUNGEN = ['.mp4', '.mov', '.m4v', '.webm']
export const BILD_ENDUNGEN = ['.jpg', '.jpeg', '.png', '.webp']

const text = (max, pflicht = true) => ({ typ: 'text', max, pflicht })
const liste = (min, max, felder) => ({ typ: 'liste', min, max, felder })

export const VORLAGEN = {
  morgengruss: {
    titel: 'Morgengruß',
    standardDauer: 10,
    maxMedien: 1,
    felder: {
      titel: text(60), // z. B. "Guten Morgen aus der Backstube"
      datum: text(40), // fertiger Text, z. B. "Dienstag, 16. Dezember"
      untertitel: text(80, false),
    },
  },
  verkaufsstart: {
    titel: 'Verkaufsstart / Heute frisch',
    standardDauer: 14,
    maxMedien: 3,
    felder: {
      titel: text(40), // z. B. "Heute frisch"
      untertitel: text(60, false),
      produkte: liste(1, 5, {
        name: text(36),
        preis: text(16, false), // fertiger Text, z. B. "2,40 €"
      }),
    },
  },
  angebot: {
    titel: 'Angebot',
    standardDauer: 12,
    maxMedien: 1,
    felder: {
      titel: text(30), // z. B. "Angebot der Woche"
      produkt: text(48),
      preis_alt: text(16, false),
      preis_neu: text(16),
      zeitraum: text(48),
      hinweis: text(80, false),
    },
  },
  ausverkauf: {
    titel: 'Ausverkauf',
    standardDauer: 12,
    maxMedien: 1,
    felder: {
      titel: text(30), // z. B. "Ausverkauf"
      frist: text(48), // z. B. "Nur noch heute bis 13 Uhr"
      rabatt: text(12), // z. B. "-30 %"
      reste: liste(1, 5, {
        name: text(36),
        rest: text(20, false), // z. B. "noch 4 Stück"
      }),
      hinweis: text(80, false),
    },
  },
}

const GEMEINSAM = new Set(['medien', 'dauer'])
export const DAUER_MIN = 8
export const DAUER_MAX = 20
export const VON_MAX = 3600

export function medienArt(datei) {
  const e = extname(datei).toLowerCase()
  if (VIDEO_ENDUNGEN.includes(e)) return 'video'
  if (BILD_ENDUNGEN.includes(e)) return 'bild'
  return null
}

// Steuer- und Formatzeichen (auch Bidi-Umschalter und Nullbreiten-Zeichen) koennen Text im Video
// umdrehen oder verstecken: abgelehnt. Erlaubt bleibt nur der Zeilenumbruch.
const VERBOTEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
const anzahlZeichen = (s) => [...s].length

export function normalisiereText(s) {
  return s.replace(/\r\n?|\u0085|\u2028|\u2029/g, '\n')
}

function pruefeText(wert, regel, pfad, fehler) {
  if (typeof wert !== 'string') {
    fehler.push(
      `${pfad}: muss ein Text sein (Anführungszeichen im JSON), nicht ${typeof wert}.`
    )
    return
  }
  if (!wert.trim()) {
    fehler.push(`${pfad}: darf nicht leer sein.`)
    return
  }
  if (VERBOTEN.test(wert.replace(/\n/g, ' '))) {
    fehler.push(
      `${pfad}: enthält Steuer- oder unsichtbare Formatzeichen (z. B. Richtungsumschalter, Nullbreite); bitte entfernen.`
    )
    return
  }
  const n = anzahlZeichen(wert)
  if (n > regel.max) {
    fehler.push(`${pfad}: zu lang (${n} Zeichen, höchstens ${regel.max}).`)
  }
}

// Kopie der Daten mit normalisierten Zeilenumbruechen (Medienpfade bleiben, wie sie sind).
function normalisiereDaten(wert, schluessel = '') {
  if (typeof wert === 'string')
    return schluessel === 'datei' ? wert : normalisiereText(wert)
  if (Array.isArray(wert))
    return wert.map((w) => normalisiereDaten(w, schluessel))
  if (wert && typeof wert === 'object')
    return Object.fromEntries(
      Object.entries(wert).map(([k, w]) => [k, normalisiereDaten(w, k)])
    )
  return wert
}

function pruefeObjekt(obj, felder, pfad, fehler, erlaubtZusatz = new Set()) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    fehler.push(`${pfad}: muss ein Objekt sein.`)
    return
  }
  for (const [name, regel] of Object.entries(felder)) {
    const p = pfad ? `${pfad}.${name}` : name
    const wert = obj[name]
    if (wert === undefined || wert === null) {
      if (regel.pflicht !== false && regel.typ === 'text')
        fehler.push(`${p}: Pflichtfeld fehlt.`)
      if (regel.typ === 'liste')
        fehler.push(
          `${p}: Pflichtfeld fehlt (Liste mit ${regel.min}-${regel.max} Einträgen).`
        )
      continue
    }
    if (regel.typ === 'text') pruefeText(wert, regel, p, fehler)
    else {
      if (!Array.isArray(wert)) {
        fehler.push(`${p}: muss eine Liste sein.`)
        continue
      }
      if (wert.length < regel.min || wert.length > regel.max) {
        fehler.push(
          `${p}: ${wert.length} Einträge, erlaubt sind ${regel.min} bis ${regel.max}.`
        )
      }
      wert.forEach((eintrag, i) =>
        pruefeObjekt(eintrag, regel.felder, `${p}[${i + 1}]`, fehler)
      )
    }
  }
  for (const name of Object.keys(obj)) {
    if (!(name in felder) && !erlaubtZusatz.has(name)) {
      fehler.push(
        `${
          pfad ? pfad + '.' : ''
        }${name}: unbekanntes Feld (Tippfehler?). Erlaubt: ${[
          ...Object.keys(felder),
          ...erlaubtZusatz,
        ].join(', ')}.`
      )
    }
  }
}

// Loest einen Medienpfad innerhalb von medienOrdner auf; bei Fehlern steht die Meldung in fehler.
function medienPfad(medienOrdner, datei, p, fehler) {
  if (isAbsolute(datei) || /^[a-zA-Z]:[\\/]/.test(datei)) {
    fehler.push(
      `${p}.datei: absolute Pfade sind nicht erlaubt, bitte relativ zum Medienordner angeben: ${datei}`
    )
    return null
  }
  if (datei.split(/[\\/]/).includes('..')) {
    fehler.push(
      `${p}.datei: ".." ist nicht erlaubt, die Datei muss im Medienordner liegen: ${datei}`
    )
    return null
  }
  const pfad = resolve(medienOrdner, datei)
  let echt
  let echtOrdner
  try {
    echtOrdner = realpathSync(medienOrdner)
    echt = realpathSync(pfad)
  } catch {
    fehler.push(`${p}.datei: Datei nicht gefunden: ${datei}`)
    return null
  }
  if (!echt.startsWith(echtOrdner + sep)) {
    fehler.push(
      `${p}.datei: liegt (über einen Link) außerhalb des Medienordners: ${datei}`
    )
    return null
  }
  if (!statSync(echt).isFile()) {
    fehler.push(`${p}.datei: Datei nicht gefunden: ${datei}`)
    return null
  }
  return echt
}

// Prueft die Daten einer Vorlage. Gibt { fehler, medien: [{pfad, art, von}], dauer, daten } zurueck
// (daten = Kopie mit normalisierten Zeilenumbruechen).
// Medienpfade sind relativ zu medienOrdner (Standard: Ordner der JSON-Datei); absolute Pfade, `..`
// und Symlinks, die aus dem Ordner hinausfuehren, werden abgelehnt.
export function pruefeDaten(
  vorlage,
  rohDaten,
  basis = process.cwd(),
  medienOrdner = basis
) {
  const daten = normalisiereDaten(rohDaten)
  const def = VORLAGEN[vorlage]
  if (!def) {
    return {
      fehler: [
        `Unbekannte Vorlage "${vorlage}". Möglich: ${Object.keys(VORLAGEN).join(
          ', '
        )}.`,
      ],
      medien: [],
      dauer: 0,
      daten,
    }
  }
  const fehler = []
  pruefeObjekt(daten, def.felder, '', fehler, GEMEINSAM)

  let dauer = def.standardDauer
  if (daten && daten.dauer !== undefined) {
    if (
      typeof daten.dauer !== 'number' ||
      !Number.isFinite(daten.dauer) ||
      daten.dauer < DAUER_MIN ||
      daten.dauer > DAUER_MAX
    ) {
      fehler.push(
        `dauer: Sekunden zwischen ${DAUER_MIN} und ${DAUER_MAX} (Standard ${def.standardDauer}).`
      )
    } else dauer = daten.dauer
  }

  const medien = []
  if (daten && daten.medien !== undefined) {
    if (!Array.isArray(daten.medien))
      fehler.push('medien: muss eine Liste sein.')
    else {
      if (daten.medien.length > def.maxMedien) {
        fehler.push(
          `medien: ${daten.medien.length} Einträge, diese Vorlage nimmt höchstens ${def.maxMedien}.`
        )
      }
      daten.medien.forEach((m, i) => {
        const p = `medien[${i + 1}]`
        const eintrag = typeof m === 'string' ? { datei: m } : m
        if (!eintrag || typeof eintrag.datei !== 'string' || !eintrag.datei) {
          fehler.push(`${p}: braucht "datei" (Pfad zu einem Video oder Bild).`)
          return
        }
        for (const k of Object.keys(eintrag)) {
          if (!['datei', 'von'].includes(k))
            fehler.push(
              `${p}.${k}: unbekanntes Feld. Erlaubt: datei, von (Startsekunde im Video).`
            )
        }
        const art = medienArt(eintrag.datei)
        if (!art) {
          fehler.push(
            `${p}.datei: Dateityp von "${eintrag.datei}" nicht unterstützt (${[
              ...VIDEO_ENDUNGEN,
              ...BILD_ENDUNGEN,
            ].join(' ')}).`
          )
          return
        }
        const pfad = medienPfad(medienOrdner, eintrag.datei, p, fehler)
        if (!pfad) return
        const von = eintrag.von ?? 0
        if (
          typeof von !== 'number' ||
          !Number.isFinite(von) ||
          von < 0 ||
          von > VON_MAX ||
          (art === 'bild' && von !== 0)
        ) {
          fehler.push(
            `${p}.von: Sekunden von 0 bis ${VON_MAX}, nur bei Videos.`
          )
          return
        }
        medien.push({ pfad, art, von })
      })
    }
  }
  return { fehler, medien, dauer, daten }
}
