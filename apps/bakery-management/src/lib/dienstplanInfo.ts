/**
 * Erklärtexte zu den Regeln der Stunden im Dienstplan - einmal hier, benutzt
 * von der Stundenübersicht (Info-Knöpfe und „So rechnet die App“), der
 * Schublade und dem Profil. Gerechnet wird nur in der API
 * (`vacation.core.js`); Werte wie die Minijob-Grenze kommen aus deren
 * Antwort (`limitCents`, dieselbe Konstante wie die Rechnung) und stehen
 * hier nie als Zahl im Text.
 */
import { formatCents, type TaxProfileFields } from './dienstplanApi'
import type {
  PayrollMinijobCheck,
  PayrollPeriod,
  PayrollTotal,
} from './lohnApi'

export const PAYROLL_LABELS = {
  hours: 'Stunden',
  rate: 'Stundensatz',
  base: 'Grundlohn',
  allowance: 'Zulage',
  surchargeTaxFree: 'Zuschläge steuerfrei',
  surchargeTaxable: 'Zuschläge steuerpflichtig',
  overtime: 'Überstunden',
  benefitsTotal: 'Sachbezug',
  gross: 'Brutto',
  lohnsteuer: 'LSt',
  soli: 'Soli',
  kirchensteuer: 'KiSt',
  employeeInsurance: 'SV-AN',
  net: 'Netto',
  employerContributions: 'SV-AG, Umlagen, ggf. Minijob-Pauschsteuer',
  employerTotal: 'Kosten Arbeitgeber',
} as const

export type PayrollField = keyof typeof PAYROLL_LABELS

export const PAYROLL_COPY = {
  title: 'Lohnübersicht',
  estimate: 'Geschätzt nach Dienstplan - keine Lohnabrechnung',
  period: 'Zeitraum der Lohnschätzung',
  toDate: 'Bis heute',
  fullMonth: 'Ganzer Monat geplant',
  loading: 'Lohnübersicht wird geladen …',
  retry: 'Erneut versuchen',
  loadError: 'Die Lohnübersicht konnte nicht geladen werden.',
  dateChanged: 'Das Datum der Box hat sich geändert. Versuch es erneut.',
  empty: 'Für diesen Monat und Bereich sind keine Personen vorhanden.',
  journal: 'Lohnjournal',
  scrollRegion: 'Lohnjournal, horizontal scrollbar',
  person: 'Person',
  sum: 'Summe',
  open: 'offen',
  minimum: 'mind.',
  showDetails: 'Details anzeigen',
  hideDetails: 'Details ausblenden',
  warnings: 'Hinweise zur Lohnschätzung',
  minimumWage: 'Mindestlohn',
  minijob: 'Minijob',
  nightWork: 'Nachtarbeit',
  personnelCosts: 'Personalkosten',
  grossShare: 'Davon Brutto',
  employerShare: 'Davon AG-Anteile',
  taxFreeSurcharges: 'Steuerfreie Zuschläge',
  rateDate: (date: string) => `Stand ${date}`,
  rowInfoLabel: (name: string, field: PayrollField) =>
    `Erklärung für ${name} – ${PAYROLL_LABELS[field]}`,
  totalInfoLabel: (label: string) => `Erklärung zur Summe – ${label}`,
} as const

export const PAYROLL_DETAIL_COPY = {
  title: 'Lohn-Detail',
  loadError: 'Die Lohndetails konnten nicht geladen werden.',
  printTitle: 'Lohnvorschau',
  printStamp: 'keine Lohnabrechnung',
  printAction: 'Lohnvorschau drucken',
  statement: 'Abrechnung des Steuerberaters',
  noStatement: 'Abrechnung fehlt',
  payout: 'Auszahlung',
  contracts: 'Vertragsstände',
} as const

