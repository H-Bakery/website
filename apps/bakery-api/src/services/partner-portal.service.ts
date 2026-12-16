/**
 * Partnerportal (TASK-106): Geschäftskunden, ihre Zugänge, Bestellungen aus dem
 * Portal (Eingang) und die Sicht des Partners auf Bestellungen, Rechnungen und
 * den Backschrank.
 *
 * Trennung (TASK-104): Partner-Logins liegen in `extern_partner_zugaenge`, nicht
 * in `users`; ihre Tokens stammen aus `extern-auth.service`. Jede Abfrage der
 * Partner-Seite bekommt die `geschaeftskundeId` aus dem Token (`req.extern`) -
 * nie aus der Anfrage - und filtert damit in der Datenbankabfrage selbst.
 *
 * Keine zweite Formel: Backschrank-Zahlen über `partner-stats.service`
 * (`getStats`), Rechnungsbeträge stehen als festgeschriebene Summen an der
 * Rechnung, Vorlauf über `lead-time` des Shops, gesperrte Tage über
 * `PreordersService.pickupDays()`.
 */
import { createHash, randomBytes } from 'node:crypto'
import type { Request } from 'express'
import { Op, Transaction } from 'sequelize'

import { leadTimeRuleForItems } from '@bakery/shop/feature-cart/lead-time'

import { audit, auditQuietly } from '../auth/audit'
import {
  ExternPartnerZugang,
  Geschaeftskunde,
  Invoice,
  Partner,
  PartnerBestellung,
  PartnerVisit,
  PartnerVisitItem,
  Preorder,
  PreorderItem,
  getSequelize,
} from '../models'
import type { ExternAuthService } from './extern-auth.service'
import { isFailure, type PreordersService } from './preorders.service'
import * as partnerStats from './partner-stats.service'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('./partner-portal.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const authCrypto = require('./auth-crypto.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const shopOrders = require('./shop-orders.core')

export class PortalError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra?: Record<string, unknown>
  ) {
    super(message)
  }
}

interface CatalogueProduct {
  id: string
  name: string
  category?: string
  price: number
  available: boolean
}

export interface PartnerPortalDeps {
  preorders: PreordersService
  catalogue: () => unknown[]
  /** PDF einer ausgestellten Rechnung (`InvoicesService.pdf`). */
  invoicePdf: (
    id: number,
    variant?: 'original' | 'storniert'
  ) => Promise<{ filename: string; pdf: Buffer; sha256: string }>
  /** Basis der Einladungs-Links (z. B. Adresse der Partner-App), optional. */
  appUrl?: string
  now?: () => Date
}

const sha = (value: string) => createHash('sha256').update(value).digest('hex')
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null)
const euro = (cents: number) => cents / 100

function unwrap<T>(result: {
  ok: boolean
  value?: T
  status?: number
  error?: string
  message?: string
  extra?: Record<string, unknown>
}): T {
  if (!result.ok) {
    throw new PortalError(
      result.status ?? 400,
      result.error ?? 'invalid_request',
      result.message ?? 'Ungültige Anfrage.',
      result.extra
    )
  }
  return result.value as T
}

function toNumber(value: unknown, code = 'invalid_id'): number {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new PortalError(400, code, 'Die Nummer ist ungültig.')
  }
  return n
}

export class PartnerPortalService {
  private extern: ExternAuthService | null = null
  /** Letzte Protokollzeile je Konto und Rechnung (PDF-Abrufe). */
  private readonly pdfAudit = new Map<string, number>()

  constructor(private readonly deps: PartnerPortalDeps) {}

  /** Wird von der Kontoart-Fabrik des Extern-Moduls gesetzt (TASK-104). */
  attachAuth(auth: ExternAuthService): void {
    this.extern = auth
  }

  private get auth(): ExternAuthService {
    if (!this.extern) throw new Error('Extern-Auth nicht verbunden')
    return this.extern
  }

  private now(): Date {
    return (this.deps.now ?? (() => new Date()))()
  }

  private today(): string {
    return shopOrders.berlinToday(this.now())
  }

  /** Ist der Zugang noch gültig? (Hook der Kontoart, bei jeder Anfrage.) */
  async isActive(zugangId: number): Promise<boolean> {
    const zugang = await ExternPartnerZugang.findByPk(zugangId)
    if (!zugang || zugang.status !== 'aktiv') return false
    const kunde = await Geschaeftskunde.findByPk(zugang.geschaeftskundeId)
    return Boolean(kunde && kunde.active)
  }

  // ------------------------------------------------------------ Verwaltung

  private kundeDto(row: Geschaeftskunde) {
    return {
      id: row.id,
      name: row.name,
      art: row.art,
      artLabel: core.ART_LABELS[row.art] ?? row.art,
      partnerId: row.partnerId,
      contactName: row.contactName,
      email: row.email,
      phone: row.phone,
      street: row.street,
      zip: row.zip,
      city: row.city,
      notes: row.notes,
      active: row.active,
      createdAt: iso(row.createdAt),
    }
  }

  private zugangDto(row: ExternPartnerZugang) {
    return {
      id: row.id,
      geschaeftskundeId: row.geschaeftskundeId,
      login: row.login,
      displayName: row.displayName,
      status: row.status,
      inviteExpiresAt:
        row.status === 'eingeladen' ? iso(row.inviteExpiresAt) : null,
      lastLoginAt: iso(row.lastLoginAt),
    }
  }

