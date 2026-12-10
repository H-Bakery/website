/**
 * Lohn-Parameter je Kalenderjahr (TASK-061, Konzept Personalsteuerung
 * Abschnitt 3): Beitragsbemessungsgrenzen, Beitragssätze, Minijob,
 * Übergangsbereich (Faktor F), Umlagen, Mindestlohn, § 3b-Sätze und
 * Sachbezugswerte - jede Zahl genau einmal und mit Quelle.
 *
 * Regeln:
 *   - Ein Jahr ohne Eintrag liefert `null` (Aufrufer: `status: 'no-config'`),
 *     nie die Werte des Vorjahres.
 *   - Ein Wert, der am Stand der Recherche nicht amtlich bekannt ist, steht als
 *     `null` da (z. B. Faktor F 2027) - nie geschätzt oder hergeleitet.
 *   - Entwürfe (Pflegeneuordnungsgesetz, Einkommensteuerreformgesetz 2027)
 *     sind nicht eingetragen; `PLANNED_CHANGES_NOTE` sagt das.
 *   - Lohnsteuer-Werte (Grundfreibetrag usw.) stehen nicht hier, sondern im
 *     erzeugten PAP (`lohnsteuer-JJJJ.core.js`, TASK-062).
 *
 * Stand der Recherche: 09.12.2026. Einheiten: Beträge in Cent, Sätze in
 * Tausendstel Prozent (14600 = 14,6 %), Faktor F × 10000 (6619 = 0,6619).
 * Dependency-freies CommonJS; Rechnungen damit in `lohn.core.js`.
 */

'use strict'

const PARAMETER_YEARS = Object.freeze(/** @type {const} */ ([2026, 2027]))
const PARAMETER_STAND = '2026-12-09'

// Minijob-Verdienstgrenze je Monat in Cent (§ 8 Abs. 1a SGB IV: Mindestlohn
// × 130 ÷ 3, auf volle Euro aufgerundet). 2026: 13,90 € → 603 €; 2027: 14,60 €
// (MiLoV5) → 632,67 € → 633 €. `vacation.core.js` re-exportiert diesen Wert.
// https://www.gesetze-im-internet.de/sgb_4/__8.html
const MINIJOB_LIMIT_CENTS = Object.freeze({ 2026: 60300, 2027: 63300 })

// § 1 Abs. 1 BVV — https://www.gesetze-im-internet.de/beitrvv/BJNR113800006.html
const SV_DAYS_PER_MONTH = 30

// Entwürfe BT-Drs. 21/8869 und 21/8235, am 09.12.2026 noch offen.
// https://dserver.bundestag.de/btd/21/088/2108869.pdf
// https://dserver.bundestag.de/btd/21/082/2108235.pdf
const PLANNED_CHANGES_NOTE =
  'Geplante Änderungen 2027 (Pflegeneuordnungsgesetz: PV-Zuschlag 0,9, PV-Grenze 6.375 €; Einkommensteuerreformgesetz 2027: Pauschsteuer 5 %, 75-€-Grenze) noch nicht berücksichtigt – Stand 09.12.2026.'

// Einheiten für exakte Berechnungen.
const RATE_UNITS_PER_PERCENT = 1000
const FACTOR_SCALE = 10000

// Wiederkehrende Kalendertage für vertragliche Regeln, auch ohne Jahresparameter.
const SURCHARGE_CALENDAR_WINDOWS = Object.freeze({
  afterMidnightUntilHour: 4,
  eveFromHour: 14,
  holidayEve: '12-31',
  specialHolidayEve: '12-24',
  specialFullDays: Object.freeze(['05-01', '12-25', '12-26']),
})
const DEFAULT_NIGHT_WINDOW = Object.freeze({ fromHour: 20, untilHour: 6 })

