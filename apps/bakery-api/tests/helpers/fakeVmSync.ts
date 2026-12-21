/**
 * Attrappe der VM nach dem Vertrag des Abgleichs (`extern-sync.core.js`,
 * `docs/api/extern-sync.md`) für die Tests der Box (TASK-111 T3a). Sie hält das,
 * was die echte VM-App hält (Karten, Bestellungen, Snapshots, Stände), prüft jede
 * Anfrage mit denselben Funktionen wie die VM (Signatur, Nonce, Körper-Hash,
 * Schemas) und signiert ihre Antworten mit der Instanz. Sobald `createVmApp()`
 * (T2) auf `main` liegt, kann der Integrationstest sie dagegen tauschen.
 * Synthetische Daten.
 */
import { createHash, generateKeyPairSync, KeyObject, randomBytes } from 'crypto'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../../src/services/extern-sync.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const kartenCore = require('../../src/services/kundenkarte.core')

export interface FakeBestellung {
  uid: string
  kartennummer: string
  bestellId: string
  reference: string
  eingabe: Record<string, unknown> | null
  eingegangenAm: string
  quittiert: boolean
  ergebnis?: string
}

export interface FakeKarte {
  kartennummer: string
  geheimnisHash: string
  qrSchluessel: string
  erstelltAm: string
  quittiert: boolean
}

const b64 = (n: number) => randomBytes(n).toString('base64url')

export class FakeVm {
  readonly vmKeys = generateKeyPairSync('ed25519')
  /** Der neue Schlüssel der VM (Rotation, `extern-vm-neu.pub`). */
  readonly vmKeysNeu = generateKeyPairSync('ed25519')
  /** Antworten mit dem neuen Schlüssel signieren. */
  signiereMitNeu = false
  /** `dateien()` schreibt auch `extern-vm-neu.pub`. */
  neuePubSchreiben = false
  /** `hallo` meldet `wartend` immer als 0 (eine VM, die lügt). */
  wartendLuegt = false
  /** `PUT /karten` antwortet signiert, aber mit unlesbarem Inhalt. */
  kartenAntwortKaputt = false
  /** Anfragen an diesen Pfad (Ende) bekommen einen signierten 500. */
  fehlerPfad: string | null = null
  readonly boxKeys = generateKeyPairSync('ed25519')
  instanz = b64(16)
  karten: FakeKarte[] = []
  boxKarten = new Map<string, Record<string, unknown>>()
  stand = new Map<
    string,
    { zustand: unknown; status: string; version: string }
  >()
  bestellungen: FakeBestellung[] = []
  status = new Map<string, Record<string, unknown>>()
  snapshots: Record<string, { version: string; daten: unknown }> = {}
  nonces = new Set<string>()
  /** Jede Anfrage: Methode, Pfad ohne Query, Status. */
  requests: Array<{ methode: string; pfad: string; status: number }> = []
  bodies: Array<{ pfad: string; body: unknown }> = []
  /** Antworten falsch signieren (anderer Schlüssel). */
  falscheSignatur = false
  /** Die nächste Bestellungs-Quittung „geht verloren“ (wird nicht verbucht). */
  quittungVerlieren = false
  vollabgleichNoetig = false
  ereignisse = {
    eingang_voll: 0,
    heute_nicht_online: 0,
    nicht_bereit: 0,
    signatur_abgewiesen: 0,
  }
  uhrVersatzS = 0
  /** Die Uhr der VM (ms); Tests mit gestellter Uhr der Box setzen sie mit. */
  uhr: () => number = () => Date.now()
  freierPlatzMb = 5000
  /** Nur für `redirect`-Test: Antwort mit 302. */
  umleiten = false
  /** Nächste Anfrage: Fehler mit diesem Status, **signiert** (wie die echte VM). */
  naechsterFehler: number | null = null
  /** Nächste Anfrage: Fehler mit diesem Status **ohne** Signatur (Zwischenstation). */
  naechsterFehlerUnsigniert: number | null = null
  /** Nächste Antwort: Körper nach dem Signieren verändern. */
  koerperVerfaelschen = false
  /** Nächste Antwort: die zuletzt gesendete Antwort (alte Nonce) noch einmal. */
  antwortWiederholen = false
  private letzteAntwort: {
    status: number
    headers: Record<string, string>
    text: string
  } | null = null