  async listKunden() {
    const rows = await Geschaeftskunde.findAll({
      order: [
        ['active', 'DESC'],
        ['name', 'ASC'],
      ],
    })
    const open = await PartnerBestellung.findAll({
      where: { status: 'neu' },
      attributes: ['geschaeftskundeId'],
    })
    const zugaenge = await ExternPartnerZugang.findAll()
    return rows.map((row) => ({
      ...this.kundeDto(row),
      openRequests: open.filter((o) => o.geschaeftskundeId === row.id).length,
      zugaenge: zugaenge.filter((z) => z.geschaeftskundeId === row.id).length,
    }))
  }

  private async findKunde(id: unknown): Promise<Geschaeftskunde> {
    const row = await Geschaeftskunde.findByPk(toNumber(id))
    if (!row) {
      throw new PortalError(
        404,
        'kunde_not_found',
        'Diesen Geschäftskunden gibt es nicht.'
      )
    }
    return row
  }

  async getKunde(id: unknown) {
    const row = await this.findKunde(id)
    const zugaenge = await ExternPartnerZugang.findAll({
      where: { geschaeftskundeId: row.id },
      order: [['id', 'ASC']],
    })
    const invoices = await Invoice.findAll({
      where: { businessCustomerId: row.id },
      attributes: ['id', 'number', 'status', 'invoiceDate'],
      order: [['id', 'DESC']],
    })
    const preorders = await Preorder.findAll({
      where: { businessCustomerId: row.id },
      attributes: ['id', 'code', 'pickupDate'],
      order: [['id', 'DESC']],
      limit: 50,
    })
    return {
      ...this.kundeDto(row),
      zugaenge: zugaenge.map((z) => this.zugangDto(z)),
      invoices: invoices.map((i) => ({
        id: i.id,
        number: i.number,
        status: i.status,
        invoiceDate: i.invoiceDate,
      })),
      preorders: preorders.map((p) => ({
        id: p.id,
        code: p.code,
        pickupDate: p.pickupDate,
      })),
    }
  }

  private async assertPartnerFree(
    partnerId: number | null,
    exceptId: number | null
  ): Promise<void> {
    if (partnerId === null) return
    const partner = await Partner.findByPk(partnerId)
    if (!partner) {
      throw new PortalError(
        422,
        'partner_not_found',
        'Diesen Backschrank-Partner gibt es nicht.'
      )
    }
    const taken = await Geschaeftskunde.findOne({ where: { partnerId } })
    if (taken && taken.id !== exceptId) {
      throw new PortalError(
        409,
        'partner_taken',
        'Dieser Backschrank gehört schon zu einem anderen Geschäftskunden.'
      )
    }
  }

  async createKunde(body: unknown, req: Request) {
    const value = unwrap<Record<string, any>>(core.validateKunde(body, null))
    await this.assertPartnerFree(value['partnerId'], null)
    const row = await Geschaeftskunde.create({
      ...(value as any),
      createdBy: req.user?.id ?? null,
    })
    await audit(req, 'create', 'geschaeftskunde', row.id, { art: row.art })
    return this.kundeDto(row)
  }

  async updateKunde(id: unknown, body: unknown, req: Request) {
    const row = await this.findKunde(id)
    const value = unwrap<Record<string, any>>(
      core.validateKunde(body, row.get({ plain: true }))
    )
    await this.assertPartnerFree(value['partnerId'], row.id)
    await getSequelize().transaction(async (transaction) => {
      await row.update(value as any, { transaction })
      if (!row.active) {
        await this.revokeAll(row.id, 'kunde_inaktiv', transaction)
      }
      await audit(
        req,
        'update',
        'geschaeftskunde',
        row.id,
        { active: row.active },
        { transaction }
      )
    })
    return this.kundeDto(row)
  }

  private async revokeAll(kundeId: number, reason: string, transaction: any) {
    const zugaenge = await ExternPartnerZugang.findAll({
      where: { geschaeftskundeId: kundeId },
      transaction,
    })
    for (const zugang of zugaenge) {
      await this.auth.revokeAccountSessions(
        'partner',
        zugang.id,
        reason,
        transaction
      )
    }
  }

  /**
   * Einladung: neuer Zugang oder neuer Link für einen bestehenden (setzt das
   * Passwort zurück und beendet alle Sitzungen). Der Link steht nur in dieser
   * Antwort - in der Datenbank liegt sein SHA-256.
   */
  async invite(kundeId: unknown, body: unknown, req: Request) {
    const kunde = await this.findKunde(kundeId)
    if (!kunde.active) {
      throw new PortalError(
        409,
        'kunde_inactive',
        'Der Geschäftskunde ist deaktiviert.'
      )
    }
    const { login, displayName } = unwrap<{
      login: string
      displayName: string
    }>(core.validateInvite(body))
    const token = `pi_${randomBytes(32).toString('base64url')}`
    const expires = new Date(
      this.now().getTime() + core.INVITE_DAYS * 86_400_000
    )
    const taken = new PortalError(
      409,
      'login_taken',
      'Dieses Login ist schon vergeben.'
    )
    const zugang = await getSequelize()
      .transaction(async (transaction) => {
        const existing = await ExternPartnerZugang.findOne({
          where: { login },
          transaction,
        })
        if (existing && existing.geschaeftskundeId !== kunde.id) {
          throw new PortalError(
            409,
            'login_taken',
            'Dieses Login ist schon vergeben.'
          )
        }
        const fields = {
          geschaeftskundeId: kunde.id,
          login,
          displayName,
          passwordHash: null,
          status: 'eingeladen' as const,
          inviteHash: sha(token),
          inviteExpiresAt: expires,
          createdBy: req.user?.id ?? null,
        }
        let row: ExternPartnerZugang
        if (existing) {
          await existing.update(fields, { transaction })
          await this.auth.revokeAccountSessions(
            'partner',
            existing.id,
            'neu_eingeladen',
            transaction
          )
          row = existing
        } else {
          row = await ExternPartnerZugang.create(fields, { transaction })
        }
        await audit(
          req,
          existing ? 'reinvite' : 'invite',
          'extern_partner_zugang',
          row.id,
          { geschaeftskundeId: kunde.id },
          { transaction }
        )
        return row
      })
      .catch((error: unknown) => {
        // Zwei Einladungen mit demselben Login gleichzeitig: der Unique-Index
        // entscheidet, die zweite bekommt ein sauberes 409.
        if (
          (error as { name?: string })?.name ===
          'SequelizeUniqueConstraintError'
        ) {
          throw taken
        }
        throw error
      })
    const base = (this.deps.appUrl ?? '').replace(/\/+$/, '')
    return {
      zugang: this.zugangDto(zugang),
      token,
      // Fragment, nie Query: der Link landet so in keinem Server- oder Proxy-Log.
      inviteUrl: base ? `${base}/#einladung=${token}` : null,
      expiresAt: expires.toISOString(),
    }
  }

