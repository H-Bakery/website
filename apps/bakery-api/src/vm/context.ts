/**
 * Gemeinsamer Zustand der VM-App (TASK-111): Datenbank, Modelle, Uhr,
 * Einstellungen, Ereigniszähler. Wird einmal in `createVmApp()` gebaut und an
 * Store, Abgleich-Router, Medien und Aufräumen gereicht. Kein Import aus den
 * Modellen der Box.
 */
import { QueryTypes, Sequelize } from 'sequelize'

import type { AuditPort } from '../auth/audit'
import type { VmModels } from './db/models'

/* eslint-disable @typescript-eslint/no-var-requires */
const sync = require('../services/extern-sync.core')
const waCore = require('../services/whatsapp-antworten.core')
/* eslint-enable @typescript-eslint/no-var-requires */

export interface VmSettings {
  /** Absoluter Ordner für Medien-Dateien und Teile im Aufbau. */
  medienDir: string
  /** `EXTERN_BASIS_URL` (https, ohne Pfad): Präfix der Medien-Links. */
  basisUrl: string
  /** Ohne gültiges `hallo` so lange: keine Bestellungen für heute (§5.3). */
  boxStillMin: number
  /** Sortiment älter als so viele Tage: keine Bestellungen mehr (§4.4). */
  snapshotMaxAlterTage: number
  /** Obergrenze aller Medien zusammen (MiB). */
  medienMaxMb: number
  /** Gültigkeit eines Medien-Links (Minuten). */
  medienTtlMin: number
}

export function defaultSettings(
  overrides: Partial<VmSettings> & { medienDir: string; basisUrl: string }
): VmSettings {
  return {
    boxStillMin: sync.BOX_STILL_MIN,
    snapshotMaxAlterTage: sync.SNAPSHOT_MAX_ALTER_TAGE,
    medienMaxMb: sync.MEDIEN_MAX_MB,
    medienTtlMin: sync.MEDIEN_TTL_MIN,
    ...overrides,
  }
}

/** Zähler in `hallo.ereignisse` (Design §4.7). Andere Arten bleiben nur auf der VM. */
export const HALLO_EREIGNISSE = [
  'eingang_voll',
  'heute_nicht_online',
  'nicht_bereit',
  'signatur_abgewiesen',
] as const
export type HalloEreignis = (typeof HALLO_EREIGNISSE)[number]

/**
 * Ereignisse ohne Personendaten (Art, Tag, Anzahl). Gezählt wird im
 * Arbeitsspeicher und gesammelt geschrieben (`flush`): ein Angreifer mit
 * falschen Signaturen löst so keinen Schreibzugriff je Anfrage aus.
 */
export class Ereignisse {
  private pending = new Map<string, number>()

  constructor(
    private readonly sequelize: Sequelize,
    private readonly now: () => Date
  ) {}

  /** Art: kleine Buchstaben, Ziffern, `_` - höchstens 40 Zeichen. */
  zaehle(art: string, anzahl = 1): void {
    const key = String(art)
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 40)
    this.pending.set(key, (this.pending.get(key) ?? 0) + anzahl)
  }

  async flush(): Promise<void> {
    if (this.pending.size === 0) return
    const batch = this.pending
    this.pending = new Map()
    const tag = this.now().toISOString().slice(0, 10)
    try {
      for (const [art, anzahl] of batch) {
        await this.sequelize.query(
          'INSERT INTO vm_ereignisse (art, tag, anzahl, gemeldet) VALUES (?, ?, ?, 0) ' +
            'ON CONFLICT(art, tag) DO UPDATE SET anzahl = anzahl + excluded.anzahl',
          { replacements: [art, tag, anzahl] }
        )
      }
    } catch (error) {
      // Zähler dürfen nie etwas kaputt machen; Zahlen zurück in den Speicher
      for (const [art, anzahl] of batch) this.zaehle(art, anzahl)
      throw error
    }
  }

  /** Zähler seit dem letzten Abholen (Delta zu `gemeldet`), danach als gemeldet markiert. */
  async melden(): Promise<Record<HalloEreignis, number>> {
    await this.flush().catch(() => undefined)
    const out = Object.fromEntries(
      HALLO_EREIGNISSE.map((a) => [a, 0])
    ) as Record<HalloEreignis, number>
    await this.sequelize.transaction(async (transaction) => {
      const rows = await this.sequelize.query<{
        art: string
        delta: number
      }>(
        'SELECT art, SUM(anzahl - gemeldet) AS delta FROM vm_ereignisse ' +
          'WHERE anzahl > gemeldet GROUP BY art',
        { type: QueryTypes.SELECT, transaction }
      )
      for (const row of rows) {
        if ((HALLO_EREIGNISSE as readonly string[]).includes(row.art)) {
          out[row.art as HalloEreignis] = Number(row.delta)
        }
      }
      await this.sequelize.query(
        'UPDATE vm_ereignisse SET gemeldet = anzahl WHERE anzahl > gemeldet',
        { transaction }
      )
    })
    return out
  }

  async loeschenAelterAls(tage: number): Promise<number> {
    const grenze = new Date(this.now().getTime() - tage * 86_400_000)
      .toISOString()
      .slice(0, 10)
    const [, meta] = (await this.sequelize.query(
      'DELETE FROM vm_ereignisse WHERE tag < ?',
      { replacements: [grenze] }
    )) as [unknown, { changes?: number }]
    return meta?.changes ?? 0
  }
}

export interface VmContext {
  sequelize: Sequelize
  models: VmModels
  settings: VmSettings
  now: () => Date
  ereignisse: Ereignisse
  /** Die Instanz dieser Datenbank (`vm_meta`), einmal gelesen. */
  instanz(): Promise<string>
  /** Zeitpunkt des letzten gültigen `hallo` oder `null`. */
  halloAt(): Promise<Date | null>
  setHalloAt(at: Date): Promise<void>
}

/** Audit-Port der VM: zählt die Aktion, Entität/Id/Daten bleiben draußen (keine Personendaten). */
export function vmAudit(ereignisse: Ereignisse): AuditPort {
  return async (action) => {
    ereignisse.zaehle(`audit_${action}`)
  }
}

export function berlinHeute(at: Date): { date: string; time: string } {
  return waCore.berlinParts(at) as { date: string; time: string }
}

export function createContext(input: {
  sequelize: Sequelize
  models: VmModels
  settings: VmSettings
  now?: () => Date
}): VmContext {
  const now = input.now ?? (() => new Date())
  const { models } = input
  let instanz: Promise<string> | null = null
  let halloCache: Date | null | undefined
  return {
    sequelize: input.sequelize,
    models,
    settings: input.settings,
    now,
    ereignisse: new Ereignisse(input.sequelize, now),
    instanz() {
      instanz ??= models.VmMeta.findByPk('instanz').then(
        (row) => {
          if (!row)
            throw new Error('vm_meta.instanz fehlt: Migrationen laufen lassen')
          return row.value
        },
        (error) => {
          instanz = null // eine abgelehnte Zusage nicht festhalten
          throw error
        }
      )
      return instanz
    },
    async halloAt() {
      if (halloCache === undefined) {
        const row = await models.VmMeta.findByPk('hallo_at')
        halloCache = row ? new Date(row.value) : null
      }
      return halloCache
    },
    async setHalloAt(at) {
      halloCache = at
      await models.VmMeta.upsert({ key: 'hallo_at', value: at.toISOString() })
    },
  }
}
