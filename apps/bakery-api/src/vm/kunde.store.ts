/**
 * Speicher der Kontoart `kunde` auf der VM (TASK-111 §3, §5): Umsetzung des
 * Ports `KundeStore` aus `routes/extern-kunde.routes.ts` gegen die VM-Datenbank.
 *
 * - **Karten** entstehen hier, mit Zufalls-Schlüssel (QR) je Karte; Nummern mit
 *   `Z` am Anfang zieht die VM nie. `user_agent` bleibt leer.
 * - **Bestellungen** bekommen eine `uid` (128 Bit Zufall); die Grenzen (3 offen
 *   je Karte, 30 offen insgesamt) zählt die VM in einer Transaktion
 *   (`BEGIN IMMEDIATE`).
 * - Ohne Snapshot oder bei zu altem Sortiment: `503 nicht_bereit`. Für heute
 *   nimmt die VM nichts an, wenn die Box zu lange still ist (`heute_nicht_online`).
 * - Keine Personendaten in Logs, Ereignissen oder Fehlern; Name, Telefon und
 *   Anmerkung stehen nur in `eingabe_json`, bis die Box quittiert hat.
 */
import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import { Op, Transaction, UniqueConstraintError } from 'sequelize'

import type {
  AppOrderDto,
  KundeStore,
  KundenStandDto,
} from '../routes/extern-kunde.routes'
import type { ExternAuthService } from '../services/extern-auth.service'
import type { Result } from '../utils/result'
import { berlinHeute, VmContext } from './context'
import type { VmBestellung } from './db/models'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('../services/kundenkarte.core')
const publicCore = require('../services/extern-public.core')
/* eslint-enable @typescript-eslint/no-var-requires */

const REFERENCE_ALPHABET: string = core.ALPHABET
const NICHT_BEREIT_TEXT =
  'Online-Bestellungen gehen gerade nicht. Bitte rufen Sie uns an.'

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

/** Bestell-Nr. `A-` + 4 Zeichen (wie `W-` der Webseite), 32⁴ Möglichkeiten. */
function neueReferenz(): string {
  let out = 'A-'
  for (const b of randomBytes(4)) out += REFERENCE_ALPHABET[b & 31]
  return out
}

function parse<T>(text: string | null | undefined): T | null {
  if (!text) return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

interface AnzeigeJson {
  positionen: Array<{ name: string; menge: number }>
  summe: number | null
  abholtag: string
  abholzeit: string
}

interface StatusJson {
  rueckfrage: string | null
  bestaetigt: AppOrderDto['bestaetigt']
}

export function bestellungDto(row: VmBestellung): AppOrderDto {
  const anzeige = parse<AnzeigeJson>(row.anzeigeJson)
  const status = parse<StatusJson>(row.statusJson)
  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    eingegangenAm: new Date(row.eingegangenAt).toISOString(),
    positionen: anzeige?.positionen ?? [],
    abholtag: anzeige?.abholtag ?? null,
    abholzeit: anzeige?.abholzeit ?? null,
    summe: anzeige?.summe ?? null,
    rueckfrage: row.status === 'rueckfrage' ? status?.rueckfrage ?? null : null,
    bestaetigt: status?.bestaetigt ?? null,
  }
}

/** „Offen“: nicht quittiert, oder quittiert und noch eingegangen/rueckfrage. */
const offen = {
  [Op.or]: [
    { boxQuittiertAt: null },
    { status: { [Op.in]: ['eingegangen', 'rueckfrage'] } },
  ],
}