  async setZugangStatus(
    zugangId: unknown,
    status: 'aktiv' | 'gesperrt',
    req: Request
  ) {
    const zugang = await this.findZugang(zugangId)
    await getSequelize().transaction(async (transaction) => {
      if (status === 'aktiv') {
        // Passwortprüfung und Statuswechsel in EINER Transaktion, der Wechsel
        // nur von „gesperrt“: ein paralleles Sperren/Einladen kann nicht
        // überschrieben werden.
        const full = await ExternPartnerZugang.scope('withSecrets').findByPk(
          zugang.id,
          { transaction }
        )
        if (!full?.passwordHash) {
          throw new PortalError(
            409,
            'not_redeemed',
            'Die Einladung wurde noch nicht eingelöst.'
          )
        }
        const [changed] = await ExternPartnerZugang.update(
          { status: 'aktiv' },
          { where: { id: zugang.id, status: 'gesperrt' }, transaction }
        )
        if (changed === 0) {
          if (full.status === 'aktiv') return
          throw new PortalError(
            409,
            'not_blocked',
            'Dieser Zugang ist nicht gesperrt.'
          )
        }
      } else {
        // Gesperrt: eine noch nicht eingelöste Einladung ist damit tot.
        await zugang.update(
          { status, inviteHash: null, inviteExpiresAt: null },
          { transaction }
        )
      }
      if (status === 'gesperrt') {
        await this.auth.revokeAccountSessions(
          'partner',
          zugang.id,
          'gesperrt',
          transaction
        )
      }
      await audit(
        req,
        status === 'gesperrt' ? 'sperren' : 'entsperren',
        'extern_partner_zugang',
        zugang.id,
        null,
        { transaction }
      )
    })
    await zugang.reload()
    return this.zugangDto(zugang)
  }

  async removeZugang(zugangId: unknown, req: Request) {
    const zugang = await this.findZugang(zugangId)
    await getSequelize().transaction(async (transaction) => {
      await this.auth.revokeAccountSessions(
        'partner',
        zugang.id,
        'entfernt',
        transaction
      )
      await zugang.destroy({ transaction })
      await audit(req, 'entfernen', 'extern_partner_zugang', zugang.id, null, {
        transaction,
      })
    })
    return { id: zugang.id }
  }

  private async findZugang(id: unknown): Promise<ExternPartnerZugang> {
    const row = await ExternPartnerZugang.findByPk(toNumber(id))
    if (!row)
      throw new PortalError(
        404,
        'zugang_not_found',
        'Diesen Zugang gibt es nicht.'
      )
    return row
  }

  /**
   * Rechnung oder Vorbestellung einem Geschäftskunden zuordnen. Gehört sie
   * schon einem ANDEREN Kunden, ist das ein 409 `already_assigned`, solange
   * der Aufrufer das Umhängen nicht ausdrücklich bestätigt (`confirm`) - sonst
   * verschwindet sie ohne Spur aus dem Portal des bisherigen Partners.
   */
  async assign(
    what: 'invoice' | 'preorder',
    entityId: unknown,
    kundeId: number,
    req: Request,
    confirm = false
  ) {
    await this.findKunde(kundeId)
    const id = toNumber(entityId)
    const model: any = what === 'invoice' ? Invoice : Preorder
    const row = await model.findByPk(
      id,
      what === 'invoice'
        ? { attributes: { exclude: ['pdf', 'cancelPdf'] } }
        : undefined
    )
    if (!row) {
      throw new PortalError(
        404,
        'not_found',
        what === 'invoice'
          ? 'Diese Rechnung gibt es nicht.'
          : 'Diese Vorbestellung gibt es nicht.'
      )
    }
    const before: number | null = row.businessCustomerId ?? null
    if (before !== null && before !== kundeId && !confirm) {
      const other = await Geschaeftskunde.findByPk(before)
      throw new PortalError(
        409,
        'already_assigned',
        `${
          what === 'invoice' ? 'Diese Rechnung' : 'Diese Vorbestellung'
        } gehört schon zu „${
          other?.name ?? 'einem anderen Geschäftskunden'
        }“. Soll sie wirklich umgehängt werden?`
      )
    }
    // Bedingt auf den gelesenen Stand: wer dazwischenfunkt, bekommt 409.
    const [changed] = await model.update(
      { businessCustomerId: kundeId },
      {
        where: { id, businessCustomerId: before },
        silent: true,
      }
    )
    if (changed !== 1) {
      throw new PortalError(
        409,
        'conflict',
        'Die Zuordnung hat sich gerade geändert. Bitte neu laden.'
      )
    }
    await audit(req, before === null ? 'zuordnen' : 'umhaengen', what, id, {
      geschaeftskundeId: kundeId,
      vorher: before,
    })
    return { id, businessCustomerId: kundeId }
  }