  /** Schlüsseldateien für `loadExternSyncConfig` (PEM, in einem Temp-Ordner). */
  dateien(): { keyFile: string; vmPubFile: string; vmPubNeuFile: string } {
    const dir = mkdtempSync(join(tmpdir(), 'extern-sync-'))
    const pem = (k: KeyObject, art: 'private' | 'public') =>
      k.export({ type: art === 'private' ? 'pkcs8' : 'spki', format: 'pem' })
    const keyFile = join(dir, 'extern-sync.key')
    const vmPubFile = join(dir, 'extern-vm.pub')
    writeFileSync(keyFile, pem(this.boxKeys.privateKey, 'private'), {
      mode: 0o600,
    })
    writeFileSync(vmPubFile, pem(this.vmKeys.publicKey, 'public'))
    const vmPubNeuFile = join(dir, 'extern-vm-neu.pub')
    if (this.neuePubSchreiben) {
      writeFileSync(vmPubNeuFile, pem(this.vmKeysNeu.publicKey, 'public'))
    }
    return { keyFile, vmPubFile, vmPubNeuFile }
  }

  /** Die VM-Datenbank ist neu (Neuaufbau): neue Instanz, nichts mehr da. */
  zuruecksetzen(): void {
    this.instanz = b64(16)
    this.karten = []
    this.boxKarten = new Map()
    this.stand = new Map()
    this.bestellungen = []
    this.status = new Map()
    this.snapshots = {}
    this.vollabgleichNoetig = true
  }

  neueKarte(nummer?: string): FakeKarte {
    const kartennummer =
      nummer ??
      Array.from({ length: 6 }, () => {
        const a = (kartenCore.ALPHABET as string).replace('Z', '')
        return a[Math.floor(Math.random() * a.length)]
      }).join('')
    const karte: FakeKarte = {
      kartennummer,
      geheimnisHash: createHash('sha256').update(b64(32)).digest('hex'),
      qrSchluessel: b64(32),
      erstelltAm: new Date().toISOString(),
      quittiert: false,
    }
    this.karten.push(karte)
    return karte
  }

  bestelle(
    kartennummer: string,
    eingabe: Record<string, unknown> | null,
    extra: Partial<FakeBestellung> = {}
  ): FakeBestellung {
    const b: FakeBestellung = {
      uid: b64(16),
      kartennummer,
      bestellId: b64(9),
      reference: `A-${Array.from(
        { length: 4 },
        () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]
      ).join('')}`,
      eingabe,
      eingegangenAm: new Date().toISOString(),
      quittiert: false,
      ...extra,
    }
    this.bestellungen.push(b)
    return b
  }

  private kennt(nr: string): boolean {
    return (
      this.karten.some((k) => k.kartennummer === nr) || this.boxKarten.has(nr)
    )
  }