const PAYROLL_MISSING: Record<string, string> = {
  'hourly-wage': 'Der benötigte Stundenlohn fehlt.',
  'target-hours': 'Die Sollstunden fehlen.',
  'exit-date': 'Das Austrittsdatum fehlt.',
  'surcharge-profile':
    'Für die betreffenden Schichten fehlt ein Zuschlagsprofil.',
  'meal-benefit': 'Der Wert für die Verpflegung ist offen.',
  'benefit-contract': 'Für die Sachbezüge fehlt ein gültiger Vertragsstand.',
  benefit: 'Der Wert oder die Steuerfreiheit des Sachbezugs ist offen.',
  'tax-profile': 'Die Steuer- und SV-Merkmale fehlen.',
  taxClass: 'Die Steuerklasse fehlt.',
  kirchensteuer: 'Die Angabe zur Kirchensteuerpflicht fehlt.',
  kinderfreibetraege: 'Die Kinderfreibeträge fehlen.',
  'pv-merkmale': 'Die Merkmale für die Pflegeversicherung fehlen.',
  'minijob-rv-mindestbemessung':
    'Die Rentenversicherung bei mehreren Minijobs kann noch nicht vollständig geschätzt werden.',
  sozialversicherung:
    'Für diese Beschäftigung ist die SV-Schätzung noch nicht verfügbar.',
  'faktor-f': 'Der Faktor F für den Übergangsbereich fehlt.',
  parameter: 'Die benötigten Jahresparameter sind nicht hinterlegt.',
  pap: 'Der Programmablaufplan für die Lohnsteuer ist nicht hinterlegt.',
  lohnsteuer:
    'Für diese Beschäftigung ist die Lohnsteuerschätzung noch nicht verfügbar.',
  u1: 'Der Umlagesatz U1 fehlt.',
  u2: 'Der Umlagesatz U2 fehlt.',
}

const GROSS_INPUTS = [
  'exit-date',
  'hourly-wage',
  'target-hours',
  'surcharge-profile',
  'meal-benefit',
  'benefit-contract',
  'benefit',
]
const TAX_INPUTS = [
  'pap',
  'lohnsteuer',
  'tax-profile',
  'taxClass',
  'pv-merkmale',
]
const SV_INPUTS = [
  'sozialversicherung',
  'faktor-f',
  'pv-merkmale',
  'minijob-rv-mindestbemessung',
]
const EMPLOYER_INPUTS = [
  'u1',
  'u2',
  'sozialversicherung',
  'faktor-f',
  'parameter',
]
const PAYROLL_INPUTS: Record<PayrollField, string[]> = {
  hours: [],
  rate: ['exit-date', 'hourly-wage'],
  base: ['exit-date', 'hourly-wage', 'target-hours'],
  allowance: ['exit-date'],
  surchargeTaxFree: [
    'parameter',
    'hourly-wage',
    'surcharge-profile',
    'exit-date',
  ],
  surchargeTaxable: [
    'parameter',
    'hourly-wage',
    'surcharge-profile',
    'exit-date',
  ],
  overtime: ['exit-date', 'hourly-wage', 'target-hours'],
  benefitsTotal: ['benefit-contract', 'exit-date', 'meal-benefit'],
  gross: GROSS_INPUTS,
  lohnsteuer: [...TAX_INPUTS, ...GROSS_INPUTS, 'parameter'],
  soli: [...TAX_INPUTS, 'kinderfreibetraege', ...GROSS_INPUTS, 'parameter'],
  kirchensteuer: [
    ...TAX_INPUTS,
    'kirchensteuer',
    'kinderfreibetraege',
    ...GROSS_INPUTS,
    'parameter',
  ],
  employeeInsurance: [...SV_INPUTS, ...GROSS_INPUTS, 'parameter'],
  net: [
    ...TAX_INPUTS,
    'kirchensteuer',
    'kinderfreibetraege',
    ...SV_INPUTS,
    ...GROSS_INPUTS,
    'parameter',
  ],
  employerContributions: [...EMPLOYER_INPUTS, ...GROSS_INPUTS],
  employerTotal: [...EMPLOYER_INPUTS, ...GROSS_INPUTS],
}

export function payrollAmountInfo(
  field: PayrollField,
  row: PayrollPeriod
): HoursInfo {
  const employerField =
    field === 'employerContributions' || field === 'employerTotal'
  const relevant =
    employerField && row.grossCents !== null
      ? [...EMPLOYER_INPUTS, 'benefit']
      : PAYROLL_INPUTS[field]
  const reasons = Array.from(new Set(relevant))
    .filter((key) => row.missing.includes(key))
    .map((key) => PAYROLL_MISSING[key])
  const message =
    row.status === 'no-employment'
      ? 'In diesem Zeitraum liegt keine Beschäftigung vor.'
      : field === 'rate' && !reasons.length
      ? PAYROLL_MISSING['hourly-wage']
      : employerField
      ? 'Die Arbeitgeberanteile sind noch nicht vollständig berechenbar.'
      : row.message ?? 'Die Angaben für diesen Wert sind unvollständig.'
  return {
    title: PAYROLL_LABELS[field],
    paragraphs: reasons.length ? reasons : [message],
  }
}