  /** Zuordnung lösen - nur dort, wo sie wirklich zu diesem Kunden gehört. */
  async unassign(
    what: 'invoice' | 'preorder',
    entityId: unknown,
    kundeId: number,
    req: Request
  ) {
    const id = toNumber(entityId)
    const model: any = what === 'invoice' ? Invoice : Preorder
    const [changed] = await model.update(
      { businessCustomerId: null },
      { where: { id, businessCustomerId: kundeId }, silent: true }
    )
    if (changed !== 1) {
      throw new PortalError(
        409,
        'not_assigned',
        'Das gehört nicht (mehr) zu diesem Geschäftskunden.'
      )
    }
    await audit(req, 'zuordnung_loesen', what, id, {
      geschaeftskundeId: kundeId,
    })
    return { id, businessCustomerId: null }
  }

  // --------------------------------------------------------------- Eingang

  private bestellungDto(row: PartnerBestellung, kundeName?: string) {
    return {
      id: row.id,
      reference: row.reference,
      geschaeftskundeId: row.geschaeftskundeId,
      geschaeftskunde: kundeName ?? null,
      status: row.status,
      pickupDate: row.pickupDate,
      pickupTime: row.pickupTime,
      note: row.note,
      items: row.positions(),
      total: euro(row.totalCents),
      preorderId: row.preorderId,
      rejectReason: row.rejectReason,
      createdAt: iso(row.createdAt),
      handledAt: iso(row.handledAt),
    }
  }

  async listEingang(query: Record<string, unknown>) {
    const where: Record<string, unknown> = {}
    if (
      query['status'] === 'neu' ||
      query['status'] === 'uebernommen' ||
      query['status'] === 'verworfen'
    ) {
      where['status'] = query['status']
    }
    const rows = await PartnerBestellung.findAll({
      where,
      order: [['id', 'DESC']],
      limit: 200,
    })
    const names = new Map(
      (await Geschaeftskunde.findAll()).map((k) => [k.id, k.name] as const)
    )
    return rows.map((r) =>
      this.bestellungDto(r, names.get(r.geschaeftskundeId))
    )
  }

  async openCount(): Promise<number> {
    return PartnerBestellung.count({ where: { status: 'neu' } })
  }

  /** „Übernehmen“: aus der Anfrage wird eine Vorbestellung (erst ab hier zählt sie). */
  async adopt(id: unknown, body: unknown, req: Request) {
    const bestellungId = toNumber(id)
    const src =
      body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
    const row = await PartnerBestellung.findByPk(bestellungId)
    if (!row)
      throw new PortalError(404, 'not_found', 'Diese Anfrage gibt es nicht.')
    const kunde = await this.findKunde(row.geschaeftskundeId)
    const pickupDate =
      typeof src['pickupDate'] === 'string' && src['pickupDate']
        ? src['pickupDate']
        : row.pickupDate
    const pickupTime =
      src['pickupTime'] === undefined ? row.pickupTime : src['pickupTime']
    // Alles in EINER Transaktion (der der Vorbestellung): Anspruch anmelden
    // (genau ein „Übernehmen“ gewinnt, auch bei Doppelklick), Vorbestellung samt
    // Geschäftskunde anlegen, Anfrage verknüpfen. Scheitert etwas, bleibt die
    // Anfrage unverändert „neu“ - kein Zwischenzustand, kein Aufräumen von Hand.
    const created = await this.deps.preorders.create(
      {
        channel: 'telefon',
        customerName: kunde.name,
        customerPhone: kunde.phone ?? undefined,
        pickupDate,
        pickupTime: pickupTime ?? undefined,
        note: [`Partnerportal ${row.reference ?? ''}`.trim(), row.note]
          .filter(Boolean)
          .join(' · '),
        items: row
          .positions()
          .map((p) => ({ productId: p.productId, quantity: p.quantity })),
      },
      req,
      {
        requireVariant: false,
        strictPickup: true,
        auditAction: 'create_partnerportal',
        businessCustomerId: kunde.id,
        beforeCommit: async (record, transaction) => {
          const [claimed] = await PartnerBestellung.update(
            {
              status: 'uebernommen',
              handledAt: this.now(),
              handledBy: req.user?.id ?? null,
              preorderId: record.id,
              pickupDate,
            },
            { where: { id: row.id, status: 'neu' }, transaction }
          )
          if (claimed !== 1) {
            throw new PortalError(
              409,
              'already_handled',
              'Diese Anfrage ist schon bearbeitet.'
            )
          }
        },
      }
    )
    if (isFailure(created)) {
      throw new PortalError(created.status, created.error, created.message)
    }
    await row.reload()
    await audit(req, 'uebernehmen', 'partner_bestellung', row.id, {
      preorderId: created.data.id,
    })
    return {
      ...this.bestellungDto(row, kunde.name),
      preorderCode: created.data.code,
    }
  }

  async reject(id: unknown, body: unknown, req: Request) {
    const src =
      body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
    const reason = typeof src['reason'] === 'string' ? src['reason'].trim() : ''
    if (reason.length > 300) {
      throw new PortalError(
        400,
        'reason_too_long',
        'Der Grund darf höchstens 300 Zeichen lang sein.'
      )
    }
    const row = await PartnerBestellung.findByPk(toNumber(id))
    if (!row)
      throw new PortalError(404, 'not_found', 'Diese Anfrage gibt es nicht.')
    const [changed] = await PartnerBestellung.update(
      {
        status: 'verworfen',
        rejectReason: reason || null,
        handledAt: this.now(),
        handledBy: req.user?.id ?? null,
      },
      { where: { id: row.id, status: 'neu' } }
    )
    if (changed !== 1) {
      throw new PortalError(
        409,
        'already_handled',
        'Diese Anfrage ist schon bearbeitet.'
      )
    }
    await audit(req, 'verwerfen', 'partner_bestellung', row.id, null)
    await row.reload()
    return this.bestellungDto(row)
  }

