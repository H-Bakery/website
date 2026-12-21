/**
 * Der Abgleich der Box mit der öffentlichen VM (TASK-111 T3a, Design §4.3).
 *
 * Ein Lauf jede Minute (`EXTERN_SYNC_INTERVALL_S`) und sofort bei Bedarf
 * (`jetzt()`), nie zwei gleichzeitig:
 *   1 hallo  2 Snapshots  3 Karten abholen  (Register)  4 Bestellungen abholen
 *   5 Kartenstände hoch  6 Bestellstatus hoch  7 Ergebnis merken
 * Bricht ein Schritt ab, endet der Lauf; der nächste beginnt wieder bei 1. Alle
 * Schritte sind wiederholbar (Abholen mit Quittung, Hochschicken über Versionen).
 *
 * Die VM kann auf der Box nur **Einträge im Eingang** (geprüft, gedeckelt) und
 * leere Karten anlegen. Ohne `EXTERN_SYNC=an` geht keine einzige Anfrage hinaus.
 * Im Journal stehen nur Zähler und Codes, nie Namen, Telefonnummern oder Texte.
 */
import { audit } from '../../auth/audit'
import { bestellungenAbholen, statusSenden } from './bestellungen'
import {
  SyncClient,
  SyncError,
  FEHLER_TEXTE,
  ladeSchluesselDateien,
} from './client'
import {
  kartenAbholen,
  kartenSenden,
  registerSenden,
  standListe,
} from './karten'
import type {
  ExternSyncDeps,
  ExternSyncLog,
  HalloDaten,
  LaufKontext,
} from './kontext'
import { snapshotsSenden } from './snapshots'
import {
  gesendetAndereInstanzenLoeschen,
  ladeZustand,
  schreibeStatusDateien,
  speichereZustand,
} from './zustand'
import type { SyncState } from './zustand'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('../extern-sync.core')
const waCore = require('../whatsapp-antworten.core')
/* eslint-enable @typescript-eslint/no-var-requires */

export const WARTEN_MAX_MIN = 10
export const FREIER_PLATZ_MIN_MB = 500
const SCAN_MIN_ABSTAND_MS = 10_000
const EREIGNIS_TAGE = 7

export interface LaufErgebnis {
  ok: boolean
  /** Fehlercode, wenn der Lauf abgebrochen ist. */
  fehler: string | null
  zaehler: Record<string, number>
}

const stumm: ExternSyncLog = { info: () => undefined, warn: () => undefined }

export class ExternSync {
  private timer: NodeJS.Timeout | null = null
  private ersterLauf: NodeJS.Timeout | null = null
  private gestoppt = false
  private laeuft: Promise<LaufErgebnis> | null = null
  private folge: Promise<LaufErgebnis> | null = null
  private letzterStart = 0
  private readonly client: SyncClient
  private readonly now: () => Date
  private readonly log: ExternSyncLog

  constructor(private readonly deps: ExternSyncDeps) {
    this.now = deps.now ?? (() => new Date())
    this.log = deps.log ?? stumm
    const { config } = deps
    this.client = new SyncClient({
      baseUrl: config.vmUrl ?? 'https://invalid.invalid',
      keys: () =>
        ladeSchluesselDateien({
          keyFile: config.keyFile,
          vmPubFile: config.vmPubFile,
          vmPubNeuFile: config.vmPubNeuFile,
        }),
      fetch: deps.fetch,
      now: this.now,
    })
  }

  /** Startet den Takt (`unref`: hält den Prozess nicht am Leben). */
  start(): void {
    if (this.timer) return
    const ms = this.deps.config.intervallS * 1000
    this.timer = setInterval(() => {
      void this.jetzt('takt')
    }, ms)
    this.timer.unref()
    // erster Lauf kurz nach dem Start, ohne den Start zu verzögern
    this.ersterLauf = setTimeout(() => void this.jetzt('start'), 2000)
    this.ersterLauf.unref()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (this.ersterLauf) clearTimeout(this.ersterLauf)
    this.ersterLauf = null
    this.gestoppt = true
  }