export function payrollTotalInfo(
  title: string,
  total: PayrollTotal
): HoursInfo {
  return {
    title,
    paragraphs: [
      total.value === null
        ? 'Für diese Summe ist kein Betrag bekannt.'
        : 'Die Summe enthält die bekannten Beträge und Untergrenzen.',
      total.openCount === 1
        ? 'Bei einer Person ist der Wert ganz oder teilweise offen.'
        : `Bei ${total.openCount} Personen ist der Wert ganz oder teilweise offen.`,
    ],
  }
}

const MINIJOB_OPEN_REASONS = {
  'no-limit': 'Die Monatsgrenze ist nicht hinterlegt.',
  'no-exit': PAYROLL_MISSING['exit-date'],
  'no-target': PAYROLL_MISSING['target-hours'],
  'no-wage': PAYROLL_MISSING['hourly-wage'],
  'no-surcharges': 'Die beitragspflichtigen Zuschläge sind offen.',
  'open-benefit': 'Der anrechenbare Sachbezug ist offen.',
}

export function payrollMinijobHint(check: PayrollMinijobCheck) {
  if (check.status === 'ok') return check.message
  const reason =
    check.status === 'over'
      ? `Monatsgrenze um ${formatCents(check.overCents)} überschritten.`
      : `Grenzprüfung offen. ${MINIJOB_OPEN_REASONS[check.status]}`
  return [reason, check.message].filter(Boolean).join(' ')
}

export type HoursInfoKey =
  | 'bisHeute'
  | 'verrechnung'
  | 'schaetzung'
  | 'lohnkosten'
  | 'minijob'
  | 'minijobJahr'
  | 'woche'
  | 'gueltigAb'
  | 'monatsletzter'
  | 'pause'
  | 'pausenabdeckung'
  | 'grundlohn'
  | 'verantwortung'
  | 'fairness'
  | 'sachbezug'

const RECHNER_INFO = {
  rechner: {
    title: 'Brutto-Netto-Rechner',
    paragraphs: [
      'Die Schätzung gilt für einen vollen Monat. Das Grundbrutto ist der Monatslohn vor Sachbezug und Zuschlägen. Das Wunsch-Netto enthält beides, die Auszahlung zieht den Sachbezug wieder ab.',
      'Für den Stundensatz rechnet die App mit 13 Wochen je drei Monaten. Übernommene Merkmale gelten am Monatsende oder am früheren Austritt.',
    ],
  },
  rechnerNacht: {
    title: 'Typische Nachtstunden',
    paragraphs: [
      'Gib deine typischen Nachtstunden pro Woche und das Zeitfenster an, über das sie sich verteilen. Beginnt das Fenster vor Mitternacht und endet danach, kann der höhere Nachtzuschlag greifen.',
      'Die Schätzung verwendet die Regeln des gewählten Profils am Monatsende. Sonn- und Feiertagszuschläge sind in diesem Nachtmodell nicht enthalten.',
    ],
  },
  rechnerMehrNetto: {
    title: '1 € mehr netto',
    paragraphs: [
      'Die App rechnet vom angezeigten Netto aus und sucht das kleinste Brutto für 1 € zusätzliches Netto. Sie vergleicht die Arbeitgeberkosten mit denen der angezeigten Zeile.',
      'Bei offenen Arbeitgeberkosten oder wenn das höhere Netto innerhalb der Beschäftigungsart oder der Rechnergrenze unerreichbar ist, bleibt die Angabe offen.',
    ],
  },
  szenario: {
    title: 'Was wäre, wenn …',
    paragraphs: [
      'Die Basis entspricht dem Lohn-Detail für den ganzen Monat. Bei verwertbarem Monatsabschluss gilt Ist, andernfalls Plan. Geänderte Wochenstunden rechnet das Szenario mit dem Soll der Öffnungstage und skaliert die Zuschlagsminuten der geplanten Schichten.',
      'Die Jahreswerte sind der gewählte Monat mal zwölf. Bei offenen Umlagen zeigt die Differenz der Arbeitgeberkosten die Änderung der bekannten Anteile, sofern diese auf beiden Seiten vergleichbar sind.',
      'Netto enthält Sachbezüge, bei der Auszahlung werden sie abgezogen. Änderungen der Steuer- und SV-Merkmale gelten nur für das Szenario. Die Übernahme öffnet einen Vertragsentwurf zur Prüfung.',
    ],
  },
} satisfies Record<string, HoursInfo>