  // ----------------------------------------------------------- Partner-Login

  async login(loginRaw: unknown, password: unknown, userAgent: string | null) {
    const login = core.normalizeLogin(loginRaw)
    const zugang = login
      ? await ExternPartnerZugang.scope('withSecrets').findOne({
          where: { login },
        })
      : null
    // Immer eine scrypt-Prüfung, auch ohne Treffer: gleiche Antwortzeit.
    const ok = await authCrypto.verifySecret(
      typeof password === 'string' ? password : '',
      zugang?.passwordHash ?? null
    )
    const kunde = zugang
      ? await Geschaeftskunde.findByPk(zugang.geschaeftskundeId)
      : null
    if (!zugang || !ok || zugang.status !== 'aktiv' || !kunde?.active) {
      // Fehlversuche protokolliert der gemeinsame Baustein `loginGate` (aggregiert).
      throw new PortalError(
        401,
        'invalid_credentials',
        'Login oder Passwort stimmt nicht.'
      )
    }
    const issued = await getSequelize().transaction(async (transaction) => {
      await zugang.update(
        { lastLoginAt: this.now() },
        { transaction, silent: true }
      )
      return this.auth.issueSession(
        'partner',
        zugang.id,
        userAgent,
        transaction
      )
    })
    await auditQuietly(
      null,
      'extern_login',
      'extern_partner_zugang',
      zugang.id,
      null,
      { userId: null }
    )
    return issued
  }

  /** Einladung einlösen: Passwort setzen, Zugang aktivieren, gleich angemeldet. */
  async redeem(tokenRaw: unknown, password: unknown, userAgent: string | null) {
    const token = typeof tokenRaw === 'string' ? tokenRaw : ''
    const problem = authCrypto.validatePassword(password)
    if (problem) throw new PortalError(400, 'invalid_password', problem)
    const refuse = () =>
      new PortalError(
        410,
        'invite_invalid',
        'Dieser Einladungslink ist ungültig oder abgelaufen. Bitte um einen neuen.'
      )
    if (!token.startsWith('pi_') || token.length > 200) throw refuse()
    const zugang = await ExternPartnerZugang.findOne({
      where: { inviteHash: sha(token) },
    })
    if (
      !zugang ||
      zugang.status !== 'eingeladen' ||
      !zugang.inviteExpiresAt ||
      zugang.inviteExpiresAt.getTime() < this.now().getTime()
    ) {
      throw refuse()
    }
    const kunde = await Geschaeftskunde.findByPk(zugang.geschaeftskundeId)
    if (!kunde?.active) throw refuse()
    const hash = await authCrypto.hashSecret(password as string)
    return getSequelize().transaction(async (transaction) => {
      // Einmalig: nur wer den Hash noch vorfindet, gewinnt.
      const [claimed] = await ExternPartnerZugang.update(
        {
          passwordHash: hash,
          status: 'aktiv',
          inviteHash: null,
          inviteExpiresAt: null,
          lastLoginAt: this.now(),
        },
        {
          where: {
            id: zugang.id,
            inviteHash: sha(token),
            status: 'eingeladen',
          },
          transaction,
        }
      )
      if (claimed !== 1) throw refuse()
      await auditQuietly(
        null,
        'extern_invite_redeemed',
        'extern_partner_zugang',
        zugang.id,
        null,
        { userId: null, transaction }
      )
      return this.auth.issueSession(
        'partner',
        zugang.id,
        userAgent,
        transaction
      )
    })
  }

  // ---------------------------------------------------------- Partner-Sicht

  private async scope(
    zugangId: number
  ): Promise<{ zugang: ExternPartnerZugang; kunde: Geschaeftskunde }> {
    const zugang = await ExternPartnerZugang.findByPk(zugangId)
    const kunde = zugang
      ? await Geschaeftskunde.findByPk(zugang.geschaeftskundeId)
      : null
    if (!zugang || !kunde)
      throw new PortalError(401, 'unauthorized', 'Bitte neu anmelden.')
    return { zugang, kunde }
  }

  async me(zugangId: number) {
    const { zugang, kunde } = await this.scope(zugangId)
    return {
      displayName: zugang.displayName,
      geschaeftskunde: {
        name: kunde.name,
        art: kunde.art,
        artLabel: core.ART_LABELS[kunde.art],
      },
      hasBackschrank: kunde.art === 'backschrank' && kunde.partnerId !== null,
    }
  }

  private partnerPreorderStatus(status: string) {
    return core.PREORDER_STATUS[status] ?? { code: status, label: status }
  }

  private invoiceDto(row: Invoice) {
    // Festgeschriebene Summen der Rechnung (`invoice.core.js`) - nicht neu gerechnet.
    const sums = ((row.totals ?? {}) as Record<string, any>)['totals'] ?? {}
    // `dueCents` ist der Bruttobetrag der Rechnung; Anzahlungen sind darin NICHT abgezogen.
    const amountCents = Number(sums['dueCents'] ?? sums['grandTotalCents'] ?? 0)
    let state: 'bezahlt' | 'offen' | 'ueberfaellig' | 'storniert' = 'offen'
    if (row.status === 'storniert') state = 'storniert'
    else if (row.paid) state = 'bezahlt'
    else if (row.dueDate && row.dueDate < this.today()) state = 'ueberfaellig'
    const labels = {
      bezahlt: 'Bezahlt',
      offen: 'Offen',
      ueberfaellig: 'Überfällig',
      storniert: 'Storniert',
    }
    return {
      id: row.id,
      number: row.number,
      invoiceDate: row.invoiceDate,
      dueDate: row.dueDate,
      status: state,
      statusLabel: labels[state],
      paidOn: row.paidOn ?? null,
      amount: euro(amountCents),
      open:
        state === 'bezahlt' || state === 'storniert' ? 0 : euro(amountCents),
    }
  }