// Geltende Sätze bzw. Werte für beide hinterlegten Jahre.
const common = {
  // KiStG-Saar §§ 2, 4, 17 und die Kirchensteuerbeschlüsse für das Saarland.
  // 2026: https://www.kirchenrecht-ekir.de/document/60934
  // 2027: https://kirchenrecht-rheinland.de/document/62124
  kirchensteuer: { saarlandRate: 9000 },
  sv: {
    // § 241 SGB V — https://www.gesetze-im-internet.de/sgb_5/__241.html
    kvGeneralRate: 14600,
    // BMG, BAnz AT 10.11.2025 B7 — https://www.bundesanzeiger.de/pub/publication/oUJYVk8GYRXybnb9Y4h
    // BMG-Bekanntmachung 30.10.2026 — https://www.bundesgesundheitsministerium.de/presse/pressemitteilungen/zusatzbeitragssatz-gkv-2027-festgelegt
    kvAverageAdditionalRate: 2900,
    // § 158 SGB VI — https://www.gesetze-im-internet.de/sgb_6/__158.html
    // Für 2027 bestätigt im Rentenversicherungsbericht 2026 — https://www.bundesregierung.de/breg-de/bundesregierung/bundeskanzleramt/rentenversicherungsbericht-2026-2461526
    rvRate: 18600,
    // § 341 Abs. 2 SGB III — https://www.gesetze-im-internet.de/sgb_3/__341.html
    avRate: 2600,
    // § 55 Abs. 1 SGB XI, § 1 PBAV 2025 — https://www.gesetze-im-internet.de/pbav_2025/__1.html
    pvRate: 3600,
    // § 55 Abs. 3 SGB XI — https://www.gesetze-im-internet.de/sgb_11/__55.html
    // Ab dem Folgemonat nach Vollendung des 23. Lebensjahres, als pvChildless übergeben.
    pvChildlessRate: 600,
    // Je Kind ab dem zweiten bis zum fünften, bis einschließlich des Monats des 25. Geburtstags
    // (§ 55 Abs. 3 Satz 4 SGB XI).
    // GKV-Spitzenverband, Grundsätzliche Hinweise vom 31.03.2025, Abschnitte 3.2 und 3.3.
    // https://www.gkv-spitzenverband.de/media/dokumente/pflegeversicherung/grundprinzipien/2025-03-31_GH_Beitragssatzdifferenzierung_sPV.pdf
    pvDiscountPerChildRate: 250,
    pvMaxDiscounts: 4,
  },
  minijob: {
    // § 172 Abs. 3, § 168 Abs. 1 Nr. 1b SGB VI. AN trägt die Differenz zum allgemeinen RV-Satz.
    // https://www.gesetze-im-internet.de/sgb_6/__172.html und https://www.gesetze-im-internet.de/sgb_6/__168.html
    rvEmployerRate: 15000,
    // § 163 Abs. 8 SGB VI — https://www.gesetze-im-internet.de/sgb_6/__163.html
    rvMinimumBaseCents: 17500,
    // § 40a Abs. 2 EStG — https://www.gesetze-im-internet.de/estg/__40a.html
    flatTaxRate: 2000,
  },
  // § 20 Abs. 2 SGB IV — https://www.gesetze-im-internet.de/sgb_4/__20.html
  uebergangsbereich: { upperLimitCents: 200000 },
  // § 360 SGB III — https://www.gesetze-im-internet.de/sgb_3/__360.html
  // Stand 09.12.2026 keine abweichende Verordnung nach § 361 SGB III für 2027 gefunden.
  umlagen: { insolvencyRate: 150 },
  // § 3b Abs. 1–3 EStG — https://www.gesetze-im-internet.de/estg/__3b.html
  zuschlaege3b: {
    night: { ...DEFAULT_NIGHT_WINDOW, rate: 25000 },
    // Gilt ab Mitternacht bei Arbeitsbeginn vor Mitternacht.
    nightAfterMidnight: {
      untilHour: SURCHARGE_CALENDAR_WINDOWS.afterMidnightUntilHour,
      rate: 40000,
    },
    sundayRate: 50000,
    holidayRate: 125000,
    specialHolidayRate: 150000,
    ...SURCHARGE_CALENDAR_WINDOWS,
    taxHourlyLimitCents: 5000,
    // § 1 Abs. 1 Satz 1 Nr. 1 SvEV — https://www.gesetze-im-internet.de/svev/__1.html
    svHourlyLimitCents: 2500,
  },
  // § 8 Abs. 2 Satz 11 EStG — https://www.gesetze-im-internet.de/estg/__8.html
  sachbezug: { exemptionLimitMonthlyCents: 5000 },
}

