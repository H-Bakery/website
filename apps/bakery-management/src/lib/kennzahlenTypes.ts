/**
 * Typen der Kennzahlen (TASK-086), so wie `GET /api/finance/kennzahlen` sie
 * liefert. Spiegel von `apps/bakery-api/src/services/kennzahlen.core.js` -
 * dort steht die einzige Rechnung. Beträge in Euro (Kosten positiv), Quoten
 * und Richtwerte in Prozent.
 */

import type { FinanceReportNote } from './financeTypes'

export type KennzahlenFlagKey =
  | 'running'
  | 'bank_missing'
  | 'bank_partial'
  | 'kasse_missing'
  | 'kasse_incomplete'
  /** Höchstens zwei Kassentage fehlen - der Monat zählt trotzdem. */
  | 'kasse_gaps'
  | 'kasse_unchecked'
  | 'vat_estimated'

export interface KennzahlenFlag {
  key: KennzahlenFlagKey
  /** Deutscher Hinweis vom Server, z. B. „Kasse unvollständig: 8 von 26 Öffnungstagen“. */
  text: string
}

export interface KennzahlenRatios {
  personal: number | null
  wareneinsatz: number | null
  ware_personal: number | null
}

export interface KennzahlenMonth {
  /** `JJJJ-MM` */
  month: string
  label: string
  /** Bank ganz, Kasse an jedem Öffnungstag, Monat vorbei. */
  complete: boolean
  flags: KennzahlenFlag[]
  bank_coverage: 'complete' | 'partial' | 'missing'
  kasse: {
    gross: number
    net: number
    report_days: number
    open_days: number | null
    estimated_days: number
  } | null
  /** Netto-Umsatz; `null` ohne Bankdaten oder ohne Kassenbericht. */
  revenue: { kasse_net: number; rechnung_net: number; net: number } | null
  personal: { total: number; detail: Record<string, number> } | null
  wareneinsatz: { gross: number; net: number } | null
  verpackung: { gross: number; net: number } | null
  /** Personal + Wareneinsatz netto. */
  ware_personal: number | null
  ratios: KennzahlenRatios
  /** Mittel über drei vollständige Monate bis hier, sonst `null`. */
  rolling: KennzahlenRatios | null
}

export interface KennzahlenTiles {
  months: string[]
  from: string
  to: string
  /** `false`, wenn es noch keine drei vollständigen Monate gibt. */
  complete_window: boolean
  ratios: KennzahlenRatios
  status: {
    personal: 'above' | 'at_or_below' | null
    wareneinsatz: 'below' | 'within' | 'above' | 'warning' | null
    ware_personal: 'within' | 'above' | null
  }
}

export interface KennzahlenBenchmarks {
  personal: { reference: number; source: string }
  wareneinsatz: { from: number; to: number; warn_above: number; source: string }
  ware_personal: { max: number; source: string }
}

export interface KennzahlenResponse {
  today: string
  months: KennzahlenMonth[]
  tiles: KennzahlenTiles | null
  rolling_window: number
  benchmarks: KennzahlenBenchmarks
  vat: {
    wareneinsatz: number
    verpackung: number
    rechnung: number
    kasse_fallback: number
  }
  config_source: 'default' | 'hq'
  bank_period: { from: string | null; to: string | null }
  /** `basis` ist die Fußnote (Zahlungssicht), `vat` die USt-Annahme. */
  notes: FinanceReportNote[]
}
