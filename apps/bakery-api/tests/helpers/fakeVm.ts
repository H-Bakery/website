/**
 * Attrappe der VM-Seite von „Medien für Meta“ (TASK-111 §6): hält Dateien im
 * Speicher und beantwortet die Aufrufe der Box wie `docs/api/extern-sync.md`
 * Abschnitt 8. Ersetzt den signierten Transport; geprüft wird der Körper mit
 * den Schemas des Vertrags (`extern-sync.core.js`).
 */
import * as crypto from 'crypto'

import type {
  MedienAnfrage,
  MedienAntwort,
  MedienTransport,
} from '../../src/services/extern-medien'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../../src/services/extern-sync.core')

export interface FakeVmDatei {
  id: string
  sha256: string
  groesse: number
  teile: number
  mime: string
  /** Teil-Nummer → Bytes. */
  erhalten: Map<number, Buffer>
  url?: string
  token?: string
}

export interface FakeVmOptions {
  basis: string
  now?: () => Date
  /** Gemeinsame Ereignisliste (z. B. mit den Graph-Aufrufen), Einträge `VM <aktion>`. */
  log?: string[]
  /** Vor jedem Teil aufgerufen; wirft = Abbruch mitten im Upload. */
  vorTeil?: (n: number, datei: FakeVmDatei) => void | Promise<void>
  /** Wird nach jedem Aufruf aufgerufen (z. B. die Uhr weiterstellen). */
  nachAufruf?: (req: MedienAnfrage) => void
}

export function createFakeVm(opts: FakeVmOptions) {
  const now = opts.now ?? (() => new Date())
  const log = opts.log ?? []
  const dateien = new Map<string, FakeVmDatei>()
  const antworten: MedienAnfrage[] = []
  /** Jede fertig zusammengesetzte Datei (auch nach dem Löschen), in Reihenfolge. */
  const verlauf: { mime: string; bytes: Buffer; url: string }[] = []
  const ok = (json: unknown, status = 200): MedienAntwort => ({ status, json })

  const transport: MedienTransport = async (req) => {
    antworten.push(req)
    try {
      return await behandle(req)
    } finally {
      opts.nachAufruf?.(req)
    }
  }

  async function behandle(req: MedienAnfrage): Promise<MedienAntwort> {
    const teile = req.pfad.split('/').filter(Boolean) // api sync v1 medien [id [teil n | fertig]]
    const id = teile[4]
    if (req.methode === 'POST' && teile.length === 4) {
      const r = core.pruefeNachricht('medienAnlegenAnfrage', req.json)
      if (!r.ok) return ok({ success: false, error: 'invalid' }, 400)
      const v = r.value
      log.push('VM anlegen')
      const alt = [...dateien.values()].find(
        (d) => d.sha256 === v.sha256 && d.url
      )
      if (alt) {
        return ok({
          id: alt.id,
          url: alt.url,
          gueltigBis: new Date(now().getTime() + 3600_000).toISOString(),
        })
      }
      const neu: FakeVmDatei = {
        id: crypto.randomBytes(16).toString('base64url'),
        sha256: v.sha256,
        groesse: v.groesse,
        teile: v.teile,
        mime: v.mime,
        erhalten: new Map(),
      }
      dateien.set(neu.id, neu)
      return ok({ id: neu.id })
    }
    const datei = id ? dateien.get(id) : undefined
    if (!datei) return ok({ success: false, error: 'not_found' }, 404)
    if (req.methode === 'PUT' && teile[5] === 'teil') {
      const p = core.pruefeMedienTeilParameter(id, teile[6], datei.teile)
      if (!p.ok || !req.body) return ok({ success: false }, 400)
      if (req.body.length > core.MEDIEN_TEIL_MAX_BYTES) {
        return ok({ success: false }, 413)
      }
      await opts.vorTeil?.(p.value.n, datei)
      log.push(`VM teil ${p.value.n}`)
      datei.erhalten.set(p.value.n, Buffer.from(req.body))
      return ok({ ok: true })
    }
    if (req.methode === 'POST' && teile[5] === 'fertig') {
      const alle = Buffer.concat(
        [...Array(datei.teile).keys()].map(
          (n) => datei.erhalten.get(n) ?? Buffer.alloc(0)
        )
      )
      if (
        alle.length !== datei.groesse ||
        crypto.createHash('sha256').update(alle).digest('hex') !== datei.sha256
      ) {
        return ok({ success: false, error: 'invalid' }, 400)
      }
      log.push('VM fertig')
      datei.token = crypto.randomBytes(32).toString('base64url')
      datei.url = `${opts.basis}/api/extern/medien/${datei.token}`
      verlauf.push({ mime: datei.mime, bytes: alle, url: datei.url })
      return ok({
        url: datei.url,
        gueltigBis: new Date(now().getTime() + 3600_000).toISOString(),
      })
    }
    if (req.methode === 'DELETE' && teile.length === 5) {
      log.push('VM löschen')
      dateien.delete(datei.id)
      return ok({ ok: true })
    }
    return ok({ success: false }, 404)
  }

  return { transport, dateien, log, aufrufe: antworten, verlauf }
}