// SVBezGrV 2026 § 2 Abs. 2 (BGBl. 2025 I Nr. 278), § 55 Abs. 2 SGB XI.
// https://www.gesetze-im-internet.de/svbezgrv_2026/BJNR1160A0025.html
const bbgKvPv2026Cents = 581250

const yearly = {
  2026: {
    sv: {
      kvMonthlyCeilingCents: bbgKvPv2026Cents,
      pvMonthlyCeilingCents: bbgKvPv2026Cents,
      // SVBezGrV 2026 § 4, gleicher Link wie für KV/PV.
      rvAvMonthlyCeilingCents: 845000,
    },
    minijob: {
      // § 249b SGB V — https://www.gesetze-im-internet.de/sgb_5/__249b.html
      kvEmployerRate: 13000,
      // Minijob-Zentrale, Beiträge 2026 — https://magazin.minijob-zentrale.de/minijob-beitraege-2026/
      u1Rate: 800,
      u2Rate: 220,
    },
    // BMAS vom 25.11.2025, BAnz AT 18.12.2025 B5.
    // https://www.bundesanzeiger.de/pub/publication/tEVvKJtcxc4VdUgfyAg/content/tEVvKJtcxc4VdUgfyAg/BAnz%20AT%2018.12.2025%20B5.pdf
    uebergangsbereich: { factorF: 6619 },
    // Geschätzte Vorgabe, Beispiel AOK Rheinland-Pfalz/Saarland bei 80 % U1-Erstattung (§ 1 Abs. 1 AAG).
    // https://www.aok.de/fk/rps/tools/weitere-inhalte/beitraege-und-rechengroessen-der-sozialversicherung/umlage-und-erstattungssaetze/
    umlagen: { u1Rate: 4100, u2Rate: 590 },
    // MiLoV5 § 1 — https://www.gesetze-im-internet.de/milov5/BJNR10C0A0025.html
    mindestlohn: { hourlyCents: 1390 },
    // § 2 Abs. 1 und 6 SvEV: Tageswert = 1/30 des Monatswerts, kaufmännisch gerundet.
    // https://www.gesetze-im-internet.de/svev/__2.html
    meals: {
      breakfast: { monthlyCents: 7100, dailyCents: 237 },
      // Mittag- und Abendessen haben denselben Wert.
      lunchAndDinnerEach: { monthlyCents: 13700, dailyCents: 457 },
    },
    notes: [],
  },
  2027: {
    sv: {
      // BR-Drs. 576/26 §§ 2, 3, 5, Zustimmung Bundesrat am 20.11.2026 (1070. Sitzung).
      // https://www.bundesrat.de/SharedDocs/drucksachen/2026/0501-0600/576-26.pdf
      // § 3 der Verordnung i. V. m. § 223 Abs. 4 Satz 2 SGB V.
      kvMonthlyCeilingCents: 637500,
      // § 55 Abs. 2 SGB XI i. V. m. § 6 Abs. 7 SGB V und § 2 Abs. 2 der Verordnung.
      // https://www.gesetze-im-internet.de/sgb_11/__55.html
      pvMonthlyCeilingCents: 607500,
      // § 5 der Verordnung.
      rvAvMonthlyCeilingCents: 885000,
    },
    minijob: {
      // § 249b SGB V i. d. F. des BStabG (BGBl. 2026 I Nr. 228), allgemeiner Satz + Ø-Zusatz.
      // https://magazin.minijob-zentrale.de/minijob-pauschalbeitrag-zur-krankenversicherung-2027/
      kvEmployerRate:
        common.sv.kvGeneralRate + common.sv.kvAverageAdditionalRate,
      // Minijob-Zentrale hat die Sätze für 2027 am 09.12.2026 noch nicht veröffentlicht.
      // https://magazin.minijob-zentrale.de/minijob-beitraege-2026/
      u1Rate: null,
      u2Rate: null,
    },
    // BMAS-Bekanntmachung nach § 20 Abs. 2a SGB IV steht am 09.12.2026 aus.
    // https://www.gesetze-im-internet.de/sgb_4/__20.html
    uebergangsbereich: { factorF: null },
    // AOK Rheinland-Pfalz/Saarland hat die Sätze für 2027 am 09.12.2026 noch nicht veröffentlicht.
    // https://www.aok.de/fk/rps/tools/weitere-inhalte/beitraege-und-rechengroessen-der-sozialversicherung/umlage-und-erstattungssaetze/
    umlagen: { u1Rate: null, u2Rate: null },
    // MiLoV5 § 1 — https://www.gesetze-im-internet.de/milov5/BJNR10C0A0025.html
    mindestlohn: { hourlyCents: 1460 },
    // 17. SvEV-Änderungsverordnung, BGBl. 2026 I Nr. 324, ab 01.01.2027.
    // https://dserver.bundestag.de/brd/2026/0503-26.pdf
    // Tageswerte nach § 2 Abs. 6 SvEV — https://www.gesetze-im-internet.de/svev/__2.html
    meals: {
      breakfast: { monthlyCents: 7300, dailyCents: 243 },
      lunchAndDinnerEach: { monthlyCents: 14100, dailyCents: 470 },
    },
    notes: [PLANNED_CHANGES_NOTE],
  },
}

