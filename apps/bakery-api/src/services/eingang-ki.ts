/**
 * KI-Vorschläge für WhatsApp-Freitext (TASK-095): fragt das lokale Modell und
 * prüft die Antwort (`order-freitext.core.js`). Dieser Dienst legt **nichts** an -
 * den Eintrag speichert `EingangService` (eigene Transaktion, nie während des
 * Modellaufrufs). Hier nur: Aufruf, Zähler ohne Inhalte, Zugriffsbegrenzung.
 *
 * Nie im Log: Text, Verlauf, Nummer, Name, Antwort des Modells. Es steht nur
 * eine Zeile mit Ergebnis-Art, Dauer und Fehlercode im Journal.
 */
import { createHash } from 'crypto'
import { Op } from 'sequelize'

import { getSequelize, InboxEntry, InboxKiCounter } from '../models'
import { SOURCE_KI } from '../models/InboxEntry'
import type { KiCounterKind } from '../models/InboxKiCounter'
import { LlmClient, LlmError } from './llm'

/* eslint-disable @typescript-eslint/no-var-requires */
const freitext = require('./order-freitext.core')
const waCore = require('./whatsapp-antworten.core')
/* eslint-enable @typescript-eslint/no-var-requires */

/** Ein Produkt, wie das Modell es sieht. */
export interface LlmProduct {
  id: string
  name: string
  category?: string
  aliases?: string[]
}

export interface KiKontext {
  text: string
  receivedAt: string
}

export type KiOutcome =
  | { kind: 'aus' }
  | { kind: 'modell_nicht_erreichbar'; code: string }
  | { kind: 'zu_lang' }
  | { kind: 'ungueltig' }
  | { kind: 'keine_bestellung' }
  | {
      kind: 'bestellung'
      order: Record<string, unknown>
      kontext: KiKontext[]
    }

export interface KiStats {
  /** Ist ein Modell eingerichtet? */
  aktiv: boolean
  /** Zeitraum: die letzten `tage` Tage. */
  tage: number
  seit: string
  vorgeschlagen: number
  uebernommen: number
  verworfen: number
  /** Davon mit „Kein Bestellwunsch“. */
  keinBestellwunsch: number
  offen: number
  modellfehler: number
  zuLang: number
  /** Nachrichten, die das Modell als „keine Bestellung“ erkannt hat. */
  keineBestellung: number
}

/**
 * Die Grenze einer Anfrage (geschätzte Token). `LLM_MAX_PROMPT_TOKENS` darf sie
 * nur **senken** (500 bis 6000) - nie über die 6000, ab denen der Modell-Rechner
 * Anfragen auf die Platte schreiben könnte (Cache erst ab 8192 Token).
 */
function maxPromptTokens(): number {
  const wanted = Number((process.env['LLM_MAX_PROMPT_TOKENS'] ?? '').trim())
  const cap = freitext.MAX_PROMPT_TOKENS as number
  return Number.isFinite(wanted) && wanted >= 500 && wanted <= cap
    ? wanted
    : cap
}

const MAX_PARALLEL = 2
/** Wartende Anfragen; ist die Schlange voll, antwortet die API 503 (der Empfänger wiederholt). */
const MAX_WAITING = 10
/** Pro Nachricht nur einmal als Modellfehler zählen (Wiederholungen des Empfängers). */
const COUNTED_MS = 6 * 3600 * 1000
const COUNTED_MAX = 2000
const STATS_DAYS = 30

export interface EingangKiOptions {
  llm?: LlmClient
  /** Name der Bäckerei im Prompt (`SHOP_NAME`). */
  shopName?: string | (() => string)
}

export class EingangKi {
  private readonly llm: LlmClient
  private readonly shopName: () => string
  private running = 0
  private readonly counted = new Map<string, number>()
  private readonly waiting: Array<() => void> = []

  constructor(options: EingangKiOptions = {}) {
    this.llm = options.llm ?? new LlmClient()
    const name = options.shopName
    this.shopName =
      typeof name === 'function'
        ? name
        : () => name ?? process.env['SHOP_NAME'] ?? ''
  }