export function createKundeStore(
  ctx: VmContext,
  auth: ExternAuthService
): KundeStore {
  const { models } = ctx

  async function snapshot<T>(art: 'sortiment' | 'zeiten' | 'kundenkarte') {
    const row = await models.VmSnapshot.findByPk(art)
    if (!row) return null
    const daten = parse<T>(row.datenJson)
    return daten ? { daten, erhaltenAt: new Date(row.erhaltenAt) } : null
  }

  /** Sortiment und Zeiten da und das Sortiment nicht älter als 7 Tage? */
  async function bereit() {
    const sortiment = await snapshot<{ produkte: unknown[] }>('sortiment')
    const zeiten = await snapshot<{
      abholtage: Record<string, { opens: string; closes: string } | null>
    }>('zeiten')
    if (!sortiment || !zeiten) return null
    // Alter = seit dem letzten Stand der Box: der letzte PUT des Sortiments oder
    // das letzte gültige hallo (die Box vergleicht die Versionen im selben Lauf
    // und schickt jeden Snapshot mindestens alle 24 h neu, auch unverändert)
    const hallo = await ctx.halloAt()
    const stand = Math.max(
      sortiment.erhaltenAt.getTime(),
      hallo ? hallo.getTime() : 0
    )
    const alter = ctx.now().getTime() - stand
    if (alter > ctx.settings.snapshotMaxAlterTage * 86_400_000) return null
    return { sortiment: sortiment.daten, zeiten: zeiten.daten }
  }

  return {
    async isActive(kartenId) {
      const karte = await models.VmKarte.findByPk(kartenId)
      return Boolean(karte && karte.status === 'aktiv')
    },

    async register() {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const nummer = core.cardNumberFromBytes(randomBytes(6)) as string
        // Nummern der Box (`Z…`) zieht die VM nie
        if (core.kartenHerkunft(nummer) !== 'vm') continue
        const geheimnis = randomBytes(32).toString('base64url')
        const qrSchluessel = randomBytes(32).toString('base64url')
        try {
          return await ctx.sequelize.transaction(async (transaction) => {
            const karte = await models.VmKarte.create(
              {
                kartenNummer: nummer,
                geheimnisHash: sha256hex(geheimnis),
                qrSchluessel,
                status: 'aktiv',
                erstelltAt: ctx.now(),
              },
              { transaction }
            )
            const sitzung = await auth.issueSession(
              'kunde',
              karte.id,
              null,
              transaction
            )
            return {
              ok: true as const,
              status: 201,
              data: { kartennummer: nummer, geheimnis, qrSchluessel, sitzung },
            }
          })
        } catch (error) {
          // Nummer schon vergeben (selten): neue ziehen
          if (error instanceof UniqueConstraintError) continue
          throw error
        }
      }
      return failure(503, 'busy', 'Bitte gleich noch einmal versuchen.')
    },

    async login(body) {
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
      const karte = await models.VmKarte.findOne({
        where: { kartenNummer: nummer },
      })
      // Hash immer rechnen (gleiche Arbeit, ob die Karte existiert oder nicht)
      const hash = sha256hex(geheimnis)
      if (!karte || !sameHex(hash, karte.geheimnisHash)) return refused
      if (karte.status !== 'aktiv') return refused
      const heute = berlinHeute(ctx.now()).date
      const sitzung = await ctx.sequelize.transaction(async (transaction) => {
        if (karte.letzteAnmeldungAt !== heute) {
          await karte.update({ letzteAnmeldungAt: heute }, { transaction })
        }
        return auth.issueSession('kunde', karte.id, null, transaction)
      })
      return {
        ok: true,
        status: 200,
        data: {
          kartennummer: nummer,
          qrSchluessel: karte.qrSchluessel,
          sitzung,
        },
      }
    },

    async stand(kartenId) {
      const karte = await models.VmKarte.findByPk(kartenId)
      if (!karte) return failure(404, 'not_found', 'Diese Karte gibt es nicht.')
      const snap = await snapshot<unknown>('kundenkarte')
      if (!snap) {
        ctx.ereignisse.zaehle('nicht_bereit')
        return failure(
          503,
          'nicht_bereit',
          'Die Kundenkarte ist gerade nicht verfügbar. Bitte später noch einmal versuchen.'
        )
      }
      const zustand = parse<unknown>(karte.zustandJson) ?? {
        stempel: [],
        eingeloest: [],
        verlauf: [],
      }
      const stand = core.composeStand(
        snap.daten,
        zustand,
        berlinHeute(ctx.now()).date,
        {
          erstelltAt: new Date(karte.erstelltAt).toISOString(),
          bestaetigtAt: karte.zustandAt
            ? new Date(karte.zustandAt).toISOString()
            : undefined,
        }
      )
      const data: KundenStandDto = {
        kartennummer: core.formatCardNumber(karte.kartenNummer),
        qrSchluessel: karte.qrSchluessel,
        ...stand,
      }
      return { ok: true, status: 200, data }
    },

    async bestellungen(kartenId) {
      const rows = await models.VmBestellung.findAll({
        where: { karteId: kartenId },
        order: [['id', 'DESC']],
        limit: 20,
      })
      return rows.map(bestellungDto)
    },

    async bestellen(kartenId, body) {
      type Created = Result<{ id: number; reference: string; created: boolean }>
      const known = (row: VmBestellung): Created => ({
        ok: true,
        status: 200,
        data: { id: row.id, reference: row.reference, created: false },
      })
      // Wiederholung nach Funkloch: dieselbe Kennung legt nie eine zweite an
      const bestellId = (body as { bestellId?: unknown } | null)?.bestellId
      if (typeof bestellId === 'string' && bestellId.length <= 64) {
        const existing = await models.VmBestellung.findOne({
          where: { karteId: kartenId, bestellId },
        })
        if (existing) return known(existing)
      }

      const basis = await bereit()
      if (!basis) {
        ctx.ereignisse.zaehle('nicht_bereit')
        return failure(503, 'nicht_bereit', NICHT_BEREIT_TEXT)
      }
      const now = ctx.now()
      const parts = berlinHeute(now)
      const checked = core.validateAppOrder(body, {
        products: publicCore.publicAssortment(basis.sortiment.produkte),
        today: parts.date,
        nowTime: parts.time,
        hoursOn: (date: string) => basis.zeiten.abholtage[date] ?? null,
      })
      if (!checked.ok) {
        return failure(400, 'invalid_body', checked.message, {
          field: checked.field,
        })
      }
      const order = checked.order as {
        clientId: string
        items: Array<{
          productId: string
          name: string
          quantity: number
        }>
        pickupDate: string
        pickupTime: string
        name: string
        phone: string
        note: string | null
        estimate: number | null
      }

      // Für heute nur, solange die Box sich meldet (§5.3)
      if (order.pickupDate === parts.date) {
        const hallo = await ctx.halloAt()
        const still = ctx.settings.boxStillMin * 60_000
        if (!hallo || now.getTime() - hallo.getTime() > still) {
          ctx.ereignisse.zaehle('heute_nicht_online')
          return failure(
            409,
            'heute_nicht_online',
            'Für heute nehmen wir gerade keine Online-Bestellungen an. Bitte rufen Sie uns an.'
          )
        }
      }

      try {
        return await ctx.sequelize.transaction(
          async (transaction: Transaction): Promise<Created> => {
            // Grenzen zählen in der Datenbank; die Transaktion ist serialisiert
            const eigene = await models.VmBestellung.count({
              where: { karteId: kartenId, ...offen },
              transaction,
            })
            if (eigene >= core.APP_ORDER_MAX_OPEN_PER_CARD) {
              return failure(
                409,
                'zu_viele_offen',
                `Sie haben schon ${eigene} offene Bestellungen. Bitte warten Sie, bis wir sie bestätigt haben, oder rufen Sie uns an.`
              )
            }
            const alle = await models.VmBestellung.count({
              where: offen,
              transaction,
            })
            if (alle >= core.APP_ORDER_MAX_OPEN_TOTAL) {
              ctx.ereignisse.zaehle('eingang_voll')
              return failure(
                429,
                'eingang_voll',
                'Gerade gehen sehr viele Bestellungen ein. Bitte versuchen Sie es später noch einmal oder rufen Sie uns an.'
              )
            }
            let reference = neueReferenz()
            for (let i = 0; i < 20; i += 1) {
              const vergeben = await models.VmBestellung.count({
                where: { reference },
                transaction,
              })
              if (vergeben === 0) break
              if (i === 19) throw new Error('Keine freie Bestell-Nr. gefunden')
              reference = neueReferenz()
            }
            const eingabe = {
              positionen: order.items.map((i) => ({
                produktId: i.productId,
                menge: i.quantity,
              })),
              abholtag: order.pickupDate,
              abholzeit: order.pickupTime,
              name: order.name,
              telefon: order.phone,
              anmerkung: order.note,
            }
            const anzeige: AnzeigeJson = {
              positionen: order.items.map((i) => ({
                name: i.name,
                menge: i.quantity,
              })),
              summe: order.estimate,
              abholtag: order.pickupDate,
              abholzeit: order.pickupTime,
            }
            const row = await models.VmBestellung.create(
              {
                uid: randomBytes(16).toString('base64url'),
                karteId: kartenId,
                bestellId: order.clientId,
                reference,
                abholtag: order.pickupDate,
                eingabeJson: JSON.stringify(eingabe),
                anzeigeJson: JSON.stringify(anzeige),
                status: 'eingegangen',
                eingegangenAt: now,
              },
              { transaction }
            )
            return {
              ok: true,
              status: 201,
              data: { id: row.id, reference, created: true },
            }
          }
        )
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          const row = await models.VmBestellung.findOne({
            where: { karteId: kartenId, bestellId: order.clientId },
          })
          if (row) return known(row)
        }
        // Nie halb gespeichert; die Kundschaft soll anrufen (Platte voll u. Ä.)
        console.error(
          `[vm] Bestellung nicht gespeichert (${
            (error as Error | null)?.name ?? 'Error'
          })`
        )
        return failure(503, 'nicht_bereit', NICHT_BEREIT_TEXT)
      }
    },
  }
}