  async listInvoices(zugangId: number) {
    const { kunde } = await this.scope(zugangId)
    const rows = await Invoice.findAll({
      where: {
        businessCustomerId: kunde.id,
        status: { [Op.in]: ['ausgestellt', 'storniert'] },
      },
      attributes: { exclude: ['pdf', 'cancelPdf'] },
      order: [
        ['invoiceDate', 'DESC'],
        ['id', 'DESC'],
      ],
    })
    return rows.map((r) => this.invoiceDto(r))
  }

  async invoicePdf(zugangId: number, id: unknown) {
    const { kunde } = await this.scope(zugangId)
    const invoiceId = toNumber(id)
    const row = await Invoice.findOne({
      where: {
        id: invoiceId,
        businessCustomerId: kunde.id,
        status: { [Op.in]: ['ausgestellt', 'storniert'] },
      },
      attributes: ['id', 'status'],
    })
    // Fremde und unbekannte Rechnungen sehen gleich aus: 404.
    if (!row)
      throw new PortalError(404, 'not_found', 'Diese Rechnung gibt es nicht.')
    // Höchstens eine Protokollzeile je Konto und Rechnung und Stunde: wiederholtes
    // Herunterladen füllt das Protokoll nicht.
    const key = `${zugangId}:${row.id}`
    const nowMs = this.now().getTime()
    const last = this.pdfAudit.get(key)
    if (last === undefined || nowMs - last >= 3_600_000) {
      if (this.pdfAudit.size >= 5000) this.pdfAudit.clear()
      this.pdfAudit.set(key, nowMs)
      await auditQuietly(
        null,
        'extern_invoice_pdf',
        'invoice',
        row.id,
        { geschaeftskundeId: kunde.id },
        { userId: null }
      )
    }
    // Eine stornierte Rechnung wird in der Storno-Fassung ausgeliefert.
    return this.deps.invoicePdf(
      row.id,
      row.status === 'storniert' ? 'storniert' : 'original'
    )
  }

  private catalogue(): Map<string, CatalogueProduct> {
    const map = new Map<string, CatalogueProduct>()
    for (const raw of this.deps.catalogue() as CatalogueProduct[]) {
      if (raw && typeof raw.id === 'string' && typeof raw.price === 'number') {
        map.set(raw.id, raw)
      }
    }
    return map
  }

