/**
 * Stand des Abgleichs mit der öffentlichen VM für die Verwaltung (TASK-111 T3b,
 * Design §8.3). Hinter dem Guard der Verwaltung; **keine Kundendaten**: nur
 * Zeiten, Zähler, Codes und feste deutsche Sätze (Kartennummern, Namen und
 * Texte der Kundschaft kommen hier nicht vor).
 *
 *   GET  /api/extern-sync/status   verkauf (inhaber passes)
 *        immer:   { aktiv, laeuft, gestoert, letzterErfolg, hinweis }
 *        inhaber: dazu { letzterFehler, alarme, wartend, aeltesteWartendeAm,
 *                        vm, snapshots, ereignisse, kartenKonflikte }
 *   POST /api/extern-sync/jetzt    inhaber: einen Lauf sofort
 *
 * `aktiv` = `EXTERN_SYNC=an`; `laeuft` = der Abgleich ist wirklich gestartet.
 * Ohne `EXTERN_SYNC=an` ist `aktiv` falsch und die Verwaltung zeigt nichts.
 */
import { Router } from 'express'

import { asyncHandler, requireRole } from '../auth/middleware'
import { loadExternSyncConfig } from '../config/env'
import { externSyncJetzt, externSyncStatus } from '../services/extern-sync'
import { WARTEN_MAX_MIN } from '../services/extern-sync/lauf'
import { sendError } from '../utils/http-error'

export interface ExternSyncRouterOptions {
  /** Uhr (Tests). */
  now?: () => Date
  /** Ist `EXTERN_SYNC` an? Standard: aus der Umgebung. */
  aktiv?: () => boolean
  /** Läuft der Abgleich wirklich? Standard: `externSyncStatus().aktiv` (Tests). */
  laeuft?: () => boolean
}

function uhrzeit(iso: string): string {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

export function createExternSyncRouter(
  options: ExternSyncRouterOptions = {}
): Router {
  const now = options.now ?? (() => new Date())
  const istAktiv =
    options.aktiv ?? (() => loadExternSyncConfig(process.env).aktiv)
  const router = Router()

  router.get(
    '/status',
    requireRole('verkauf'),
    asyncHandler(async (req, res) => {
      const aktiv = istAktiv()
      if (!aktiv) {
        res.json({
          success: true,
          data: {
            aktiv: false,
            laeuft: false,
            gestoert: false,
            letzterErfolg: null,
            hinweis: null,
          },
        })
        return
      }
      const { aktiv: laeuftWirklich, zustand } = await externSyncStatus()
      const laeuft = options.laeuft ? options.laeuft() : laeuftWirklich
      const erfolg = zustand.letzterErfolg
      const alter = erfolg ? now().getTime() - Date.parse(erfolg) : null
      const veraltet = alter !== null && alter > WARTEN_MAX_MIN * 60_000
      const nieGelungen = erfolg === null && zustand.letzterFehler !== null
      const gestoert = !laeuft || veraltet || nieGelungen
      const hinweis = !gestoert
        ? null
        : !laeuft
        ? 'Online-Bestellungen kommen gerade nicht an (der Abgleich ist nicht gestartet).'
        : `Online-Bestellungen kommen gerade nicht an (${
            erfolg
              ? `letzter Abgleich ${uhrzeit(erfolg)}`
              : 'noch kein Abgleich gelungen'
          }).`
      const data: Record<string, unknown> = {
        aktiv: true,
        laeuft,
        gestoert,
        letzterErfolg: erfolg,
        hinweis,
      }
      if (req.user?.role === 'inhaber') {
        data['letzterFehler'] = zustand.letzterFehler
        data['alarme'] = zustand.alarme
          .filter((a) => Date.parse(a.bis) > now().getTime())
          .map((a) => ({ code: a.code, text: a.text }))
        data['wartend'] = zustand.hallo?.wartend ?? null
        data['aeltesteWartendeAm'] = zustand.hallo?.aeltesteWartendeAm ?? null
        data['vm'] = zustand.hallo
          ? {
              freierPlatzMb: zustand.hallo.freierPlatzMb,
              medien: zustand.hallo.medien,
              zeit: zustand.hallo.zeit,
            }
          : null
        data['snapshots'] = Object.fromEntries(
          Object.entries(zustand.snapshots).map(([art, s]) => [
            art,
            { gesendetAm: s?.gesendetAm ?? null },
          ])
        )
        data['ereignisse'] = zustand.ereignisse
        // Nur die Zahl: Kartennummern gehören nicht in die Anzeige
        data['kartenKonflikte'] = zustand.kartenKonflikte.length
      }
      res.json({ success: true, data })
    })
  )

  router.post(
    '/jetzt',
    requireRole('inhaber'),
    asyncHandler(async (_req, res) => {
      if (!istAktiv()) {
        sendError(
          res,
          409,
          'abgleich_aus',
          'Der Abgleich mit dem öffentlichen Server ist nicht eingeschaltet.'
        )
        return
      }
      const r = await externSyncJetzt('bedarf')
      res.json({
        success: true,
        data: {
          gestartet: r.gestartet,
          ok: r.ergebnis?.ok ?? false,
          fehler: r.ergebnis?.fehler ?? null,
        },
      })
    })
  )

  return router
}
