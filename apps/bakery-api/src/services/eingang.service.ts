/**
 * WhatsApp-Eingang (TASK-093): Warenkorb-Nachrichten, die der Empfänger auf der
 * Box erkannt hat, liegen hier als Eintrag - **bevor** ein Mensch sie in der
 * Erfassungsmaske als Vorbestellung speichert. Ein Eintrag ist keine
 * Vorbestellung und zählt nirgends (Backzettel, Abholliste, Summen).
 *
 *   ingest(body)                 Empfänger → Eintrag (idempotent über `messageId`)
 *   list / get / discard         Verwaltung (verkauf)
 *   markAdopted(id, preorderId)  „Übernehmen“ nachträglich melden
 *   requireOpenEntry / adoptEntry  für `POST /api/preorders` mit `inboxId`
 *                                (dieselbe Transaktion wie das Speichern)
 *   anonymizeInboxEntries        Teil des nächtlichen Laufs (14 / 30 Tage)
 *
 * Gelesen wird der Text mit `order-message.core.js` (die Umkehrung des
 * Warenkorb-Formatierers), zugeordnet wird beim **Lesen** gegen den hq-Katalog
 * (ein später geänderter Katalog gilt sofort). Keine Kundendaten in Logs und
 * keine im Audit: dort stehen nur Bestell-Nr., Status und Anzahl Positionen.
 *
 * TASK-094 (Antworten an Kunden, Schalter `WHATSAPP_ANTWORTEN`, Standard aus):
 *   nachricht(body)              Folgenachricht des Kunden → an den Eintrag (201)
 *                                oder nicht zugeordnet (204, **keine** Spur)
 *   ausgang() / ausgangErgebnis  Aufträge (Reaktion, Text) für den Empfänger,
 *                                Lease 2 Minuten, höchstens 5 Ausgaben je Auftrag
 *   senden / gesehen             Bestätigung und Rückfrage aus der Verwaltung
 *   sweepOpening()               jede Minute: 💤 → 👀, sobald geöffnet ist
 *   Einstellung Öffnungszeiten   `app_settings`, nur der Inhaber schreibt
 * Die Schutzregeln (nur Chats, die selbst geschrieben haben, Mengenbremse,
 * keine Links, höchstens 1000 Zeichen) gelten hier **unabhängig** vom Empfänger.
 *
 * TASK-095 (Freitext mit lokaler KI, Schalter `LLM_BASE_URL`, Standard aus):
 *   nachricht(body)              ohne passenden Eintrag fragt das lokale Modell,
 *                                ob es eine Bestellung ist → Eintrag
 *                                `whatsapp-ki` (nie automatisch beantwortet)
 *   kiStatistik()                Zähler ohne Inhalte (Inhaber)
 *
 * TASK-105 (Kunden-App): `ingestApp` legt eine geprüfte App-Bestellung als
 * Eintrag `source = app` an (idempotent über die Kennung der App), `appRueckfrage`
 * hinterlegt eine Rückfrage, die die App anzeigt; `appOrdersOf` liefert der App
 * den Stand ihrer Bestellungen. Keine WhatsApp-Antworten für diese Einträge.
 */
import { randomBytes } from 'crypto'
import { Op, Transaction, UniqueConstraintError } from 'sequelize'
import type { Request } from 'express'

import { audit } from '../auth/audit'
import {
  AppSetting,
  AuditLog,
  getSequelize,
  InboxEntry,
  InboxMessage,
  InboxOutbox,
  Preorder,
  ExternKunde,
} from '../models'
import type { InboxStatus } from '../models/InboxEntry'
import { SOURCE_APP, SOURCE_KI } from '../models/InboxEntry'
import type { OutboxKind, OutboxStatus } from '../models/InboxOutbox'
import { EingangKi } from './eingang-ki'
import type { KiStats, LlmProduct } from './eingang-ki'
import type { LlmClient } from './llm'
import type { Failure, Result } from './preorders.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const messageCore = require('./order-message.core')
const waCore = require('./whatsapp-antworten.core')
const openingTable = require('./opening-hours.core')
const kartenCore = require('./kundenkarte.core')
const syncCore = require('./extern-sync.core')
const publicCore = require('./extern-public.core')
/* eslint-enable @typescript-eslint/no-var-requires */

const { LIMITS } = waCore as {
  LIMITS: {
    textsPerChatPerDay: number
    textsPerHour: number
    textsPerDay: number
    reactionsPerDay: number
    chatActiveMs: number
    hourMs: number
    dayMs: number
    leaseMs: number
    maxAttempts: number
    postponeMaxMs: number
    batch: number
  }
}
export const OPENING_HOURS_KEY = 'whatsapp_oeffnungszeiten'

/** Größte Nachricht (Bytes); darüber 413. */
export const INBOX_MAX_TEXT_BYTES: number = messageCore.MAX_TEXT_BYTES
/** Erledigte Einträge verlieren ihre Personendaten nach so vielen Tagen … */
export const INBOX_DONE_RETENTION_DAYS = 14
/** … offene nach so vielen. */
export const INBOX_OPEN_RETENTION_DAYS = 30

const MESSAGE_ID_MAX = 255
const PUSH_NAME_MAX = 200
const PHONE = /^\+?[0-9]{5,20}$/

function failure<T>(
  status: number,
  error: string,
  message: string,
  extra?: Record<string, unknown>
): Result<T> {
  return { ok: false, status, error, message, extra } as Failure
}

/** Was der Katalog für den Abgleich hergibt (von `PreordersService`). */
export interface InboxCatalogue {
  products(): Array<{ id: string; name: string }>
  /** Sorten je Produkt; `{}` ohne gültige Backzettel-Stammdaten. */
  variants(): Record<string, string[]>
  /** TASK-095: Katalog fürs Sprachmodell (mit „auch genannt“); sonst Name/ID. */
  llmProducts?(): LlmProduct[]
  now(): Date
}

export interface InboxItemDto {
  name: string
  quantity: number
  note: string | null
  text: string
  match: {
    status: 'matched' | 'variant_open' | 'unmatched'
    productId?: string
    productName?: string
    variant?: string
    reason?: string
  }
}

export interface InboxOrderDto {
  items: InboxItemDto[]
  pickupDate: string | null
  pickupTime: string | null
  place: string | null
  name: string | null
  note: string | null
  estimate: number | null
  unparsed: string[]
  problems: string[]
  /** TASK-095: Stichworte des Modells („unsicher“); nur bei KI-Vorschlägen. */
  hints?: string[]
}

export interface InboxEntryDto {
  id: number
  source: string
  reference: string
  phone: string | null
  pushName: string | null
  rawText: string
  status: InboxStatus
  preorderId: number | null
  receivedAt: string
  createdAt: string
  handledAt: string | null
  handledBy: number | null
  anonymizedAt: string | null
  /** `null` nach der Anonymisierung. */
  order: InboxOrderDto | null
  /** Etwas braucht Handarbeit (nicht zugeordnet, unlesbar, Rest-Zeilen). */
  attention: boolean
  /** TASK-094: Antworten an den Kunden (nie JID, Schlüssel oder Nummer). */
  whatsapp: InboxWhatsappDto
  /** TASK-095: `true` bei einem KI-Vorschlag (`source = whatsapp-ki`). */
  ki: boolean
  /** TASK-095: frühere Nachrichten, die das Modell sah (nur KI-Einträge). */
  kontext: Array<{ text: string; receivedAt: string }> | null
  /** TASK-095: `kein_bestellwunsch` bei einem so verworfenen KI-Vorschlag. */
  handledReason: string | null
  /** Nur in `GET /:id`: Ursprungsnachricht, Folgenachrichten, Ausgang. */
  verlauf?: InboxVerlaufItem[]
  /** TASK-105: Bestellung aus der Kunden-App (sonst `null`). */
  app: { rueckfrage: string | null } | null
}

export type SendBlockReason =
  | 'app'
  | 'aus'
  | 'kein_chat'
  | 'chat_inaktiv'
  | 'anonymisiert'
  | 'verworfen'

export interface InboxWhatsappDto {
  /** `WHATSAPP_ANTWORTEN=an`? */
  enabled: boolean
  /** Der Eintrag kennt den Einzelchat des Kunden. */
  hasChat: boolean
  canSend: boolean
  /** Warum nicht gesendet werden kann (`null`, wenn es geht). */
  reason: SendBlockReason | null
  /** Zuletzt gewünschte Reaktion. */
  reaction: string | null
  questionOpen: boolean
  replyUnseen: boolean
  lastIncomingAt: string | null
  /** Aufträge, die noch warten oder unterwegs sind. */
  pending: number
  /** Aufträge, die endgültig fehlgeschlagen sind. */
  failed: number
}

export interface InboxVerlaufItem {
  key: string
  richtung: 'ein' | 'aus'
  art: 'bestellung' | 'nachricht' | 'reaktion' | 'text'
  kind: OutboxKind | null
  emoji: string | null
  /** Leer nach der Anonymisierung. */
  text: string
  /** Nur Ausgang: wartet, in_arbeit, gesendet, fehler. */
  status: OutboxStatus | null
  /** Nur Fehlercode, nie ein Text. */
  fehler: string | null
  at: string
}

