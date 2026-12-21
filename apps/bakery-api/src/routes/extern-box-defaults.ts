/**
 * Was `routes/extern.routes.ts` und `services/extern-auth.service.ts` auf der
 * **Box** von selbst nehmen, wenn ihnen niemand etwas übergibt (TASK-111):
 * die Box-Datenbank, die Box-Modelle, `auth/audit` und die Öffnungszeiten aus
 * `AppSetting`.
 *
 * Diese Datei zieht `../models` (alle Modelle) und `../auth/audit` nach. Sie
 * gehört **nicht** in `vm.js`: dort ist `__BAKERY_VM__` gesetzt und
 * `boxDefaults()` (`utils/box-defaults.ts`) lädt sie nie; der Build prüft es.
 */
import type { AuditPort } from '../auth/audit'
import { audit } from '../auth/audit'
import {
  AppSetting,
  ExternRefreshToken,
  ExternSession,
  getSequelize,
} from '../models'

/* eslint-disable @typescript-eslint/no-var-requires */
const publicCore = require('../services/extern-public.core')
const waCore = require('../services/whatsapp-antworten.core')
const openingTable = require('../services/opening-hours.core')
/* eslint-enable @typescript-eslint/no-var-requires */

/** Schlüssel der Einstellung (dieselbe wie beim WhatsApp-Eingang). */
const OPENING_HOURS_KEY = 'whatsapp_oeffnungszeiten'

export const boxAudit: AuditPort = async (action, entity, entityId, data) => {
  await audit(null, action, entity, entityId, data, { userId: null })
}

export const boxAuthModels = { ExternSession, ExternRefreshToken }

export { getSequelize as boxSequelize }

/** Öffnungszeiten je Wochentag: die eingestellten, sonst die Standardzeiten. */
export async function boxOeffnungszeiten(): Promise<{
  zeiten: Record<string, unknown>
  quelle: string
}> {
  let hours: unknown = null
  let source = 'standard'
  const row = await AppSetting.findByPk(OPENING_HOURS_KEY)
  if (row) {
    try {
      const checked = waCore.normalizeOpeningHours(JSON.parse(row.value))
      if (checked.ok) {
        hours = checked.hours
        source = 'eingestellt'
      }
    } catch {
      // kaputte Einstellung: Standardzeiten
    }
  }
  if (!hours) {
    const table: Record<string, unknown> = {}
    for (let wd = 1; wd <= 7; wd += 1) {
      table[String(wd)] = openingTable.openingHoursForWeekday(wd)
    }
    hours = table
  }
  return { zeiten: publicCore.publicOpeningHours(hours), quelle: source }
}