  /**
   * Wartet auf einen laufenden (und den folgenden) Lauf, höchstens `maxMs`
   * (Herunterfahren: erst danach die Datenbank schließen).
   */
  async idle(maxMs = 10_000): Promise<void> {
    const warten = Promise.all([this.laeuft, this.folge].filter(Boolean)).then(
      () => undefined,
      () => undefined
    )
    let timer: NodeJS.Timeout | undefined
    await Promise.race([
      warten,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, maxMs)
      }),
    ])
    if (timer) clearTimeout(timer)
  }

  /**
   * Startet einen Lauf sofort (nach „Übernehmen“, Rückfrage, Verwerfen, Sperren,
   * Scan einer unbekannten Karte). Läuft schon einer, folgt genau ein weiterer.
   * `scan` höchstens alle 10 s. → Ergebnis des Laufs, der die Anfrage abdeckt.
   */
  jetzt(
    grund: 'takt' | 'start' | 'bedarf' | 'scan' | 'eingang' = 'bedarf'
  ): Promise<LaufErgebnis> {
    if (this.gestoppt) {
      return Promise.resolve({ ok: false, fehler: 'gestoppt', zaehler: {} })
    }
    if (
      grund === 'scan' &&
      this.now().getTime() - this.letzterStart < SCAN_MIN_ABSTAND_MS
    ) {
      return (
        this.laeuft ?? Promise.resolve({ ok: true, fehler: null, zaehler: {} })
      )
    }
    if (this.laeuft) {
      if (grund === 'takt') return this.laeuft
      // Läuft schon einer: genau ein weiterer folgt (deckt alle Wartenden ab)
      if (!this.folge) {
        this.folge = this.laeuft.then(() => {
          this.folge = null
          return this.starteLauf()
        })
      }
      return this.folge
    }
    return this.starteLauf()
  }

  private starteLauf(): Promise<LaufErgebnis> {
    if (this.laeuft) return this.laeuft
    this.letzterStart = this.now().getTime()
    const lauf = this.lauf()
      .catch((): LaufErgebnis => ({ ok: false, fehler: 'intern', zaehler: {} }))
      .finally(() => {
        if (this.laeuft === lauf) this.laeuft = null
      })
    this.laeuft = lauf
    return lauf
  }

  /** Ein Lauf. Fängt jeden Fehler: der Takt darf nie die API gefährden. */
  private async lauf(): Promise<LaufErgebnis> {
    const jetzt = this.now()
    const parts = waCore.berlinParts(jetzt) as { date: string; time: string }
    const state = await ladeZustand()
    const alarmeLauf: Array<{ code: string; text: string; bis: string }> = []
    const zaehler: Record<string, number> = {}
    const ctxAlarm = (code: string, text: string, haltbarMs = 0): void => {
      if (alarmeLauf.some((a) => a.code === code)) return
      alarmeLauf.push({
        code,
        text,
        bis: new Date(jetzt.getTime() + haltbarMs).toISOString(),
      })
    }
    let fehlerCode: string | null = null
    try {
      const hallo = await this.hallo(state)
      this.client.erwarteteInstanz = hallo.instanz
      const ctx: LaufKontext = {
        deps: this.deps,
        client: this.client,
        state,
        instanz: hallo.instanz,
        hallo,
        jetzt,
        heute: parts.date,
        uhrzeit: parts.time,
        registerNoetig:
          state.registerNoetig ||
          hallo.vollabgleichNoetig ||
          state.instanz !== hallo.instanz,
        alarm: ctxAlarm,
        anfrage: (...args) => this.client.anfrage(...args),
        log: this.log,
        zaehler,
        kartenImLauf: 0,
        kartenSeiteVoll: false,
        unvollstaendig: false,
      }
      await this.instanzwechsel(ctx)
      await this.hinweiseAusHallo(ctx)
      await snapshotsSenden(ctx)
      // Nach einem Instanzwechsel zuerst das Register: die VM soll die Karten der
      // Box kennen, bevor sie neue (mit anderem Hash) annimmt oder anbietet.
      if (ctx.registerNoetig) {
        const ok = await registerSenden(ctx)
        if (ok) ctx.registerNoetig = false
      }
      await kartenAbholen(ctx)
      await bestellungenAbholen(ctx)
      // Ohne gelungenes Register kennt die VM die Karten nicht: dann keine Stände
      if (!ctx.registerNoetig) {
        await kartenSenden(ctx, { alle: state.instanz !== hallo.instanz })
        await statusSenden(ctx)
        await this.naechtlich(ctx)
      }
      // Erst jetzt gilt die Instanz als abgeglichen (§4.6, Schritt 3)
      if (!ctx.registerNoetig && !state.registerNoetig) {
        state.instanz = hallo.instanz
        state.instanzNeu = null
      }
      if (!ctx.unvollstaendig) state.letzterLaufAb = jetzt.toISOString()
      state.letzterErfolg = this.now().toISOString()
      state.letzterFehler = null
    } catch (error) {
      fehlerCode = error instanceof SyncError ? error.code : 'intern'
      const text =
        error instanceof SyncError
          ? error.message
          : 'Der Abgleich mit dem öffentlichen Server ist fehlgeschlagen.'
      state.letzterFehler = {
        code: fehlerCode,
        text,
        at: this.now().toISOString(),
      }
      // Nur der Code im Journal: nie Inhalte, nie die Nachricht des Fehlers
      this.log.warn(`[WARN] [extern-sync] Lauf abgebrochen: ${fehlerCode}`)
    }
    // Alarme: die dieses Laufs plus noch nicht abgelaufene, länger haltbare
    const behalten = state.alarme.filter(
      (a) =>
        Date.parse(a.bis) > jetzt.getTime() &&
        !alarmeLauf.some((n) => n.code === a.code)
    )
    state.alarme = [...behalten, ...alarmeLauf]
    try {
      await speichereZustand(state)
    } catch {
      this.log.warn(
        '[WARN] [extern-sync] Zustand konnte nicht gespeichert werden.'
      )
    }
    const saetze = [
      ...(state.letzterFehler ? [state.letzterFehler.text] : []),
      ...state.alarme.map((a) => a.text),
    ]
    schreibeStatusDateien(this.deps.config.stateDir, {
      ok: fehlerCode ? null : this.now(),
      saetze,
    })
    this.log.info(
      `[INFO] [extern-sync] Lauf ${
        fehlerCode ? `fehlgeschlagen (${fehlerCode})` : 'ok'
      }: ${Object.entries(zaehler)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ')}`.trim()
    )
    return { ok: !fehlerCode, fehler: fehlerCode, zaehler }
  }

  /** Schritt 1: `hallo`. Prüft Antwort, Schema, Uhr; merkt Ereignisse. */
  private async hallo(state: SyncState): Promise<HalloDaten> {
    this.client.erwarteteInstanz = undefined
    const antwort = await this.client.anfrage('POST', '/hallo', {
      body: { client: 'box' },
    })
    const r = core.pruefeNachricht('halloAntwort', antwort.body) as
      | { ok: true; value: HalloDaten }
      | { ok: false }
    if (!r.ok || r.value.instanz !== antwort.instanz) {
      throw new SyncError('antwort_form', antwort.status)
    }
    const jetzt = this.now()
    const abweichungS =
      Math.abs(Date.parse(r.value.zeit) - jetzt.getTime()) / 1000
    if (abweichungS > core.UHR_ABWEICHUNG_WARNUNG_S) {
      // Warnung (ab 300 s würden die Signaturen ohnehin scheitern)
      state.alarme = state.alarme.filter((a) => a.code !== 'uhr')
      state.alarme.push({
        code: 'uhr',
        text: FEHLER_TEXTE['uhr'],
        bis: new Date(jetzt.getTime() + 15 * 60000).toISOString(),
      })
    }
    state.hallo = {
      wartend: r.value.wartend,
      aeltesteWartendeAm: r.value.aeltesteWartendeAm,
      freierPlatzMb: r.value.freierPlatzMb,
      medien: r.value.medien,
      zeit: r.value.zeit,
    }
    return r.value
  }

  /** Neue Instanz: alte Status weg, Register nötig, Hinweis (§4.6). */
  private async instanzwechsel(ctx: LaufKontext): Promise<void> {
    const { state, instanz } = ctx
    if (state.instanz === instanz) return
    if (state.instanzNeu === instanz) {
      ctx.registerNoetig = true
      return
    }
    const erster = state.instanz === null
    if (!erster) {
      // Status alter Bestellungen gehen **nie** an die neue Instanz
      await gesendetAndereInstanzenLoeschen(instanz)
    }
    state.snapshots = {}
    // Konflikte gehören zur alten VM: die neue bekommt das Register der Box zuerst
    state.kartenKonflikte = []
    state.kartenKonflikteUeberlauf = null
    state.instanzNeu = instanz
    state.registerNoetig = true
    ctx.registerNoetig = true
    await audit(
      null,
      'extern_vm_instanz',
      'extern-sync',
      null,
      { erster },
      { userId: null }
    )
    if (!erster) {
      ctx.alarm(
        'instanzwechsel',
        'Öffentlicher Server neu aufgesetzt? Die Datenbank des öffentlichen Servers ist neu.',
        3600 * 1000
      )
    }
  }

  /** Ereignisse (Zähler ohne Personendaten) und Warnungen aus `hallo`. */
  private async hinweiseAusHallo(ctx: LaufKontext): Promise<void> {
    const { state, hallo } = ctx
    const e = hallo.ereignisse
    let tag = state.ereignisse.find((x) => x.tag === ctx.heute)
    if (!tag) {
      tag = {
        tag: ctx.heute,
        eingang_voll: 0,
        heute_nicht_online: 0,
        nicht_bereit: 0,
        signatur_abgewiesen: 0,
      }
      state.ereignisse.push(tag)
    }
    tag.eingang_voll += e.eingang_voll
    tag.heute_nicht_online += e.heute_nicht_online
    tag.nicht_bereit += e.nicht_bereit
    tag.signatur_abgewiesen += e.signatur_abgewiesen
    state.ereignisse = state.ereignisse
      .sort((a, b) => a.tag.localeCompare(b.tag))
      .slice(-EREIGNIS_TAGE)
    if (e.eingang_voll > 0) {
      // wie heute: damit der Hinweis „Eingang war voll“ unter Einstellungen weiter geht
      await audit(
        null,
        'app_eingang_voll',
        'eingang',
        null,
        { anzahl: e.eingang_voll, quelle: 'vm' },
        { userId: null }
      )
    }
    if (hallo.freierPlatzMb < FREIER_PLATZ_MIN_MB) {
      ctx.alarm(
        'vm_platz',
        'Auf dem öffentlichen Server ist weniger als 500 MB frei.'
      )
    }
    if (
      hallo.aeltesteWartendeAm &&
      ctx.jetzt.getTime() - Date.parse(hallo.aeltesteWartendeAm) >
        WARTEN_MAX_MIN * 60000 &&
      hallo.wartend.bestellungen > 0
    ) {
      ctx.alarm(
        'wartende_bestellung',
        'Eine Bestellung wartet seit mehr als 10 Minuten auf dem öffentlichen Server.'
      )
    }
  }

  /** Nachts (ab 03:15, einmal je Tag): Standlisten der VM gegen die eigenen Versionen. */
  private async naechtlich(ctx: LaufKontext): Promise<void> {
    const { state } = ctx
    if (ctx.uhrzeit < '03:15' || state.nachts === ctx.heute) return
    const karten = await standListe(ctx, 'karten')
    if (karten) await kartenSenden(ctx, { vmVersionen: karten })
    const bestellungen = await standListe(ctx, 'bestellungen')
    if (bestellungen) await statusSenden(ctx, { vmVersionen: bestellungen })
    if (karten && bestellungen) state.nachts = ctx.heute
  }

  /** Für die Status-API (T3b): Zustand wie zuletzt gespeichert. */
  async status(): Promise<SyncState> {
    return ladeZustand()
  }
}
