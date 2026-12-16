#!/usr/bin/env node
// CLI der Video-Vorlagen (TASK-103).
//   node tools/marketing-video/cli.mjs render --vorlage morgengruss --daten x.json --aus out/
//   node tools/marketing-video/cli.mjs pruefen --vorlage morgengruss --daten x.json
//   node tools/marketing-video/cli.mjs vorlagen
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { FORMATE, VORLAGEN, pruefeDaten } from './lib/schema.mjs'
import { ladeDaten, rendereVorlage } from './lib/render.mjs'

const HILFE = `Video-Vorlagen der Bäckerei (HyperFrames)

  render   --vorlage <name> --daten <datei.json> --aus <ordner> [--format 9x16|4x5|beide]
           [--qualitaet draft|looks|delivery] [--workers <n>] [--medien-ordner <ordner>] [--chromium <pfad>] [--klein] [--behalte-projekt]
  pruefen  --vorlage <name> --daten <datei.json>     nur die Daten prüfen
  vorlagen                                           Vorlagen und Felder anzeigen

Vorlagen: ${Object.keys(VORLAGEN).join(', ')}
Ausgabe: <aus>/<vorlage>-<format>.mp4 und .png (Vorschau-Standbild).`

export function hauptprogramm(argv, ausgabe = console) {
  const [befehl, ...rest] = argv
  if (!befehl || befehl === '--help' || befehl === '-h' || befehl === 'help') {
    ausgabe.log(HILFE)
    return 0
  }
  if (befehl === 'vorlagen') {
    for (const [name, v] of Object.entries(VORLAGEN)) {
      ausgabe.log(
        `${name} - ${v.titel} (Standard ${v.standardDauer} s, bis ${v.maxMedien} Medien)`
      )
      for (const [feld, r] of Object.entries(v.felder)) {
        const art =
          r.typ === 'liste'
            ? `Liste ${r.min}-${r.max}: ${Object.keys(r.felder).join(', ')}`
            : `Text bis ${r.max} Zeichen`
        ausgabe.log(
          `    ${feld}${r.pflicht === false ? ' (optional)' : ''}: ${art}`
        )
      }
    }
    return 0
  }
  if (!['render', 'pruefen'].includes(befehl)) {
    ausgabe.error(`Unbekannter Befehl "${befehl}".\n\n${HILFE}`)
    return 2
  }
  let opt
  try {
    opt = parseArgs({
      args: rest,
      options: {
        vorlage: { type: 'string' },
        daten: { type: 'string' },
        aus: { type: 'string' },
        format: { type: 'string', default: 'beide' },
        qualitaet: { type: 'string', default: 'looks' },
        workers: { type: 'string' },
        'medien-ordner': { type: 'string' },
        chromium: { type: 'string' },
        klein: { type: 'boolean', default: false },
        'behalte-projekt': { type: 'boolean', default: false },
      },
    }).values
  } catch (e) {
    ausgabe.error(`${e.message}\n\n${HILFE}`)
    return 2
  }
  if (!opt.vorlage || !opt.daten || (befehl === 'render' && !opt.aus)) {
    ausgabe.error(
      `Es fehlen Angaben: --vorlage, --daten${
        befehl === 'render' ? ', --aus' : ''
      }.\n\n${HILFE}`
    )
    return 2
  }
  const formate = opt.format === 'beide' ? Object.keys(FORMATE) : [opt.format]
  if (formate.some((f) => !FORMATE[f])) {
    ausgabe.error(
      `Unbekanntes Format "${opt.format}". Möglich: ${Object.keys(FORMATE).join(
        ', '
      )}, beide.`
    )
    return 2
  }
  if (!['draft', 'looks', 'delivery'].includes(opt.qualitaet)) {
    ausgabe.error('--qualitaet: draft, looks oder delivery.')
    return 2
  }
  if (opt.workers !== undefined && !/^[1-9]\d?$/.test(opt.workers)) {
    ausgabe.error('--workers: eine ganze Zahl von 1 bis 99.')
    return 2
  }
  try {
    if (befehl === 'pruefen') {
      const { fehler } = pruefeDaten(
        opt.vorlage,
        ladeDaten(opt.daten),
        dirname(resolve(opt.daten)),
        resolve(opt['medien-ordner'] ?? dirname(resolve(opt.daten)))
      )
      if (fehler.length) {
        ausgabe.error(
          `Die Daten sind nicht in Ordnung:\n  - ${fehler.join('\n  - ')}`
        )
        return 1
      }
      ausgabe.log('Daten in Ordnung.')
      return 0
    }
    const erg = rendereVorlage({
      vorlage: opt.vorlage,
      datenDatei: opt.daten,
      aus: resolve(opt.aus),
      formate,
      qualitaet: opt.qualitaet,
      workers: opt.workers,
      klein: opt.klein,
      behalteProjekt: opt['behalte-projekt'],
      log: (m) => ausgabe.log(m),
    })
    for (const e of erg) {
      ausgabe.log(
        `${e.format}: ${e.mp4} (${e.groesseMB} MB, ${
          e.dauer
        } s Video) - Render ${e.sekundenRender.toFixed(
          1
        )} s, Medien ${e.sekundenMedien.toFixed(1)} s; Vorschau ${e.png}`
      )
    }
    return 0
  } catch (e) {
    ausgabe.error(e.message)
    return 1
  }
}

import { fileURLToPath } from 'node:url'
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  process.exitCode = hauptprogramm(process.argv.slice(2))
}
