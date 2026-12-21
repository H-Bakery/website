/**
 * Abgleich der Box mit der öffentlichen VM (TASK-111 T3a). Einstieg für
 * `app.ts`/`server.ts` (T3b hängt ihn ein):
 *
 *   const sync = startExternSync({ config: loadExternSyncConfig(), eingang,
 *                                  products: () => hqProducts.service.read.list() })
 *   // sync === null: ausgeschaltet oder ungültig konfiguriert (Warnung ohne Werte)
 *   await externSyncJetzt()      // nach Übernehmen/Rückfrage/Verwerfen/Sperren
 *   await externSyncJetzt('scan') // Scan einer unbekannten Karte (höchstens alle 10 s)
 */
import { ladeSchluesselDateien, SyncError } from './client'
import type { ExternSyncDeps } from './kontext'
import { ExternSync } from './lauf'
import type { LaufErgebnis } from './lauf'
import { ladeZustand } from './zustand'
import type { SyncState } from './zustand'

export { ExternSync } from './lauf'
export type { LaufErgebnis } from './lauf'
export type { ExternSyncDeps } from './kontext'
export type { SyncState } from './zustand'

let aktiv: ExternSync | null = null

/**
 * Startet den Takt, wenn `EXTERN_SYNC=an` und alles gültig ist. Fehlt etwas,
 * startet der Dienst nicht: eine Warnung nennt nur die Variable, nie ihren Wert.
 */
export function startExternSync(deps: ExternSyncDeps): ExternSync | null {
  const log = deps.log ?? console
  const { config } = deps
  if (!config.aktiv) return null
  if (config.fehler.length > 0) {
    for (const f of config.fehler) {
      log.warn(`[WARN] [extern-sync] ${f} Der Abgleich startet nicht.`)
    }
    return null
  }
  try {
    ladeSchluesselDateien(config)
  } catch (error) {
    log.warn(
      `[WARN] [extern-sync] ${
        error instanceof SyncError ? error.message : 'Schlüssel nicht lesbar.'
      } Der Abgleich startet nicht.`
    )
    return null
  }
  if (config.unsicherLokal) {
    log.warn(
      '[WARN] [extern-sync] EXTERN_VM_UNSICHER_LOKAL ist an: unverschlüsselte Verbindung nur für Entwicklung.'
    )
  }
  const sync = new ExternSync(deps)
  sync.start()
  aktiv = sync
  log.info(
    '[INFO] [extern-sync] Abgleich mit dem öffentlichen Server gestartet.'
  )
  return sync
}

/**
 * Hält den Takt an (Tests, Herunterfahren), auch den ersten Lauf nach dem Start.
 * Die Antwort ist fertig, wenn ein laufender Lauf zu Ende ist (höchstens 10 s).
 */
export function stopExternSync(): Promise<void> {
  const sync = aktiv
  aktiv = null
  if (!sync) return Promise.resolve()
  sync.stop()
  return sync.idle()
}

/**
 * Einen Lauf sofort. Ohne gestarteten Abgleich ein No-op (`gestartet: false`):
 * Aufrufer wie „Übernehmen“ müssen den Schalter nicht kennen.
 */
export async function externSyncJetzt(
  grund: 'bedarf' | 'scan' | 'eingang' = 'bedarf'
): Promise<{ gestartet: boolean; ergebnis: LaufErgebnis | null }> {
  if (!aktiv) return { gestartet: false, ergebnis: null }
  return { gestartet: true, ergebnis: await aktiv.jetzt(grund) }
}

/** Zustand für `GET /api/extern-sync/status` (T3b): auch lesbar, wenn der Abgleich aus ist. */
export async function externSyncStatus(): Promise<{
  aktiv: boolean
  zustand: SyncState
}> {
  return { aktiv: aktiv !== null, zustand: await ladeZustand() }
}