export type DienstplanInfoKey =
  | HoursInfoKey
  | keyof TaxProfileFields
  | 'taxProfileValidFrom'
  | keyof typeof RECHNER_INFO

export interface HoursInfo {
  title: string
  paragraphs: string[]
}

const TAX_PROFILE_INFO: Record<
  keyof TaxProfileFields | 'taxProfileValidFrom',
  HoursInfo
> = {
  taxProfileValidFrom: {
    title: 'Gültig ab',
    paragraphs: [
      'Ab diesem Tag gilt der ganze Stand bis zum nächsten. Lass Angaben offen, wenn du sie nicht kennst.',
    ],
  },
  taxClass: {
    title: 'Steuerklasse',
    paragraphs: [
      'Die Steuerklasse steht auf dem Gehaltszettel oben rechts, meist als StKl.',
    ],
  },
  factor: {
    title: 'Faktor',
    paragraphs: [
      'Wenn auf dem Gehaltszettel bei Steuerklasse 4 ein Faktor steht, trag ihn hier ein.',
    ],
  },
  childAllowances: {
    title: 'Kinderfreibeträge',
    paragraphs: [
      'Übernimm den Wert vom Gehaltszettel. Dort steht oft Ki.Frb. Ein halber Freibetrag wird als 0,5 eingetragen.',
    ],
  },
  churchTax: {
    title: 'Kirchensteuerpflicht',
    paragraphs: [
      'Wähle Ja, wenn laut Gehaltszettel Kirchensteuerpflicht besteht.',
    ],
  },
  healthInsurance: {
    title: 'Krankenversicherung',
    paragraphs: [
      'Wähle, ob die Person gesetzlich oder privat krankenversichert ist.',
    ],
  },
  kvAdditionalRate: {
    title: 'Zusatzbeitrag der Krankenkasse (%)',
    paragraphs: [
      'Trag den vollen Zusatzbeitrag in Prozent ein. Den Satz nennt dir die Krankenkasse.',
    ],
  },
  pvChildless: {
    title: 'Kinderlosenzuschlag zur Pflegeversicherung',
    paragraphs: [
      'Wähle Ja, wenn für die Person der Zuschlag zur Pflegeversicherung für Kinderlose gilt. Frag bei Unklarheit beim Lohnbüro nach.',
    ],
  },
  pvChildrenUnder25: {
    title: 'Kinder unter 25 für die Pflegeversicherung',
    paragraphs: [
      'Trag die Zahl der Kinder ein, die das Lohnbüro für den Abschlag zur Pflegeversicherung berücksichtigt.',
    ],
  },
  rvExemptMinijob: {
    title: 'Minijob von der Rentenversicherung befreit',
    paragraphs: [
      'Wähle Ja, wenn eine Befreiung von der Rentenversicherungspflicht für den Minijob vorliegt.',
    ],
  },
  minijobFlatTax: {
    title: 'Minijob pauschal versteuert',
    paragraphs: [
      'Wähle Ja bei Pauschsteuer oder Nein, wenn der Minijob nach der Steuerklasse der Person versteuert wird.',
    ],
  },
  monthlyAllowanceCents: {
    title: 'Monatlicher Lohnsteuerfreibetrag (€)',
    paragraphs: [
      'Wenn ein Lohnsteuerfreibetrag eingetragen ist, übernimm den Monatsbetrag vom Gehaltszettel.',
    ],
  },
  otherMinijobCents: {
    title: 'Verdienst aus anderem Minijob (€/Monat)',
    paragraphs: [
      'Frag die Person nach dem voraussichtlichen Monatsverdienst beim anderen Arbeitgeber. Die App rechnet beide Verdienste zusammen. Wenn es keinen weiteren Minijob gibt, trag 0 ein. Ändert sich der Betrag je nach Saison, leg einen neuen Stand an.',
    ],
  },
}

export function dienstplanInfo(
  key: DienstplanInfoKey,
  ctx?: HoursInfoContext
): HoursInfo {
  if (Object.hasOwn(RECHNER_INFO, key)) {
    return RECHNER_INFO[key as keyof typeof RECHNER_INFO]
  }
  return Object.hasOwn(TAX_PROFILE_INFO, key)
    ? TAX_PROFILE_INFO[key as keyof typeof TAX_PROFILE_INFO]
    : hoursInfo(key as HoursInfoKey, ctx)
}

