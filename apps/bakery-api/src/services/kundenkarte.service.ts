/**
 * Kundenkarte der Kunden-App (TASK-105): Karten ohne Registrierung,
 * Stempelkarten, Rabatt-Gutscheine, Buchungen an der Theke.
 *
 * **Sicherheit** (die Grenze verläuft hier):
 * - Eine Karte hat ein Geheimnis (nur auf dem Handy, hier nur der SHA-256);
 *   damit holt sich die App eine Sitzung (`extern_sessions`, Art `kunde`).
 *   Die App selbst kann **nichts buchen** - es gibt keinen Endpunkt dafür.
 * - Der QR-Code trägt Kartennummer + Prüfcode (HOTP je Minute, Schlüssel je
 *   Karte aus einem Server-Geheimnis abgeleitet, `kundenkarte.core.js`). Die
 *   Nummer allein reicht für nichts.
 * - Buchen geht nur an der Theke: Verwaltungssitzung (verkauf/inhaber), dann
 *   `scan` mit gültigem Prüfcode → ein Scan-Token (5 Minuten, an Karte **und**
 *   Benutzer gebunden). Jede Buchung braucht dieses Token, die Karte kommt nur
 *   aus ihm - eine fremde Karte lässt sich nicht einschmuggeln.
 * - Falsche Prüfcodes: nach 5 Fehlern in 10 Minuten ist die Karte für
 *   Scans 10 Minuten gesperrt (429).
 * - Tageslimit je Karte und Regel, Gutschein einmal je Karte, Prämie nur bei
 *   voller Karte; alles in einer (serialisierten) Transaktion. Rückgängig nur
 *   60 Sekunden lang, nur wer gebucht hat (oder der Inhaber). Audit je Buchung.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'
import type { Request } from 'express'
import { Op, Transaction, UniqueConstraintError } from 'sequelize'

import { audit } from '../auth/audit'
import {
  AuditLog,
  ExternKunde,
  ExternSession,
  getSequelize,
  InboxEntry,
  KundenBuchung,
  KundenGutschein,
  KundenScanFehler,
  KundenStempelregel,
  User,
} from '../models'
import type {
  ExternAuthService,
  IssuedExternSession,
} from './extern-auth.service'
import { externSecret } from './extern-auth.service'
import type { Failure, Result } from './preorders.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('./kundenkarte.core')
const waCore = require('./whatsapp-antworten.core')
/* eslint-enable @typescript-eslint/no-var-requires */

export const SCAN_TOKEN_TTL_MS = 5 * 60 * 1000
export const UNDO_WINDOW_MS = 60 * 1000
/** Falsche Prüfcodes je Karte: 5 in 10 Minuten → Karte 10 Minuten zu. */
export const CODE_FAIL_MAX = 5
export const CODE_FAIL_WINDOW_MS = 10 * 60 * 1000
/**
 * Falsche Prüfcodes/unbekannte Karten je Konto der Verwaltung: 10 in einer
 * Stunde → Scannen für dieses Konto gesperrt, bis die Stunde vorbei ist; der
 * Inhaber sieht es unter Kundenkarte → Einstellungen (Review #274: Raten über
 * viele Karten verteilt).
 */
export const USER_FAIL_MAX = 10
export const USER_FAIL_WINDOW_MS = 60 * 60 * 1000
const SCAN_FAIL_KEEP_MS = 24 * 60 * 60 * 1000

function failure<T>(
  status: number,
  error: string,
  message: string,
  extra?: Record<string, unknown>
): Result<T> {
  return { ok: false, status, error, message, extra }
}

const sha256hex = (value: string) =>
  createHash('sha256').update(value).digest('hex')

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex')
  const y = Buffer.from(b, 'hex')
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

function berlinDate(at: Date | string): string {
  return waCore.berlinParts(at instanceof Date ? at : new Date(at))
    .date as string
}

// ------------------------------------------------------------------ DTOs

export interface RegelDto {
  id: number
  name: string
  stempelZiel: number
  tageslimit: number
  praemie: string
  beschreibung: string | null
  stempelHinweis: string | null
  kassenHinweis: string | null
  aktiv: boolean
}

export interface GutscheinDto {
  id: number
  titel: string
  wert: string
  bedingung: string | null
  kassenHinweis: string | null
  gueltigVon: string | null
  gueltigBis: string
  aktiv: boolean
}

/** Eine Stempelkarte, wie die Kundschaft sie sieht. */
export interface KundenKarteDto {
  regelId: number
  name: string
  beschreibung: string | null
  stempelZiel: number
  tageslimit: number
  praemie: string
  stand: number
  praemieBereit: boolean
}

export interface KundenGutscheinDto {
  id: number
  titel: string
  wert: string
  bedingung: string | null
  gueltigVon: string | null
  gueltigBis: string
  eingeloestAm: string | null
}

export interface KundenStandDto {
  kartennummer: string
  /** QR-Schlüssel (base64url): das Handy rechnet daraus offline den Prüfcode. */
  qrSchluessel: string
  karten: KundenKarteDto[]
  gutscheine: KundenGutscheinDto[]
  verlauf: Array<{ art: string; anzahl: number; am: string; text: string }>
  stand: string
}

/** Was die Theke nach dem Scan sieht. */
export interface ThekenKarteDto {
  kartennummer: string
  karten: Array<
    KundenKarteDto & {
      heute: number
      erlaubtJetzt: number
      stempelHinweis: string | null
      kassenHinweis: string | null
    }
  >
  gutscheine: Array<
    KundenGutscheinDto & {
      kassenHinweis: string | null
      einloesbar: boolean
      grund: 'abgelaufen' | 'noch_nicht' | 'inaktiv' | 'eingeloest' | null
    }
  >
  /** Gutschein aus dem QR-Code (Vollbild eines Gutscheins), sonst `null`. */
  gewaehlterGutschein: number | null
}

export interface KasseDto {
  /** Kurz und groß: was gebucht wird. */
  titel: string
  /** Freitext des Inhabers „In die Kasse“ (wörtlich) oder `null`. */
  hinweis: string | null
  /** `true` = an der Kasse nichts extra buchen. */
  nichtsExtra: boolean
}

export interface BuchungErgebnisDto {
  buchung: {
    id: number
    art: string
    anzahl: number
    am: string
    rueckgaengigBis: string
  }
  kasse: KasseDto
  karte: ThekenKarteDto
}