interface OutboxCounts {
  pending: number
  failed: number
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function parseStored(entry: InboxEntry): Record<string, unknown> | null {
  if (!entry.parsed) return null
  try {
    return JSON.parse(entry.parsed) as Record<string, unknown>
  } catch {
    return null
  }
}

export function toInboxDto(
  entry: InboxEntry,
  catalogue: InboxCatalogue,
  counts: OutboxCounts = { pending: 0, failed: 0 }
): InboxEntryDto {
  const stored = parseStored(entry)
  let order: InboxOrderDto | null = null
  let attention = false
  if (stored) {
    const items = messageCore.matchOrderItems(
      (stored['items'] as unknown[]) ?? [],
      catalogue.products(),
      catalogue.variants()
    ) as InboxItemDto[]
    order = { ...(stored as unknown as InboxOrderDto), items }
    attention = messageCore.needsAttention(order, items)
  }
  // Ein KI-Vorschlag ist immer zu prüfen (auch wenn alles zugeordnet scheint).
  const ki = entry.source === SOURCE_KI
  if (ki) attention = true
  return {
    id: entry.id,
    source: entry.source,
    reference: entry.reference,
    phone: entry.phone ?? null,
    pushName: entry.pushName ?? null,
    rawText: entry.rawText ?? '',
    status: entry.status,
    preorderId: entry.preorderId ?? null,
    receivedAt: iso(entry.receivedAt) as string,
    createdAt: iso(entry.createdAt) as string,
    handledAt: iso(entry.handledAt),
    handledBy: entry.handledBy ?? null,
    anonymizedAt: iso(entry.anonymizedAt),
    order,
    attention,
    whatsapp: whatsappState(entry, catalogue.now(), counts),
    ki,
    kontext: ki ? parseKontext(entry.kontext) : null,
    handledReason: entry.handledReason ?? null,
    app:
      entry.source === SOURCE_APP
        ? { rueckfrage: entry.appRueckfrage ?? null }
        : null,
  }
}

function parseKontext(
  stored: string | null | undefined
): Array<{ text: string; receivedAt: string }> | null {
  if (!stored) return null
  try {
    const list = JSON.parse(stored) as unknown
    if (!Array.isArray(list)) return null
    return list
      .filter(
        (k): k is { text: string; receivedAt: string } =>
          Boolean(k) &&
          typeof k.text === 'string' &&
          typeof k.receivedAt === 'string'
      )
      .map((k) => ({ text: k.text, receivedAt: k.receivedAt }))
  } catch {
    return null
  }
}

/** Antworten an den Kunden nur im Einzelchat, der selbst geschrieben hat. */
function chatBlockReason(entry: InboxEntry, now: Date): SendBlockReason | null {
  // TASK-105: die Kundschaft der App sieht den Stand in der App, nicht in WhatsApp
  if (entry.source === SOURCE_APP) return 'app'
  if (!antwortenAktiv()) return 'aus'
  if (entry.anonymizedAt) return 'anonymisiert'
  if (!entry.chatJid) return 'kein_chat'
  if (entry.status === 'verworfen') return 'verworfen'
  const last = entry.lastIncomingAt ?? entry.receivedAt
  if (now.getTime() - new Date(last).getTime() > LIMITS.chatActiveMs) {
    return 'chat_inaktiv'
  }
  return null
}

function whatsappState(
  entry: InboxEntry,
  now: Date,
  counts: OutboxCounts
): InboxWhatsappDto {
  const reason = chatBlockReason(entry, now)
  return {
    enabled: antwortenAktiv(),
    hasChat: Boolean(entry.chatJid),
    canSend: reason === null,
    reason,
    reaction: entry.reaction ?? null,
    questionOpen: Boolean(entry.questionOpenAt),
    replyUnseen: Boolean(entry.replyUnseenAt),
    lastIncomingAt: iso(entry.lastIncomingAt),
    pending: counts.pending,
    failed: counts.failed,
  }
}

// ------------------------------------------------ Schalter (WHATSAPP_ANTWORTEN)

let antwortenOverride: (() => boolean) | null = null

/**
 * Dürfen Antworten (Reaktionen, Texte) entstehen? Nur mit
 * `WHATSAPP_ANTWORTEN=an` - bei jedem Aufruf gelesen. Tests und `createApp`
 * können es über `eingang.antworten` festlegen.
 */
export function antwortenAktiv(): boolean {
  if (antwortenOverride) return antwortenOverride()
  return (process.env['WHATSAPP_ANTWORTEN'] ?? '').trim().toLowerCase() === 'an'
}

export interface IngestResult {
  id: number
  status: InboxStatus
}

/**
 * Prüft den Body des Empfängers. Fehler: 400 `invalid_body` (mit dem Feld),
 * 413 `payload_too_large`.
 */
function validateIngest(body: unknown): Result<{
  messageId: string
  from: string | null
  pushName: string | null
  text: string
  receivedAt: Date
  chatJid: string | null
  messageKey: { id: string; remoteJid: string; participant?: string } | null
}> {
  const bad = (field: string, message: string) =>
    failure<never>(400, 'invalid_body', message, { field })
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return bad('body', 'Der Body muss ein JSON-Objekt sein.')
  }
  const raw = body as Record<string, unknown>
  const messageId =
    typeof raw['messageId'] === 'string' ? raw['messageId'].trim() : ''
  if (!messageId || messageId.length > MESSAGE_ID_MAX) {
    return bad('messageId', 'messageId fehlt oder ist zu lang.')
  }
  let from: string | null = null
  if (raw['from'] !== null && raw['from'] !== undefined) {
    if (typeof raw['from'] !== 'string' || !PHONE.test(raw['from'].trim())) {
      return bad('from', 'from muss eine Nummer wie +4915112345678 sein.')
    }
    from = raw['from'].trim()
  }
  let pushName: string | null = null
  if (raw['pushName'] !== undefined && raw['pushName'] !== null) {
    if (typeof raw['pushName'] !== 'string') {
      return bad('pushName', 'pushName muss ein Text sein.')
    }
    pushName = raw['pushName'].trim().slice(0, PUSH_NAME_MAX) || null
  }
  if (typeof raw['text'] !== 'string' || raw['text'].trim() === '') {
    return bad('text', 'text fehlt.')
  }
  if (messageCore.utf8Length(raw['text']) > INBOX_MAX_TEXT_BYTES) {
    return failure<never>(
      413,
      'payload_too_large',
      `Der Text ist länger als ${INBOX_MAX_TEXT_BYTES / 1024} KB.`,
      { field: 'text' }
    )
  }
  const receivedAt =
    typeof raw['receivedAt'] === 'string'
      ? new Date(raw['receivedAt'])
      : new Date(NaN)
  if (Number.isNaN(receivedAt.getTime())) {
    return bad('receivedAt', 'receivedAt muss ein ISO-Zeitpunkt sein.')
  }
  // TASK-094: optional und **nachsichtig** - eine Gruppe oder ein unlesbarer
  // Schlüssel darf die Bestellung nicht kosten; sie bekommt dann nur keine
  // Antworten (kein `chatJid` = kein Senden).
  const rawJid = waCore.normalizeChatJid(raw['chatJid']) as string | null
  const rawKey = rawJid
    ? (waCore.normalizeMessageKey(raw['messageKey']) as {
        id: string
        remoteJid: string
        participant?: string
      } | null)
    : null
  // Der Schlüssel muss zum Chat passen, sonst reagierten wir in einem anderen
  // Chat: dann wie ein unlesbarer Schlüssel (Bestellung ja, Antworten nein).
  const keyMatches = rawKey !== null && rawKey.remoteJid === rawJid
  const chatJid = keyMatches ? rawJid : null
  const messageKey = keyMatches ? rawKey : null
  return {
    ok: true,
    status: 200,
    data: {
      messageId,
      from,
      pushName,
      text: raw['text'],
      receivedAt,
      chatJid,
      messageKey,
    },
  }
}

export interface EingangServiceOptions {
  /** Schalter `WHATSAPP_ANTWORTEN`; ohne Angabe die Umgebung. */
  antworten?: boolean | (() => boolean)
  /** TASK-095: das lokale Sprachmodell; ohne Angabe die Umgebung (`LLM_*`). */
  llm?: LlmClient
  /** TASK-095: Name der Bäckerei im Prompt; ohne Angabe `SHOP_NAME`. */
  shopName?: string | (() => string)
}

export class EingangService {
  /** Ruhetag / Feiertag / geschlossener Tag laut Bäckereikalender. */
  private dayClosed: ((date: string) => boolean) | null = null
  /** Nicht zugeordnete Nachrichten (204) - nur ein Zähler, keine Spur. */
  private unmatched = 0
  /** TASK-095: Freitext-Vorschläge durch das lokale Modell. */
  private readonly ki: EingangKi

  constructor(
    private readonly catalogue: InboxCatalogue,
    options: EingangServiceOptions = {}
  ) {
    this.ki = new EingangKi({ llm: options.llm, shopName: options.shopName })
    if (options.antworten !== undefined) {
      const value = options.antworten
      antwortenOverride = typeof value === 'function' ? value : () => value
    }
  }

  /** Der Bäckereikalender (Ruhetage, Feiertage) für die Öffnungszeiten. */
  useDayClosed(fn: (date: string) => boolean): void {
    this.dayClosed = fn
  }

  /** Wie viele Nachrichten wurden bisher nicht zugeordnet (seit dem Start)? */
  unmatchedCount(): number {
    return this.unmatched
  }

  dto(entry: InboxEntry, counts?: OutboxCounts): InboxEntryDto {
    return toInboxDto(entry, this.catalogue, counts)
  }

  /** Einträge mit ihren Auftrags-Zählern (eine Abfrage für alle). */
  private async dtos(rows: InboxEntry[]): Promise<InboxEntryDto[]> {
    const counts = await outboxCounts(rows.map((r) => r.id))
    return rows.map((r) => this.dto(r, counts.get(r.id)))
  }

  /**
   * Nimmt eine Nachricht vom Empfänger an. 201 neu, 200 bekannt (gleiche
   * `messageId` oder dieselbe Bestell-Nr. von derselben Nummer), 422
   * `not_an_order` ohne etwas zu speichern - auch nicht den Text.
   */
  async ingest(body: unknown): Promise<Result<IngestResult>> {
    try {
      return await this.ingestChecked(body)
    } catch (error) {
      // Ein Datenbankfehler trägt `sql` und `parameters` - mit Text, Nummer und
      // Namen der Kundschaft. Der globale Fehlerhandler würde das ins Journal
      // schreiben. Darum: hier abfangen, nur Art und Code melden.
      const original = (error as { original?: { code?: unknown } } | null)
        ?.original
      console.error(
        '[ERROR] [eingang] Annahme fehlgeschlagen:',
        error instanceof Error ? error.name : 'Error',
        typeof original?.code === 'string' ? original.code : ''
      )
      return failure(500, 'internal_error', 'Interner Serverfehler.')
    }
  }

  private async ingestChecked(body: unknown): Promise<Result<IngestResult>> {
    const checked = validateIngest(body)
    if (checked.ok === false) return checked
    const { messageId, from, pushName, text, receivedAt, chatJid, messageKey } =
      checked.data
    const known = (entry: InboxEntry): Result<IngestResult> => ({
      ok: true,
      status: 200,
      data: { id: entry.id, status: entry.status },
    })

    const byMessage = await InboxEntry.findOne({
      where: { source: 'whatsapp', messageId },
    })
    if (byMessage) return known(byMessage)

    const parsed = messageCore.parseOrderMessage(text)
    if (!parsed.ok) {
      return failure(
        422,
        'not_an_order',
        'Die Nachricht ist keine Warenkorb-Bestellung.'
      )
    }
    const order = parsed.order
    const now = this.catalogue.now()

    try {
      return await getSequelize().transaction(async (transaction) => {
        // Der Kunde schickt dieselbe Bestellung noch einmal (neue Nachricht,
        // gleiche Bestell-Nr., gleiche Nummer): nicht zweimal anzeigen.
        // Ohne Nummer gibt es keinen Absender zum Vergleichen: kein Zwilling.
        const twin =
          from === null
            ? null
            : await InboxEntry.findOne({
                where: {
                  source: 'whatsapp',
                  reference: order.reference,
                  phone: from,
                  anonymizedAt: null,
                },
                order: [['id', 'ASC']],
                transaction,
              })
        if (twin) return known(twin)
        const entry = await InboxEntry.create(
          {
            source: 'whatsapp',
            messageId,
            reference: order.reference,
            phone: from,
            pushName,
            rawText: text,
            parsed: JSON.stringify(order),
            status: 'neu',
            receivedAt,
            chatJid,
            messageKey: messageKey ? JSON.stringify(messageKey) : null,
            lastIncomingAt: chatJid ? clampToNow(receivedAt, now) : null,
          },
          { transaction }
        )
        // Kein Name, kein Telefon, kein Text im Audit.
        await audit(
          null,
          'create',
          'eingang',
          entry.id,
          {
            source: 'whatsapp',
            reference: order.reference,
            items: order.items.length,
          },
          { transaction, userId: null }
        )
        // TASK-094: der Kunde sieht sofort, dass es angekommen ist.
        if (entry.chatJid && entry.messageKey) {
          const open = await this.isOpenNow(now)
          await queueReaction(
            entry,
            open ? waCore.REACTION_OPEN : waCore.REACTION_CLOSED,
            now,
            transaction
          )
        }
        return {
          ok: true as const,
          status: 201,
          data: { id: entry.id, status: entry.status },
        }
      })
    } catch (error) {
      // Zwei gleiche Nachrichten gleichzeitig: die zweite findet die erste.
      if (error instanceof UniqueConstraintError) {
        const entry = await InboxEntry.findOne({
          where: { source: 'whatsapp', messageId },
        })
        if (entry) return known(entry)
      }
      throw error
    }
  }