/** Was die Texte aus der API brauchen: Minijob-Grenze des Jahres. */
export interface HoursInfoContext {
  /** Grenze in Cent oder `null` (für das Jahr nicht hinterlegt). */
  minijobLimitCents: number | null
  /** Jahr des gezeigten Monats, `JJJJ`. */
  year: string
}

/** Reihenfolge in „So rechnet die App“. */
export const HOURS_INFO_ORDER: HoursInfoKey[] = [
  'bisHeute',
  'verrechnung',
  'woche',
  'schaetzung',
  'lohnkosten',
  'minijob',
  'minijobJahr',
]

export function hoursInfo(
  key: HoursInfoKey,
  ctx?: HoursInfoContext
): HoursInfo {
  switch (key) {
    case 'pause':
      return {
        title: 'Pausenregel nach § 4 ArbZG',
        paragraphs: [
          'Bei mehr als 6 bis einschließlich 9 Stunden Arbeitszeit verlangt § 4 ArbZG mindestens 30 Minuten Pause und bei mehr als 9 Stunden mindestens 45 Minuten.',
          'Die App prüft die Pausendauer geplanter Schichten anhand der Arbeitszeit nach Abzug der Pause und kennt keine Pausenuhrzeit, weshalb sie weder die Grenze von 6 Stunden am Stück noch die Mindestlänge von 15 Minuten je Pausenabschnitt prüfen kann.',
        ],
      }
    case 'pausenabdeckung':
      return {
        title: 'Pausenabdeckung im Verkauf',
        paragraphs: [
          'Die App prüft, ob eine andere Person im Verkauf die ganze Pause am Stück übernehmen kann. Hat diese Person selbst nur einen möglichen Pausenbeginn, ist sie während ihrer eigenen Pause nicht verfügbar.',
          'Die Pause ist auch möglich, wenn sie vollständig außerhalb der Öffnungszeit liegt. Bei mehr als 12 Stunden Arbeit passt keine einzelne Pause so in die Schicht, dass davor und danach höchstens sechs Stunden Arbeit liegen.',
        ],
      }
    case 'grundlohn':
      return {
        title: 'Grundlohn mit Verlauf',
        paragraphs: [
          'Der Grundlohn gilt für alle Vertragsstände mit dem Lohnmodell „Grundlohn“. Trag für eine Erhöhung eine neue Zeile ab dem gewünschten Datum ein.',
          'Fehlt für einen Tag ein gültiger Satz, bleibt der Stundenlohn offen.',
        ],
      }
    case 'verantwortung':
      return {
        title: 'Verantwortungszulage',
        paragraphs: [
          'Ordne die Stufe im Vertragsstand zu. Eine neue Zulage gilt ab ihrem Datum für alle mit dieser Stufe.',
          'Eine Stundenzulage erhöht den Stundensatz. Eine Monatszulage steht als eigener Posten in den Lohnkosten und wird nach Kalendertagen anteilig berechnet.',
        ],
      }
    case 'sachbezug':
      return {
        title: 'Sachbezug für den Monat',
        paragraphs: [
          'Wähle die Mahlzeiten aus, die die Person regelmäßig bekommt. Die App nimmt den amtlichen Wert. Darauf fallen Steuern und Sozialabgaben an.',
          'Trag einen Gutschein oder eine andere Sache mit dem Monatsbetrag ein. Für die Steuerfreiheit gelten eine Monatsgrenze und weitere Bedingungen. Lass sie vom Steuerberater prüfen und setz dann die Bestätigung.',
          'Wenn du in einem Monat andere Beträge gewährst, ändere sie unter „Stunden & Lohn“. Sachbezüge stehen auf der Abrechnung und werden vor der Auszahlung abgezogen.',
        ],
      }
    case 'fairness':
      return {
        title: 'Fairness-Liste',
        paragraphs: [
          'Du siehst den heutigen Stundensatz einschließlich Stundenzulage und seinen Abstand zum heutigen Grundlohn. Verträge mit eigenem Lohn sind markiert.',
          'Der Mindestlohn-Hinweis prüft Grundlohn oder eigenen Lohn vor der Zulage. Du kannst direkt speichern.',
        ],
      }
    case 'gueltigAb':
      return {
        title: 'Warum gültig ab?',
        paragraphs: [
          'Trag ein, ab wann sich der Vertrag ändert. Ab diesem Tag rechnet die App mit den neuen Werten. Frühere Monate behalten ihr Soll und ihre Lohnkosten.',
        ],
      }
    case 'monatsletzter':
      return {
        title: 'Stundenlohn am Monatsletzten',
        paragraphs: [
          'Wenn der Stundenlohn im Monat wechselt, verwendet die App für die geschätzte Überstundenbezahlung den Stundenlohn am letzten Kalendertag des Monats.',
        ],
      }
    case 'bisHeute':
      return {
        title: 'Bis heute oder ganzer Monat',
        paragraphs: [
          'Im laufenden Monat vergleicht die App Plan bis heute mit Soll bis heute - vom Ersten bis einschließlich heute. Daraus kommen die Überstunden und die geschätzte Bezahlung.',
          'Der ganze Monat (alles, was schon geplant ist) steht daneben, damit du siehst, wohin der Monat läuft.',
          'Ein vergangener Monat zählt ganz. Ein künftiger Monat zeigt nur geplant gegen Soll - Überstunden gibt es dort noch nicht.',
          '„Heute“ ist das Datum der Bäckerei-Box, nicht das deines Geräts.',
        ],
      }
    case 'verrechnung':
      return {
        title: 'Überstunden im Monat',
        paragraphs: [
          'Bezahlt wird der Monat: Minusstunden einer Woche gleichen Überstunden einer anderen Woche im selben Monat aus.',
          'Überstunden = Plan minus Soll des Monats (bis heute) - nur wenn mehr geplant ist als das Soll.',
          'Zwischen den Monaten wird nichts übertragen.',
        ],
      }
    case 'woche':
      return {
        title: 'Woche nur als Richtwert',
        paragraphs: [
          'Die Woche zeigt Plan minus Soll von Montag bis Sonntag und was das in Euro wäre.',
          'Bezahlt wird aber der Monat - dort gleichen sich Wochen mit Minus- und Überstunden aus. Für die Summe schaust du auf den Monat.',
        ],
      }
    case 'schaetzung':
      return {
        title: 'Geschätzte Bezahlung',
        paragraphs: [
          'Bezahlung = Überstunden × Stundenlohn (brutto), auf den Cent gerundet.',
          'Ohne Zuschläge und auf Planbasis schätzt diese Vorschau die Überstunden. Den Vergleich mit der Zeiterfassung findest du unter „Plan ↔ Ist“.',
          'Eine Schätzung, keine Lohnabrechnung. Fehlt der Stundenlohn, steht „Stundenlohn offen“ statt eines Betrags.',
        ],
      }
    case 'lohnkosten':
      return {
        title: 'Lohnkosten (geschätzt)',
        paragraphs: [
          'Lohnkosten = geplante Stunden × Stundensatz (brutto) plus anteilige Monatszulage. Arbeitgeberanteile und Nacht-, Sonn- oder Feiertagszuschläge fehlen in dieser Schätzung.',
          'Im laufenden Monat siehst du die Kosten bis heute und für den ganzen Monat.',
          'Fehlt bei jemandem mit Schichten der Stundenlohn, heißt die Summe „mind. …“ und nennt, wie viele Löhne offen sind.',
        ],
      }
    case 'minijob': {
      const limit =
        ctx && ctx.minijobLimitCents !== null
          ? `Die Monatsgrenze beträgt ${formatCents(
              ctx.minijobLimitCents
            )} (Stand ${ctx.year}). Sie hängt am Mindestlohn.`
          : `Für ${
              ctx?.year ?? 'dieses Jahr'
            } ist noch keine Minijob-Grenze hinterlegt - dann prüft die App nicht.`
      return {
        title: 'Minijob-Grenze',
        paragraphs: [
          limit,
          'Die App prüft den geplanten Verdienst des ganzen Monats einschließlich beitragspflichtiger Zuschläge und Sachbezüge mit Minijob-Vertrag. Der andere Minijob zählt mit, wenn sein Monatsbetrag erfasst ist. Genau die Grenze ist noch in Ordnung.',
          'Bei offenen Lohnangaben, Zuschlägen oder Sachbezügen bleibt die Prüfung „offen“.',
        ],
      }
    }
    case 'minijobJahr':
      return {
        title: 'Minijob-Grenze im Jahr',
        paragraphs: [
          'Die App addiert den voraussichtlichen Verdienst im Kalenderjahr und vergleicht ihn mit der zwölffachen Monatsgrenze. Es zählen Tage mit Minijob-Vertrag während der Beschäftigung.',
          'Bei Minijob-Schichten zählt der Plan. „Plan (vergangen)“ zeigt den Dienstplan für einen bereits abgelaufenen Monat. Ohne Minijob-Schichten bleiben vergangene Monate offen. Ab dem laufenden Monat rechnet die App in diesem Fall nach Vertrag mit Wochenstunden × 13 ÷ 3 × Stundensatz. Bei Änderungen gewichtet sie die Beträge nach Kalendertagen.',
          'Fehlt an einem Beschäftigungstag der Vertragsstand, bleiben der Monat und die Jahressumme offen.',
          'Bei Schichten übernimmt die App den Monatsverdienst aus der Lohnschätzung. Darin zählen auch bezahlte Abwesenheiten, Feiertagslohn, die Überstundenwahl und beitragspflichtige Zuschläge. Monatszulagen und beitragspflichtige Sachbezüge zählen in beiden Berechnungen. Ist ein anderer Minijob angegeben, zählt sein Verdienst mit.',
          'Kläre die Einordnung und Überschreitungen mit dem Steuerberater.',
        ],
      }
  }
}