  /** `fetch`-Ersatz für `ExternSyncDeps.fetch`. */
  fetch = async (
    input: URL | string | Request,
    init?: RequestInit
  ): Promise<Response> => {
    if (init?.redirect !== 'error') throw new Error('redirect muss error sein')
    const url = new URL(typeof input === 'string' ? input : String(input))
    const methode = String(init?.method ?? 'GET')
    const pfad = url.pathname + url.search
    const headers: Record<string, string> = {}
    for (const [k, v] of Object.entries(
      (init?.headers ?? {}) as Record<string, string>
    )) {
      headers[k.toLowerCase()] = v
    }
    const bytes = init?.body
      ? Buffer.from(init.body as Uint8Array)
      : Buffer.alloc(0)
    const jetztS = Math.floor(this.uhr() / 1000) + this.uhrVersatzS
    const pruef = core.pruefeAnfrage({
      headers,
      methode,
      pfad,
      jetztS,
      schluessel: [this.boxKeys.publicKey],
    })
    const nonce = headers['x-bakery-nonce']
    if (
      !pruef.ok ||
      this.nonces.has(nonce) ||
      !core.pruefeKoerperHash(pruef.value.inhalt, core.inhaltHash(bytes))
    ) {
      this.ereignisse.signatur_abgewiesen += 1
      this.requests.push({ methode, pfad: url.pathname, status: 401 })
      return this.antworten(nonce ?? '', 401, {
        success: false,
        error: 'unauthorized',
      })
    }
    this.nonces.add(nonce)
    if (this.naechsterFehlerUnsigniert !== null) {
      const status = this.naechsterFehlerUnsigniert
      this.naechsterFehlerUnsigniert = null
      this.requests.push({ methode, pfad: url.pathname, status })
      return new Response('{"success":false}', {
        status,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (this.naechsterFehler !== null) {
      const status = this.naechsterFehler
      this.naechsterFehler = null
      this.requests.push({ methode, pfad: url.pathname, status })
      return this.antworten(nonce, status, { success: false })
    }
    if (this.fehlerPfad && url.pathname.endsWith(this.fehlerPfad)) {
      this.requests.push({ methode, pfad: url.pathname, status: 500 })
      return this.antworten(nonce, 500, { success: false })
    }
    if (this.antwortWiederholen && this.letzteAntwort) {
      this.antwortWiederholen = false
      const a = this.letzteAntwort
      this.requests.push({ methode, pfad: url.pathname, status: a.status })
      return new Response(a.text, { status: a.status, headers: a.headers })
    }
    const body = bytes.length ? JSON.parse(bytes.toString('utf8')) : undefined
    if (body !== undefined) this.bodies.push({ pfad: url.pathname, body })
    const antwort = this.route(methode, url, body)
    this.requests.push({ methode, pfad: url.pathname, status: antwort.status })
    return this.antworten(nonce, antwort.status, antwort.body)
  }

  private antworten(nonce: string, status: number, body: unknown): Response {
    if (this.umleiten) {
      throw new TypeError('redirect')
    }
    const text = JSON.stringify(body)
    const key = this.falscheSignatur
      ? generateKeyPairSync('ed25519').privateKey
      : this.signiereMitNeu
      ? this.vmKeysNeu.privateKey
      : this.vmKeys.privateKey
    const sig = core.signiere(
      key,
      core.signaturText('antwort', {
        nonce,
        status,
        instanz: this.instanz,
        inhalt: core.inhaltHash(Buffer.from(text, 'utf8')),
      })
    )
    const headers = {
      'content-type': 'application/json',
      'x-bakery-instanz': this.instanz,
      'x-bakery-signatur': sig,
    }
    this.letzteAntwort = { status, headers, text }
    let gesendet = text
    if (this.koerperVerfaelschen) {
      this.koerperVerfaelschen = false
      gesendet = text.replace(/"/, '"x')
    }
    return new Response(gesendet, { status, headers })
  }

  private route(
    methode: string,
    url: URL,
    body: any // eslint-disable-line @typescript-eslint/no-explicit-any
  ): { status: number; body: unknown } {
    const pfad = url.pathname.replace(core.SYNC_PFAD, '')
    const q = Object.fromEntries(url.searchParams)
    const ok = (b: unknown) => ({ status: 200, body: b })
    const bad = { status: 400, body: { success: false, error: 'invalid' } }
    if (methode === 'POST' && pfad === '/hallo') {
      const warten = this.bestellungen.filter((b) => !b.quittiert)
      const out = {
        instanz: this.instanz,
        zeit: new Date(this.uhr() + this.uhrVersatzS * 1000).toISOString(),
        versionen: {
          sortiment: this.snapshots['sortiment']?.version ?? null,
          zeiten: this.snapshots['zeiten']?.version ?? null,
          kundenkarte: this.snapshots['kundenkarte']?.version ?? null,
        },
        wartend: this.wartendLuegt
          ? { karten: 0, bestellungen: 0 }
          : {
              karten: this.karten.filter((k) => !k.quittiert).length,
              bestellungen: warten.length,
            },
        aeltesteWartendeAm: warten[0]?.eingegangenAm ?? null,
        freierPlatzMb: this.freierPlatzMb,
        medien: { anzahl: 0, belegtMb: 0 },
        vollabgleichNoetig: this.vollabgleichNoetig,
        ereignisse: { ...this.ereignisse },
      }
      this.ereignisse = {
        eingang_voll: 0,
        heute_nicht_online: 0,
        nicht_bereit: 0,
        signatur_abgewiesen: 0,
      }
      return ok(out)
    }
    const snap = /^\/snapshot\/(\w+)$/.exec(pfad)
    if (methode === 'PUT' && snap) {
      const r = core.pruefeSnapshot(snap[1], body)
      if (!r.ok) return bad
      this.snapshots[snap[1]] = {
        version: r.value.version,
        daten: r.value.daten,
      }
      return ok({ ok: true, version: r.value.version })
    }
    if (methode === 'GET' && pfad === '/karten/neu') {
      const a = core.pruefeAbholenAbfrage('karten', q)
      if (!a.ok) return bad
      return ok({
        karten: this.karten
          .filter((k) => !k.quittiert)
          .slice(0, a.value.limit)
          .map(({ quittiert: _q, ...k }) => k), // eslint-disable-line @typescript-eslint/no-unused-vars
      })
    }
    if (methode === 'POST' && pfad === '/karten/neu/quittung') {
      const r = core.pruefeNachricht('kartenQuittungAnfrage', body)
      if (!r.ok) return bad
      let n = 0
      for (const nr of r.value.kartennummern) {
        const k = this.karten.find((x) => x.kartennummer === nr)
        if (k) {
          k.quittiert = true
          n += 1
        }
      }
      return ok({ ok: true, anzahl: n })
    }
    if (methode === 'GET' && pfad === '/bestellungen/neu') {
      const a = core.pruefeAbholenAbfrage('bestellungen', q)
      if (!a.ok) return bad
      return ok({
        bestellungen: this.bestellungen
          .filter((b) => !b.quittiert)
          .slice(0, a.value.limit)
          .map(({ quittiert: _q, ergebnis: _e, ...b }) => b), // eslint-disable-line @typescript-eslint/no-unused-vars
      })
    }
    if (methode === 'POST' && pfad === '/bestellungen/quittung') {
      const r = core.pruefeNachricht('bestellungenQuittungAnfrage', body)
      if (!r.ok) return bad
      if (this.quittungVerlieren) {
        this.quittungVerlieren = false
        return ok({ ok: true, anzahl: 0 })
      }
      let n = 0
      for (const qt of r.value.quittungen) {
        const b = this.bestellungen.find((x) => x.uid === qt.uid)
        if (b) {
          b.quittiert = true
          b.ergebnis = qt.ergebnis
          n += 1
        }
      }
      return ok({ ok: true, anzahl: n })
    }
    if (methode === 'PUT' && pfad === '/karten/register') {
      const r = core.pruefeRegisterAnfrage(body)
      if (!r.ok) return bad
      const ergebnisse: unknown[] = []
      for (const g of r.value.gueltig) {
        const z = g.value
        const da = this.karten.find((k) => k.kartennummer === z.kartennummer)
        const box = this.boxKarten.get(z.kartennummer)
        let ergebnis = 'angelegt'
        if (da) {
          ergebnis =
            da.geheimnisHash === z.geheimnisHash ? 'bestaetigt' : 'abweichend'
        } else if (box) {
          ergebnis = 'bestaetigt'
        } else {
          this.boxKarten.set(z.kartennummer, z)
        }
        ergebnisse.push({
          index: g.index,
          kartennummer: z.kartennummer,
          ergebnis,
        })
      }
      for (const u of r.value.ungueltig) {
        ergebnisse.push({
          index: u.index,
          kartennummer: u.schluessel,
          ergebnis: 'ungueltig',
        })
      }
      this.vollabgleichNoetig = false
      return ok({ ergebnisse })
    }
    if (methode === 'PUT' && pfad === '/karten') {
      const r = core.pruefeKartenAnfrage(body)
      if (!r.ok) return bad
      if (this.kartenAntwortKaputt) return ok({ ergebnisse: 'kaputt' })
      const ergebnisse: unknown[] = []
      for (const g of r.value.gueltig) {
        const z = g.value
        if (!this.kennt(z.kartennummer)) {
          ergebnisse.push({
            index: g.index,
            kartennummer: z.kartennummer,
            ergebnis: 'unbekannt',
          })
          continue
        }
        this.stand.set(z.kartennummer, {
          zustand: z.zustand,
          status: z.status,
          version: z.version,
        })
        ergebnisse.push({
          index: g.index,
          kartennummer: z.kartennummer,
          ergebnis: 'ok',
        })
      }
      for (const u of r.value.ungueltig) {
        ergebnisse.push({
          index: u.index,
          kartennummer: u.schluessel,
          ergebnis: 'ungueltig',
        })
      }
      return ok({ ergebnisse })
    }
    if (methode === 'PUT' && pfad === '/bestellungen/status') {
      const r = core.pruefeStatusAnfrage(body)
      if (!r.ok) return bad
      const ergebnisse: unknown[] = []
      for (const g of r.value.gueltig) {
        const z = g.value
        const b = this.bestellungen.find((x) => x.uid === z.uid)
        let ergebnis = 'ok'
        if (z.instanz !== this.instanz) ergebnis = 'abweichend'
        else if (!b) ergebnis = 'unbekannt'
        else if (
          b.kartennummer !== z.kartennummer ||
          b.bestellId !== z.bestellId
        )
          ergebnis = 'abweichend'
        else if (z.geloescht) {
          this.status.delete(z.uid)
          this.bestellungen = this.bestellungen.filter((x) => x.uid !== z.uid)
          ergebnis = 'geloescht'
        } else this.status.set(z.uid, z)
        ergebnisse.push({ index: g.index, uid: z.uid, ergebnis })
      }
      for (const u of r.value.ungueltig) {
        ergebnisse.push({
          index: u.index,
          uid: u.schluessel,
          ergebnis: 'ungueltig',
        })
      }
      return ok({ ergebnisse })
    }
    if (methode === 'GET' && pfad === '/stand') {
      const a = core.pruefeStandAbfrage(q)
      if (!a.ok) return bad
      if (a.value.art === 'karten') {
        return ok({
          art: 'karten',
          eintraege: [...this.stand].map(([kartennummer, v]) => ({
            kartennummer,
            version: v.version,
          })),
          weiter: null,
        })
      }
      return ok({
        art: 'bestellungen',
        eintraege: [...this.status].map(([uid, v]) => ({
          uid,
          version: v['version'],
        })),
        weiter: null,
      })
    }
    return { status: 404, body: { success: false } }
  }
}