  async list(query: { status?: unknown }): Promise<Result<InboxEntryDto[]>> {
    const allowed = ['neu', 'uebernommen', 'verworfen']
    let statuses = ['neu']
    if (query.status !== undefined) {
      if (typeof query.status !== 'string') {
        return failure(400, 'invalid_status', 'Der Status ist ungültig.')
      }
      statuses = query.status
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (statuses.length === 0 || statuses.some((s) => !allowed.includes(s))) {
        return failure(
          400,
          'invalid_status',
          'Status: neu, uebernommen oder verworfen.'
        )
      }
    }
    const rows = await InboxEntry.findAll({
      where: { status: { [Op.in]: statuses } },
      order: [
        ['receivedAt', 'ASC'],
        ['id', 'ASC'],
      ],
    })
    return { ok: true, status: 200, data: await this.dtos(rows) }
  }

  /**
   * Antworten der Kundschaft, die noch keiner gesehen hat - auch bei schon
   * übernommenen Einträgen (sie stehen nicht mehr unter „neu“).
   */
  async listReplies(): Promise<Result<InboxEntryDto[]>> {
    const rows = await InboxEntry.findAll({
      where: { replyUnseenAt: { [Op.ne]: null }, status: 'uebernommen' },
      order: [['replyUnseenAt', 'ASC']],
    })
    return { ok: true, status: 200, data: await this.dtos(rows) }
  }

  /** TASK-095: Zähler der KI-Vorschläge (nur der Inhaber), ohne Inhalte. */
  /** Fehler wie bei `nachricht()`: im Log nur Name und Code, nie Inhalte. */
  private async guarded<T>(
    label: string,
    work: () => Promise<Result<T>>
  ): Promise<Result<T>> {
    try {
      return await work()
    } catch (error) {
      const original = (error as { original?: { code?: unknown } } | null)
        ?.original
      console.error(
        `[ERROR] [eingang] ${label} fehlgeschlagen:`,
        error instanceof Error ? error.name : 'Error',
        typeof original?.code === 'string' ? original.code : ''
      )
      return failure(500, 'internal_error', 'Interner Serverfehler.')
    }
  }

  async kiStatistik(): Promise<Result<KiStats>> {
    return this.guarded('KI-Statistik', () => this.kiStatistikChecked())
  }

  private async kiStatistikChecked(): Promise<Result<KiStats>> {
    return {
      ok: true,
      status: 200,
      data: await this.ki.stats(this.catalogue.now()),
    }
  }

  async get(id: unknown): Promise<Result<InboxEntryDto>> {
    const entry = await findEntry(id)
    if (!entry) return notFound()
    return { ok: true, status: 200, data: await this.detail(entry) }
  }

  /** Eintrag mit Verlauf (Ursprungsnachricht, Folgenachrichten, Ausgang). */
  private async detail(
    entry: InboxEntry,
    transaction?: Transaction
  ): Promise<InboxEntryDto> {
    const [messages, outbox] = await Promise.all([
      InboxMessage.findAll({ where: { entryId: entry.id }, transaction }),
      InboxOutbox.findAll({
        where: { entryId: entry.id, status: { [Op.ne]: 'ersetzt' } },
        transaction,
      }),
    ])
    const counts = await outboxCounts([entry.id], transaction)
    const verlauf: InboxVerlaufItem[] = [
      {
        key: 'bestellung',
        richtung: 'ein',
        art: 'bestellung',
        kind: null,
        emoji: null,
        text: entry.rawText ?? '',
        status: null,
        fehler: null,
        at: iso(entry.receivedAt) as string,
      },
      ...messages.map((m) => ({
        key: `m${m.id}`,
        richtung: 'ein' as const,
        art: 'nachricht' as const,
        kind: null,
        emoji: null,
        text: m.text ?? '',
        status: null,
        fehler: null,
        at: iso(m.receivedAt) as string,
      })),
      ...outbox.map((o) => ({
        key: `o${o.id}`,
        richtung: 'aus' as const,
        art: o.art === 'reaktion' ? ('reaktion' as const) : ('text' as const),
        kind: o.kind ?? null,
        emoji: o.emoji ?? null,
        text: o.text ?? '',
        status: o.status,
        fehler: o.errorCode ?? null,
        at: iso(o.sentAt ?? o.queuedAt) as string,
      })),
    ]
    verlauf.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    return { ...this.dto(entry, counts.get(entry.id)), verlauf }
  }

  /**
   * „Verwerfen“: `neu → verworfen`. Wiederholen ist harmlos (200). Optional
   * `{ grund: 'kein_bestellwunsch' }` (TASK-095: „Kein Bestellwunsch“ bei einem
   * KI-Vorschlag - zählt als Fehlalarm in der Auswertung).
   */
  async discard(
    id: unknown,
    req: Request,
    body?: unknown
  ): Promise<Result<InboxEntryDto>> {
    return this.guarded('Verwerfen', () => this.discardChecked(id, req, body))
  }

  private async discardChecked(
    id: unknown,
    req: Request,
    body?: unknown
  ): Promise<Result<InboxEntryDto>> {
    const rawReason = (body as Record<string, unknown> | null | undefined)?.[
      'grund'
    ]
    let handledReason: string | null = null
    if (rawReason !== undefined && rawReason !== null) {
      if (rawReason !== 'kein_bestellwunsch') {
        return failure(
          400,
          'invalid_reason',
          'Der Grund ist ungültig (erlaubt: kein_bestellwunsch).',
          { field: 'grund' }
        )
      }
      handledReason = rawReason
    }
    return getSequelize().transaction(async (transaction) => {
      const entry = await findEntry(id, transaction)
      if (!entry) return notFound<InboxEntryDto>()
      if (entry.status === 'uebernommen') {
        return failure<InboxEntryDto>(
          409,
          'already_adopted',
          'Dieser Eintrag ist schon als Vorbestellung übernommen.'
        )
      }
      if (entry.status === 'neu') {
        await entry.update(
          {
            status: 'verworfen',
            handledAt: new Date(),
            handledBy: req.user?.id ?? null,
            handledReason,
            questionOpenAt: null,
            replyUnseenAt: null,
          },
          { transaction }
        )
        await audit(
          req,
          'discard',
          'eingang',
          entry.id,
          {
            reference: entry.reference,
            ...(handledReason ? { reason: handledReason } : {}),
          },
          { transaction }
        )
      }
      return {
        ok: true as const,
        status: 200,
        data: await this.detail(entry, transaction),
      }
    })
  }

  /**
   * „Übernommen“ nachträglich melden (die Erfassung kann stattdessen
   * `inboxId` beim Speichern mitschicken - das ist der saubere Weg).
   */
  async markAdopted(
    id: unknown,
    body: unknown,
    req: Request
  ): Promise<Result<InboxEntryDto>> {
    const preorderId = (body as Record<string, unknown> | null)?.['preorderId']
    if (
      typeof preorderId !== 'number' ||
      !Number.isSafeInteger(preorderId) ||
      preorderId < 1
    ) {
      return failure(
        400,
        'invalid_preorder_id',
        'preorderId muss die Nummer einer Vorbestellung sein.'
      )
    }
    return getSequelize().transaction(async (transaction) => {
      const entry = await findEntry(id, transaction)
      if (!entry) return notFound<InboxEntryDto>()
      if (!(await Preorder.findByPk(preorderId, { transaction }))) {
        return failure<InboxEntryDto>(
          404,
          'preorder_not_found',
          'Diese Vorbestellung existiert nicht.'
        )
      }
      if (entry.status === 'uebernommen' && entry.preorderId === preorderId) {
        return {
          ok: true as const,
          status: 200,
          data: await this.detail(entry, transaction),
        }
      }
      if (entry.status !== 'neu') {
        return failure<InboxEntryDto>(
          409,
          'already_handled',
          'Dieser Eintrag ist schon erledigt.'
        )
      }
      await adoptEntry(
        entry.id,
        preorderId,
        req,
        transaction,
        this.catalogue.now()
      )
      await entry.reload({ transaction })
      return {
        ok: true as const,
        status: 200,
        data: await this.detail(entry, transaction),
      }
    })
  }

  // ---------------------------------------------- TASK-105: Kunden-App