export const ABGLEICH_TEXT = {
  title: 'Abgleich',
  hours: 'Stunden',
  loading: 'Abgleich wird geladen',
  loadError: 'Der Abgleich konnte nicht geladen werden.',
  saveError: 'Die Änderung konnte nicht gespeichert werden.',
  retry: 'Erneut versuchen',
  open: 'offen',
  person: 'Person',
  plan: 'Plan (geschätzt)',
  statement: 'Abrechnung',
  transferred: 'Überwiesen',
  debited: 'Abgebucht',
  cash: 'Bar / anders',
  actual: 'Ist',
  difference: 'Differenzen',
  planDifference: 'Plan → Abrechnung',
  bankDifference: 'Abrechnung → Ist',
  hints: 'Hinweise',
  actions: 'Aktionen',
  saved: 'Geklärt',
  clear: 'Als geklärt markieren',
  unassigned: 'Nicht zugeordnete Lohnbuchungen',
  noUnassigned: 'Für dieses Zahlungsfenster gibt es keine offenen Zuordnungen.',
  noPeople: 'Für diesen Monat liegen keine Personen zum Abgleich vor.',
  assign: 'Person zuordnen',
  changeAssignment: 'Zuordnung ändern',
  rememberPayee: 'Gegenseite künftig automatisch zuordnen',
  suggestedPerson: 'Vorschlag nach Namen. Bitte prüfe die Zuordnung.',
  manual: 'manuell zugeordnet',
  cashDialog: 'Bar oder anders ausgezahlt',
  amount: 'Betrag in Euro',
  paidOn: 'Ausgezahlt am',
  note: 'Vermerk (optional)',
  targetMonth: 'Lohnmonat',
  invalidCash: 'Bitte gib einen positiven Betrag und das Auszahlungsdatum an.',
  cancel: 'Abbrechen',
  save: 'Speichern',
  remove: 'Eintrag löschen',
  reset: 'Zuordnung zurücksetzen',
  unclear: 'Markierung aufheben',
  sv: 'Sozialversicherung',
  tax: 'Lohnsteuer',
  bg: 'Berufsgenossenschaft',
  refunds: 'U1/U2-Erstattungen',
  dueOn: 'Fällig am',
  taxFrequency: 'Anmeldungszeitraum',
  taxFrequencies: {
    monatlich: 'Monatlich',
    vierteljaehrlich: 'Vierteljährlich',
    jaehrlich: 'Jährlich',
  },
  year: 'Jahresübersicht',
  yearPayouts: 'Auszahlungen im Jahr',
  yearPlan: 'Geschätzt',
  yearStatement: 'Abgerechnet',
  yearActual: 'Ist zugeordnet',
  yearPartial: 'Teilsummen aus den verfügbaren Angaben',
  yearBankPartial: 'Bankdaten liegen nur für einen Teil des Jahres vor.',
  planReason: 'Prüfe Einmalzahlungen, Rückrechnungen oder Entgeltfortzahlung.',
  paymentReason:
    'Prüfe Abschläge, Korrekturen und Zahlungen in anderen Monaten.',
  svReason: 'Prüfe Beitragsschätzungen und Korrekturen im Folgemonat.',
  taxReason: 'Prüfe den Anmeldungszeitraum und mögliche Rückrechnungen.',
  status: {
    'no-statement': 'Abrechnung fehlt',
    'open-statement': 'Auszahlung in der Abrechnung offen',
    'open-statement-total': 'Abrechnung fehlt oder einzelne Posten sind offen',
    'no-bank-data': 'Keine Bankdaten',
    'partial-bank-data': 'Bankdaten für das Zahlungsfenster unvollständig',
    'not-due': 'Noch nicht fällig',
    'window-open': 'Zahlungsfenster läuft',
    'no-payment': 'Auszahlung fehlt',
    'no-debit': 'Abbuchung fehlt',
    'unplanned-payment': 'Zahlung ohne geplante Stunden',
    'employment-mismatch': 'Beschäftigungsart passt nicht zur Auszahlung',
  },
  window: (from: string, to: string) => `Zahlungsfenster ${from} bis ${to}`,
  purposeMonth: (month: string) => `Monat im Verwendungszweck: ${month}`,
  compensated: (months: string) =>
    `Die Differenz gleicht sich mit ${months} aus.`,
  yearCoverage: (label: string, count: number) =>
    `${label}: Angaben aus ${count} von 12 Monaten`,
}

