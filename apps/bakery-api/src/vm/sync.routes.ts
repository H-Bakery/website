/**
 * `/api/sync/v1/*` (TASK-111 §4): was die Box aufruft. Nur die Box ruft, die
 * VM antwortet; den Vertrag (Schemas, Signatur-Text, Grenzen) liefert
 * `services/extern-sync.core.js`, beschrieben in `docs/api/extern-sync.md`.
 *
 * **Reihenfolge ist Sicherheit (§4.2):**
 * 1. Signatur, Zeit und Nonce nur aus den **Kopfzeilen** - kein Byte des
 *    Körpers ist bis hier gelesen (ein Fremder lässt die VM nichts puffern);
 *    jeder Fehler antwortet gleich `401 unauthorized`, ohne Grund.
 * 2. Erst dann der Körper als **Strom** mit Größengrenze; der SHA-256 wird
 *    mitgerechnet und am Ende mit `X-Bakery-Inhalt` verglichen (sonst 400).
 * 3. **Jede** Antwort danach ist mit dem Schlüssel der VM signiert und nennt die
 *    Instanz (`X-Bakery-Instanz`, `X-Bakery-Signatur`).
 *
 * Keine Personendaten im Log: `[sync] METHODE ROUTE - STATUS - n Einträge`.
 */
import { createHash, KeyObject } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { Request, RequestHandler, Response, Router } from 'express'
import { ipKeyGenerator } from 'express-rate-limit'
import { Op, UniqueConstraintError } from 'sequelize'

import type { ExternAuthService } from '../services/extern-auth.service'
import type { VmContext } from './context'
import { istFehler } from './medien'
import type { VmMedien } from './medien'

/* eslint-disable @typescript-eslint/no-var-requires */
const sync = require('../services/extern-sync.core')
/* eslint-enable @typescript-eslint/no-var-requires */

const NONCE_FORM = /^[A-Za-z0-9_-]{22}$/
const NULL_VERSION = '0'.repeat(64)
const SIGNATUR_FEHLER_FENSTER_MS = 60_000
/** Körper von Aufrufen ohne Nutzlast (`fertig`, `DELETE`, `GET`): höchstens so viel. */
const LEER_MAX_BYTES = 1024

export interface SyncRouterOptions {
  ctx: VmContext
  auth: ExternAuthService
  medien: VmMedien
  /** Öffentliche Schlüssel der Box (`box.pub`, ggf. ein noch gültiges `box-neu.pub`). */
  boxKeys: () => KeyObject[]
  /** Privater Schlüssel der VM für die Antwortsignatur. */
  vmKey: KeyObject
  /** Falsche Signaturen je IP und Minute, danach 429 (Standard 30). */
  signaturFehlerProMinute?: number
  /** Log-Zeile je Aufruf (Standard `console.log`/`console.error`). */
  log?: (line: string, fehler: boolean) => void
}

type BodyKind = 'json' | 'leer' | 'roh'

interface Antwort {
  status: number
  body: unknown
  /** Anzahl der Einträge fürs Log (ohne Inhalte). */
  eintraege?: number
}

type Handler = (req: Request, json: unknown) => Promise<Antwort> | Antwort

const sha256 = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex')

function ok(body: unknown, eintraege?: number): Antwort {
  return { status: 200, body, eintraege }
}

function fehler(status: number, error: string, message: string): Antwort {
  return { status, body: { success: false, error, message } }
}

const BAD_BODY = (field?: string) =>
  fehler(
    400,
    'invalid_body',
    field
      ? `Die Anfrage ist ungültig (Feld ${field}).`
      : 'Die Anfrage ist ungültig.'
  )

