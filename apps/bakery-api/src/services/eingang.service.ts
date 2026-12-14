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
 */
import { Op, Transaction, UniqueConstraintError } from 'sequelize'
import type { Request } from 'express'

import { audit } from '../auth/audit'
import { getSequelize, InboxEntry, Preorder } from '../models'
import type { InboxStatus } from '../models/InboxEntry'
import type { Failure, Result } from './preorders.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const messageCore = require('./order-message.core')
/* eslint-enable @typescript-eslint/no-var-requires */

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
  catalogue: InboxCatalogue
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
  }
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
  return {
    ok: true,
    status: 200,
    data: { messageId, from, pushName, text: raw['text'], receivedAt },
  }
}

export class EingangService {
  constructor(private readonly catalogue: InboxCatalogue) {}

  dto(entry: InboxEntry): InboxEntryDto {
    return toInboxDto(entry, this.catalogue)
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
    const { messageId, from, pushName, text, receivedAt } = checked.data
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
    return { ok: true, status: 200, data: rows.map((r) => this.dto(r)) }
  }

  async get(id: unknown): Promise<Result<InboxEntryDto>> {
    const entry = await findEntry(id)
    if (!entry) return notFound()
    return { ok: true, status: 200, data: this.dto(entry) }
  }

  /** „Verwerfen“: `neu → verworfen`. Wiederholen ist harmlos (200). */
  async discard(id: unknown, req: Request): Promise<Result<InboxEntryDto>> {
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
          },
          { transaction }
        )
        await audit(
          req,
          'discard',
          'eingang',
          entry.id,
          { reference: entry.reference },
          { transaction }
        )
      }
      return { ok: true as const, status: 200, data: this.dto(entry) }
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
        return { ok: true as const, status: 200, data: this.dto(entry) }
      }
      if (entry.status !== 'neu') {
        return failure<InboxEntryDto>(
          409,
          'already_handled',
          'Dieser Eintrag ist schon erledigt.'
        )
      }
      await adoptEntry(entry.id, preorderId, req, transaction)
      await entry.reload({ transaction })
      return { ok: true as const, status: 200, data: this.dto(entry) }
    })
  }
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
  transaction: Transaction
): Promise<void> {
  const entry = await InboxEntry.findByPk(inboxId, { transaction })
  if (!entry) return
  await entry.update(
    {
      status: 'uebernommen',
      preorderId,
      handledAt: new Date(),
      handledBy: req?.user?.id ?? null,
    },
    { transaction }
  )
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
        ...(expired ? { status: 'verworfen', handledAt: options.now } : {}),
      },
      { transaction }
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