function regelDto(r: KundenStempelregel): RegelDto {
  return {
    id: r.id,
    name: r.name,
    stempelZiel: r.stempelZiel,
    tageslimit: r.tageslimit,
    praemie: r.praemie,
    beschreibung: r.beschreibung ?? null,
    stempelHinweis: r.stempelHinweis ?? null,
    kassenHinweis: r.kassenHinweis ?? null,
    aktiv: Boolean(r.aktiv),
  }
}

function gutscheinDto(g: KundenGutschein): GutscheinDto {
  return {
    id: g.id,
    titel: g.titel,
    wert: g.wert,
    bedingung: g.bedingung ?? null,
    kassenHinweis: g.kassenHinweis ?? null,
    gueltigVon: g.gueltigVon ?? null,
    gueltigBis: g.gueltigBis,
    aktiv: Boolean(g.aktiv),
  }
}

// ----------------------------------------------------------- Service

export interface KundenkarteOptions {
  /** Uhr (Tests). */
  now?: () => Date
  /** Server-Geheimnis für QR-Schlüssel und Scan-Token (Standard: externes Geheimnis). */
  secret?: string
}

interface ScanClaims {
  k: number
  u: number
  e: number
}

export class KundenkarteService {
  /** Uhr des Dienstes (Tests stellen sie). */
  readonly now: () => Date
  private readonly qrMaster: Buffer
  private readonly scanKey: Buffer

  constructor(
    private readonly auth: ExternAuthService,
    options: KundenkarteOptions = {}
  ) {
    this.now = options.now ?? (() => new Date())
    const secret = options.secret ?? externSecret()
    this.qrMaster = createHmac('sha256', secret)
      .update('bakery-kunde-qr-v1')
      .digest()
    this.scanKey = createHmac('sha256', secret)
      .update('bakery-kunde-scan-v1')
      .digest()
  }

  today(): string {
    return berlinDate(this.now())
  }

  /** Der QR-Schlüssel einer Karte (abgeleitet, nie gespeichert). */
  qrKey(kundeId: number): Buffer {
    return createHmac('sha256', this.qrMaster)
      .update(`karte:${kundeId}`)
      .digest()
  }

  async isActive(kundeId: number): Promise<boolean> {
    const kunde = await ExternKunde.findByPk(kundeId)
    return Boolean(kunde && kunde.status === 'aktiv')
  }

  // ------------------------------------------------------- Kundschaft