  /**
   * Eine geprüfte Bestellung aus der Kunden-App (`validateAppOrder`) als
   * Eintrag `source = app`. Dieselbe Kennung der App (`bestellId`) legt nie
   * einen zweiten Eintrag an (Wiederholung nach Funkloch) → 200 statt 201.
   */
  async ingestApp(input: {
    kundeId: number
    order: AppOrderInput
  }): Promise<Result<{ id: number; reference: string; created: boolean }>> {
    const { kundeId, order } = input
    const messageId = `app:${kundeId}:${order.clientId}`
    const known = (
      entry: InboxEntry
    ): Result<{ id: number; reference: string; created: boolean }> => ({
      ok: true,
      status: 200,
      data: { id: entry.id, reference: entry.reference, created: false },
    })
    const existing = await InboxEntry.findOne({
      where: { source: SOURCE_APP, messageId },
    })
    if (existing) return known(existing)
    const parsed = {
      reference: '',
      items: order.items.map((i) => ({
        name: i.name,
        quantity: i.quantity,
        note: null,
        text: `${i.quantity}× ${i.name}`,
      })),
      pickupDate: order.pickupDate,
      pickupTime: order.pickupTime,
      place: 'Laden',
      name: order.name,
      note: order.note,
      estimate: order.estimate,
      unparsed: [],
      problems: [],
    }
    type Created = Result<{ id: number; reference: string; created: boolean }>
    try {
      return await getSequelize().transaction(async (transaction) => {
        // Grenzen zählen in der Datenbank (überleben einen Neustart); die
        // Transaktion ist serialisiert, zwei Bestellungen zählen nicht gleich.
        const open = { source: SOURCE_APP, status: 'neu', anonymizedAt: null }
        const ownOpen = await InboxEntry.count({
          where: { ...open, externKundeId: kundeId },
          transaction,
        })
        if (ownOpen >= kartenCore.APP_ORDER_MAX_OPEN_PER_CARD) {
          return failure(
            409,
            'zu_viele_offen',
            `Sie haben schon ${ownOpen} offene Bestellungen. Bitte warten Sie, bis wir sie bestätigt haben, oder rufen Sie uns an.`
          ) as Created
        }
        const allOpen = await InboxEntry.count({ where: open, transaction })
        if (allOpen >= kartenCore.APP_ORDER_MAX_OPEN_TOTAL) {
          const since = new Date(
            this.catalogue.now().getTime() - 60 * 60 * 1000
          )
          const noted = await AuditLog.count({
            where: {
              action: 'app_eingang_voll',
              createdAt: { [Op.gte]: since },
            },
            transaction,
          })
          if (noted === 0) {
            await audit(
              null,
              'app_eingang_voll',
              'eingang',
              null,
              { offen: allOpen },
              { transaction, userId: null }
            )
          }
          return failure(
            429,
            'eingang_voll',
            'Gerade gehen sehr viele Bestellungen ein. Bitte versuchen Sie es später noch einmal oder rufen Sie uns an.'
          ) as Created
        }
        const reference = await uniqueAppReference(
          async (ref) =>
            (await InboxEntry.count({
              where: { reference: ref },
              transaction,
            })) > 0
        )
        parsed.reference = reference
        const entry = await InboxEntry.create(
          {
            source: SOURCE_APP,
            messageId,
            reference,
            phone: order.phone,
            pushName: null,
            rawText: appOrderText(parsed),
            parsed: JSON.stringify(parsed),
            status: 'neu',
            receivedAt: this.catalogue.now(),
            externKundeId: kundeId,
          },
          { transaction }
        )
        // Kein Name, kein Telefon, kein Text im Audit.
        await audit(
          null,
          'create',
          'eingang',
          entry.id,
          { source: SOURCE_APP, reference, items: order.items.length },
          { transaction, userId: null }
        )
        return {
          ok: true as const,
          status: 201,
          data: { id: entry.id, reference, created: true },
        }
      })
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        const entry = await InboxEntry.findOne({
          where: { source: SOURCE_APP, messageId },
        })
        if (entry) return known(entry)
      }
      throw error
    }
  }

  /**
   * „Rückfrage stellen“ an eine App-Bestellung: der Text erscheint in der App
   * (dort mit Anruf-Knopf). Leerer Text nimmt die Rückfrage zurück.
   */
  async appRueckfrage(
    id: unknown,
    body: unknown,
    req: Request
  ): Promise<Result<InboxEntryDto>> {
    const raw = (body as Record<string, unknown> | null)?.['text']
    const text =
      typeof raw === 'string'
        ? raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()
        : null
    if (text === null || text.length > 500) {
      return failure(
        400,
        'invalid_text',
        'Bitte einen Text mit höchstens 500 Zeichen angeben.',
        { field: 'text' }
      )
    }
    // TASK-111: der Text geht an die VM und von dort in die App der Kundschaft -
    // dieselbe Prüfung wie beim Senden (keine Links, keine Formatzeichen).
    if (text !== '') {
      const geprueft = syncCore.validateRueckfrage(text) as {
        ok: boolean
        code?: string
      }
      if (!geprueft.ok) {
        return failure(
          400,
          'invalid_text',
          geprueft.code === 'link'
            ? 'Die Rückfrage darf keinen Link enthalten.'
            : geprueft.code === 'zeichen'
            ? 'Die Rückfrage enthält unzulässige Zeichen.'
            : 'Bitte einen Text mit höchstens 500 Zeichen angeben.',
          { field: 'text' }
        )
      }
    }
    return getSequelize().transaction(async (transaction) => {
      const entry = await findEntry(id, transaction)
      if (!entry) return notFound<InboxEntryDto>()
      if (entry.source !== SOURCE_APP) {
        return failure<InboxEntryDto>(
          409,
          'not_app',
          'Rückfragen an die App gehen nur bei Bestellungen aus der Kunden-App.'
        )
      }
      if (entry.status !== 'neu' || entry.anonymizedAt) {
        return failure<InboxEntryDto>(
          409,
          'already_handled',
          'Dieser Eintrag ist schon erledigt.'
        )
      }
      await entry.update(
        {
          appRueckfrage: text || null,
          questionOpenAt: text ? new Date() : null,
        },
        { transaction }
      )
      await audit(
        req,
        text ? 'app_rueckfrage' : 'app_rueckfrage_zurueck',
        'eingang',
        entry.id,
        { reference: entry.reference },
        { transaction }
      )
      return {
        ok: true as const,
        status: 200,
        data: await this.detail(entry, transaction),
      }
    })
  }

  /** Die Bestellungen einer Karte für die App (neueste zuerst, höchstens 20). */
  async appOrdersOf(kundeId: number): Promise<AppOrderDto[]> {
    const rows = await InboxEntry.findAll({
      where: { source: SOURCE_APP, externKundeId: kundeId, anonymizedAt: null },
      order: [['id', 'DESC']],
      limit: 20,
    })
    const preorderIds = rows
      .map((r) => r.preorderId)
      .filter((v): v is number => typeof v === 'number')
    const preorders = preorderIds.length
      ? await Preorder.findAll({ where: { id: { [Op.in]: preorderIds } } })
      : []
    const byId = new Map(preorders.map((p) => [p.id, p]))
    return rows.map((entry) =>
      appOrderDto(entry, entry.preorderId ? byId.get(entry.preorderId) : null)
    )
  }

  /**
   * TASK-111 §4.6: eine Bestellung, die die Box von der VM abgeholt hat, als
   * Eintrag `source = app` im Eingang (ersetzt `ingestApp`). **Unsichere
   * Eingabe:** die Box prüft sie noch einmal mit `validateAppOrder` in der
   * Betriebsart `eingang` und mit dem eigenen Katalog.
   *
   * - **hart** ungültig (Form): kein Eintrag → `ungueltig`
   * - **weich** (Artikel/Tag/Zeit/Vorlauf): Eintrag mit Problem-Codes in
   *   `parsed.problems` (= „bitte prüfen“); ein Mensch entscheidet
   * - Wiederholung (verlorene Quittung): derselbe Eintrag, nie ein zweiter
   * - Grenzen („3 offen je Karte“, „30 offen“) zählt die VM; hier gibt es nur
   *   den Sicherheitsdeckel beim Abholen (`extern-sync`)
   * - keine Namen, Telefonnummern oder Texte in Log und Audit
   */
  async ingestVonVm(input: {
    instanz: string
    zeile: {
      uid: string
      kartennummer: string
      bestellId: string
      reference: string
      eingabe: Record<string, unknown> | null
      eingegangenAm: string
    }
    /** Der freigegebene hq-Katalog (mit Preisen), wie bisher für `validateAppOrder`. */
    products: unknown[]
  }): Promise<VmIngestResult> {
    const { instanz, zeile } = input
    const kunde = await ExternKunde.findOne({
      where: { kartenNummer: zeile.kartennummer },
    })
    if (!kunde) return { ergebnis: 'karte_unbekannt' }
    const vmBestellung = `${instanz}:${zeile.uid}`
    const messageId = `app:${kunde.id}:${zeile.bestellId}`
    const bekannt = async (): Promise<VmIngestResult | null> => {
      const hier = await InboxEntry.findOne({
        where: {
          source: SOURCE_APP,
          [Op.or]: [{ vmBestellung }, { messageId }],
        },
      })
      if (!hier) return null
      // Neue VM-Instanz, dieselbe Bestellung der App (gleiche Karte und
      // `bestellId`): der Status soll künftig zur neuen Instanz gehen.
      const alt = hier.vmBestellung ?? ''
      if (!alt.startsWith(`${instanz}:`) && !hier.anonymizedAt) {
        try {
          await hier.update({ vmBestellung })
        } catch (error) {
          if (!(error instanceof UniqueConstraintError)) throw error
        }
      }
      return {
        ergebnis: 'eingang',
        reference: hier.reference,
        created: false,
        probleme: 0,
      }
    }
    const schonDa = await bekannt()
    if (schonDa) return schonDa
    if (!zeile.eingabe) return { ergebnis: 'ungueltig', code: 'eingabe' }

    const now = this.catalogue.now()
    const eingegangen = syncCore.begrenzeEingegangenAm(
      zeile.eingegangenAm,
      now.getTime()
    ) as { wert: string; begrenzt: boolean }
    const parts = waCore.berlinParts(new Date(eingegangen.wert)) as {
      date: string
      time: string
    }
    const hours = new Map<string, { opens: string; closes: string } | null>()
    const dates = new Set<string>()
    for (let i = 0; i <= kartenCore.APP_ORDER_MAX_DAYS; i += 1) {
      dates.add(kartenCore.addDays(parts.date, i) as string)
    }
    const wunsch = (zeile.eingabe as { abholtag?: unknown }).abholtag
    if (typeof wunsch === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(wunsch)) {
      dates.add(wunsch)
    }
    for (const date of dates) hours.set(date, await this.hoursOnDate(date))
    const checked = kartenCore.validateAppOrder(
      syncCore.eingabeFuerPruefung(zeile),
      {
        betriebsart: 'eingang',
        products: publicCore.publicAssortment(input.products),
        today: parts.date,
        nowTime: parts.time,
        hoursOn: (date: string) => hours.get(date) ?? null,
      }
    )
    if (!checked.ok) {
      return { ergebnis: 'ungueltig', code: String(checked.code ?? 'form') }
    }
    const order = checked.order as AppOrderInput
    const problems: string[] = (
      (checked.probleme ?? []) as Array<{ code: string }>
    ).map((p) => p.code)
    if (eingegangen.begrenzt) problems.push('eingegangen_zeit')

    type Created = VmIngestResult
    try {
      return await getSequelize().transaction(async (transaction) => {
        const reference = await uniqueAppReference(
          async (ref) =>
            (await InboxEntry.count({
              where: { reference: ref },
              transaction,
            })) > 0,
          (() => {
            let first = true
            return () => {
              if (first && /^A-[A-Z0-9]{4}$/.test(zeile.reference)) {
                first = false
                return zeile.reference
              }
              first = false
              return appReference()
            }
          })()
        )
        const parsed = {
          reference,
          items: order.items.map((i) => ({
            name: i.name,
            quantity: i.quantity,
            note: null,
            text: `${i.quantity}× ${i.name}`,
          })),
          pickupDate: order.pickupDate,
          pickupTime: order.pickupTime,
          place: 'Laden',
          name: order.name,
          note: order.note,
          estimate: order.estimate,
          unparsed: [],
          problems,
        }
        const entry = await InboxEntry.create(
          {
            source: SOURCE_APP,
            messageId,
            reference,
            phone: order.phone,
            pushName: null,
            rawText: appOrderText(parsed),
            parsed: JSON.stringify(parsed),
            status: 'neu',
            receivedAt: new Date(eingegangen.wert),
            externKundeId: kunde.id,
            vmBestellung,
          },
          { transaction }
        )
        // Kein Name, kein Telefon, kein Text im Audit.
        await audit(
          null,
          'create',
          'eingang',
          entry.id,
          {
            source: SOURCE_APP,
            reference,
            items: order.items.length,
            probleme: problems.length,
            quelle: 'vm',
          },
          { transaction, userId: null }
        )
        return {
          ergebnis: 'eingang',
          reference,
          created: true,
          probleme: problems.length,
        } as Created
      })
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        const dup = await bekannt()
        if (dup) return dup
      }
      throw error
    }
  }

  /**
   * TASK-111 §4.4: Snapshot `zeiten` - die Wochentabelle (wie
   * `/oeffentlich/oeffnungszeiten`) und je Datum heute … heute + 45 die
   * Öffnungszeit **inklusive Bäckereikalender** (`hoursOnDate`).
   */
  async zeitenFuerVm(today: string): Promise<{
    zeiten: Record<string, { opens: string; closes: string } | null>
    quelle: 'standard' | 'eingestellt'
    abholtage: Record<string, { opens: string; closes: string } | null>
  }> {
    const stored = await this.openingHours()
    const table = stored ?? standardOpeningHours()
    const abholtage: Record<string, { opens: string; closes: string } | null> =
      {}
    for (let i = 0; i <= syncCore.ZEITEN_VORLAUF_TAGE; i += 1) {
      const date = kartenCore.addDays(today, i) as string
      abholtage[date] = await this.hoursOnDate(date)
    }
    return {
      zeiten: publicCore.publicOpeningHours(table),
      quelle: stored ? 'eingestellt' : 'standard',
      abholtage,
    }
  }

  // ------------------------------------------------ TASK-094: Öffnungszeiten

  /** Die gespeicherte Einstellung oder `null` (nicht eingerichtet → immer offen). */
  async openingHours(
    transaction?: Transaction
  ): Promise<Record<string, { opens: string; closes: string } | null> | null> {
    const row = await AppSetting.findByPk(OPENING_HOURS_KEY, { transaction })
    if (!row) return null
    try {
      const checked = waCore.normalizeOpeningHours(JSON.parse(row.value))
      return checked.ok ? checked.hours : null
    } catch {
      return null
    }
  }

  /**
   * TASK-105: Öffnungszeit an einem Tag (`YYYY-MM-DD`) für Abholungen aus der
   * App - eingestellte Zeiten, sonst die Standardzeiten; Ruhetag, Feiertag
   * und geschlossene Tage aus dem Bäckereikalender sind `null`.
   */
  async hoursOnDate(
    date: string
  ): Promise<{ opens: string; closes: string } | null> {
    const hours = (await this.openingHours()) ?? standardOpeningHours()
    try {
      if (this.dayClosed?.(date)) return null
    } catch {
      // Kalender unlesbar: nur die Wochentabelle gilt
    }
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay() || 7
    return hours[String(weekday)] ?? null
  }

  /** Ist jetzt geöffnet (Zeitfenster **und** kein Ruhetag/Feiertag)? */
  async isOpenNow(now: Date, transaction?: Transaction): Promise<boolean> {
    const hours = await this.openingHours(transaction)
    if (!hours) return true
    const { date } = waCore.berlinParts(now) as { date: string }
    let closed = false
    try {
      closed = this.dayClosed ? this.dayClosed(date) : false
    } catch {
      closed = false
    }
    return waCore.isOpenAt(hours, now, closed) as boolean
  }

  async settings(): Promise<Result<EingangSettingsDto>> {
    return {
      ok: true,
      status: 200,
      data: {
        antwortenAktiv: antwortenAktiv(),
        oeffnungszeiten: await this.openingHours(),
        standard: standardOpeningHours(),
      },
    }
  }

  /** Inhaber: Öffnungszeiten für 💤 / 👀 setzen (`null` = löschen → immer 👀). */
  async saveOpeningHours(
    body: unknown,
    req: Request
  ): Promise<Result<EingangSettingsDto>> {
    const raw = (body as Record<string, unknown> | null)?.['oeffnungszeiten']
    if (raw === undefined) {
      return failure(
        400,
        'invalid_body',
        'oeffnungszeiten fehlt (Objekt oder null).',
        { field: 'oeffnungszeiten' }
      )
    }
    let value: string | null = null
    if (raw !== null) {
      const checked = waCore.normalizeOpeningHours(raw)
      if (!checked.ok) {
        return failure(400, 'invalid_opening_hours', checked.message, {
          field: 'oeffnungszeiten',
        })
      }
      value = JSON.stringify(checked.hours)
    }
    await getSequelize().transaction(async (transaction) => {
      if (value === null) {
        await AppSetting.destroy({
          where: { key: OPENING_HOURS_KEY },
          transaction,
        })
      } else {
        await AppSetting.upsert(
          {
            key: OPENING_HOURS_KEY,
            value,
            updatedBy: req.user?.id ?? null,
          },
          { transaction }
        )
      }
      await audit(
        req,
        'update',
        'eingang_settings',
        OPENING_HOURS_KEY,
        { set: value !== null },
        { transaction }
      )
    })
    return this.settings()
  }

  /**
   * Jede Minute (`server.ts`): offene Einträge mit 💤 bekommen 👀, sobald
   * geöffnet ist. Sicher bei mehreren Prozessen: die Umstellung ist ein
   * bedingtes UPDATE (`reaction = '💤'`), nur wer sie gewinnt legt den Auftrag
   * an. Gibt die Zahl der umgestellten Einträge zurück.
   */
  async sweepOpening(): Promise<number> {
    if (!antwortenAktiv()) return 0
    const now = this.catalogue.now()
    const waiting = await InboxEntry.findAll({
      where: {
        reaction: waCore.REACTION_CLOSED,
        status: 'neu',
        anonymizedAt: null,
      },
      order: [['id', 'ASC']],
    })
    if (waiting.length === 0 || !(await this.isOpenNow(now))) return 0
    let switched = 0
    for (const candidate of waiting) {
      const done = await getSequelize().transaction(async (transaction) => {
        const entry = await InboxEntry.findByPk(candidate.id, { transaction })
        if (!entry || !(await canQueueReaction(entry, now, transaction))) {
          return false
        }
        const [changed] = await InboxEntry.update(
          { reaction: waCore.REACTION_OPEN },
          {
            where: {
              id: entry.id,
              reaction: waCore.REACTION_CLOSED,
              status: 'neu',
            },
            transaction,
          }
        )
        if (changed !== 1) return false
        await enqueueReaction(entry, waCore.REACTION_OPEN, now, transaction)
        return true
      })
      if (done) switched += 1
    }
    return switched
  }

  // ---------------------------------------- TASK-094: Nachrichten vom Kunden

  /**
   * `POST /api/eingang/whatsapp/nachricht`: jede andere Text-Nachricht aus
   * einem Einzelchat. 201 an einen Eintrag desselben Chats angehängt, 204 nicht
   * zugeordnet (nichts gespeichert, nichts geloggt - nur der Zähler).
   * Hier hängt später die KI-Zuordnung (TASK-095) ein: statt 204 wird dann
   * geprüft, ob die Nachricht eine neue Bestellung ist (503 `llm_unavailable`,
   * wenn das Modell nicht erreichbar ist).
   */
  async nachricht(body: unknown): Promise<Result<{ entryId: number } | null>> {
    try {
      return await this.nachrichtChecked(body)
    } catch (error) {
      const original = (error as { original?: { code?: unknown } } | null)
        ?.original
      console.error(
        '[ERROR] [eingang] Folgenachricht fehlgeschlagen:',
        error instanceof Error ? error.name : 'Error',
        typeof original?.code === 'string' ? original.code : ''
      )
      return failure(500, 'internal_error', 'Interner Serverfehler.')
    }
  }

  private async nachrichtChecked(
    body: unknown
  ): Promise<Result<{ entryId: number } | null>> {
    const bad = (field: string, message: string) =>
      failure<never>(400, 'invalid_body', message, { field })
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return bad('body', 'Der Body muss ein JSON-Objekt sein.')
    }
    const raw = body as Record<string, unknown>
    const messageId =
      typeof raw['messageId'] === 'string' ? raw['messageId'].trim() : ''
    if (!messageId || messageId.length > MESSAGE_ID_MAX) {
      return bad('messageId', 'messageId fehlt oder ist zu lang.')
    }
    if (typeof raw['chatJid'] !== 'string' || raw['chatJid'].trim() === '') {
      return bad('chatJid', 'chatJid fehlt.')
    }
    if (typeof raw['text'] !== 'string' || raw['text'].trim() === '') {
      return bad('text', 'text fehlt.')
    }
    if (messageCore.utf8Length(raw['text']) > INBOX_MAX_TEXT_BYTES) {
      return failure<never>(
        413,
        'payload_too_large',
        `Der Text ist länger als ${INBOX_MAX_TEXT_BYTES / 1024} KB.`,
        { field: 'text' }
      )
    }
    const receivedAt =
      typeof raw['receivedAt'] === 'string'
        ? new Date(raw['receivedAt'])
        : new Date(NaN)
    if (Number.isNaN(receivedAt.getTime())) {
      return bad('receivedAt', 'receivedAt muss ein ISO-Zeitpunkt sein.')
    }
    if (raw['kontext'] !== undefined && raw['kontext'] !== null) {
      if (!Array.isArray(raw['kontext'])) {
        return bad('kontext', 'kontext muss eine Liste sein.')
      }
    }
    // `kontext` (bis zu 5 frühere Nachrichten desselben Chats) liest nur die
    // KI-Zuordnung (TASK-095) - und nur, wenn kein Eintrag passt.

    const chatJid = waCore.normalizeChatJid(raw['chatJid']) as string | null
    const now = this.catalogue.now()
    const text = raw['text'] as string
    const noMatch = (): Result<null> => {
      this.unmatched += 1
      return { ok: true, status: 204, data: null }
    }
    if (!chatJid) return noMatch() // Gruppe, Status, Unbekanntes

    try {
      const attached = await getSequelize().transaction(async (transaction) => {
        // Die Bestellung selbst (Warenkorb-Nachricht) ist kein Folgetext.
        if (
          await InboxEntry.findOne({
            where: { source: 'whatsapp', messageId },
            transaction,
          })
        ) {
          return noMatch()
        }
        // Dieselbe KI-Nachricht noch einmal (Wiederholung des Empfängers): 201
        // mit demselben Eintrag, kein Folgetext, `replyUnseenAt` bleibt.
        const own = await InboxEntry.findOne({
          where: { source: SOURCE_KI, messageId },
          transaction,
        })
        if (own) {
          return { ok: true as const, status: 201, data: { entryId: own.id } }
        }
        const entry = await this.openEntryOf(chatJid, now, transaction)
        // Kein offener Eintrag in diesem Chat: vielleicht eine neue Bestellung
        // (TASK-095, ausserhalb der Transaktion - das Modell braucht Sekunden).
        if (!entry) return null
        return this.attachMessage(
          entry,
          { messageId, text, receivedAt, now },
          transaction
        )
      })
      if (attached !== null) return attached
    } catch (error) {
      // Dieselbe Nachricht zweimal gleichzeitig: die zweite findet die erste.
      if (error instanceof UniqueConstraintError) {
        const message = await InboxMessage.findOne({ where: { messageId } })
        if (message) {
          return { ok: true, status: 201, data: { entryId: message.entryId } }
        }
      }
      throw error
    }
    return this.freitext({
      messageId,
      chatJid,
      text,
      receivedAt,
      kontext: raw['kontext'],
      from: raw['from'],
      pushName: raw['pushName'],
      messageKey: raw['messageKey'],
      now,
      noMatch,
    })
  }

  /** Der neueste offene Eintrag des Chats (`neu`/`uebernommen`, Chat aktiv). */
  private async openEntryOf(
    chatJid: string,
    now: Date,
    transaction: Transaction
  ): Promise<InboxEntry | null> {
    const since = new Date(now.getTime() - LIMITS.chatActiveMs)
    return InboxEntry.findOne({
      where: {
        chatJid,
        status: { [Op.in]: ['neu', 'uebernommen'] },
        anonymizedAt: null,
        lastIncomingAt: { [Op.gte]: since },
      },
      order: [
        ['lastIncomingAt', 'DESC'],
        ['id', 'DESC'],
      ],
      transaction,
    })
  }

  /** Eine Folgenachricht an einen offenen Eintrag hängen (idempotent). */
  private async attachMessage(
    entry: InboxEntry,
    message: { messageId: string; text: string; receivedAt: Date; now: Date },
    transaction: Transaction
  ): Promise<{ ok: true; status: 201; data: { entryId: number } }> {
    const { messageId, text, receivedAt, now } = message
    const done = {
      ok: true as const,
      status: 201 as const,
      data: { entryId: entry.id },
    }
    const again = await InboxMessage.findOne({
      where: { entryId: entry.id, messageId },
      transaction,
    })
    if (again) return done
    await InboxMessage.create(
      { entryId: entry.id, messageId, text, receivedAt },
      { transaction }
    )
    const incoming = clampToNow(receivedAt, now)
    const last = entry.lastIncomingAt
    await entry.update(
      {
        lastIncomingAt: last && last > incoming ? last : incoming,
        replyUnseenAt: now,
        questionOpenAt: null,
      },
      { transaction }
    )
    const count = await InboxMessage.count({
      where: { entryId: entry.id },
      transaction,
    })
    // Weder Text noch Nummer im Audit: nur Nummern.
    await audit(
      null,
      'message',
      'eingang',
      entry.id,
      { reference: entry.reference, messages: count },
      { transaction, userId: null }
    )
    return done
  }

  /**
   * TASK-095: eine Nachricht ohne passenden Eintrag an das lokale Modell geben.
   * Aus (`LLM_BASE_URL` leer) → 204 wie bisher. Bestellung → neuer Eintrag
   * `whatsapp-ki`, **ohne** automatische Reaktion (✅ erst nach dem Übernehmen).
   */
  private async freitext(input: {
    messageId: string
    chatJid: string
    text: string
    receivedAt: Date
    kontext: unknown
    from: unknown
    pushName: unknown
    messageKey: unknown
    now: Date
    noMatch: () => Result<null>
  }): Promise<Result<{ entryId: number } | null>> {
    if (!this.ki.enabled()) return input.noMatch()
    const existing = await InboxEntry.findOne({
      where: { source: SOURCE_KI, messageId: input.messageId },
    })
    if (existing) {
      return { ok: true, status: 201, data: { entryId: existing.id } }
    }
    const outcome = await this.ki.propose({
      messageId: input.messageId,
      text: input.text,
      receivedAt: input.receivedAt,
      kontext: input.kontext,
      catalogue:
        this.catalogue.llmProducts?.() ??
        this.catalogue.products().map((p) => ({ id: p.id, name: p.name })),
      isDayClosed: this.dayClosed ?? undefined,
      now: input.now,
    })
    if (outcome.kind === 'modell_nicht_erreichbar') {
      return failure(
        503,
        'llm_unavailable',
        'Das Sprachmodell ist nicht erreichbar - bitte später noch einmal versuchen.'
      )
    }
    if (outcome.kind !== 'bestellung') return input.noMatch()

    // Telefon, Name und Schlüssel: nachsichtig wie beim Warenkorb (kein Grund
    // für einen Fehler, höchstens keine Antworten).
    const phone =
      typeof input.from === 'string' && PHONE.test(input.from.trim())
        ? input.from.trim()
        : null
    const pushName =
      typeof input.pushName === 'string'
        ? input.pushName.trim().slice(0, PUSH_NAME_MAX) || null
        : null
    const key = waCore.normalizeMessageKey(input.messageKey) as {
      id: string
      remoteJid: string
      participant?: string
    } | null
    const messageKey = key && key.remoteJid === input.chatJid ? key : null
    const order = outcome.order as { reference: string; items: unknown[] }

    try {
      const entry = await getSequelize().transaction(async (transaction) => {
        // Zwei Nachrichten aus demselben neuen Chat, beide fragten das Modell:
        // die zweite wird Folgenachricht der ersten (ihr Vorschlag entfällt,
        // ein Mensch sieht den Text).
        const open = await this.openEntryOf(
          input.chatJid,
          input.now,
          transaction
        )
        if (open) {
          await this.attachMessage(
            open,
            {
              messageId: input.messageId,
              text: input.text,
              receivedAt: input.receivedAt,
              now: input.now,
            },
            transaction
          )
          return open
        }
        const created = await InboxEntry.create(
          {
            source: SOURCE_KI,
            messageId: input.messageId,
            reference: order.reference,
            phone,
            pushName,
            rawText: input.text,
            parsed: JSON.stringify(order),
            kontext: JSON.stringify(outcome.kontext),
            status: 'neu',
            receivedAt: input.receivedAt,
            chatJid: input.chatJid,
            messageKey: messageKey ? JSON.stringify(messageKey) : null,
            lastIncomingAt: clampToNow(input.receivedAt, input.now),
          },
          { transaction }
        )
        // Weder Name noch Telefon noch Text im Audit.
        await audit(
          null,
          'create',
          'eingang',
          created.id,
          {
            source: SOURCE_KI,
            reference: order.reference,
            items: order.items.length,
          },
          { transaction, userId: null }
        )
        return created
      })
      // Keine Reaktion: ein Irrtum der KI wäre eine falsche Quittung.
      return { ok: true, status: 201, data: { entryId: entry.id } }
    } catch (error) {
      // Dieselbe Nachricht zweimal gleichzeitig: die zweite findet die erste.
      if (error instanceof UniqueConstraintError) {
        const again = await InboxEntry.findOne({
          where: { source: SOURCE_KI, messageId: input.messageId },
        })
        if (again) {
          return { ok: true, status: 201, data: { entryId: again.id } }
        }
      }
      throw error
    }
  }

  // -------------------------------------------- TASK-094: Ausgang (Empfänger)

  /**
   * Bis zu 10 fällige Aufträge; sie gelten 2 Minuten als „in Arbeit“ (Lease),
   * danach sind sie wieder fällig. Ist der Schalter aus, kommt nichts raus.
   * Jede Ausgabe zählt als Versuch: nach 5 ohne „gesendet“ bleibt der Auftrag
   * `fehler`. Hier wird **noch einmal** geprüft (Schalter, Chat, Link).
   */
  async ausgang(): Promise<Result<OutboxJobDto[]>> {
    if (!antwortenAktiv()) return { ok: true, status: 200, data: [] }
    const now = this.catalogue.now()
    // Abgelaufene Leases, die schon 5 Ausgaben hatten, geben auf.
    await InboxOutbox.update(
      { status: 'fehler', errorCode: 'lease_abgelaufen', leaseUntil: null },
      {
        where: {
          status: 'in_arbeit',
          leaseUntil: { [Op.lt]: now },
          attempts: { [Op.gte]: LIMITS.maxAttempts },
        },
      }
    )
    await supersedeOldReactions()
    // Zurückgestellte Aufträge (limit_*) verfallen nach 48 Stunden.
    await InboxOutbox.update(
      { status: 'fehler', leaseUntil: null },
      {
        where: {
          status: 'wartet',
          errorCode: { [Op.like]: 'limit_%' },
          queuedAt: { [Op.lt]: new Date(now.getTime() - LIMITS.postponeMaxMs) },
        },
      }
    )
    const due = dueCondition(now)
    const candidates = await InboxOutbox.findAll({
      where: due,
      order: [['id', 'ASC']],
      limit: LIMITS.batch,
    })
    const jobs: OutboxJobDto[] = []
    for (const candidate of candidates) {
      const [claimed] = await InboxOutbox.update(
        {
          status: 'in_arbeit',
          leaseUntil: new Date(now.getTime() + LIMITS.leaseMs),
          attempts: candidate.attempts + 1,
        },
        { where: { ...due, id: candidate.id, attempts: candidate.attempts } }
      )
      if (claimed !== 1) continue // ein anderer Prozess war schneller
      const entry = await InboxEntry.findByPk(candidate.entryId)
      const refusal = entry ? sendRefusal(entry, candidate, now) : 'chat_fehlt'
      if (!entry || refusal) {
        await InboxOutbox.update(
          {
            status: 'fehler',
            errorCode: refusal ?? 'chat_fehlt',
            leaseUntil: null,
          },
          { where: { id: candidate.id } }
        )
        continue
      }
      const chatJid = entry.chatJid as string
      if (candidate.art === 'reaktion') {
        jobs.push({
          id: candidate.id,
          art: 'reaktion',
          chatJid,
          messageKey: JSON.parse(entry.messageKey as string),
          emoji: candidate.emoji as string,
        })
      } else {
        jobs.push({
          id: candidate.id,
          art: 'text',
          chatJid,
          text: candidate.text as string,
        })
      }
    }
    return { ok: true, status: 200, data: jobs }
  }

  /**
   * `POST /ausgang/:id`: `{ ergebnis: 'gesendet' | 'fehler', waMessageId?,
   * fehler? }`. Wiederholbar; ein Fehler (nur ein Code) ist endgültig
   * (`fehler`), nur `limit_*` stellt den Auftrag zurück (ohne Versuch,
   * höchstens 48 Stunden). Ein neuer Versuch wäre ein neuer Auftrag.
   */
  async ausgangErgebnis(
    id: unknown,
    body: unknown
  ): Promise<Result<{ id: number; status: OutboxStatus }>> {
    const text = typeof id === 'number' ? String(id) : id
    if (typeof text !== 'string' || !/^\d{1,9}$/.test(text)) {
      return failure(404, 'not_found', 'Diesen Auftrag gibt es nicht.')
    }
    const raw = (
      body && typeof body === 'object' && !Array.isArray(body) ? body : null
    ) as Record<string, unknown> | null
    const ergebnis = raw?.['ergebnis']
    if (ergebnis !== 'gesendet' && ergebnis !== 'fehler') {
      return failure(
        400,
        'invalid_body',
        'ergebnis muss „gesendet“ oder „fehler“ sein.',
        { field: 'ergebnis' }
      )
    }
    const waMessageId = raw?.['waMessageId']
    if (
      waMessageId !== undefined &&
      waMessageId !== null &&
      (typeof waMessageId !== 'string' || waMessageId.length > 255)
    ) {
      return failure(400, 'invalid_body', 'waMessageId ist ungültig.', {
        field: 'waMessageId',
      })
    }
    const fehler = raw?.['fehler']
    if (
      fehler !== undefined &&
      fehler !== null &&
      (typeof fehler !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(fehler))
    ) {
      return failure(
        400,
        'invalid_body',
        'fehler ist nur ein Code (Buchstaben, Ziffern, _ . : -), kein Text.',
        { field: 'fehler' }
      )
    }
    const job = await InboxOutbox.findByPk(Number(text))
    if (!job) return failure(404, 'not_found', 'Diesen Auftrag gibt es nicht.')
    const now = this.catalogue.now()
    if (ergebnis === 'gesendet') {
      if (job.status !== 'gesendet') {
        await job.update({
          status: 'gesendet',
          sentAt: now,
          errorCode: null,
          leaseUntil: null,
          waMessageId: typeof waMessageId === 'string' ? waMessageId : null,
        })
      }
    } else if (job.status === 'in_arbeit') {
      const code = typeof fehler === 'string' ? fehler : 'unbekannt'
      if (code.startsWith('limit_')) {
        // Sendebremse des Empfängers: zurückstellen, ohne den Versuch zu
        // zählen; nach 48 Stunden gibt der Auftrag auf.
        const retryAt =
          code === 'limit_stunde'
            ? new Date(now.getTime() + 15 * 60_000)
            : waCore.nextBerlinHour(now, 6)
        const expired =
          retryAt.getTime() - new Date(job.queuedAt).getTime() >
          LIMITS.postponeMaxMs
        await job.update({
          status: expired ? 'fehler' : 'wartet',
          attempts: Math.max(0, job.attempts - 1),
          errorCode: code,
          leaseUntil: expired ? null : retryAt,
        })
      } else {
        // Alles andere ist endgültig (auch `unsicher`/`zeitueberschreitung`:
        // vielleicht ging die Nachricht hinaus - nie ein zweites Mal senden).
        // Ein neuer Versuch ist ein neuer Auftrag.
        await job.update({
          status: 'fehler',
          errorCode: code,
          leaseUntil: null,
        })
      }
      await supersedeOldReactions(job.entryId)
      await job.reload()
    }
    return { ok: true, status: 200, data: { id: job.id, status: job.status } }
  }

  // ------------------------------------------ TASK-094: Texte aus der Verwaltung

  /**
   * „Bestätigung senden“ / „Rückfrage stellen“: legt einen Text-Auftrag an.
   * Body `{ kind: 'bestaetigung' | 'rueckfrage', text }`. Die Schutzregeln
   * gelten hier (Schalter, nur Chats, die selbst geschrieben haben, keine
   * Links, Mengenbremse) - der Empfänger prüft sie noch einmal.
   */
  async senden(
    id: unknown,
    body: unknown,
    req: Request
  ): Promise<Result<InboxEntryDto>> {
    const raw = (
      body && typeof body === 'object' && !Array.isArray(body) ? body : {}
    ) as Record<string, unknown>
    const kind = raw['kind']
    if (kind !== 'bestaetigung' && kind !== 'rueckfrage') {
      return failure(
        400,
        'invalid_body',
        'kind muss „bestaetigung“ oder „rueckfrage“ sein.',
        { field: 'kind' }
      )
    }
    const checked = waCore.validateReplyText(raw['text'])
    if (!checked.ok) {
      return failure(
        checked.error === 'text_too_long' ? 413 : 400,
        checked.error,
        checked.message,
        { field: 'text' }
      )
    }
    const text = checked.text as string
    return getSequelize().transaction(async (transaction) => {
      const entry = await findEntry(id, transaction)
      if (!entry) return notFound<InboxEntryDto>()
      const now = this.catalogue.now()
      const refusal = chatBlockReason(entry, now)
      if (refusal) {
        return failure<InboxEntryDto>(
          409,
          `senden_${refusal}`,
          SEND_BLOCK_MESSAGES[refusal]
        )
      }
      if (kind === 'bestaetigung' && entry.status !== 'uebernommen') {
        return failure<InboxEntryDto>(
          409,
          'not_adopted',
          'Eine Bestätigung geht erst, wenn die Bestellung als Vorbestellung gespeichert ist.'
        )
      }
      // Derselbe Knopf zweimal: kein zweiter Auftrag.
      const duplicate = await InboxOutbox.findOne({
        where: {
          entryId: entry.id,
          art: 'text',
          kind,
          status: { [Op.in]: ['wartet', 'in_arbeit', 'gesendet'] },
          ...(kind === 'rueckfrage'
            ? {
                text,
                queuedAt: { [Op.gte]: new Date(now.getTime() - 60_000) },
              }
            : {}),
        },
        transaction,
      })
      if (duplicate) {
        return {
          ok: true as const,
          status: 200,
          data: await this.detail(entry, transaction),
        }
      }
      const limited = await textLimit(entry, now, transaction)
      if (limited) {
        return failure<InboxEntryDto>(429, 'rate_limited', limited)
      }
      const job = await InboxOutbox.create(
        {
          entryId: entry.id,
          art: 'text',
          kind: kind as OutboxKind,
          text,
          status: 'wartet',
          queuedAt: now,
          createdBy: req.user?.id ?? null,
        },
        { transaction }
      )
      if (kind === 'rueckfrage') {
        await entry.update({ questionOpenAt: now }, { transaction })
      }
      // Weder Text noch Name im Audit.
      await audit(
        req,
        'reply',
        'eingang',
        entry.id,
        { reference: entry.reference, kind, outboxId: job.id },
        { transaction }
      )
      return {
        ok: true as const,
        status: 201,
        data: await this.detail(entry, transaction),
      }
    })
  }

  /** „Gesehen“: die Hervorhebung „Antwort da“ löschen. Wiederholbar. */
  async gesehen(id: unknown, req: Request): Promise<Result<InboxEntryDto>> {
    return getSequelize().transaction(async (transaction) => {
      const entry = await findEntry(id, transaction)
      if (!entry) return notFound<InboxEntryDto>()
      if (entry.replyUnseenAt) {
        await entry.update({ replyUnseenAt: null }, { transaction })
        await audit(
          req,
          'seen',
          'eingang',
          entry.id,
          { reference: entry.reference },
          { transaction }
        )
      }
      return {
        ok: true as const,
        status: 200,
        data: await this.detail(entry, transaction),
      }
    })
  }
}

