/**
 * Sitzungen der externen Konten (TASK-104): Partner-Portal, später Kunden-App.
 *
 * **Getrennt von der Verwaltung** - das ist die Sicherheitsgrenze:
 * - eigene Tabellen (`extern_sessions`, `extern_refresh_tokens`),
 * - ein eigenes Signaturgeheimnis für das Access-Token (`EXTERN_JWT_SECRET`,
 *   sonst aus `JWT_SECRET` abgeleitet), also nimmt die Verwaltung kein
 *   externes Token an und der externe Router kein Verwaltungs-Token,
 * - eigene Claims (`typ: 'extern-access'`, `aud: 'bakery-extern'`) und
 *   Refresh-Token mit eigenem Präfix (`ex_`).
 *
 * Access-Token: JWT (HS256), 15 Minuten, `sub` = `<art>:<kontoId>`, `sid`.
 * Jede Anfrage prüft Sitzung und Konto neu (Sperren wirkt sofort).
 * Refresh-Token: 32 Zufallsbytes, nur der SHA-256 liegt in der Datenbank,
 * wird bei jeder Erneuerung rotiert (14 Tage, gleitend). Wird ein bereits
 * rotiertes Token vorgelegt, endet die ganze Sitzung (Diebstahl) - außer in
 * den ersten 10 Sekunden nach der Rotation, solange der Nachfolger unbenutzt
 * ist (zwei Tabs): dann 409 `refresh_superseded`.
 *
 * Welche Kontoarten es gibt und ob ein Konto noch aktiv ist, sagt die Art
 * selbst (`registerKind`); ohne Registrierung gilt kein Konto dieser Art.
 */
import * as crypto from 'crypto'
import * as jwt from 'jsonwebtoken'
import { Op, Sequelize, Transaction } from 'sequelize'

import type { ExternRefreshToken } from '../models/ExternRefreshToken'
import type { ExternKind, ExternSession } from '../models/ExternSession'
import { boxDefaults } from '../utils/box-defaults'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const authCrypto = require('./auth-crypto.core')

export const EXTERN_ACCESS_TTL_SECONDS = 15 * 60
export const EXTERN_REFRESH_TTL_SECONDS = 14 * 24 * 60 * 60
export const EXTERN_REFRESH_GRACE_MS = 10 * 1000
export const EXTERN_REFRESH_PREFIX = 'ex_'
const AUDIENCE = 'bakery-extern'
const TOKEN_TYPE = 'extern-access'

export interface ExternAuthOptions {
  /** Default `EXTERN_JWT_SECRET`, sonst abgeleitet aus `JWT_SECRET`. */
  secret?: string
  /** Uhr in ms (Tests). */
  now?: () => number
  /**
   * Die Datenbank der Sitzungen und die zwei Modelle darin (TASK-111). Ohne
   * Angabe: die Box (`../models`, wie bisher). Die VM übergibt ihre eigene
   * Instanz und eigene Unterklassen.
   */
  sequelize?: () => Sequelize
  models?: ExternAuthModels
}

export interface ExternAuthModels {
  ExternSession: typeof ExternSession
  ExternRefreshToken: typeof ExternRefreshToken
}

export interface ExternPrincipal {
  kind: ExternKind
  accountId: number
  sessionId: number
}

export interface IssuedExternSession {
  token: string
  refreshToken: string
  expiresIn: number
}

export interface ExternKindHooks {
  /** Gibt es das Konto noch und ist es nicht gesperrt? */
  isActive(accountId: number): Promise<boolean>
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Gesetzt von `requireExtern` - nie von der Verwaltung. */
      extern?: ExternPrincipal
    }
  }
}

/** Das Signaturgeheimnis der externen Tokens (nie dasselbe wie `JWT_SECRET`). */
export function externSecret(options: ExternAuthOptions = {}): string {
  const explicit = options.secret ?? process.env['EXTERN_JWT_SECRET']
  if (explicit) {
    if (explicit.length < 32) {
      throw new Error('EXTERN_JWT_SECRET ist kürzer als 32 Zeichen.')
    }
    if (explicit === process.env['JWT_SECRET']) {
      throw new Error(
        'EXTERN_JWT_SECRET muss sich von JWT_SECRET unterscheiden.'
      )
    }
    return explicit
  }
  const base = process.env['JWT_SECRET']
  if (!base || base.length < 32) {
    throw new Error('JWT_SECRET fehlt oder ist kürzer als 32 Zeichen.')
  }
  return crypto
    .createHmac('sha256', base)
    .update('bakery-extern-access-v1')
    .digest('hex')
}

function truncate(value: string | null | undefined): string | null {
  return typeof value === 'string' ? value.slice(0, 255) : null
}

