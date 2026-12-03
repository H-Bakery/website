---
id: TASK-065
title: Personalsteuerung C5 - Lohnschätzung je Person und Monat (API)
slug: lohnschaetzung-je-person-monat
status: backlog
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
  - personalsteuerung
sprint: ''
depends_on:
  - TASK-058
  - TASK-059
  - TASK-060
  - TASK-061
  - TASK-062
  - TASK-064
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung C5 - Lohnschätzung je Person und Monat (API)

## Kontext

Konzept Abschnitte 5.1, 6.3-6.5. Setzt die Bausteine zusammen: Stunden und Vertragsstand je Tag
→ Brutto-Aufbau → SV → Lohnsteuer (PAP) → Netto → Arbeitgeberkosten. Grundlage für alle Ansichten.

## Umfang

- `lohn.core.js`: `monthPayroll({ month, today, employee, contracts, taxProfiles, shifts,
absences, days, params })` → `{ status, estimated: true, phase, hours, components: { base,
allowance, overtime, surchargeTaxFree, surchargeTaxable, benefit }, grossCents, taxGrossCents,  svGrossCents, tax: { lohnsteuer, soli, kirchensteuer }, sv: { an, ag, levies }, netCents,
  payoutCents, employerTotalCents, checks: { minimumWage, minijob, benefitLimit,
  nightWithoutSurcharge }, missing: [...] }`. Regeln aus Konzept 5.1: Grundlohn bis zum Soll,
  Überstunden getrennt (nie doppelt) und nur, wenn bezahlt (P6, Vorgabe wie heute: bezahlt);
  Urlaub/„abwesend“ mit Tages-Soll als Näherung (beschriftet, § 11 BUrlG nennt den
  13-Wochen-Schnitt); Feiertag auf sonst offenem Wochentag mit Wochenstunden ÷ offene Wochentage;
  Schicht an einem Abwesenheitstag zählt nur die Schicht. `payoutCents` = Netto − Sachbezug − Abzüge.
- Beschäftigungsart aus dem Vertragsstand (bestätigt), nie aus dem Monatsbrutto umgeschaltet;
  Monatswerte über Grenzen sind Hinweise. `aushilfe` (kurzfristig) → Netto/SV `unsupported`.
- Eintritt/Austritt im Monat: Lohnsteuer mit Teillohnzahlungszeitraum (LZZ Tag × Kalendertage),
  BBG anteilig nach SV-Tagen. Merkmale mit dem Stand am Monatsende. Altersentlastungsbetrag
  (`ALTER1`) und Versorgungsbezüge `unsupported`.
- Laufender Monat „bis heute“ und „ganzer Monat geplant“ wie `monthHours`; Zukunft nur geplant.
- Ohne Merkmale: Brutto und AG-Kosten, Netto `null` mit `missing: ['tax-profile']`.
- `monthPayrollOverview(rows)` → Summen („mind.“ bei offenen Werten).
- API `GET /api/dienstplan/lohn?monat=JJJJ-MM[&area=]` und `GET /api/dienstplan/lohn/:employeeId?monat=`;
  Rechte wie Dienstplan, `no-store`; 400 `invalid_period`.
- `docs/api/dienstplan.md` ergänzen.

## Abnahme

- [ ] Core-Tests mit erfundenen Personen: Vera Teilzeit ohne Zuschläge, Bernd Vollzeit mit Nacht
      und Sonntag, Mia Minijob, Theo Midijob, Person ohne Merkmale (Netto offen), Person mit
      Vertragswechsel im Monat, Monat mit Urlaub und Feiertag.
- [ ] Netto = Brutto − Steuern − SV-AN und Auszahlung = Netto − Sachbezug − Abzüge (Invarianten
      im Test für jeden Fall); Überstunden nie doppelt im Brutto (Test Plan > Soll).
- [ ] Jahr ohne Parameter → `no-config` mit deutschem Hinweis; nie 0.
- [ ] Integrationstest der Routen inkl. 401/403.