/** TASK-105: geprüfte App-Bestellung (`kundenkarte.core.js` validateAppOrder). */
export interface AppOrderInput {
  clientId: string
  items: Array<{
    productId: string
    name: string
    quantity: number
    price: number | null
  }>
  pickupDate: string
  pickupTime: string
  name: string
  phone: string
  note: string | null
  estimate: number | null
}

/** TASK-105: eine Bestellung, wie die App sie sieht. */
export interface AppOrderDto {
  id: number
  reference: string
  status: 'eingegangen' | 'rueckfrage' | 'bestaetigt' | 'abgelehnt'
  eingegangenAm: string
  positionen: Array<{ name: string; menge: number }>
  abholtag: string | null
  abholzeit: string | null
  summe: number | null
  rueckfrage: string | null
  /** Was die Verkäuferin gespeichert hat (kann vom Wunsch abweichen). */
  bestaetigt: {
    abholtag: string
    abholzeit: string | null
    storniert: boolean
  } | null
}

/** TASK-111: Ergebnis von `ingestVonVm`. */
export type VmIngestResult =
  | {
      ergebnis: 'eingang'
      reference: string
      created: boolean
      probleme: number
    }
  | { ergebnis: 'ungueltig'; code: string }
  | { ergebnis: 'karte_unbekannt' }