  /** Neue Karte ohne Registrierung: Nummer, Geheimnis, QR-Schlüssel, Sitzung. */
  async register(userAgent: string | null): Promise<
    Result<{
      kartennummer: string
      geheimnis: string
      qrSchluessel: string
      sitzung: IssuedExternSession
    }>
  > {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const nummer = core.cardNumberFromBytes(randomBytes(6)) as string
      const geheimnis = randomBytes(32).toString('base64url')
      try {
        return await getSequelize().transaction(async (transaction) => {
          const kunde = await ExternKunde.create(
            {
              kartenNummer: nummer,
              geheimnisHash: sha256hex(geheimnis),
              status: 'aktiv',
            },
            { transaction }
          )
          const sitzung = await this.auth.issueSession(
            'kunde',
            kunde.id,
            userAgent,
            transaction
          )
          await audit(
            null,
            'create',
            'extern_kunde',
            kunde.id,
            {},
            { transaction, userId: null }
          )
          return {
            ok: true as const,
            status: 201,
            data: {
              kartennummer: nummer,
              geheimnis,
              qrSchluessel: this.qrKey(kunde.id).toString('base64url'),
              sitzung,
            },
          }
        })
      } catch (error) {
        // Nummer schon vergeben (selten): neue ziehen
        if (error instanceof UniqueConstraintError) continue
        throw error
      }
    }
    return failure(503, 'busy', 'Bitte gleich noch einmal versuchen.')
  }

  /** Neue Sitzung für eine Karte (Refresh abgelaufen, App neu geöffnet). */
  async login(
    body: unknown,
    userAgent: string | null
  ): Promise<
    Result<{
      kartennummer: string
      qrSchluessel: string
      sitzung: IssuedExternSession
    }>
  > {
    const raw = (body ?? {}) as Record<string, unknown>
    const nummer = core.normalizeCardNumber(raw['kartennummer']) as
      | string
      | null
    const geheimnis =
      typeof raw['geheimnis'] === 'string' && raw['geheimnis'].length <= 100
        ? raw['geheimnis']
        : null
    const refused = failure<never>(
      401,
      'invalid_credentials',
      'Diese Karte ist nicht bekannt oder gesperrt.'
    )
    if (!nummer || !geheimnis) return refused
    const kunde = await ExternKunde.findOne({ where: { kartenNummer: nummer } })
    // Hash immer rechnen (gleiche Arbeit, ob die Karte existiert oder nicht)
    const hash = sha256hex(geheimnis)
    if (!kunde || !sameHex(hash, kunde.geheimnisHash)) return refused
    if (kunde.status !== 'aktiv') return refused
    const sitzung = await getSequelize().transaction((transaction) =>
      this.auth.issueSession('kunde', kunde.id, userAgent, transaction)
    )
    return {
      ok: true,
      status: 200,
      data: {
        kartennummer: nummer,
        qrSchluessel: this.qrKey(kunde.id).toString('base64url'),
        sitzung,
      },
    }
  }

  /** Alles, was die App anzeigt (und offline zwischenspeichert). */
  async stand(kundeId: number): Promise<Result<KundenStandDto>> {
    const kunde = await ExternKunde.findByPk(kundeId)
    if (!kunde) return failure(404, 'not_found', 'Diese Karte gibt es nicht.')
    const today = this.today()
    const [regeln, gutscheine, buchungen] = await Promise.all([
      KundenStempelregel.findAll({
        where: { aktiv: true },
        order: [['id', 'ASC']],
      }),
      KundenGutschein.findAll({
        where: { aktiv: true, gueltigBis: { [Op.gte]: today } },
        order: [
          ['gueltigBis', 'ASC'],
          ['id', 'ASC'],
        ],
      }),
      KundenBuchung.findAll({
        where: { kundeId },
        order: [['id', 'DESC']],
      }),
    ])
    const karten = regeln.map((r) => this.kartenStand(r, buchungen))
    const eingeloest = new Map<number, string>()
    for (const b of buchungen) {
      if (b.art === 'gutschein' && !b.storniertAt && b.gutscheinId) {
        eingeloest.set(b.gutscheinId, berlinDate(b.createdAt))
      }
    }
    const regelName = new Map(regeln.map((r) => [r.id, r.name]))
    const gutscheinName = new Map(gutscheine.map((g) => [g.id, g.titel]))
    const verlauf = buchungen
      .filter((b) => !b.storniertAt)
      .slice(0, 10)
      .map((b) => ({
        art: b.art,
        anzahl: b.anzahl,
        am: (b.createdAt as Date).toISOString(),
        text:
          b.art === 'stempel'
            ? `${b.anzahl} Stempel`
            : b.art === 'praemie'
            ? `Prämie eingelöst${
                b.regelId && regelName.has(b.regelId)
                  ? ` (${regelName.get(b.regelId)})`
                  : ''
              }`
            : `Gutschein eingelöst${
                b.gutscheinId && gutscheinName.has(b.gutscheinId)
                  ? `: ${gutscheinName.get(b.gutscheinId)}`
                  : ''
              }`,
      }))
    return {
      ok: true,
      status: 200,
      data: {
        kartennummer: core.formatCardNumber(kunde.kartenNummer),
        qrSchluessel: this.qrKey(kunde.id).toString('base64url'),
        karten,
        gutscheine: gutscheine.map((g) => ({
          id: g.id,
          titel: g.titel,
          wert: g.wert,
          bedingung: g.bedingung ?? null,
          gueltigVon: g.gueltigVon ?? null,
          gueltigBis: g.gueltigBis,
          eingeloestAm: eingeloest.get(g.id) ?? null,
        })),
        verlauf,
        stand: this.now().toISOString(),
      },
    }
  }

  private kartenStand(
    regel: KundenStempelregel,
    buchungen: KundenBuchung[]
  ): KundenKarteDto {
    const own = buchungen.filter((b) => b.regelId === regel.id)
    const stand = core.cardBalance(own) as number
    return {
      regelId: regel.id,
      name: regel.name,
      beschreibung: regel.beschreibung ?? null,
      stempelZiel: regel.stempelZiel,
      tageslimit: regel.tageslimit,
      praemie: regel.praemie,
      stand,
      praemieBereit: stand >= regel.stempelZiel,
    }
  }

  // ------------------------------------------------------------ Theke

  private signScan(claims: ScanClaims): string {
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
    const sig = createHmac('sha256', this.scanKey)
      .update(payload)
      .digest('base64url')
    return `${payload}.${sig}`
  }

  /** Karte aus dem Scan-Token - nur für den Benutzer, der gescannt hat. */
  private readScan(token: unknown, userId: number | undefined): number | null {
    if (typeof token !== 'string' || token.length > 300 || !userId) return null
    const [payload, sig] = token.split('.')
    if (!payload || !sig) return null
    const expected = createHmac('sha256', this.scanKey).update(payload).digest()
    const given = Buffer.from(sig, 'base64url')
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return null
    }
    let claims: ScanClaims
    try {
      claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    } catch {
      return null
    }
    if (
      !claims ||
      !Number.isInteger(claims.k) ||
      claims.u !== userId ||
      typeof claims.e !== 'number' ||
      claims.e < this.now().getTime()
    ) {
      return null
    }
    return claims.k
  }

  private scanRefused(): Failure {
    return failure<never>(
      401,
      'scan_ungueltig',
      'Bitte die Karte neu scannen (der Scan gilt 5 Minuten).'
    ) as Failure
  }

  /**
   * Karte an der Theke öffnen: `{ qr }` (Kamera/Hand-Scanner) oder
   * `{ kartennummer, code }` (eingetippt).
   */
  async scan(
    body: unknown,
    req: Request
  ): Promise<
    Result<{ karte: ThekenKarteDto; scanToken: string; gueltigBis: string }>
  > {
    const raw = (body ?? {}) as Record<string, unknown>
    let nummer: string | null = null
    let code: string | null = null
    let gutscheinId: number | null = null
    if (typeof raw['qr'] === 'string') {
      const parsed = core.parseQrPayload(raw['qr'])
      if (!parsed.ok) {
        return failure(
          422,
          'qr_unbekannt',
          'Das ist kein QR-Code einer Kundenkarte der Bäckerei.'
        )
      }
      nummer = parsed.cardNumber
      code = parsed.code
      gutscheinId = parsed.gutscheinId
    } else {
      nummer = core.normalizeCardNumber(raw['kartennummer'])
      code = core.normalizeCode(raw['code'])
      if (!nummer) {
        return failure(
          400,
          'kartennummer_ungueltig',
          'Die Kartennummer hat 6 Zeichen, z. B. K7Q4-M2.',
          { field: 'kartennummer' }
        )
      }
      if (!code) {
        return failure(
          400,
          'code_ungueltig',
          'Der Prüfcode hat 6 Ziffern und steht unter dem QR-Code.',
          { field: 'code' }
        )
      }
    }
    const nowMs = this.now().getTime()
    // Zählen, Prüfen und Fehler-Merken in **einer** IMMEDIATE-Transaktion: die
    // Transaktionen laufen nacheinander, parallele Scans sehen also die Fehler
    // der vorigen (Review #274: sonst kamen 40 gleichzeitige Fehlversuche ohne
    // Sperre durch).
    const geprueft = await getSequelize().transaction(
      async (transaction): Promise<ExternKunde | Failure> => {
        const userId = req.user?.id ?? null
        const userFails = await this.scanFehler(
          { userId },
          nowMs - USER_FAIL_WINDOW_MS,
          transaction
        )
        if (userFails >= USER_FAIL_MAX) {
          await this.sperreMelden(req, userFails, nowMs, transaction)
          return failure<never>(
            429,
            'theke_gesperrt',
            'Zu viele falsche Prüfcodes von diesem Konto in der letzten Stunde. Scannen ist für eine Stunde gesperrt - der Inhaber sieht den Hinweis. Bis dahin ohne Karte kassieren.'
          ) as Failure
        }
        const kunde = await ExternKunde.findOne({
          where: { kartenNummer: nummer },
          transaction,
        })
        if (!kunde) {
          await this.scanFehlerMerken(req, null, nowMs, transaction)
          return failure<never>(
            404,
            'karte_unbekannt',
            'Diese Karte gibt es nicht. Nummer prüfen oder ohne Karte kassieren.'
          ) as Failure
        }
        if (kunde.status !== 'aktiv') {
          return failure<never>(
            403,
            'karte_gesperrt',
            'Diese Karte ist gesperrt. Ohne Karte kassieren.'
          ) as Failure
        }
        const cardFails = await this.scanFehler(
          { kundeId: kunde.id },
          nowMs - CODE_FAIL_WINDOW_MS,
          transaction
        )
        if (cardFails >= CODE_FAIL_MAX) {
          return failure<never>(
            429,
            'zu_viele_versuche',
            'Zu viele falsche Prüfcodes für diese Karte. Bitte in 10 Minuten noch einmal.'
          ) as Failure
        }
        if (!core.verifyCode(this.qrKey(kunde.id), code, nowMs)) {
          await audit(
            req,
            'scan_fehler',
            'extern_kunde',
            kunde.id,
            {},
            { transaction }
          )
          await this.scanFehlerMerken(req, kunde.id, nowMs, transaction)
          return failure<never>(
            422,
            'code_abgelaufen',
            'Der Prüfcode passt nicht oder ist abgelaufen. Bitte den QR-Code neu zeigen lassen (Uhrzeit am Handy prüfen).'
          ) as Failure
        }
        return kunde
      }
    )
    if (!(geprueft instanceof ExternKunde)) return geprueft
    const kunde = geprueft
    const karte = await this.thekenKarte(kunde)
    karte.gewaehlterGutschein =
      gutscheinId && karte.gutscheine.some((g) => g.id === gutscheinId)
        ? gutscheinId
        : null
    const exp = nowMs + SCAN_TOKEN_TTL_MS
    return {
      ok: true,
      status: 200,
      data: {
        karte,
        scanToken: this.signScan({ k: kunde.id, u: req.user?.id ?? 0, e: exp }),
        gueltigBis: new Date(exp).toISOString(),
      },
    }
  }

  /** Falsche Scans seit `sinceMs` (je Konto oder je Karte). */
  private async scanFehler(
    where: { userId?: number | null; kundeId?: number },
    sinceMs: number,
    transaction?: Transaction
  ): Promise<number> {
    return KundenScanFehler.count({
      where: { ...where, am: { [Op.gte]: new Date(sinceMs) } },
      transaction,
    })
  }

  /** Einen falschen Scan merken (in der Transaktion des Scans). */
  private async scanFehlerMerken(
    req: Request,
    kundeId: number | null,
    nowMs: number,
    transaction: Transaction
  ): Promise<void> {
    const userId = req.user?.id ?? null
    await KundenScanFehler.destroy({
      where: { am: { [Op.lt]: new Date(nowMs - SCAN_FAIL_KEEP_MS) } },
      transaction,
    })
    await KundenScanFehler.create(
      { userId, kundeId, am: new Date(nowMs) },
      { transaction }
    )
    const count = await this.scanFehler(
      { userId },
      nowMs - USER_FAIL_WINDOW_MS,
      transaction
    )
    if (count >= USER_FAIL_MAX) {
      await this.sperreMelden(req, count, nowMs, transaction)
    }
  }

  /**
   * Audit `scan_gesperrt` für den Inhaber - einmal je Sperre: nur, wenn für
   * dieses Konto keine Meldung mehr gilt (`bis` in der Zukunft).
   */
  private async sperreMelden(
    req: Request,
    fehler: number,
    nowMs: number,
    transaction: Transaction
  ): Promise<void> {
    const userId = req.user?.id ?? null
    if (userId === null) return
    // Die letzte Sperr- oder Entsperr-Meldung: nach „Sperre aufheben“ meldet
    // eine neue Sperre sich wieder.
    const letzte = await AuditLog.findOne({
      where: {
        action: { [Op.in]: ['scan_gesperrt', 'scan_entsperrt'] },
        entity: 'user',
        entityId: String(userId),
      },
      order: [['id', 'DESC']],
      transaction,
    })
    const bis = Date.parse(
      String((letzte?.data as { bis?: unknown } | null)?.bis ?? '')
    )
    if (letzte?.action === 'scan_gesperrt' && bis > nowMs) return
    await audit(
      req,
      'scan_gesperrt',
      'user',
      userId,
      { fehler, bis: new Date(nowMs + USER_FAIL_WINDOW_MS).toISOString() },
      { transaction }
    )
  }

  /**
   * Inhaber: Scan-Sperre eines Kontos aufheben - löscht dessen Fehlversuche der
   * letzten Stunde (Audit `scan_entsperrt`).
   */
  async sperreAufheben(
    id: unknown,
    req: Request
  ): Promise<Result<{ userId: number; geloescht: number }>> {
    const userId = Number(id)
    if (!Number.isSafeInteger(userId) || userId < 1) {
      return failure(404, 'not_found', 'Dieses Konto gibt es nicht.')
    }
    const nowMs = this.now().getTime()
    return getSequelize().transaction(async (transaction) => {
      const geloescht = await KundenScanFehler.destroy({
        where: {
          userId,
          am: { [Op.gte]: new Date(nowMs - USER_FAIL_WINDOW_MS) },
        },
        transaction,
      })
      await audit(
        req,
        'scan_entsperrt',
        'user',
        userId,
        { geloescht },
        { transaction }
      )
      return { ok: true as const, status: 200, data: { userId, geloescht } }
    })
  }

  private async thekenKarte(
    kunde: ExternKunde,
    transaction?: Transaction
  ): Promise<ThekenKarteDto> {
    const today = this.today()
    const [regeln, gutscheine, buchungen] = await Promise.all([
      KundenStempelregel.findAll({
        where: { aktiv: true },
        order: [['id', 'ASC']],
        transaction,
      }),
      KundenGutschein.findAll({
        where: { gueltigBis: { [Op.gte]: core.addDays(today, -30) } },
        order: [
          ['gueltigBis', 'ASC'],
          ['id', 'ASC'],
        ],
        transaction,
      }),
      KundenBuchung.findAll({ where: { kundeId: kunde.id }, transaction }),
    ])
    const eingeloest = new Map<number, string>()
    for (const b of buchungen) {
      if (b.art === 'gutschein' && !b.storniertAt && b.gutscheinId) {
        eingeloest.set(b.gutscheinId, (b.createdAt as Date).toISOString())
      }
    }
    return {
      kartennummer: core.formatCardNumber(kunde.kartenNummer),
      karten: regeln.map((r) => {
        const base = this.kartenStand(r, buchungen)
        const heute = core.stampsOnDay(
          buchungen.filter((b) => b.regelId === r.id),
          today,
          berlinDate
        ) as number
        return {
          ...base,
          heute,
          erlaubtJetzt: core.stampsAllowedNow(r, base.stand, heute) as number,
          stempelHinweis: r.stempelHinweis ?? null,
          kassenHinweis: r.kassenHinweis ?? null,
        }
      }),
      gutscheine: gutscheine
        // abgelaufene/inaktive nur, wenn diese Karte sie eingelöst hat
        .filter(
          (g) => eingeloest.has(g.id) || (g.aktiv && g.gueltigBis >= today)
        )
        .map((g) => {
          const valid = core.voucherValidOn(g, today)
          const am = eingeloest.get(g.id) ?? null
          return {
            id: g.id,
            titel: g.titel,
            wert: g.wert,
            bedingung: g.bedingung ?? null,
            gueltigVon: g.gueltigVon ?? null,
            gueltigBis: g.gueltigBis,
            eingeloestAm: am,
            kassenHinweis: g.kassenHinweis ?? null,
            einloesbar: !am && valid.ok,
            grund: am ? 'eingeloest' : valid.ok ? null : valid.grund,
          }
        }),
      gewaehlterGutschein: null,
    }
  }

  private async kundeAusScan(
    token: unknown,
    req: Request,
    transaction: Transaction
  ): Promise<ExternKunde | Failure> {
    const kundeId = this.readScan(token, req.user?.id)
    if (!kundeId) return this.scanRefused()
    const kunde = await ExternKunde.findByPk(kundeId, { transaction })
    if (!kunde) return this.scanRefused()
    if (kunde.status !== 'aktiv') {
      return failure<never>(
        403,
        'karte_gesperrt',
        'Diese Karte ist gesperrt. Ohne Karte kassieren.'
      ) as Failure
    }
    return kunde
  }

  private ergebnis(
    buchung: KundenBuchung,
    kasse: KasseDto,
    karte: ThekenKarteDto
  ): BuchungErgebnisDto {
    const am = buchung.createdAt as Date
    return {
      buchung: {
        id: buchung.id,
        art: buchung.art,
        anzahl: buchung.anzahl,
        am: am.toISOString(),
        rueckgaengigBis: new Date(am.getTime() + UNDO_WINDOW_MS).toISOString(),
      },
      kasse,
      karte,
    }
  }

  /** Stempel geben: `{ scanToken, regelId, anzahl }`. */
  async stempel(
    body: unknown,
    req: Request
  ): Promise<Result<BuchungErgebnisDto>> {
    const raw = (body ?? {}) as Record<string, unknown>
    const anzahl = Number(raw['anzahl'])
    if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > 10) {
      return failure(
        400,
        'anzahl_ungueltig',
        'Bitte 1 bis 10 Stempel wählen.',
        {
          field: 'anzahl',
        }
      )
    }
    return getSequelize().transaction(async (transaction) => {
      const kunde = await this.kundeAusScan(raw['scanToken'], req, transaction)
      if (!(kunde instanceof ExternKunde)) return kunde
      const regel = await KundenStempelregel.findByPk(Number(raw['regelId']), {
        transaction,
      })
      if (!regel || !regel.aktiv) {
        return failure<BuchungErgebnisDto>(
          404,
          'regel_unbekannt',
          'Diese Stempelkarte gibt es nicht (mehr).'
        )
      }
      const buchungen = await KundenBuchung.findAll({
        where: { kundeId: kunde.id, regelId: regel.id },
        transaction,
      })
      const stand = core.cardBalance(buchungen) as number
      const heute = core.stampsOnDay(
        buchungen,
        this.today(),
        berlinDate
      ) as number
      if (heute + anzahl > regel.tageslimit) {
        return failure<BuchungErgebnisDto>(
          409,
          'tageslimit',
          `Diese Karte hat heute schon ${heute} Stempel. Höchstens ${regel.tageslimit} am Tag - morgen geht es weiter.`,
          { heute, tageslimit: regel.tageslimit }
        )
      }
      if (stand + anzahl > regel.stempelZiel) {
        return failure<BuchungErgebnisDto>(
          409,
          'karte_voll',
          stand >= regel.stempelZiel
            ? 'Die Karte ist voll. Erst die Prämie einlösen, dann gibt es neue Stempel.'
            : `Es fehlen nur noch ${
                regel.stempelZiel - stand
              } Stempel bis zur Prämie.`,
          { stand, stempelZiel: regel.stempelZiel }
        )
      }
      const buchung = await KundenBuchung.create(
        {
          kundeId: kunde.id,
          art: 'stempel',
          regelId: regel.id,
          anzahl,
          userId: req.user?.id ?? null,
        },
        { transaction }
      )
      await audit(
        req,
        'stempel',
        'extern_kunde',
        kunde.id,
        { buchungId: buchung.id, regelId: regel.id, anzahl },
        { transaction }
      )
      return {
        ok: true as const,
        status: 201,
        data: this.ergebnis(
          buchung,
          {
            titel: 'Nichts extra',
            hinweis: regel.stempelHinweis ?? 'Den Artikel ganz normal buchen.',
            nichtsExtra: true,
          },
          await this.thekenKarte(kunde, transaction)
        ),
      }
    })
  }

  /** Prämie einlösen (volle Karte): `{ scanToken, regelId }`. */
  async praemie(
    body: unknown,
    req: Request
  ): Promise<Result<BuchungErgebnisDto>> {
    const raw = (body ?? {}) as Record<string, unknown>
    return getSequelize().transaction(async (transaction) => {
      const kunde = await this.kundeAusScan(raw['scanToken'], req, transaction)
      if (!(kunde instanceof ExternKunde)) return kunde
      const regel = await KundenStempelregel.findByPk(Number(raw['regelId']), {
        transaction,
      })
      if (!regel || !regel.aktiv) {
        return failure<BuchungErgebnisDto>(
          404,
          'regel_unbekannt',
          'Diese Stempelkarte gibt es nicht (mehr).'
        )
      }
      const buchungen = await KundenBuchung.findAll({
        where: { kundeId: kunde.id, regelId: regel.id },
        transaction,
      })
      const stand = core.cardBalance(buchungen) as number
      if (stand < regel.stempelZiel) {
        return failure<BuchungErgebnisDto>(
          409,
          'karte_nicht_voll',
          `Die Karte hat erst ${stand} von ${regel.stempelZiel} Stempeln.`,
          { stand, stempelZiel: regel.stempelZiel }
        )
      }
      const buchung = await KundenBuchung.create(
        {
          kundeId: kunde.id,
          art: 'praemie',
          regelId: regel.id,
          anzahl: -regel.stempelZiel,
          userId: req.user?.id ?? null,
        },
        { transaction }
      )
      await audit(
        req,
        'praemie',
        'extern_kunde',
        kunde.id,
        { buchungId: buchung.id, regelId: regel.id },
        { transaction }
      )
      return {
        ok: true as const,
        status: 201,
        data: this.ergebnis(
          buchung,
          {
            titel: regel.praemie,
            hinweis: regel.kassenHinweis ?? null,
            nichtsExtra: false,
          },
          await this.thekenKarte(kunde, transaction)
        ),
      }
    })
  }

  /** Gutschein einlösen: `{ scanToken, gutscheinId }` - einmal je Karte. */
  async gutschein(
    body: unknown,
    req: Request
  ): Promise<Result<BuchungErgebnisDto>> {
    const raw = (body ?? {}) as Record<string, unknown>
    return getSequelize().transaction(async (transaction) => {
      const kunde = await this.kundeAusScan(raw['scanToken'], req, transaction)
      if (!(kunde instanceof ExternKunde)) return kunde
      const gutschein = await KundenGutschein.findByPk(
        Number(raw['gutscheinId']),
        { transaction }
      )
      if (!gutschein) {
        return failure<BuchungErgebnisDto>(
          404,
          'gutschein_unbekannt',
          'Diesen Gutschein gibt es nicht.'
        )
      }
      const frueher = await KundenBuchung.findOne({
        where: {
          kundeId: kunde.id,
          gutscheinId: gutschein.id,
          art: 'gutschein',
          storniertAt: null,
        },
        transaction,
      })
      if (frueher) {
        return failure<BuchungErgebnisDto>(
          409,
          'schon_eingeloest',
          'Dieser Gutschein ist auf dieser Karte schon eingelöst. Nichts in die Kasse buchen.',
          { eingeloestAm: (frueher.createdAt as Date).toISOString() }
        )
      }
      const valid = core.voucherValidOn(gutschein, this.today())
      if (!valid.ok) {
        const texts: Record<string, [number, string]> = {
          abgelaufen: [
            410,
            `Der Gutschein galt bis ${gutschein.gueltigBis}. Den vollen Preis buchen.`,
          ],
          noch_nicht: [
            409,
            `Der Gutschein gilt erst ab ${gutschein.gueltigVon}.`,
          ],
          inaktiv: [409, 'Dieser Gutschein ist nicht mehr aktiv.'],
        }
        const [status, message] = texts[valid.grund]
        return failure<BuchungErgebnisDto>(
          status,
          `gutschein_${valid.grund}`,
          message
        )
      }
      const buchung = await KundenBuchung.create(
        {
          kundeId: kunde.id,
          art: 'gutschein',
          gutscheinId: gutschein.id,
          anzahl: 0,
          userId: req.user?.id ?? null,
        },
        { transaction }
      )
      await audit(
        req,
        'gutschein',
        'extern_kunde',
        kunde.id,
        { buchungId: buchung.id, gutscheinId: gutschein.id },
        { transaction }
      )
      return {
        ok: true as const,
        status: 201,
        data: this.ergebnis(
          buchung,
          {
            titel: `${gutschein.wert} ${gutschein.titel}`,
            hinweis: gutschein.kassenHinweis ?? null,
            nichtsExtra: false,
          },
          await this.thekenKarte(kunde, transaction)
        ),
      }
    })
  }

  /**
   * Buchung zurücknehmen: 60 Sekunden lang, wer gebucht hat (oder der
   * Inhaber). Danach nur noch der Inhaber - als Korrektur mit eigenem Audit
   * (`korrektur`). Ein Stempel, nach dem auf derselben Karte schon eine Prämie
   * eingelöst wurde, geht erst nach der Prämie zurück (sonst wäre die Prämie
   * geschenkt, Review #274).
   */
  async rueckgaengig(
    id: unknown,
    req: Request
  ): Promise<Result<{ karte: ThekenKarteDto }>> {
    const buchungId = Number(id)
    if (!Number.isSafeInteger(buchungId) || buchungId < 1) {
      return failure(404, 'not_found', 'Diese Buchung gibt es nicht.')
    }
    return getSequelize().transaction(async (transaction) => {
      const buchung = await KundenBuchung.findByPk(buchungId, { transaction })
      if (!buchung) {
        return failure<{ karte: ThekenKarteDto }>(
          404,
          'not_found',
          'Diese Buchung gibt es nicht.'
        )
      }
      if (buchung.userId !== req.user?.id && req.user?.role !== 'inhaber') {
        return failure<{ karte: ThekenKarteDto }>(
          403,
          'forbidden',
          'Nur wer gebucht hat, kann die Buchung zurücknehmen.'
        )
      }
      if (buchung.storniertAt) {
        return failure<{ karte: ThekenKarteDto }>(
          409,
          'schon_zurueck',
          'Diese Buchung ist schon zurückgenommen.'
        )
      }
      const age = this.now().getTime() - (buchung.createdAt as Date).getTime()
      const korrektur = age > UNDO_WINDOW_MS
      if (korrektur && req.user?.role !== 'inhaber') {
        return failure<{ karte: ThekenKarteDto }>(
          409,
          'zu_spaet',
          'Rückgängig geht nur 60 Sekunden lang. Danach kann nur der Inhaber die Buchung zurücknehmen (Kundenkarte → „Heute an der Theke“).'
        )
      }
      if (buchung.art === 'stempel' && buchung.regelId !== null) {
        const spaeter = await KundenBuchung.findAll({
          where: {
            kundeId: buchung.kundeId,
            regelId: buchung.regelId,
            storniertAt: null,
          },
          transaction,
        })
        const praemieDanach = spaeter.some(
          (b) => b.art === 'praemie' && b.id > buchung.id
        )
        const ohne = core.cardBalance(
          spaeter.filter((b) => b.id !== buchung.id)
        ) as number
        if (praemieDanach || ohne < 0) {
          return failure<{ karte: ThekenKarteDto }>(
            409,
            'praemie_danach',
            'Nach diesem Stempel wurde auf der Karte schon die Prämie eingelöst. Erst die Prämie zurücknehmen, dann den Stempel.'
          )
        }
      }
      await buchung.update(
        { storniertAt: this.now(), storniertBy: req.user?.id ?? null },
        { transaction }
      )
      await audit(
        req,
        korrektur ? 'korrektur' : 'rueckgaengig',
        'extern_kunde',
        buchung.kundeId,
        { buchungId: buchung.id, art: buchung.art },
        { transaction }
      )
      const kunde = await ExternKunde.findByPk(buchung.kundeId, { transaction })
      return {
        ok: true as const,
        status: 200,
        data: {
          karte: await this.thekenKarte(kunde as ExternKunde, transaction),
        },
      }
    })
  }

  /** „Heute an dieser Theke“: Buchungen des Tages (neueste zuerst). */
  async heute(): Promise<
    Result<
      Array<{
        id: number
        am: string
        kartennummer: string
        art: string
        anzahl: number
        text: string
        storniert: boolean
      }>
    >
  > {
    const today = this.today()
    const since = new Date(`${core.addDays(today, -1)}T00:00:00Z`)
    const rows = await KundenBuchung.findAll({
      where: { createdAt: { [Op.gte]: since } },
      order: [['id', 'DESC']],
      limit: 200,
    })
    const todays = rows.filter((b) => berlinDate(b.createdAt) === today)
    const kunden = await ExternKunde.findAll({
      where: { id: { [Op.in]: [...new Set(todays.map((b) => b.kundeId))] } },
    })
    const gutscheine = await KundenGutschein.findAll({
      where: {
        id: {
          [Op.in]: todays
            .map((b) => b.gutscheinId)
            .filter((v): v is number => typeof v === 'number'),
        },
      },
    })
    const nummer = new Map(kunden.map((k) => [k.id, k.kartenNummer]))
    const titel = new Map(gutscheine.map((g) => [g.id, `${g.wert} ${g.titel}`]))
    return {
      ok: true,
      status: 200,
      data: todays.map((b) => ({
        id: b.id,
        am: (b.createdAt as Date).toISOString(),
        kartennummer: core.formatCardNumber(nummer.get(b.kundeId) ?? ''),
        art: b.art,
        anzahl: b.anzahl,
        text:
          b.art === 'stempel'
            ? `${b.anzahl} Stempel`
            : b.art === 'praemie'
            ? 'Prämie eingelöst'
            : `Gutschein ${
                titel.get(b.gutscheinId ?? 0) ?? ''
              } eingelöst`.trim(),
        storniert: Boolean(b.storniertAt),
      })),
    }
  }

  // ---------------------------------------------------------- Inhaber

  async regeln(): Promise<Result<RegelDto[]>> {
    const rows = await KundenStempelregel.findAll({ order: [['id', 'ASC']] })
    return { ok: true, status: 200, data: rows.map(regelDto) }
  }

  async regelSpeichern(
    id: unknown,
    body: unknown,
    req: Request
  ): Promise<Result<RegelDto>> {
    const checked = core.validateRule(body)
    if (!checked.ok) return failure(400, 'invalid_body', checked.message)
    return getSequelize().transaction(async (transaction) => {
      let row: KundenStempelregel | null
      if (id === null) {
        row = await KundenStempelregel.create(checked.value, { transaction })
      } else {
        row = await KundenStempelregel.findByPk(Number(id), { transaction })
        if (!row) {
          return failure<RegelDto>(
            404,
            'not_found',
            'Diese Stempelkarte gibt es nicht.'
          )
        }
        await row.update(checked.value, { transaction })
      }
      await audit(
        req,
        id === null ? 'create' : 'update',
        'kunden_stempelregel',
        row.id,
        {
          name: row.name,
          stempelZiel: row.stempelZiel,
          tageslimit: row.tageslimit,
          aktiv: row.aktiv,
        },
        { transaction }
      )
      return {
        ok: true as const,
        status: id === null ? 201 : 200,
        data: regelDto(row),
      }
    })
  }

  async gutscheineListe(): Promise<
    Result<Array<GutscheinDto & { einloesungen: number }>>
  > {
    const rows = await KundenGutschein.findAll({ order: [['id', 'DESC']] })
    const counts = await KundenBuchung.findAll({
      attributes: ['gutscheinId'],
      where: { art: 'gutschein', storniertAt: null },
    })
    const n = new Map<number, number>()
    for (const c of counts) {
      if (c.gutscheinId) n.set(c.gutscheinId, (n.get(c.gutscheinId) ?? 0) + 1)
    }
    return {
      ok: true,
      status: 200,
      data: rows.map((g) => ({
        ...gutscheinDto(g),
        einloesungen: n.get(g.id) ?? 0,
      })),
    }
  }

  async gutscheinSpeichern(
    id: unknown,
    body: unknown,
    req: Request
  ): Promise<Result<GutscheinDto>> {
    const checked = core.validateVoucher(body)
    if (!checked.ok) return failure(400, 'invalid_body', checked.message)
    return getSequelize().transaction(async (transaction) => {
      let row: KundenGutschein | null
      if (id === null) {
        row = await KundenGutschein.create(checked.value, { transaction })
      } else {
        row = await KundenGutschein.findByPk(Number(id), { transaction })
        if (!row) {
          return failure<GutscheinDto>(
            404,
            'not_found',
            'Diesen Gutschein gibt es nicht.'
          )
        }
        await row.update(checked.value, { transaction })
      }
      await audit(
        req,
        id === null ? 'create' : 'update',
        'kunden_gutschein',
        row.id,
        { titel: row.titel, gueltigBis: row.gueltigBis, aktiv: row.aktiv },
        { transaction }
      )
      return {
        ok: true as const,
        status: id === null ? 201 : 200,
        data: gutscheinDto(row),
      }
    })
  }

  /** Auswertung ohne Personendaten: Karten, Stempel, Prämien, Gutscheine, Bestellungen. */
  async auswertung(query: { von?: unknown; bis?: unknown }): Promise<
    Result<{
      von: string
      bis: string
      karten: { gesamt: number; neu: number; mitBuchung: number }
      stempel: number
      praemien: number
      gutscheine: Array<{ id: number; titel: string; einloesungen: number }>
      bestellungen: {
        eingegangen: number
        uebernommen: number
        verworfen: number
      }
    }>
  > {
    const today = this.today()
    const von =
      typeof query.von === 'string' && core.isRealDate(query.von)
        ? query.von
        : core.addDays(today, -29)
    const bis =
      typeof query.bis === 'string' && core.isRealDate(query.bis)
        ? query.bis
        : today
    if (von > bis) {
      return failure(400, 'zeitraum_ungueltig', '„Von“ liegt nach „bis“.')
    }
    // Grenzen großzügig in UTC, dann genau nach Berliner Tag filtern
    const from = new Date(`${core.addDays(von, -1)}T00:00:00Z`)
    const to = new Date(`${core.addDays(bis, 1)}T23:59:59Z`)
    const inRange = (d: Date) => {
      const day = berlinDate(d)
      return day >= von && day <= bis
    }
    const [kunden, buchungen, gutscheine, entries] = await Promise.all([
      ExternKunde.findAll({ attributes: ['id', 'createdAt'] }),
      KundenBuchung.findAll({
        where: { createdAt: { [Op.between]: [from, to] }, storniertAt: null },
      }),
      KundenGutschein.findAll({ attributes: ['id', 'titel', 'wert'] }),
      InboxEntry.findAll({
        attributes: ['status', 'receivedAt'],
        where: { source: 'app', receivedAt: { [Op.between]: [from, to] } },
      }),
    ])
    const own = buchungen.filter((b) => inRange(b.createdAt as Date))
    const perVoucher = new Map<number, number>()
    for (const b of own) {
      if (b.art === 'gutschein' && b.gutscheinId) {
        perVoucher.set(b.gutscheinId, (perVoucher.get(b.gutscheinId) ?? 0) + 1)
      }
    }
    const orders = entries.filter((e) => inRange(e.receivedAt))
    return {
      ok: true,
      status: 200,
      data: {
        von,
        bis,
        karten: {
          gesamt: kunden.length,
          neu: kunden.filter((k) => inRange(k.createdAt as Date)).length,
          mitBuchung: new Set(own.map((b) => b.kundeId)).size,
        },
        stempel: own
          .filter((b) => b.art === 'stempel')
          .reduce((sum, b) => sum + b.anzahl, 0),
        praemien: own.filter((b) => b.art === 'praemie').length,
        gutscheine: gutscheine
          .filter((g) => perVoucher.has(g.id))
          .map((g) => ({
            id: g.id,
            titel: `${g.wert} ${g.titel}`,
            einloesungen: perVoucher.get(g.id) ?? 0,
          })),
        bestellungen: {
          eingegangen: orders.length,
          uebernommen: orders.filter((e) => e.status === 'uebernommen').length,
          verworfen: orders.filter((e) => e.status === 'verworfen').length,
        },
      },
    }
  }

  /** Inhaber: Karte sperren/entsperren (Missbrauch). Sperren beendet die Sitzungen. */
  async karteStatus(
    nummerRaw: unknown,
    body: unknown,
    req: Request
  ): Promise<Result<{ kartennummer: string; status: string }>> {
    const nummer = core.normalizeCardNumber(nummerRaw)
    const status = (body as Record<string, unknown> | null)?.['status']
    if (status !== 'aktiv' && status !== 'gesperrt') {
      return failure(400, 'invalid_status', 'Status: aktiv oder gesperrt.')
    }
    return getSequelize().transaction(async (transaction) => {
      const kunde = nummer
        ? await ExternKunde.findOne({
            where: { kartenNummer: nummer },
            transaction,
          })
        : null
      if (!kunde) {
        return failure<{ kartennummer: string; status: string }>(
          404,
          'karte_unbekannt',
          'Diese Karte gibt es nicht.'
        )
      }
      await kunde.update({ status }, { transaction })
      if (status === 'gesperrt') {
        await this.auth.revokeAccountSessions(
          'kunde',
          kunde.id,
          'gesperrt',
          transaction
        )
      }
      await audit(
        req,
        status === 'gesperrt' ? 'sperren' : 'entsperren',
        'extern_kunde',
        kunde.id,
        {},
        { transaction }
      )
      return {
        ok: true as const,
        status: 200,
        data: {
          kartennummer: core.formatCardNumber(kunde.kartenNummer),
          status,
        },
      }
    })
  }

  /** Offene Sitzungen einer Karte (Tests, Diagnose). */
  /**
   * Hinweise für den Inhaber (letzte 14 Tage): gesperrtes Scannen eines Kontos
   * nach zu vielen falschen Prüfcodes, und wann der Eingang für App-
   * Bestellungen voll war. Neueste zuerst.
   */
  async hinweise(): Promise<
    Result<
      Array<{
        art: string
        am: string
        text: string
        userId?: number
        gesperrt?: boolean
      }>
    >
  > {
    const nowMs = this.now().getTime()
    const since = new Date(nowMs - 14 * 24 * 60 * 60 * 1000)
    const rows = await AuditLog.findAll({
      where: {
        action: { [Op.in]: ['scan_gesperrt', 'app_eingang_voll'] },
        createdAt: { [Op.gte]: since },
      },
      order: [['id', 'DESC']],
      limit: 50,
    })
    const userIds = [
      ...new Set(
        rows
          .filter((r) => r.action === 'scan_gesperrt' && r.entityId)
          .map((r) => Number(r.entityId))
      ),
    ]
    const users = await User.findAll({ where: { id: { [Op.in]: userIds } } })
    const name = new Map(users.map((u) => [u.id, u.displayName || u.username]))
    const gesperrt = new Set<number>()
    for (const id of userIds) {
      if (
        (await this.scanFehler({ userId: id }, nowMs - USER_FAIL_WINDOW_MS)) >=
        USER_FAIL_MAX
      ) {
        gesperrt.add(id)
      }
    }
    return {
      ok: true,
      status: 200,
      data: rows.map((r) => ({
        art: r.action,
        am: (r.createdAt as Date).toISOString(),
        ...(r.action === 'scan_gesperrt'
          ? {
              userId: Number(r.entityId),
              gesperrt: gesperrt.has(Number(r.entityId)),
            }
          : {}),
        text:
          r.action === 'scan_gesperrt'
            ? `${
                name.get(Number(r.entityId)) ?? 'Ein Konto'
              }: ${USER_FAIL_MAX} falsche Prüfcodes in einer Stunde - Scannen eine Stunde gesperrt.`
            : `Eingang voll: ${core.APP_ORDER_MAX_OPEN_TOTAL} offene App-Bestellungen, neue wurden abgelehnt.`,
      })),
    }
  }

  async sessionCount(kundeId: number): Promise<number> {
    return ExternSession.count({
      where: { kind: 'kunde', accountId: kundeId, revokedAt: null },
    })
  }
}