export function createSyncRouter(options: SyncRouterOptions): Router {
  const { ctx, auth, medien } = options
  const { models } = ctx
  const router = Router()
  const limit =
    options.signaturFehlerProMinute ?? sync.SIGNATUR_FEHLER_PRO_MINUTE
  const log =
    options.log ??
    ((line: string, schwer: boolean) =>
      schwer ? console.error(line) : console.log(line))

  // ----------------------------------------------- Bremse für falsche Signaturen
  const fehlversuche = new Map<string, { n: number; bis: number }>()
  function fehlversuch(req: Request): boolean {
    const now = Date.now()
    if (fehlversuche.size > 5000) {
      for (const [k, v] of fehlversuche)
        if (v.bis <= now) fehlversuche.delete(k)
      if (fehlversuche.size > 5000) fehlversuche.clear()
    }
    const key = ipKeyGenerator(req.ip ?? 'x')
    let e = fehlversuche.get(key)
    if (!e || e.bis <= now) {
      e = { n: 0, bis: now + SIGNATUR_FEHLER_FENSTER_MS }
      fehlversuche.set(key, e)
    }
    e.n += 1
    return e.n > limit
  }

  async function unauthorized(req: Request, res: Response): Promise<void> {
    ctx.ereignisse.zaehle('signatur_abgewiesen')
    // Wer es zu oft versucht, bekommt 429 statt 401 (nie ein Grund)
    const zuViele = fehlversuch(req)
    // Der Körper wird nicht gelesen: Verbindung danach schließen
    res.setHeader('Connection', 'close')
    if (zuViele) res.setHeader('Retry-After', '60')
    await antworten(
      req,
      res,
      zuViele
        ? fehler(429, 'too_many_requests', 'Zu viele Anfragen.')
        : fehler(401, 'unauthorized', 'Bitte melden Sie sich an.'),
      '(anmeldung)'
    )
  }

  // -------------------------------------------- Schritt 1: nur Kopfzeilen
  const authentisieren: RequestHandler = async (req, res, next) => {
    try {
      let geprueft: { ok: boolean; value?: any }
      try {
        geprueft = sync.pruefeAnfrage({
          headers: req.headers,
          methode: req.method,
          pfad: req.originalUrl,
          jetztS: Math.floor(ctx.now().getTime() / 1000),
          schluessel: options.boxKeys(),
        })
      } catch {
        // Fehler bei der Prüfung selbst: auch dann ohne Grund
        geprueft = { ok: false }
      }
      if (!geprueft.ok) {
        await unauthorized(req, res)
        return
      }
      try {
        await models.VmNonce.create({
          nonce: geprueft.value.nonce,
          behaltenBis: geprueft.value.behaltenBis,
        })
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          await unauthorized(req, res)
          return
        }
        // Datenbankfehler ist kein Anmeldefehler: signiertes 5xx, damit die Box neu versucht
        console.error(
          `[sync] Fehler ${
            (error as Error | null)?.name ?? 'Error'
          } bei der Nonce`
        )
        res.locals['sync'] = geprueft.value
        await antworten(
          req,
          res,
          fehler(503, 'nicht_bereit', 'Gerade nicht erreichbar.'),
          '(anmeldung)'
        )
        return
      }
      res.locals['sync'] = geprueft.value
      next()
    } catch {
      // Antworten selbst gescheitert (z. B. Instanz nicht lesbar): Verbindung kappen
      res.destroy()
    }
  }
  router.use(authentisieren)

  // ------------------------------------------------- Antwort, signiert
  async function antworten(
    req: Request,
    res: Response,
    a: Antwort,
    name: string
  ): Promise<void> {
    const bytes = Buffer.from(JSON.stringify(a.body), 'utf8')
    const instanz = await ctx.instanz()
    // Auch Antworten auf nicht prüfbare Anfragen sind signiert, gebunden an die
    // Nonce, die die Anfrage trug (die Box verwirft Antworten ohne Signatur).
    // Ohne lesbare Nonce lässt sich nichts binden: dann unsigniert.
    const nonceKopf = req.headers['x-bakery-nonce']
    const nonce =
      (res.locals['sync'] as { nonce: string } | undefined)?.nonce ??
      (typeof nonceKopf === 'string' && NONCE_FORM.test(nonceKopf)
        ? nonceKopf
        : null)
    res.status(a.status)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (nonce) {
      res.setHeader('X-Bakery-Instanz', instanz)
      res.setHeader(
        'X-Bakery-Signatur',
        sync.signiere(
          options.vmKey,
          sync.signaturText('antwort', {
            nonce,
            status: a.status,
            instanz,
            inhalt: sync.inhaltHash(bytes),
          })
        )
      )
    }
    if (a.status === 413) res.setHeader('Connection', 'close')
    res.send(bytes)
    log(
      `[sync] ${req.method} ${name} - ${a.status}${
        a.eintraege !== undefined ? ` - ${a.eintraege} Einträge` : ''
      }`,
      a.status >= 500
    )
  }

  // -------------------------------------------- Schritt 2: Körper als Strom
  type Koerper =
    | { ok: true; bytes: Buffer; hash: string }
    | { ok: false; status: 413 | 'abgebrochen' }
  const istKoerper = (k: Koerper): k is Extract<Koerper, { ok: true }> =>
    k.ok === true

  async function leseKoerper(req: Request, maxBytes: number): Promise<Koerper> {
    const laenge = Number(req.headers['content-length'])
    if (Number.isFinite(laenge) && laenge > maxBytes) {
      return { ok: false, status: 413 }
    }
    const teile: Buffer[] = []
    let n = 0
    try {
      for await (const chunk of req) {
        const b = chunk as Buffer
        n += b.length
        if (n > maxBytes) return { ok: false, status: 413 }
        teile.push(b)
      }
    } catch {
      return { ok: false, status: 'abgebrochen' }
    }
    const bytes = Buffer.concat(teile)
    return { ok: true, bytes, hash: sha256(bytes) }
  }

  /** Eine Route: Körper nach `kind` lesen und prüfen, Handler rufen, signiert antworten. */
  function route(
    name: string,
    kind: BodyKind,
    handler: Handler
  ): RequestHandler {
    return async (req, res) => {
      try {
        let json: unknown = null
        if (kind !== 'roh') {
          const max =
            kind === 'json' ? (sync.JSON_MAX_BYTES as number) : LEER_MAX_BYTES
          const body = await leseKoerper(req, max)
          if (!istKoerper(body)) {
            if (body.status === 'abgebrochen') return
            await antworten(
              req,
              res,
              fehler(413, 'payload_too_large', 'Die Anfrage ist zu groß.'),
              name
            )
            return
          }
          const inhalt = (res.locals['sync'] as { inhalt: string }).inhalt
          if (!sync.pruefeKoerperHash(inhalt, body.hash)) {
            await antworten(req, res, BAD_BODY(), name)
            return
          }
          if (kind === 'json') {
            try {
              json = JSON.parse(body.bytes.toString('utf8'))
            } catch {
              await antworten(req, res, BAD_BODY(), name)
              return
            }
          }
        }
        await antworten(req, res, await handler(req, json), name)
      } catch (error) {
        console.error(
          `[sync] Fehler ${
            (error as Error | null)?.name ?? 'Error'
          } bei ${name}`
        )
        if (!res.headersSent) {
          await antworten(
            req,
            res,
            fehler(500, 'internal_error', 'Interner Serverfehler.'),
            name
          ).catch(() => undefined)
        }
      }
    }
  }

  const berlin = () => ctx.now()

  // ======================================================= 1. POST /hallo
  router.post(
    '/hallo',
    route('/hallo', 'json', async (_req, body) => {
      const geprueft = sync.pruefeNachricht('halloAnfrage', body)
      if (!geprueft.ok) return BAD_BODY(geprueft.field)
      const now = berlin()
      await ctx.setHalloAt(now)
      const snaps = await models.VmSnapshot.findAll()
      const versionen: Record<string, string | null> = {
        sortiment: null,
        zeiten: null,
        kundenkarte: null,
      }
      for (const s of snaps) versionen[s.art] = s.version
      const wartendeKarten = await models.VmKarte.count({
        where: { boxQuittiertAt: null },
      })
      const wartendeBestellungen = await models.VmBestellung.count({
        where: { boxQuittiertAt: null },
      })
      const [aeltesteKarte, aeltesteBestellung] = await Promise.all([
        models.VmKarte.findOne({
          where: { boxQuittiertAt: null },
          order: [['erstelltAt', 'ASC']],
        }),
        models.VmBestellung.findOne({
          where: { boxQuittiertAt: null },
          order: [['eingegangenAt', 'ASC']],
        }),
      ])
      const zeiten = [
        aeltesteKarte?.erstelltAt,
        aeltesteBestellung?.eingegangenAt,
      ]
        .filter((z): z is Date => Boolean(z))
        .map((z) => new Date(z).getTime())
      const aeltesteWartendeAm = zeiten.length
        ? new Date(Math.min(...zeiten)).toISOString()
        : null
      const register = await models.VmMeta.findByPk('register_erhalten_at')
      let freierPlatzMb = 0
      try {
        const st = await fs.promises.statfs(
          path.resolve(ctx.settings.medienDir)
        )
        freierPlatzMb = Math.floor((st.bavail * st.bsize) / (1024 * 1024))
      } catch {
        try {
          const st = await fs.promises.statfs(
            path.dirname(path.resolve(ctx.settings.medienDir))
          )
          freierPlatzMb = Math.floor((st.bavail * st.bsize) / (1024 * 1024))
        } catch {
          freierPlatzMb = 0
        }
      }
      const antwort = {
        instanz: await ctx.instanz(),
        zeit: now.toISOString(),
        versionen,
        wartend: { karten: wartendeKarten, bestellungen: wartendeBestellungen },
        aeltesteWartendeAm,
        freierPlatzMb,
        medien: await medien.statistik(),
        vollabgleichNoetig: !register,
        ereignisse: await ctx.ereignisse.melden(),
      }
      return ok(antwort)
    })
  )

  // ============================================ 2. PUT /snapshot/:art
  router.put(
    '/snapshot/:art',
    route('/snapshot/:art', 'json', async (req, body) => {
      const geprueft = sync.pruefeSnapshot(String(req.params['art']), body)
      if (!geprueft.ok) return BAD_BODY(geprueft.field)
      const { art, version, daten } = geprueft.value as {
        art: 'sortiment' | 'zeiten' | 'kundenkarte'
        version: string
        daten: Record<string, unknown>
      }
      // Positivliste noch einmal (doppelt hält besser, §1.2)
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const publicCore = require('../services/extern-public.core')
      let gespeichert: Record<string, unknown> = daten
      if (art === 'sortiment') {
        gespeichert = {
          produkte: publicCore.publicAssortment(daten['produkte'] as unknown[]),
        }
      } else if (art === 'zeiten') {
        gespeichert = {
          ...daten,
          zeiten: publicCore.publicOpeningHours(daten['zeiten']),
        }
      }
      await models.VmSnapshot.upsert({
        art,
        version,
        datenJson: JSON.stringify(gespeichert),
        erhaltenAt: ctx.now(),
      })
      return ok({ ok: true, version })
    })
  )

  // ======================================= 3. Karten abholen + quittieren
  router.get(
    '/karten/neu',
    route('/karten/neu', 'leer', async (req) => {
      const q = sync.pruefeAbholenAbfrage('karten', req.query)
      if (!q.ok) return BAD_BODY(q.field)
      const rows = await models.VmKarte.findAll({
        where: { boxQuittiertAt: null },
        order: [['id', 'ASC']],
        limit: q.value.limit,
      })
      const karten = rows.map((k) => ({
        kartennummer: k.kartenNummer,
        geheimnisHash: k.geheimnisHash,
        qrSchluessel: k.qrSchluessel,
        erstelltAm: new Date(k.erstelltAt).toISOString(),
      }))
      return ok({ karten }, karten.length)
    })
  )
  router.post(
    '/karten/neu/quittung',
    route('/karten/neu/quittung', 'json', async (_req, body) => {
      const g = sync.pruefeNachricht('kartenQuittungAnfrage', body)
      if (!g.ok) return BAD_BODY(g.field)
      const nummern = g.value.kartennummern as string[]
      const [, bekannt] = await Promise.all([
        models.VmKarte.update(
          { boxQuittiertAt: ctx.now() },
          { where: { kartenNummer: nummern, boxQuittiertAt: null } }
        ),
        models.VmKarte.count({ where: { kartenNummer: nummern } }),
      ])
      return ok({ ok: true, anzahl: bekannt }, nummern.length)
    })
  )

  // ================================== 4. Bestellungen abholen + quittieren
  router.get(
    '/bestellungen/neu',
    route('/bestellungen/neu', 'leer', async (req) => {
      const q = sync.pruefeAbholenAbfrage('bestellungen', req.query)
      if (!q.ok) return BAD_BODY(q.field)
      const rows = await models.VmBestellung.findAll({
        where: { boxQuittiertAt: null },
        order: [['id', 'ASC']],
        limit: q.value.limit,
      })
      const karten = new Map(
        (
          await models.VmKarte.findAll({
            where: { id: rows.map((r) => r.karteId) },
          })
        ).map((k) => [k.id, k.kartenNummer])
      )
      const bestellungen = rows.flatMap((r) => {
        const nummer = karten.get(r.karteId)
        if (!nummer) return []
        let eingabe: unknown = null
        try {
          eingabe = r.eingabeJson ? JSON.parse(r.eingabeJson) : null
        } catch {
          eingabe = null
        }
        return [
          {
            uid: r.uid,
            kartennummer: nummer,
            bestellId: r.bestellId,
            reference: r.reference,
            eingabe,
            eingegangenAm: new Date(r.eingegangenAt).toISOString(),
          },
        ]
      })
      return ok({ bestellungen }, bestellungen.length)
    })
  )
  router.post(
    '/bestellungen/quittung',
    route('/bestellungen/quittung', 'json', async (_req, body) => {
      const g = sync.pruefeNachricht('bestellungenQuittungAnfrage', body)
      if (!g.ok) return BAD_BODY(g.field)
      let anzahl = 0
      for (const q of g.value.quittungen as Array<{
        uid: string
        kartennummer: string
        bestellId: string
        ergebnis: 'eingang' | 'ungueltig'
        reference: string | null
      }>) {
        const row = await models.VmBestellung.findOne({ where: { uid: q.uid } })
        if (!row) continue
        const karte = await models.VmKarte.findByPk(row.karteId)
        if (
          !karte ||
          karte.kartenNummer !== q.kartennummer ||
          row.bestellId !== q.bestellId
        ) {
          continue
        }
        anzahl += 1
        if (row.boxQuittiertAt) continue // schon quittiert: nichts mehr ändern
        // Name, Telefon und Anmerkung hat die Box jetzt: hier weg (§7)
        const update: Record<string, unknown> = {
          boxQuittiertAt: ctx.now(),
          boxErgebnis: q.ergebnis,
          eingabeJson: null,
        }
        if (q.ergebnis === 'ungueltig') {
          update['status'] = 'abgelehnt'
          update['statusJson'] = JSON.stringify({
            rueckfrage: null,
            bestaetigt: null,
          })
        } else if (q.reference && q.reference !== row.reference) {
          update['reference'] = q.reference
        }
        await row.update(update)
      }
      return ok({ ok: true, anzahl })
    })
  )

  // ======================================================= 5. PUT /karten
  router.put(
    '/karten',
    route('/karten', 'json', async (_req, body) => {
      const g = sync.pruefeKartenAnfrage(body)
      if (!g.ok) return BAD_BODY(g.field)
      const ergebnisse: Array<{
        index: number
        kartennummer: string | null
        ergebnis: 'ok' | 'unbekannt' | 'ungueltig'
      }> = []
      for (const u of g.value.ungueltig as Array<{
        index: number
        schluessel: string | null
      }>) {
        ctx.ereignisse.zaehle('zeile_ungueltig')
        ergebnisse.push({
          index: u.index,
          kartennummer: u.schluessel,
          ergebnis: 'ungueltig',
        })
      }
      for (const { index, value } of g.value.gueltig as Array<{
        index: number
        value: {
          kartennummer: string
          status: 'aktiv' | 'gesperrt'
          zustand: unknown
          version: string
        }
      }>) {
        const karte = await models.VmKarte.findOne({
          where: { kartenNummer: value.kartennummer },
        })
        if (!karte) {
          ergebnisse.push({
            index,
            kartennummer: value.kartennummer,
            ergebnis: 'unbekannt',
          })
          continue
        }
        const gesperrtJetzt =
          value.status === 'gesperrt' && karte.status !== 'gesperrt'
        await ctx.sequelize.transaction(async (transaction) => {
          await karte.update(
            {
              status: value.status,
              zustandJson: JSON.stringify(value.zustand),
              zustandVersion: value.version,
              zustandAt: ctx.now(),
            },
            { transaction }
          )
          // Sperren wirkt sofort: alle Sitzungen der Karte enden (§3.3)
          if (gesperrtJetzt) {
            await auth.revokeAccountSessions(
              'kunde',
              karte.id,
              'gesperrt',
              transaction
            )
          }
        })
        ergebnisse.push({
          index,
          kartennummer: value.kartennummer,
          ergebnis: 'ok',
        })
      }
      ergebnisse.sort((a, b) => a.index - b.index)
      return ok({ ergebnisse }, ergebnisse.length)
    })
  )

  // ============================================== 5b. PUT /karten/register
  router.put(
    '/karten/register',
    route('/karten/register', 'json', async (_req, body) => {
      const g = sync.pruefeRegisterAnfrage(body)
      if (!g.ok) return BAD_BODY(g.field)
      const ergebnisse: Array<{
        index: number
        kartennummer: string | null
        ergebnis:
          | 'angelegt'
          | 'bestaetigt'
          | 'abweichend'
          | 'ersetzt'
          | 'ungueltig'
      }> = []
      for (const u of g.value.ungueltig as Array<{
        index: number
        schluessel: string | null
      }>) {
        ergebnisse.push({
          index: u.index,
          kartennummer: u.schluessel,
          ergebnis: 'ungueltig',
        })
      }
      const ersetzen = g.value.ersetzen as boolean
      for (const { index, value } of g.value.gueltig as Array<{
        index: number
        value: {
          kartennummer: string
          geheimnisHash: string
          qrSchluessel: string
          status: 'aktiv' | 'gesperrt'
        }
      }>) {
        const karte = await models.VmKarte.findOne({
          where: { kartenNummer: value.kartennummer },
        })
        let ergebnis: 'angelegt' | 'bestaetigt' | 'abweichend' | 'ersetzt'
        if (!karte) {
          await models.VmKarte.create({
            kartenNummer: value.kartennummer,
            geheimnisHash: value.geheimnisHash,
            qrSchluessel: value.qrSchluessel,
            status: value.status,
            erstelltAt: ctx.now(),
            boxQuittiertAt: ctx.now(),
          })
          ergebnis = 'angelegt'
        } else {
          const gleich =
            karte.geheimnisHash === value.geheimnisHash &&
            karte.qrSchluessel === value.qrSchluessel
          if (gleich || ersetzen) {
            await ctx.sequelize.transaction(async (transaction) => {
              await karte.update(
                {
                  geheimnisHash: value.geheimnisHash,
                  qrSchluessel: value.qrSchluessel,
                  status: value.status,
                  boxQuittiertAt: karte.boxQuittiertAt ?? ctx.now(),
                },
                { transaction }
              )
              if (value.status === 'gesperrt') {
                await auth.revokeAccountSessions(
                  'kunde',
                  karte.id,
                  'gesperrt',
                  transaction
                )
              }
            })
            ergebnis = gleich ? 'bestaetigt' : 'ersetzt'
          } else {
            ctx.ereignisse.zaehle('register_abweichend')
            ergebnis = 'abweichend'
          }
        }
        ergebnisse.push({
          index,
          kartennummer: value.kartennummer,
          ergebnis,
        })
      }
      await models.VmMeta.upsert({
        key: 'register_erhalten_at',
        value: ctx.now().toISOString(),
      })
      ergebnisse.sort((a, b) => a.index - b.index)
      return ok({ ergebnisse }, ergebnisse.length)
    })
  )

  // ================================== 6. PUT /bestellungen/status
  router.put(
    '/bestellungen/status',
    route('/bestellungen/status', 'json', async (_req, body) => {
      const g = sync.pruefeStatusAnfrage(body)
      if (!g.ok) return BAD_BODY(g.field)
      const instanz = await ctx.instanz()
      type Ergebnis =
        | 'ok'
        | 'abweichend'
        | 'unbekannt'
        | 'geloescht'
        | 'ungueltig'
      const ergebnisse: Array<{
        index: number
        uid: string | null
        ergebnis: Ergebnis
      }> = []
      for (const u of g.value.ungueltig as Array<{
        index: number
        schluessel: string | null
      }>) {
        ctx.ereignisse.zaehle('zeile_ungueltig')
        ergebnisse.push({
          index: u.index,
          uid: u.schluessel,
          ergebnis: 'ungueltig',
        })
      }
      for (const { index, value } of g.value.gueltig as Array<{
        index: number
        value: {
          instanz: string
          uid: string
          kartennummer: string
          bestellId: string
          geloescht?: true
          status?: 'eingegangen' | 'rueckfrage' | 'bestaetigt' | 'abgelehnt'
          rueckfrage?: string | null
          bestaetigt?: unknown
          reference?: string
          version?: string
        }
      }>) {
        const gib = (ergebnis: Ergebnis) =>
          ergebnisse.push({ index, uid: value.uid, ergebnis })
        // fremde Instanz: nichts anfassen (Status alter Bestellungen gehören nicht hierher)
        if (value.instanz !== instanz) {
          ctx.ereignisse.zaehle('status_abweichend')
          gib('abweichend')
          continue
        }
        const row = await models.VmBestellung.findOne({
          where: { uid: value.uid },
        })
        if (!row) {
          gib('unbekannt')
          continue
        }
        const karte = await models.VmKarte.findByPk(row.karteId)
        if (
          !karte ||
          karte.kartenNummer !== value.kartennummer ||
          row.bestellId !== value.bestellId
        ) {
          ctx.ereignisse.zaehle('status_abweichend')
          gib('abweichend')
          continue
        }
        if (value.geloescht) {
          await row.destroy()
          gib('geloescht')
          continue
        }
        await row.update({
          status: value.status,
          statusJson: JSON.stringify({
            rueckfrage: value.rueckfrage ?? null,
            bestaetigt: value.bestaetigt ?? null,
          }),
          statusVersion: value.version,
          reference: value.reference ?? row.reference,
        })
        gib('ok')
      }
      ergebnisse.sort((a, b) => a.index - b.index)
      return ok({ ergebnisse }, ergebnisse.length)
    })
  )

  // ================================================ 7. GET /stand
  router.get(
    '/stand',
    route('/stand', 'leer', async (req) => {
      const q = sync.pruefeStandAbfrage(req.query)
      if (!q.ok) return BAD_BODY(q.field)
      const {
        art,
        nach,
        limit: seite,
      } = q.value as {
        art: 'karten' | 'bestellungen'
        nach: string | null
        limit: number
      }
      if (art === 'karten') {
        const rows = await models.VmKarte.findAll({
          where: nach ? { kartenNummer: { [Op.gt]: nach } } : {},
          order: [['kartenNummer', 'ASC']],
          limit: seite,
        })
        const eintraege = rows.map((k) => ({
          kartennummer: k.kartenNummer,
          version: k.zustandVersion ?? NULL_VERSION,
        }))
        return ok(
          {
            art,
            eintraege,
            weiter:
              eintraege.length === seite
                ? eintraege[eintraege.length - 1].kartennummer
                : null,
          },
          eintraege.length
        )
      }
      const rows = await models.VmBestellung.findAll({
        where: nach ? { uid: { [Op.gt]: nach } } : {},
        order: [['uid', 'ASC']],
        limit: seite,
      })
      const eintraege = rows.map((b) => ({
        uid: b.uid,
        version: b.statusVersion ?? NULL_VERSION,
      }))
      return ok(
        {
          art,
          eintraege,
          weiter:
            eintraege.length === seite
              ? eintraege[eintraege.length - 1].uid
              : null,
        },
        eintraege.length
      )
    })
  )

  // ============================================================ 8. Medien
  router.post(
    '/medien',
    route('/medien', 'json', async (_req, body) => {
      const g = sync.pruefeNachricht('medienAnlegenAnfrage', body)
      if (!g.ok) return BAD_BODY(g.field)
      const r = await medien.anlegen(g.value)
      if (istFehler(r)) {
        if (r.status === 'abgebrochen')
          return fehler(500, 'internal_error', 'Interner Serverfehler.')
        return fehler(r.status, r.error, r.message)
      }
      return ok(r.data)
    })
  )

  router.put('/medien/:id/teil/:n', async (req, res) => {
    const name = '/medien/:id/teil/:n'
    try {
      const inhalt = (res.locals['sync'] as { inhalt: string }).inhalt
      const r = await medien.teil(
        String(req.params['id']),
        String(req.params['n']),
        req,
        inhalt
      )
      if (istFehler(r)) {
        if (r.status === 'abgebrochen') return
        await antworten(req, res, fehler(r.status, r.error, r.message), name)
        return
      }
      await antworten(req, res, ok(r.data), name)
    } catch (error) {
      console.error(
        `[sync] Fehler ${(error as Error | null)?.name ?? 'Error'} bei ${name}`
      )
      if (!res.headersSent) {
        await antworten(
          req,
          res,
          fehler(500, 'internal_error', 'Interner Serverfehler.'),
          name
        ).catch(() => undefined)
      }
    }
  })

  router.post(
    '/medien/:id/fertig',
    route('/medien/:id/fertig', 'leer', async (req) => {
      const id = String(req.params['id'])
      const p = sync.pruefeMedienTeilParameter(id, '0')
      if (!p.ok) return BAD_BODY('id')
      const r = await medien.fertig(id)
      if (istFehler(r)) {
        if (r.status === 'abgebrochen')
          return fehler(500, 'internal_error', 'Interner Serverfehler.')
        return fehler(r.status, r.error, r.message)
      }
      return ok(r.data)
    })
  )

  router.delete(
    '/medien/:id',
    route('/medien/:id', 'leer', async (req) => {
      const id = String(req.params['id'])
      const p = sync.pruefeMedienTeilParameter(id, '0')
      if (!p.ok) return BAD_BODY('id')
      await medien.entfernen(id)
      return ok({ ok: true })
    })
  )

  // Alles andere unter /api/sync/v1 (nach der Anmeldung): signiertes 404
  router.use(
    route('(unbekannt)', 'leer', async () =>
      fehler(404, 'not_found', 'Unbekannter Endpunkt.')
    )
  )
  return router
}