export type ExternAuthService = ReturnType<typeof createExternAuth>

export function createExternAuth(options: ExternAuthOptions = {}) {
  const secret = externSecret(options)
  const now = options.now ?? Date.now
  const box = options.sequelize && options.models ? null : boxDefaults()
  const getSequelize = options.sequelize ?? box.boxSequelize
  const { ExternSession, ExternRefreshToken } =
    options.models ?? box.boxAuthModels
  const kinds = new Map<string, ExternKindHooks>()

  function registerKind(kind: ExternKind, hooks: ExternKindHooks): void {
    kinds.set(kind, hooks)
  }

  async function accountActive(
    kind: string,
    accountId: number
  ): Promise<boolean> {
    const hooks = kinds.get(kind)
    if (!hooks) return false
    try {
      return await hooks.isActive(accountId)
    } catch {
      return false
    }
  }

  function sign(session: ExternSession): {
    token: string
    expiresIn: number
  } {
    const nowSec = Math.floor(now() / 1000)
    const sessionEnd = Math.floor(session.expiresAt.getTime() / 1000)
    const exp = Math.max(
      nowSec + 1,
      Math.min(nowSec + EXTERN_ACCESS_TTL_SECONDS, sessionEnd)
    )
    const token = jwt.sign(
      {
        sub: `${session.kind}:${session.accountId}`,
        kind: session.kind,
        sid: session.id,
        typ: TOKEN_TYPE,
        iat: nowSec,
        exp,
      },
      secret,
      { algorithm: 'HS256', audience: AUDIENCE }
    )
    return { token, expiresIn: exp - nowSec }
  }

  async function newRefresh(
    session: ExternSession,
    nowMs: number,
    transaction: Transaction
  ) {
    const raw = authCrypto.generateToken(EXTERN_REFRESH_PREFIX) as string
    const row = await ExternRefreshToken.create(
      {
        tokenHash: authCrypto.hashToken(raw),
        sessionId: session.id,
        expiresAt: new Date(
          Math.min(
            nowMs + EXTERN_REFRESH_TTL_SECONDS * 1000,
            session.expiresAt.getTime()
          )
        ),
      },
      { transaction }
    )
    return { raw, row }
  }

  /** Startet eine Sitzung (innerhalb von `transaction`). */
  async function issueSession(
    kind: ExternKind,
    accountId: number,
    userAgent: string | null,
    transaction: Transaction
  ): Promise<IssuedExternSession> {
    const nowMs = now()
    const session = await ExternSession.create(
      {
        kind,
        accountId,
        expiresAt: new Date(nowMs + EXTERN_REFRESH_TTL_SECONDS * 1000),
        userAgent: truncate(userAgent),
      },
      { transaction }
    )
    const refresh = await newRefresh(session, nowMs, transaction)
    const access = sign(session)
    return {
      token: access.token,
      refreshToken: refresh.raw,
      expiresIn: access.expiresIn,
    }
  }

  /** `null` bei jedem Fehler (Signatur, abgelaufen, Sitzung/Konto weg). */
  async function verifyAccessToken(
    token: string | null | undefined
  ): Promise<ExternPrincipal | null> {
    if (!token) return null
    let claims: jwt.JwtPayload
    try {
      claims = jwt.verify(token, secret, {
        algorithms: ['HS256'],
        audience: AUDIENCE,
        clockTimestamp: Math.floor(now() / 1000),
      }) as jwt.JwtPayload
    } catch {
      return null
    }
    if (
      claims['typ'] !== TOKEN_TYPE ||
      !Number.isInteger(claims['sid']) ||
      typeof claims.sub !== 'string'
    ) {
      return null
    }
    const session = await ExternSession.findByPk(claims['sid'] as number)
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= now() ||
      `${session.kind}:${session.accountId}` !== claims.sub
    ) {
      return null
    }
    if (!(await accountActive(session.kind, session.accountId))) return null
    return {
      kind: session.kind,
      accountId: session.accountId,
      sessionId: session.id,
    }
  }

  async function revokeSession(
    session: ExternSession,
    reason: string,
    transaction?: Transaction
  ): Promise<void> {
    const at = new Date(now())
    if (!session.revokedAt) {
      session.revokedAt = at
      session.revokeReason = reason
      await session.save({ transaction })
    }
    await ExternRefreshToken.update(
      { revokedAt: at },
      { where: { sessionId: session.id, revokedAt: null }, transaction }
    )
  }

  /** Beendet alle offenen Sitzungen eines Kontos (Sperren, neues Passwort). */
  async function revokeAccountSessions(
    kind: ExternKind,
    accountId: number,
    reason: string,
    transaction?: Transaction
  ): Promise<number> {
    const sessions = await ExternSession.findAll({
      where: { kind, accountId, revokedAt: null },
      transaction,
    })
    for (const session of sessions) {
      await revokeSession(session, reason, transaction)
    }
    return sessions.length
  }

  type RotateResult =
    | {
        ok: true
        issued: IssuedExternSession
        kind: ExternKind
        accountId: number
      }
    | {
        ok: false
        reuse: boolean
        superseded?: boolean
        kind?: ExternKind
        accountId?: number
      }

  async function rotateRefreshToken(raw: unknown): Promise<RotateResult> {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > 200) {
      return { ok: false, reuse: false }
    }
    const tokenHash = authCrypto.hashToken(raw) as string
    return getSequelize().transaction(async (transaction) => {
      const nowMs = now()
      const row = await ExternRefreshToken.findOne({
        where: { tokenHash },
        transaction,
      })
      if (!row) return { ok: false as const, reuse: false }
      const session = await ExternSession.findByPk(row.sessionId, {
        transaction,
      })
      if (!session) return { ok: false as const, reuse: false }
      const who = { kind: session.kind, accountId: session.accountId }

      if (row.revokedAt) {
        if (session.revokedAt) return { ok: false as const, reuse: false }
        if (row.replacedBy) {
          const successor = await ExternRefreshToken.findByPk(row.replacedBy, {
            transaction,
          })
          if (
            successor &&
            !successor.revokedAt &&
            nowMs - row.revokedAt.getTime() < EXTERN_REFRESH_GRACE_MS
          ) {
            return {
              ok: false as const,
              reuse: false,
              superseded: true,
              ...who,
            }
          }
        }
        await revokeSession(session, 'reuse', transaction)
        return { ok: false as const, reuse: true, ...who }
      }
      if (
        row.expiresAt.getTime() <= nowMs ||
        session.revokedAt ||
        session.expiresAt.getTime() <= nowMs
      ) {
        return { ok: false as const, reuse: false }
      }
      if (!(await accountActive(session.kind, session.accountId))) {
        return { ok: false as const, reuse: false }
      }
      // Zwei gleichzeitige Erneuerungen desselben Tokens: nur eine gewinnt.
      // Bedingtes UPDATE (`revokedAt IS NULL`) statt Lesen-dann-Schreiben - die
      // Verliererin bekommt `superseded` (Schonfrist), keine zweite Kette.
      const [claimed] = await ExternRefreshToken.update(
        { revokedAt: new Date(nowMs) },
        { where: { id: row.id, revokedAt: null }, transaction }
      )
      if (claimed === 0) {
        return {
          ok: false as const,
          reuse: false,
          superseded: true,
          ...who,
        }
      }
      // gleitend: 14 Tage ab der letzten Erneuerung
      session.expiresAt = new Date(nowMs + EXTERN_REFRESH_TTL_SECONDS * 1000)
      await session.save({ transaction })
      const next = await newRefresh(session, nowMs, transaction)
      row.revokedAt = new Date(nowMs)
      row.replacedBy = next.row.id
      await row.save({ transaction })
      const access = sign(session)
      return {
        ok: true as const,
        ...who,
        issued: {
          token: access.token,
          refreshToken: next.raw,
          expiresIn: access.expiresIn,
        },
      }
    })
  }

  /** Die Sitzung eines Refresh-Tokens (auch eines rotierten) für „Abmelden“. */
  async function findSessionByRefreshToken(
    raw: unknown
  ): Promise<ExternSession | null> {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > 200) {
      return null
    }
    const row = await ExternRefreshToken.findOne({
      where: { tokenHash: authCrypto.hashToken(raw) },
    })
    return row ? ExternSession.findByPk(row.sessionId) : null
  }

  /** Wirft abgelaufene Sitzungen und Tokens weg (täglicher Lauf, optional). */
  async function purgeExpired(olderThanDays = 30): Promise<number> {
    const cutoff = new Date(now() - olderThanDays * 24 * 60 * 60 * 1000)
    const old = await ExternSession.findAll({
      where: {
        [Op.or]: [
          { expiresAt: { [Op.lt]: cutoff } },
          { revokedAt: { [Op.lt]: cutoff } },
        ],
      },
      attributes: ['id'],
    })
    const ids = old.map((s) => s.id)
    if (ids.length === 0) return 0
    await ExternRefreshToken.destroy({ where: { sessionId: ids } })
    await ExternSession.destroy({ where: { id: ids } })
    return ids.length
  }

  return {
    registerKind,
    issueSession,
    verifyAccessToken,
    rotateRefreshToken,
    revokeSession,
    revokeAccountSessions,
    findSessionByRefreshToken,
    purgeExpired,
  }
}
