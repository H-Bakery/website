/** Gemeinsamer Kontext der Schritte eines Laufs (TASK-111 T3a). */
import type { ExternSyncConfig } from '../../config/env'
import type { EingangService } from '../eingang.service'
import type { SyncClient, SyncAntwort } from './client'
import type { SyncState } from './zustand'

export interface ExternSyncLog {
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
}

export interface ExternSyncDeps {
  config: ExternSyncConfig
  eingang: Pick<EingangService, 'ingestVonVm' | 'zeitenFuerVm'>
  /** Der freigegebene hq-Katalog (wie für die Vorbestellungen). */
  products: () => unknown[]
  fetch?: typeof fetch
  now?: () => Date
  log?: ExternSyncLog
}

export interface HalloDaten {
  instanz: string
  zeit: string
  versionen: Record<string, string | null>
  wartend: { karten: number; bestellungen: number }
  aeltesteWartendeAm: string | null
  freierPlatzMb: number
  medien: { anzahl: number; belegtMb: number }
  vollabgleichNoetig: boolean
  ereignisse: {
    eingang_voll: number
    heute_nicht_online: number
    nicht_bereit: number
    signatur_abgewiesen: number
  }
}

export interface LaufKontext {
  deps: ExternSyncDeps
  client: SyncClient
  state: SyncState
  /** Instanz der VM in diesem Lauf (aus der signierten Antwort auf `hallo`). */
  instanz: string
  hallo: HalloDaten
  /** Beginn des Laufs. */
  jetzt: Date
  /** Berliner Datum und Uhrzeit (`HH:MM`) beim Start. */
  heute: string
  uhrzeit: string
  /** Register nötig (Instanzwechsel, leere VM-DB, Karte ohne Gegenstück). */
  registerNoetig: boolean
  /** Alarme dieses Laufs; bleiben nur bis zum nächsten Lauf stehen. */
  alarm: (code: string, text: string, haltbarMs?: number) => void
  anfrage: SyncClient['anfrage']
  /** Nur Zähler, nie Inhalte. */
  log: ExternSyncLog
  /** Neue Karten von der VM in diesem Lauf (der Deckel gilt über alle Aufrufe des Laufs). */
  kartenImLauf: number
  /** Die letzte abgeholte Seite war voll (dann gibt es vielleicht mehr). */
  kartenSeiteVoll: boolean
  /** Eine signierte, aber unlesbare Antwort: `letzterLaufAb` rückt nicht vor. */
  unvollstaendig: boolean
  /** Zähler dieses Laufs (für Tests und das Journal). */
  zaehler: Record<string, number>
}

export type { SyncAntwort }