  /** Bestellbares Sortiment mit Vorlauf je Produkt und den gesperrten Tagen. */
  async assortment(zugangId: number) {
    await this.scope(zugangId)
    const days = this.deps.preorders.pickupDays()
    const products = [...this.catalogue().values()]
      .filter((p) => p.available !== false)
      .map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category ?? '',
        price: p.price,
        leadHours: leadTimeRuleForItems([{ id: p.id, category: p.category }])
          .hours,
      }))
    return {
      products,
      earliest: this.earliestDate([]),
      lastDate: days?.to ?? null,
      closedDays: (days?.closed ?? []).map((d: any) => ({
        date: d.date,
        message: d.message,
      })),
    }
  }

  private earliestDate(
    items: Array<{ id: string; category?: string }>
  ): string {
    const hours = leadTimeRuleForItems(items).hours
    // Mindestens der nächste Tag: das Portal nimmt keine Bestellung „für heute“ an.
    const days = Math.max(1, Math.ceil(hours / 24))
    const d = new Date(`${this.today()}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + days)
    return d.toISOString().slice(0, 10)
  }

  async createOrder(zugangId: number, body: unknown) {
    const { zugang, kunde } = await this.scope(zugangId)
    const catalogue = this.catalogue()
    const days = this.deps.preorders.pickupDays()
    const closed = new Map<string, string>(
      (days?.closed ?? []).map(
        (d: any) => [d.date, d.message] as [string, string]
      )
    )
    const value = unwrap<any>(
      core.validateOrder(body, {
        lookup: (id: string) => catalogue.get(id) ?? null,
        earliest: (items: Array<{ productId: string }>) => {
          const date = this.earliestDate(
            items.map((i) => ({
              id: i.productId,
              category: catalogue.get(i.productId)?.category,
            }))
          )
          const rule = leadTimeRuleForItems(
            items.map((i) => ({
              id: i.productId,
              category: catalogue.get(i.productId)?.category,
            }))
          )
          return {
            date,
            message: rule.reason
              ? `${rule.reason} Frühester Termin: ${date}.`
              : `Bestellungen sind frühestens für den nächsten Tag möglich (${date}).`,
          }
        },
        isClosed: (date: string) =>
          closed.has(date) ? { message: closed.get(date) } : null,
        lastDate: days?.to ?? '9999-12-31',
      })
    )
    const pieces = (value.items as Array<{ quantity: number }>).reduce(
      (sum, i) => sum + i.quantity,
      0
    )
    // Zählen, Wiederholung erkennen und Anlegen in EINER Transaktion mit
    // sofortiger Schreibsperre (BEGIN IMMEDIATE): parallele Anfragen laufen
    // nacheinander durch, das Limit lässt sich nicht überrennen.
    const outcome = await getSequelize()
      .transaction(
        { type: Transaction.TYPES.IMMEDIATE },
        async (transaction) => {
          if (value.requestId) {
            const earlier = await PartnerBestellung.findOne({
              where: {
                geschaeftskundeId: kunde.id,
                requestId: value.requestId,
              },
              transaction,
            })
            if (earlier) return { row: earlier, duplicate: true }
          }
          const open = await PartnerBestellung.count({
            where: { geschaeftskundeId: kunde.id, status: 'neu' },
            transaction,
          })
          if (open >= core.MAX_OPEN_REQUESTS) {
            throw new PortalError(
              429,
              'too_many_open',
              'Es liegen schon viele offene Bestellungen vor. Wir melden uns - bitte etwas Geduld.'
            )
          }
          const since = new Date(this.now().getTime() - 86_400_000)
          const recent = await PartnerBestellung.findAll({
            where: {
              geschaeftskundeId: kunde.id,
              createdAt: { [Op.gte]: since },
            },
            attributes: ['items'],
            transaction,
          })
          const sentToday = recent.reduce(
            (sum, r) => sum + r.positions().reduce((s, p) => s + p.quantity, 0),
            0
          )
          if (sentToday + pieces > core.MAX_DAILY_PIECES) {
            throw new PortalError(
              429,
              'daily_limit',
              'Für heute sind schon sehr viele Stück bestellt worden. Bitte rufen Sie uns an.'
            )
          }
          const created = await PartnerBestellung.create(
            {
              geschaeftskundeId: kunde.id,
              zugangId: zugang.id,
              status: 'neu',
              pickupDate: value.pickupDate,
              pickupTime: value.pickupTime,
              note: value.note,
              items: JSON.stringify(value.items),
              totalCents: value.totalCents,
              requestId: value.requestId,
            },
            { transaction }
          )
          await created.update(
            { reference: `P-${String(created.id).padStart(4, '0')}` },
            { transaction }
          )
          await auditQuietly(
            null,
            'extern_order',
            'partner_bestellung',
            created.id,
            { geschaeftskundeId: kunde.id },
            { userId: null, transaction }
          )
          return { row: created, duplicate: false }
        }
      )
      .catch(async (error: unknown) => {
        // Unique-Index (Kunde, requestId) gewonnen von einer Parallelanfrage:
        // das ist dieselbe Bestellung, kein Fehler.
        if (
          value.requestId &&
          (error as { name?: string })?.name ===
            'SequelizeUniqueConstraintError'
        ) {
          const earlier = await PartnerBestellung.findOne({
            where: {
              geschaeftskundeId: kunde.id,
              requestId: value.requestId,
            },
          })
          if (earlier) return { row: earlier, duplicate: true }
        }
        throw error
      })
    if (outcome.duplicate) {
      return { ...this.partnerOrderDto(outcome.row, null), duplicate: true }
    }
    const row = outcome.row
    return this.partnerOrderDto(row, null)
  }

  private partnerOrderDto(
    row: PartnerBestellung,
    preorder: Preorder | null,
    items?: PreorderItem[]
  ) {
    const mapped = preorder
      ? this.partnerPreorderStatus(preorder.status)
      : core.REQUEST_STATUS[row.status] ?? {
          code: row.status,
          label: row.status,
        }
    return {
      ref: `b${row.id}`,
      reference: row.reference,
      source: 'portal' as const,
      status: mapped.code,
      statusLabel: mapped.label,
      rejectReason: row.status === 'verworfen' ? row.rejectReason : null,
      pickupDate: preorder?.pickupDate ?? row.pickupDate,
      pickupTime: preorder?.pickupTime ?? row.pickupTime,
      note: row.note,
      items: items
        ? items.map((i) => ({
            productId: i.productId,
            name: i.productName,
            unitPrice: Number(i.unitPrice),
            quantity: i.quantity,
          }))
        : row.positions(),
      total: items
        ? items.reduce(
            (s, i) => s + Math.round(Number(i.unitPrice) * 100) * i.quantity,
            0
          ) / 100
        : euro(row.totalCents),
      createdAt: iso(row.createdAt),
    }
  }

  private preorderDto(p: Preorder, items: PreorderItem[]) {
    const mapped = this.partnerPreorderStatus(p.status)
    return {
      ref: `v${p.id}`,
      reference: p.code,
      source: 'bestaetigt' as const,
      status: mapped.code,
      statusLabel: mapped.label,
      rejectReason: null,
      pickupDate: p.pickupDate,
      pickupTime: p.pickupTime,
      note: null,
      items: items.map((i) => ({
        productId: i.productId,
        name: i.productName,
        unitPrice: Number(i.unitPrice),
        quantity: i.quantity,
      })),
      total:
        items.reduce(
          (s, i) => s + Math.round(Number(i.unitPrice) * 100) * i.quantity,
          0
        ) / 100,
      createdAt: iso(p.createdAt),
    }
  }

  async listOrders(zugangId: number) {
    const { kunde } = await this.scope(zugangId)
    const requests = await PartnerBestellung.findAll({
      where: { geschaeftskundeId: kunde.id },
      order: [['id', 'DESC']],
      limit: 100,
    })
    const preorders = await Preorder.findAll({
      where: { businessCustomerId: kunde.id },
      order: [['id', 'DESC']],
      limit: 100,
    })
    const ids = preorders.map((p) => p.id)
    const items = ids.length
      ? await PreorderItem.findAll({ where: { preorderId: { [Op.in]: ids } } })
      : []
    const byPreorder = new Map(preorders.map((p) => [p.id, p] as const))
    const linked = new Set(
      requests.map((r) => r.preorderId).filter((v): v is number => v !== null)
    )
    const out = [
      ...requests.map((r) => {
        const p = r.preorderId ? byPreorder.get(r.preorderId) ?? null : null
        return this.partnerOrderDto(
          r,
          p,
          p ? items.filter((i) => i.preorderId === p.id) : undefined
        )
      }),
      ...preorders
        .filter((p) => !linked.has(p.id))
        .map((p) =>
          this.preorderDto(
            p,
            items.filter((i) => i.preorderId === p.id)
          )
        ),
    ]
    return out.sort((a, b) =>
      a.pickupDate === b.pickupDate
        ? a.createdAt! < b.createdAt!
          ? 1
          : -1
        : a.pickupDate < b.pickupDate
        ? 1
        : -1
    )
  }

  async getOrder(zugangId: number, ref: unknown) {
    const { kunde } = await this.scope(zugangId)
    const match =
      typeof ref === 'string' ? /^([bv])([1-9]\d{0,9})$/.exec(ref) : null
    if (!match)
      throw new PortalError(404, 'not_found', 'Diese Bestellung gibt es nicht.')
    const id = Number(match[2])
    if (match[1] === 'b') {
      const row = await PartnerBestellung.findOne({
        where: { id, geschaeftskundeId: kunde.id },
      })
      if (!row)
        throw new PortalError(
          404,
          'not_found',
          'Diese Bestellung gibt es nicht.'
        )
      const p = row.preorderId
        ? await Preorder.findOne({
            where: { id: row.preorderId, businessCustomerId: kunde.id },
          })
        : null
      const items = p
        ? await PreorderItem.findAll({ where: { preorderId: p.id } })
        : undefined
      return this.partnerOrderDto(row, p, items)
    }
    const p = await Preorder.findOne({
      where: { id, businessCustomerId: kunde.id },
    })
    if (!p)
      throw new PortalError(404, 'not_found', 'Diese Bestellung gibt es nicht.')
    return this.preorderDto(
      p,
      await PreorderItem.findAll({ where: { preorderId: p.id } })
    )
  }

  /** „Nochmal bestellen“: die Positionen einer früheren Bestellung, gegen das heutige Sortiment geprüft. */
  async reorderTemplate(zugangId: number, ref: unknown) {
    const order = await this.getOrder(zugangId, ref)
    const catalogue = this.catalogue()
    const items: Array<{
      productId: string
      name: string
      unitPrice: number
      quantity: number
    }> = []
    const unavailable: string[] = []
    for (const item of order.items) {
      const product = catalogue.get(item.productId)
      if (!product || product.available === false) unavailable.push(item.name)
      else
        items.push({
          productId: product.id,
          name: product.name,
          unitPrice: product.price,
          quantity: item.quantity,
        })
    }
    return {
      items,
      unavailable,
      earliest: this.earliestDate(
        items.map((i) => ({
          id: i.productId,
          category: catalogue.get(i.productId)?.category,
        }))
      ),
    }
  }

  async summary(zugangId: number) {
    const { kunde } = await this.scope(zugangId)
    const today = this.today()
    const invoices = await this.listInvoices(zugangId)
    const orders = await this.listOrders(zugangId)
    const upcoming = orders
      .filter(
        (o) =>
          o.pickupDate >= today &&
          o.status !== 'abgelehnt' &&
          o.status !== 'storniert'
      )
      .sort((a, b) => (a.pickupDate < b.pickupDate ? -1 : 1))
    const unpaid = invoices.filter(
      (i) => i.status === 'offen' || i.status === 'ueberfaellig'
    )
    return {
      geschaeftskunde: kunde.name,
      nextOrder: upcoming[0] ?? null,
      openRequests: orders.filter((o) => o.status === 'angefragt').length,
      unpaidInvoices: {
        count: unpaid.length,
        overdue: unpaid.filter((i) => i.status === 'ueberfaellig').length,
        amount: unpaid.reduce((s, i) => s + Math.round(i.open * 100), 0) / 100,
      },
      hasBackschrank: kunde.art === 'backschrank' && kunde.partnerId !== null,
    }
  }

  /** Backschrank des Partners: Wochen- und Produktsicht aus `partnerStats` - ohne interne Notizen oder Namen. */
  async backschrank(zugangId: number, query: Record<string, unknown>) {
    const { kunde } = await this.scope(zugangId)
    if (kunde.art !== 'backschrank' || kunde.partnerId === null) {
      throw new PortalError(
        404,
        'no_backschrank',
        'Für diesen Zugang gibt es keinen Backschrank.'
      )
    }
    const weeks = Math.min(26, Math.max(1, Number(query['weeks']) || 8))
    const to = this.today()
    const fromDate = new Date(`${to}T00:00:00Z`)
    fromDate.setUTCDate(fromDate.getUTCDate() - weeks * 7)
    const from = fromDate.toISOString().slice(0, 10)
    const rows = await PartnerVisit.findAll({
      where: {
        partnerId: kunde.partnerId,
        businessDate: { [Op.between]: [from, to] },
      },
      include: [{ model: PartnerVisitItem, as: 'items' }],
      order: [
        ['businessDate', 'ASC'],
        ['sequence', 'ASC'],
        ['visitAt', 'ASC'],
      ],
    })
    const stats = partnerStats.getStats(partnerStats.toPlainVisits(rows), {
      from,
      to,
    }) as any
    return {
      range: { from, to },
      isProvisional: stats.isProvisional,
      totals: {
        deliveredQty: stats.totals.deliveredQty,
        soldQty: stats.totals.soldQty,
        returnedQty: stats.totals.returnedQty,
        revenue: stats.totals.revenue,
        sellThroughRate: stats.totals.sellThroughRate,
      },
      weeks: core.groupDaysByWeek(stats.byDay),
      products: (stats.byProduct as any[]).map((p) => ({
        name: p.productName,
        deliveredQty: p.deliveredQty,
        soldQty: p.soldQty,
        returnedQty: p.returnedQty,
        revenue: p.revenue,
      })),
    }
  }
}