export const PLAN_IST_TEXT = {
  title: 'Plan ↔ Ist',
  monthStatus: {
    abgeschlossen: 'Zeiterfassung: Monat abgeschlossen',
    offen: 'Zeiterfassung: Monat offen',
    'no-data': 'Keine Zeiterfassungsdaten für diesen Monat',
  },
  personStatus: {
    abgeschlossen: 'Ist abgeschlossen',
    vorläufig: 'Ist vorläufig',
    offen: 'Ist offen',
    'no-data': 'Keine Ist-Daten',
  },
  partialPeriod: 'Teilzeitraum',
  monthBoundaryShift:
    'Geplante oder erfasste Schicht über den Monatswechsel. Der Plan zählt die Arbeitszeit je Kalendertag, die Zeiterfassung zum Monat des Schichtbeginns. Der Ist-Betrag bleibt offen.',
  source: { ist: 'Lohnschätzung nach Ist', plan: 'Lohnschätzung nach Plan' },
  changedAt: (date: string) => `In der Zeiterfassung geändert am ${date}`,
  snapshot: 'Gespeicherter Monatsabschluss',
  token: 'Token hat zu viele Rechte - bitte ohne Krankheitsminuten neu anlegen',
  unmatched: 'Nicht zugeordnet',
  unmatchedCount: (count: number) => `${count} ohne Zuordnung zur Verwaltung`,
  openDays: (count: number) =>
    `Ist offen (${count} ${count === 1 ? 'Tag' : 'Tage'})`,
  openSessions: (count: number) =>
    `${count} ${count === 1 ? 'Sitzung' : 'Sitzungen'} ohne Gehen`,
  daysWithWarnings: (count: number) =>
    `${count} ${count === 1 ? 'Tag' : 'Tage'} mit Warnungen`,
  workedMinutes: 'Arbeitszeit',
  nightMinutes: 'Nacht',
  sundayMinutes: 'Sonntag',
  holidayMinutes: 'Feiertag',
  grossCents: 'Brutto geschätzt',
  provisionalSurcharges: 'Zuschlagsminuten vorläufig',
  deltaGross: 'Bruttodifferenz (Ist − Plan)',
  absence: {
    urlaub: 'Urlaub',
    feiertag: 'Feiertag',
    sonstiges_bezahlt: 'Sonstige bezahlte Abwesenheit',
  },
  target: 'Soll laut Vertrag',
  balance: 'Saldo',
  deviation: (local: string, external: string) =>
    `Verwaltung ${local} · Zeiterfassung ${external}`,
  dayDetails: 'Tagesvergleich',
  daily: 'Tagesvergleich nach Schichtbeginn',
  date: 'Tag',
  plan: 'Plan',
  ist: 'Ist',
  planShift: 'Plan-Schicht',
  noShift: 'Keine Schicht',
  noPeople: 'Keine Personen für diesen Zeitraum',
  dailyWarning: 'Warnung aus der Zeiterfassung',
  open: 'Offen',
  noData: 'Keine Daten',
  loading: 'Vergleich wird geladen …',
  loadError: 'Der Plan-Ist-Vergleich konnte nicht geladen werden.',
  retry: 'Erneut versuchen',
} as const