/**
 * Die Sicht der App auf einen Eintrag `source = app` (und seine Vorbestellung,
 * falls übernommen): die **eine** Rechnung für `GET /kunde/bestellungen`
 * (heute) und den Status-Push an die VM (TASK-111 §4.6).
 */
export function appOrderDto(
  entry: InboxEntry,
  preorder?: Preorder | null
): AppOrderDto {
  const stored = parseStored(entry) as {
    items?: Array<{ name: string; quantity: number }>
    pickupDate?: string
    pickupTime?: string
    estimate?: number | null
  } | null
  return {
    id: entry.id,
    reference: entry.reference,
    status: kartenCore.appOrderStatus(entry),
    eingegangenAm: iso(entry.receivedAt) as string,
    positionen: (stored?.items ?? []).map((i) => ({
      name: i.name,
      menge: i.quantity,
    })),
    abholtag: stored?.pickupDate ?? null,
    abholzeit: stored?.pickupTime ?? null,
    summe: stored?.estimate ?? null,
    rueckfrage: entry.status === 'neu' ? entry.appRueckfrage ?? null : null,
    bestaetigt: preorder
      ? {
          abholtag: preorder.pickupDate,
          abholzeit: preorder.pickupTime ?? null,
          storniert: preorder.status === 'storniert',
        }
      : null,
  }
}