  /** Funktion an? Nur mit eingerichtetem Modell (`LLM_BASE_URL` + `LLM_MODEL`). */
  enabled(): boolean {
    return this.llm.configured()
  }

  /**
   * Höchstens `MAX_PARALLEL` Aufrufe gleichzeitig (strikt: ein frei werdender
   * Platz geht direkt an den nächsten Wartenden), höchstens `MAX_WAITING`
   * Wartende. `work` bekommt die Restzeit (Wartezeit zählt zum Zeitlimit).
   */
  private async slot<T>(work: (remainingMs: number) => Promise<T>): Promise<T> {
    const budget = this.llm.timeoutMs()
    const started = Date.now()
    if (this.running >= MAX_PARALLEL) {
      if (this.waiting.length >= MAX_WAITING) throw new LlmError('busy')
      let wake!: () => void
      const turn = new Promise<void>((resolve) => {
        wake = resolve
      })
      this.waiting.push(wake)
      let timer: NodeJS.Timeout | undefined
      const expired = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), budget)
      })
      const result = await Promise.race([turn.then(() => 'turn'), expired])
      clearTimeout(timer)
      if (result === 'timeout') {
        const at = this.waiting.indexOf(wake)
        if (at >= 0) this.waiting.splice(at, 1)
        else this.release() // der Platz wurde gerade vergeben: weitergeben
        throw new LlmError('timeout')
      }
      // der Platz ist uns übergeben worden (`running` blieb unverändert)
    } else {
      this.running += 1
    }
    try {
      return await work(Math.max(1000, budget - (Date.now() - started)))
    } finally {
      this.release()
    }
  }

  private release(): void {
    const next = this.waiting.shift()
    if (next) next()
    else this.running -= 1
  }

  /** Pro `messageId` nur einmal als Modellfehler zählen (6 h). */
  private countModelError(messageId: string, now: Date): Promise<void> {
    const at = Date.now()
    if (this.counted.size > COUNTED_MAX) {
      for (const [id, when] of this.counted) {
        if (at - when > COUNTED_MS) this.counted.delete(id)
      }
      if (this.counted.size > COUNTED_MAX) this.counted.clear()
    }
    const before = this.counted.get(messageId)
    if (before !== undefined && at - before < COUNTED_MS) {
      return Promise.resolve()
    }
    this.counted.set(messageId, at)
    return this.count('modellfehler', now)
  }

  /** Zähler +1 (Tag in Berlin); ein Fehler hier stört nie die Annahme. */
  async count(kind: KiCounterKind, now: Date): Promise<void> {
    try {
      const day = waCore.berlinParts(now).date as string
      const stamp = new Date()
      await getSequelize().query(
        `INSERT INTO eingang_ki_counters (day, kind, count, created_at, updated_at)
         VALUES (:day, :kind, 1, :stamp, :stamp)
         ON CONFLICT (day, kind) DO UPDATE SET count = count + 1, updated_at = :stamp`,
        { replacements: { day, kind, stamp } }
      )
    } catch (error) {
      console.error(
        '[ERROR] [eingang] KI-Zähler fehlgeschlagen:',
        error instanceof Error ? error.name : 'Error'
      )
    }
  }

  private log(result: string, started: number, code = ''): void {
    console.info(
      `[INFO] [eingang] KI: ergebnis=${result} dauer_ms=${
        Date.now() - started
      }${code ? ` code=${code}` : ''}`
    )
  }

  /**
   * Fragt das Modell nach einer Freitext-Nachricht. Zählt `modellfehler`,
   * `zu_lang`, `keine_bestellung` (Vorschläge zählen die Einträge selbst).
   */
  async propose(input: {
    messageId: string
    text: string
    receivedAt: Date
    kontext: unknown
    catalogue: LlmProduct[]
    isDayClosed?: (date: string) => boolean
    now: Date
  }): Promise<KiOutcome> {
    if (!this.enabled()) return { kind: 'aus' }
    const started = Date.now()
    const request = freitext.buildRequest({
      shopName: this.shopName(),
      catalogue: input.catalogue,
      receivedAt: input.receivedAt,
      kontext: input.kontext,
      text: input.text,
      maxTokens: maxPromptTokens(),
    })
    if (!request.ok) {
      await this.count('zu_lang', input.now)
      this.log('zu_lang', started)
      return { kind: 'zu_lang' }
    }
    let content: string
    try {
      const answer = await this.slot((remainingMs) => {
        const abort = new AbortController()
        const timer = setTimeout(() => abort.abort(), remainingMs)
        return this.llm
          .chat({
            messages: request.messages,
            jsonSchema: request.schema,
            maxTokens: 900,
            signal: abort.signal,
          })
          .finally(() => clearTimeout(timer))
      })
      content = answer.content
    } catch (error) {
      const code = error instanceof LlmError ? error.code : 'unavailable'
      const status = error instanceof LlmError ? error.status : undefined
      const suffix = status ? `${code}_${status}` : code
      // Später wieder versuchen: nicht erreichbar, Zeitlimit, Server-Fehler,
      // 429, kaputte Schlüsseldatei, Warteschlange voll. Alles andere (4xx,
      // Antwort ohne Text) wird sich nicht ändern: zählen, kein Wiederholen.
      const retryable =
        code === 'unavailable' ||
        code === 'timeout' ||
        code === 'key_unreadable' ||
        code === 'busy' ||
        (code === 'http' &&
          status !== undefined &&
          (status >= 500 || status === 429))
      if (code !== 'busy')
        await this.countModelError(input.messageId, input.now)
      if (retryable) {
        this.log('modell_nicht_erreichbar', started, suffix)
        return { kind: 'modell_nicht_erreichbar', code }
      }
      this.log('ungueltig', started, suffix)
      return { kind: 'ungueltig' }
    }
    const kontext = request.kontext as KiKontext[]
    const reference = freitext.referenceFor(input.messageId, (value: string) =>
      createHash('sha256').update(value).digest()
    ) as string
    const result = freitext.interpretModelOutput(content, {
      catalogue: request.catalogue,
      receivedAt: input.receivedAt,
      text: input.text,
      kontextTexts: kontext.map((k) => k.text),
      isDayClosed: input.isDayClosed,
      reference,
    })
    if (result.kind === 'ungueltig') {
      await this.countModelError(input.messageId, input.now)
      this.log('ungueltig', started)
      return { kind: 'ungueltig' }
    }
    if (result.kind === 'keine_bestellung') {
      await this.count('keine_bestellung', input.now)
      this.log('keine_bestellung', started)
      return { kind: 'keine_bestellung' }
    }
    this.log('bestellung', started)
    return { kind: 'bestellung', order: result.order, kontext }
  }

  /** Zähler der letzten 30 Tage (ohne Inhalte). */
  async stats(now: Date): Promise<KiStats> {
    const today = waCore.berlinParts(now).date as string
    const since = new Date(now.getTime() - STATS_DAYS * 86400000)
    const sinceDay = waCore.berlinParts(since).date as string
    const entries = await InboxEntry.findAll({
      attributes: ['status', 'handledReason'],
      where: { source: SOURCE_KI, createdAt: { [Op.gte]: since } },
    })
    const counters = await InboxKiCounter.findAll({
      where: { day: { [Op.gte]: sinceDay, [Op.lte]: today } },
    })
    const sum = (kind: KiCounterKind) =>
      counters.filter((c) => c.kind === kind).reduce((a, c) => a + c.count, 0)
    return {
      aktiv: this.enabled(),
      tage: STATS_DAYS,
      seit: sinceDay,
      vorgeschlagen: entries.length,
      uebernommen: entries.filter((e) => e.status === 'uebernommen').length,
      verworfen: entries.filter((e) => e.status === 'verworfen').length,
      keinBestellwunsch: entries.filter(
        (e) => e.handledReason === 'kein_bestellwunsch'
      ).length,
      offen: entries.filter((e) => e.status === 'neu').length,
      modellfehler: sum('modellfehler'),
      zuLang: sum('zu_lang'),
      keineBestellung: sum('keine_bestellung'),
    }
  }
}
