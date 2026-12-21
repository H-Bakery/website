/**
 * Löschfristen der VM (TASK-111 §7): läuft beim Start und stündlich. Wird eine
 * Zeile gelöscht, sind **alle** Spalten weg (nicht geleert); `secure_delete`
 * sorgt dafür, dass nichts in freien Seiten liegen bleibt. Einmal in der Woche
 * nachts (03:00-03:59 Berlin) folgt ein `VACUUM`.
 *
 * | was                                              | wann                                   |
 * | Nonces                                           | nach `Zeit + 360 s`                    |
 * | Karten ohne Quittung der Box                     | 30 Tage nach dem Anlegen               |
 * | Bestellung                                       | 35 Tage nach Eingang                   |
 * | Bestellung, nie abgeholt                         | 3 Tage nach dem Abholtag               |
 * | Name/Telefon/Anmerkung nach Quittung der Box     | schon bei der Quittung, hier Nachprüfung |
 * | Sitzungen                                        | 30 Tage nach Ablauf                    |
 * | Medien                                           | nach `gueltig_bis` (≤ 1 h)             |
 * | Ereignisse                                       | nach 30 Tagen                          |
 */
import { Op } from 'sequelize'

import type { ExternAuthService } from '../services/extern-auth.service'
import { berlinHeute, VmContext } from './context'
import type { VmMedien } from './medien'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('../services/kundenkarte.core')
/* eslint-enable @typescript-eslint/no-var-requires */

export const KARTE_OHNE_QUITTUNG_TAGE = 30
export const BESTELLUNG_MAX_TAGE = 35
export const NIE_ABGEHOLT_TAGE = 3
export const SITZUNG_TAGE = 30
export const EREIGNIS_TAGE = 30
export const VACUUM_ABSTAND_TAGE = 7

export interface AufraeumenErgebnis {
  nonces: number
  karten: number
  bestellungen: number
  eingabenGeleert: number
  sitzungen: number
  medien: number
  vacuum: boolean
}

const TAG_MS = 86_400_000

export async function aufraeumen(
  ctx: VmContext,
  deps: { auth: ExternAuthService; medien: VmMedien }
): Promise<AufraeumenErgebnis> {
  const { models } = ctx
  const now = ctx.now()
  const nowS = Math.floor(now.getTime() / 1000)
  const heute = berlinHeute(now).date
  const ago = (tage: number) => new Date(now.getTime() - tage * TAG_MS)

  const nonces = await models.VmNonce.destroy({
    where: { behaltenBis: { [Op.lt]: nowS } },
  })

  // Karten, die die Box nie abgeholt hat: samt Sitzungen und Bestellungen weg
  const verwaist = await models.VmKarte.findAll({
    where: {
      boxQuittiertAt: null,
      erstelltAt: { [Op.lt]: ago(KARTE_OHNE_QUITTUNG_TAGE) },
    },
    attributes: ['id'],
  })
  const karteIds = verwaist.map((k) => k.id)
  if (karteIds.length > 0) {
    await models.VmBestellung.destroy({ where: { karteId: karteIds } })
    const sessions = await models.ExternSession.findAll({
      where: { kind: 'kunde', accountId: karteIds },
      attributes: ['id'],
    })
    const sessionIds = sessions.map((s) => s.id)
    await models.ExternRefreshToken.destroy({
      where: { sessionId: sessionIds },
    })
    await models.ExternSession.destroy({ where: { id: sessionIds } })
    await models.VmKarte.destroy({ where: { id: karteIds } })
  }

  const spaetesterAbholtag = core.addDays(heute, -NIE_ABGEHOLT_TAGE) as string
  const bestellungen = await models.VmBestellung.destroy({
    where: {
      [Op.or]: [
        { eingegangenAt: { [Op.lt]: ago(BESTELLUNG_MAX_TAGE) } },
        { boxQuittiertAt: null, abholtag: { [Op.lt]: spaetesterAbholtag } },
      ],
    },
  })
  // Nachprüfung: nach der Quittung steht kein Name mehr in der Datenbank
  const [eingabenGeleert] = await models.VmBestellung.update(
    { eingabeJson: null },
    {
      where: {
        boxQuittiertAt: { [Op.ne]: null },
        eingabeJson: { [Op.ne]: null },
      },
    }
  )

  const sitzungen = await deps.auth.purgeExpired(SITZUNG_TAGE)
  const medien = await deps.medien.aufraeumen()
  await ctx.ereignisse.flush().catch(() => undefined)
  await ctx.ereignisse.loeschenAelterAls(EREIGNIS_TAGE)

  // VACUUM einmal in der Woche, nachts
  let vacuum = false
  if (berlinHeute(now).time.startsWith('03:')) {
    const letzte = await models.VmMeta.findByPk('vacuum_at')
    if (
      !letzte ||
      now.getTime() - new Date(letzte.value).getTime() >
        VACUUM_ABSTAND_TAGE * TAG_MS - 3_600_000
    ) {
      await ctx.sequelize.query('VACUUM')
      await models.VmMeta.upsert({ key: 'vacuum_at', value: now.toISOString() })
      vacuum = true
    }
  }

  return {
    nonces,
    karten: karteIds.length,
    bestellungen,
    eingabenGeleert,
    sitzungen,
    medien,
    vacuum,
  }
}

/** Startet den stündlichen Lauf (und einen sofort). `stop()` beendet ihn. */
export function startAufraeumen(
  run: () => Promise<unknown>,
  intervalMs = 60 * 60 * 1000
): { stop: () => void } {
  const tick = () => {
    run().catch((error) => {
      console.error(
        `[vm] Aufräumen fehlgeschlagen (${
          (error as Error | null)?.name ?? 'Error'
        })`
      )
    })
  }
  tick()
  const timer = setInterval(tick, intervalMs)
  timer.unref()
  return { stop: () => clearInterval(timer) }
}