const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Bestell-Nr. einer App-Bestellung: `A-` + 4 Zeichen (wie `W-` der Webseite). */
/**
 * Eine Bestell-Nr. `A-XXXX`, die es im Eingang noch nicht gibt (bei einer
 * Kollision neu würfeln; 32^4 ≈ 1 Mio. Nummern, Review #274).
 */
export async function uniqueAppReference(
  taken: (reference: string) => Promise<boolean>,
  next: () => string = appReference
): Promise<string> {
  for (let i = 0; i < 20; i += 1) {
    const reference = next()
    if (!(await taken(reference))) return reference
  }
  throw new Error('Keine freie Bestell-Nr. gefunden')
}

function appReference(): string {
  const bytes = randomBytes(4)
  let out = 'A-'
  for (const b of bytes) out += REFERENCE_ALPHABET[b & 31]
  return out
}

/** Lesbarer Text der App-Bestellung (Verlauf in der Verwaltung). */
function appOrderText(order: {
  reference: string
  items: Array<{ quantity: number; name: string }>
  pickupDate: string
  pickupTime: string
  name: string
  note: string | null
}): string {
  return [
    'Bestellung aus der Kunden-App',
    '',
    ...order.items.map((i) => `${i.quantity}× ${i.name}`),
    '',
    `Abholung: ${order.pickupDate}, ${order.pickupTime} Uhr`,
    `Name: ${order.name}`,
    ...(order.note ? [`Anmerkung: ${order.note}`] : []),
    `Bestell-Nr. ${order.reference}`,
  ].join('\n')
}

export interface EingangSettingsDto {
  antwortenAktiv: boolean
  /** `null` = nicht eingerichtet (immer 👀). Schlüssel 1 (Montag) bis 7. */
  oeffnungszeiten: Record<
    string,
    { opens: string; closes: string } | null
  > | null
  /** Die Ladenzeiten der App (`opening-hours.core.js`) als Vorschlag. */
  standard: Record<string, { opens: string; closes: string } | null>
}

export type OutboxJobDto =
  | {
      id: number
      art: 'reaktion'
      chatJid: string
      messageKey: { id: string; remoteJid: string; participant?: string }
      emoji: string
    }
  | { id: number; art: 'text'; chatJid: string; text: string }

const SEND_BLOCK_MESSAGES: Record<SendBlockReason, string> = {
  app: 'Diese Bestellung kam aus der Kunden-App - die Kundschaft sieht den Stand und Rückfragen in der App.',
  aus: 'Das Senden von WhatsApp-Antworten ist ausgeschaltet.',
  kein_chat:
    'Zu diesem Eintrag gibt es keinen WhatsApp-Chat (er kam vor dieser Funktion an) - bitte wie bisher im Ladenhandy antworten.',
  chat_inaktiv:
    'Der Kunde hat seit mehr als 7 Tagen nicht geschrieben - dorthin wird nicht gesendet.',
  anonymisiert:
    'Dieser Eintrag ist schon anonymisiert, es gibt keinen Chat mehr.',
  verworfen: 'Dieser Eintrag ist verworfen.',
}

function standardOpeningHours(): Record<
  string,
  { opens: string; closes: string } | null
> {
  const out: Record<string, { opens: string; closes: string } | null> = {}
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    out[String(weekday)] = openingTable.openingHoursForWeekday(weekday)
  }
  return out
}

function clampToNow(date: Date, now: Date): Date {
  return date.getTime() > now.getTime() ? now : date
}

function dueCondition(now: Date) {
  return {
    attempts: { [Op.lt]: LIMITS.maxAttempts },
    [Op.or]: [
      {
        status: 'wartet',
        [Op.or]: [{ leaseUntil: null }, { leaseUntil: { [Op.lte]: now } }],
      },
      { status: 'in_arbeit', leaseUntil: { [Op.lt]: now } },
    ],
  }
}

/** Grund, warum ein Auftrag jetzt nicht mehr hinausgehen darf (Code) oder `null`. */
function sendRefusal(
  entry: InboxEntry,
  job: InboxOutbox,
  now: Date
): string | null {
  if (entry.anonymizedAt || !entry.chatJid) return 'chat_fehlt'
  const last = entry.lastIncomingAt ?? entry.receivedAt
  if (now.getTime() - new Date(last).getTime() > LIMITS.chatActiveMs) {
    return 'chat_inaktiv'
  }
  if (job.art === 'reaktion') {
    return entry.messageKey && job.emoji ? null : 'schluessel_fehlt'
  }
  if (!job.text) return 'text_fehlt'
  return waCore.validateReplyText(job.text).ok ? null : 'text_unzulaessig'
}

// ------------------------------------------------ Auftrags-Zähler und Grenzen

async function outboxCounts(
  ids: number[],
  transaction?: Transaction
): Promise<Map<number, OutboxCounts>> {
  const counts = new Map<number, OutboxCounts>()
  if (ids.length === 0) return counts
  const rows = await InboxOutbox.findAll({
    attributes: ['entryId', 'status', 'errorCode'],
    where: { entryId: { [Op.in]: ids } },
    transaction,
  })
  for (const row of rows) {
    const entry = counts.get(row.entryId) ?? { pending: 0, failed: 0 }
    if (row.status === 'wartet' || row.status === 'in_arbeit')
      entry.pending += 1
    if (row.status === 'fehler' && row.errorCode !== 'anonymisiert') {
      entry.failed += 1
    }
    counts.set(row.entryId, entry)
  }
  return counts
}

