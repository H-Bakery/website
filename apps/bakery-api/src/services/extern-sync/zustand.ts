/**
 * Zustand des Abgleichs (TASK-111 T3a): was die Box über die VM weiß und was sie
 * ihr geschickt hat. Liegt als JSON in `app_settings` (`extern_sync_status`) -
 * keine Personendaten, keine Schlüssel, keine Adressen. Dazu die zwei Dateien,
 * die `health.sh` liest (`extern-sync.ok` / `extern-sync.fehler`, §8.3).
 */
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'

import { AppSetting } from '../../models'
import ExternSyncGesendet from '../../models/ExternSyncGesendet'
import type { SyncArt } from '../../models/ExternSyncGesendet'
import { Op } from 'sequelize'

export const STATUS_KEY = 'extern_sync_status'

export interface SyncAlarm {
  code: string
  text: string
  /** ISO; bis dahin bleibt der Alarm stehen (auch ohne neue Meldung). */
  bis: string
}

export interface EreignisTag {
  tag: string
  eingang_voll: number
  heute_nicht_online: number
  nicht_bereit: number
  signatur_abgewiesen: number
}

export interface SyncState {
  /** Die zuletzt **vollständig** abgeglichene Instanz der VM. */
  instanz: string | null
  /** Instanz, die schon gemeldet wurde, aber noch nicht abgeglichen ist. */
  instanzNeu: string | null
  /** Beginn des letzten vollständig gelungenen Laufs (Kandidaten, §4.5). */
  letzterLaufAb: string | null
  letzterErfolg: string | null
  letzterFehler: { code: string; text: string; at: string } | null
  alarme: SyncAlarm[]
  /** Letztes vollständiges Register an die aktuelle Instanz (höchstens 1/h). */
  registerAt: { instanz: string; at: string } | null
  registerNoetig: boolean
  /** Neue Karten von der VM heute (Deckel 2000/Tag, Berliner Datum). */
  kartenHeute: { tag: string; anzahl: number }
  /** Hart ungültige Bestellungen heute (mehr als 3 → Meldung). */
  ungueltigHeute: { tag: string; anzahl: number }
  /** Berliner Datum des letzten nächtlichen Vollabgleichs (03:15). */
  nachts: string | null
  snapshots: Partial<Record<string, { version: string; gesendetAm: string }>>
  hallo: {
    wartend: { karten: number; bestellungen: number }
    aeltesteWartendeAm: string | null
    freierPlatzMb: number
    medien: { anzahl: number; belegtMb: number }
    zeit: string
  } | null
  ereignisse: EreignisTag[]
  /**
   * Kartennummern, deren Hash auf Box und VM verschieden ist (bis ein Mensch es klärt).
   * `gesehen`: zuletzt von der VM angeboten; nach 7 Tagen ohne Angebot fällt der Eintrag weg.
   */
  kartenKonflikte: Array<{ nummer: string; seit: string; gesehen: string }>
  /** Zu viele Konflikte, um sie alle zu merken: bis zu diesem Zeitpunkt (letzter Überlauf + 7 Tage) ruht der Abgleich von Bestellungen und Ständen ganz. */
  kartenKonflikteUeberlauf: string | null
}

export function leererZustand(): SyncState {
  return {
    instanz: null,
    instanzNeu: null,
    letzterLaufAb: null,
    letzterErfolg: null,
    letzterFehler: null,
    alarme: [],
    registerAt: null,
    registerNoetig: false,
    kartenHeute: { tag: '', anzahl: 0 },
    ungueltigHeute: { tag: '', anzahl: 0 },
    nachts: null,
    snapshots: {},
    hallo: null,
    ereignisse: [],
    kartenKonflikte: [],
    kartenKonflikteUeberlauf: null,
  }
}

export async function ladeZustand(): Promise<SyncState> {
  const row = await AppSetting.findByPk(STATUS_KEY)
  if (!row) return leererZustand()
  try {
    const parsed = JSON.parse(row.value) as Partial<SyncState>
    return { ...leererZustand(), ...parsed }
  } catch {
    return leererZustand()
  }
}

export async function speichereZustand(state: SyncState): Promise<void> {
  await AppSetting.upsert({
    key: STATUS_KEY,
    value: JSON.stringify(state),
    updatedBy: null,
  })
}

// ---------------------------------------------- extern_sync_gesendet

export async function gesendetLaden(
  instanz: string,
  art: SyncArt
): Promise<Map<string, string>> {
  const rows = await ExternSyncGesendet.findAll({ where: { instanz, art } })
  return new Map(rows.map((r) => [r.schluessel, r.version]))
}

export async function gesendetSetzen(
  instanz: string,
  art: SyncArt,
  zeilen: Array<{ schluessel: string; version: string }>,
  jetzt: Date
): Promise<void> {
  for (const z of zeilen) {
    await ExternSyncGesendet.upsert({
      instanz,
      art,
      schluessel: z.schluessel,
      version: z.version,
      gesendetAt: jetzt,
    })
  }
}

export async function gesendetLoeschen(
  instanz: string,
  art: SyncArt,
  schluessel: string[]
): Promise<void> {
  if (schluessel.length === 0) return
  await ExternSyncGesendet.destroy({
    where: { instanz, art, schluessel: { [Op.in]: schluessel } },
  })
}

/** Instanzwechsel: alles, was zu einer **anderen** Instanz gehört, fällt weg. */
export async function gesendetAndereInstanzenLoeschen(
  instanz: string
): Promise<number> {
  return ExternSyncGesendet.destroy({
    where: { instanz: { [Op.ne]: instanz } },
  })
}

// ------------------------------------------------- Dateien für health.sh

function schreibeAtomar(datei: string, text: string): void {
  const tmp = `${datei}.${process.pid}.tmp`
  writeFileSync(tmp, text, { mode: 0o640 })
  renameSync(tmp, datei)
}

/**
 * `extern-sync.ok` (Zeitpunkt des letzten gelungenen Laufs; `health.sh` prüft
 * sein Alter) und `extern-sync.fehler` (ein deutscher Satz je Störung oder
 * Alarm; die Datei fehlt, wenn nichts anliegt). Fehler beim Schreiben sind nie
 * ein Grund, den Abgleich abzubrechen.
 */
export function schreibeStatusDateien(
  dir: string,
  opt: { ok: Date | null; saetze: string[] }
): void {
  try {
    mkdirSync(dir, { recursive: true })
    if (opt.ok)
      schreibeAtomar(join(dir, 'extern-sync.ok'), `${opt.ok.toISOString()}\n`)
    if (opt.saetze.length > 0) {
      schreibeAtomar(
        join(dir, 'extern-sync.fehler'),
        `${opt.saetze.join('\n')}\n`
      )
    } else {
      rmSync(join(dir, 'extern-sync.fehler'), { force: true })
    }
  } catch {
    // Zustandsordner nicht beschreibbar: der Abgleich läuft trotzdem weiter
  }
}