/** @template T @param {T} value @returns {Readonly<T>} */
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

const parameters = Object.fromEntries(
  PARAMETER_YEARS.map((year) => {
    const {
      sv,
      minijob,
      uebergangsbereich,
      umlagen,
      mindestlohn,
      meals,
      notes,
    } = yearly[year]
    const svParams = { ...common.sv, ...sv }
    const minijobParams = { ...common.minijob, ...minijob }
    const limitCents = MINIJOB_LIMIT_CENTS[year]
    return /** @type {const} */ ([
      year,
      deepFreeze({
        sv: svParams,
        minijob: {
          ...minijobParams,
          limitCents,
          rvEmployeeRate: svParams.rvRate - minijobParams.rvEmployerRate,
        },
        uebergangsbereich: {
          ...common.uebergangsbereich,
          ...uebergangsbereich,
          // § 20 Abs. 2 SGB IV: der erste Cent über der Geringfügigkeitsgrenze.
          lowerLimitCents: limitCents + 1,
        },
        umlagen: { ...common.umlagen, ...umlagen },
        mindestlohn,
        kirchensteuer: common.kirchensteuer,
        zuschlaege3b: common.zuschlaege3b,
        sachbezug: { ...common.sachbezug, meals },
        notes,
      }),
    ])
  })
)

/**
 * Tief eingefrorene Parameter des Kalenderjahrs. Beträge sind Cent, Sätze
 * Tausendstel Prozent, Faktor F ist mit FACTOR_SCALE skaliert.
 * Bei einem unbekannten Jahr kommt `null` zurück, bei offenen Einzelwerten
 * steht `null` im jeweiligen Feld.
 * @param {number} year
 * @returns {typeof parameters[number] | null}
 */
function lohnParameter(year) {
  return Object.hasOwn(parameters, year) ? parameters[year] : null
}

module.exports = {
  lohnParameter,
  PARAMETER_STAND,
  SURCHARGE_CALENDAR_WINDOWS,
  DEFAULT_NIGHT_WINDOW,
  PARAMETER_YEARS,
  MINIJOB_LIMIT_CENTS,
  PLANNED_CHANGES_NOTE,
  RATE_UNITS_PER_PERCENT,
  FACTOR_SCALE,
  SV_DAYS_PER_MONTH,
}