/** Mengenbremse für Texte: Meldung (deutsch) oder `null`. */
async function textLimit(
  entry: InboxEntry,
  now: Date,
  transaction: Transaction
): Promise<string | null> {
  const counted = { art: 'text', status: { [Op.ne]: 'ersetzt' } }
  const day = new Date(now.getTime() - LIMITS.dayMs)
  const hour = new Date(now.getTime() - LIMITS.hourMs)
  const sameChat = await InboxEntry.findAll({
    attributes: ['id'],
    where: { chatJid: entry.chatJid },
    transaction,
  })
  const perChat = await InboxOutbox.count({
    where: {
      ...counted,
      entryId: { [Op.in]: sameChat.map((e) => e.id) },
      queuedAt: { [Op.gte]: day },
    },
    transaction,
  })
  if (perChat >= LIMITS.textsPerChatPerDay) {
    return `An diesen Kunden gingen in den letzten 24 Stunden schon ${LIMITS.textsPerChatPerDay} Nachrichten - bitte morgen wieder oder per Telefon.`
  }
  const perHour = await InboxOutbox.count({
    where: { ...counted, queuedAt: { [Op.gte]: hour } },
    transaction,
  })
  if (perHour >= LIMITS.textsPerHour) {
    return `Es wurden in der letzten Stunde schon ${LIMITS.textsPerHour} Nachrichten gesendet - bitte etwas später noch einmal.`
  }
  const perDay = await InboxOutbox.count({
    where: { ...counted, queuedAt: { [Op.gte]: day } },
    transaction,
  })
  if (perDay >= LIMITS.textsPerDay) {
    return `Es wurden in den letzten 24 Stunden schon ${LIMITS.textsPerDay} Nachrichten gesendet - das Tageslimit ist erreicht.`
  }
  return null
}

// ----------------------------------------------------------- Reaktionen

/**
 * Darf für diesen Eintrag eine Reaktion hinausgehen? Schalter an, Chat und
 * Schlüssel bekannt, Chat in den letzten 7 Tagen aktiv, höchstens 100
 * Reaktionen je 24 Stunden (darüber: stillschweigend keine, nur eine Zahl im
 * Journal).
 */
/** Tag (Berlin), an dem die Tageslimit-Warnung schon im Journal steht. */
let limitWarnedOn = ''

async function canQueueReaction(
  entry: InboxEntry,
  now: Date,
  transaction: Transaction
): Promise<boolean> {
  if (!antwortenAktiv()) return false
  if (entry.anonymizedAt || !entry.chatJid || !entry.messageKey) return false
  const last = entry.lastIncomingAt ?? entry.receivedAt
  if (now.getTime() - new Date(last).getTime() > LIMITS.chatActiveMs) {
    return false
  }
  const sent = await InboxOutbox.count({
    where: {
      art: 'reaktion',
      status: { [Op.ne]: 'ersetzt' },
      queuedAt: { [Op.gte]: new Date(now.getTime() - LIMITS.dayMs) },
    },
    transaction,
  })
  if (sent >= LIMITS.reactionsPerDay) {
    const day = waCore.berlinParts(now).date
    if (limitWarnedOn !== day) {
      limitWarnedOn = day
      console.warn(
        `[WARN] [eingang] Reaktionen: Tageslimit (${LIMITS.reactionsPerDay}) erreicht - keine weitere.`
      )
    }
    return false
  }
  return true
}

/**
 * Eine Reaktion geht nie rückwärts: ist für denselben Eintrag eine neuere
 * Reaktion da (nicht `ersetzt`), wird jede ältere, noch wartende oder in
 * Arbeit befindliche `ersetzt` - auch eine, die der Empfänger mit einer
 * Sendebremse zurückgegeben hat.
 */
async function supersedeOldReactions(entryId?: number): Promise<void> {
  await getSequelize().query(
    `UPDATE eingang_outbox SET status = 'ersetzt', lease_until = NULL
     WHERE art = 'reaktion' AND status IN ('wartet', 'in_arbeit')
       ${entryId === undefined ? '' : 'AND entry_id = :entryId'}
       AND EXISTS (
         SELECT 1 FROM eingang_outbox newer
         WHERE newer.entry_id = eingang_outbox.entry_id
           AND newer.art = 'reaktion'
           AND newer.id > eingang_outbox.id
           AND newer.status <> 'ersetzt')`,
    { replacements: { entryId: entryId ?? null } }
  )
}

/** Legt den Auftrag an; eine ältere, noch wartende Reaktion wird ersetzt. */
async function enqueueReaction(
  entry: InboxEntry,
  emoji: string,
  now: Date,
  transaction: Transaction
): Promise<void> {
  // Nur diese drei Emojis gehen je hinaus.
  if (!(waCore.REACTIONS as string[]).includes(emoji)) {
    throw new Error('Unzulässige Reaktion')
  }
  await InboxOutbox.update(
    { status: 'ersetzt' },
    {
      where: { entryId: entry.id, art: 'reaktion', status: 'wartet' },
      transaction,
    }
  )
  await InboxOutbox.create(
    {
      entryId: entry.id,
      art: 'reaktion',
      emoji,
      status: 'wartet',
      queuedAt: now,
    },
    { transaction }
  )
}

/** Setzt `reaction` und legt den Auftrag an (wenn die Regeln es erlauben). */
async function queueReaction(
  entry: InboxEntry,
  emoji: string,
  now: Date,
  transaction: Transaction
): Promise<boolean> {
  if (entry.reaction === emoji) return false
  if (!(await canQueueReaction(entry, now, transaction))) return false
  await entry.update({ reaction: emoji }, { transaction })
  await enqueueReaction(entry, emoji, now, transaction)
  return true
}

function notFound<T = never>(): Result<T> {
  return failure<T>(404, 'not_found', 'Diesen Eintrag gibt es nicht.')
}

async function findEntry(
  id: unknown,
  transaction?: Transaction
): Promise<InboxEntry | null> {
  const text = typeof id === 'number' ? String(id) : id
  if (typeof text !== 'string' || !/^\d{1,9}$/.test(text)) return null
  return InboxEntry.findByPk(Number(text), { transaction })
}

/**
 * Vor dem Speichern einer Vorbestellung mit `inboxId`: gibt es den Eintrag,
 * und ist er noch offen? Sonst die Fehlerantwort (nichts wird gespeichert).
 */
export async function requireOpenEntry(
  inboxId: number,
  transaction: Transaction
): Promise<Failure | null> {
  const entry = await InboxEntry.findByPk(inboxId, { transaction })
  if (!entry) {
    return failure<never>(
      404,
      'inbox_not_found',
      'Der WhatsApp-Eingang dazu existiert nicht mehr.'
    ) as Failure
  }
  if (entry.status !== 'neu') {
    return failure<never>(
      409,
      'inbox_already_handled',
      entry.status === 'uebernommen'
        ? 'Diese WhatsApp-Bestellung ist schon als Vorbestellung übernommen worden.'
        : 'Diese WhatsApp-Bestellung wurde verworfen.',
      { inboxStatus: entry.status, inboxPreorderId: entry.preorderId ?? null }
    ) as Failure
  }
  return null
}

/** `neu → uebernommen` in der Transaktion, die die Vorbestellung speichert. */
export async function adoptEntry(
  inboxId: number,
  preorderId: number,
  req: Request | null,
  transaction: Transaction,
  now: Date = new Date()
): Promise<void> {
  const entry = await InboxEntry.findByPk(inboxId, { transaction })
  if (!entry) return
  await entry.update(
    {
      status: 'uebernommen',
      preorderId,
      handledAt: new Date(),
      handledBy: req?.user?.id ?? null,
      questionOpenAt: null,
    },
    { transaction }
  )
  // TASK-094: ✅ - eine Verkäuferin hat die Bestellung gespeichert (auch für
  // spätere KI-Einträge). Ohne Chat/Schlüssel oder bei ausgeschaltetem
  // Schalter entsteht kein Auftrag.
  await queueReaction(entry, waCore.REACTION_DONE, now, transaction)
  await audit(
    req,
    'adopt',
    'eingang',
    entry.id,
    { reference: entry.reference, preorderId },
    { transaction }
  )
}

// ----------------------------------------------------------- Anonymisierung

export interface InboxAnonymizeReport {
  /** Bereinigte Einträge (nur Nummern und Status, keine Personendaten). */
  entries: Array<{ id: number; status: InboxStatus; expired: boolean }>
}

/**
 * Löscht Rohtext, Nummer, Namen und gelesene Bestellung: erledigte Einträge
 * (übernommen/verworfen) `INBOX_DONE_RETENTION_DAYS` nach der Erledigung,
 * offene `INBOX_OPEN_RETENTION_DAYS` nach dem Eingang. Ein so abgelaufener
 * offener Eintrag gilt danach als verworfen (er hätte nur noch eine leere
 * Zeile im Eingang). `messageId` und Bestell-Nr. bleiben: eine nochmals
 * zugestellte Nachricht legt dann keinen neuen Eintrag an.
 */
export async function anonymizeInboxEntries(
  transaction: Transaction,
  options: { now: Date }
): Promise<InboxAnonymizeReport> {
  const day = 24 * 60 * 60 * 1000
  const doneBefore = new Date(
    options.now.getTime() - INBOX_DONE_RETENTION_DAYS * day
  )
  const openBefore = new Date(
    options.now.getTime() - INBOX_OPEN_RETENTION_DAYS * day
  )
  const rows = await InboxEntry.findAll({
    where: {
      anonymizedAt: null,
      [Op.or]: [
        {
          status: { [Op.in]: ['uebernommen', 'verworfen'] },
          handledAt: { [Op.lt]: doneBefore },
        },
        { status: 'neu', createdAt: { [Op.lt]: openBefore } },
      ],
    },
    order: [['id', 'ASC']],
    transaction,
  })
  const report: InboxAnonymizeReport = { entries: [] }
  for (const entry of rows) {
    const expired = entry.status === 'neu'
    await entry.update(
      {
        rawText: '',
        phone: null,
        pushName: null,
        parsed: null,
        anonymizedAt: options.now,
        // TASK-094: Chat-Kennung, Nachrichtenschlüssel und Hervorhebungen
        chatJid: null,
        messageKey: null,
        // TASK-095: der Verlauf, den das Modell sah; `handledReason` bleibt
        // (ein Code, kein Inhalt - die Trefferquote rechnet daraus)
        kontext: null,
        questionOpenAt: null,
        replyUnseenAt: null,
        // TASK-105: Rückfrage an die App und die Verbindung zur Karte
        appRueckfrage: null,
        externKundeId: null,
        ...(expired ? { status: 'verworfen', handledAt: options.now } : {}),
      },
      { transaction }
    )
    // … und die Texte, die zum Eintrag gehören: Folgenachrichten des Kunden
    // und gesendete/wartende Texte. Ein noch wartender Auftrag ginge ohne
    // Chat ohnehin nicht mehr hinaus.
    await InboxMessage.update(
      { text: '' },
      { where: { entryId: entry.id }, transaction }
    )
    await InboxOutbox.update(
      { text: null, waMessageId: null },
      { where: { entryId: entry.id }, transaction }
    )
    await InboxOutbox.update(
      { status: 'fehler', errorCode: 'anonymisiert', leaseUntil: null },
      {
        where: {
          entryId: entry.id,
          status: { [Op.in]: ['wartet', 'in_arbeit'] },
        },
        transaction,
      }
    )
    await audit(
      null,
      'anonymize',
      'eingang',
      entry.id,
      { reference: entry.reference, expired },
      { transaction, userId: null }
    )
    report.entries.push({ id: entry.id, status: entry.status, expired })
  }
  return report
}
