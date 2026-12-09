---
id: TASK-065
title: Personalsteuerung C5 - Lohnschätzung je Person und Monat (API)
slug: lohnschaetzung-je-person-monat
status: done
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
updated: 2026-12-09
---

# Personalsteuerung C5 - Lohnschätzung je Person und Monat (API)

## Kontext

Konzept Abschnitte 5.1, 6.3-6.5. Setzt die Bausteine zusammen: Stunden und Vertragsstand je Tag
→ Brutto-Aufbau → SV → Lohnsteuer (PAP) → Netto → Arbeitgeberkosten. Grundlage für alle Ansichten.

## Umfang

- `lohn.core.js`: `monthPayroll({ month, today, employee, contracts, taxProfiles, shifts,
absences, days, params })` → `{ status, estimated: true, phase, hours, components: { base,
allowance, overtime, surchargeTaxFree, surchargeTaxable, mealBenefit, benefit }, grossCents, taxGrossCents,  svGrossCents, tax: { lohnsteuer, soli, kirchensteuer }, sv: { an, ag, levies }, netCents,
  payoutCents, employerTotalCents, checks: { minimumWage, minijob, benefitLimit,
  nightWithoutSurcharge }, missing: [...] }`. Regeln aus Konzept 5.1: Grundlohn bis zum Soll,
  Überstunden getrennt (nie doppelt) und nur bei Auszahlung (P6, Antwort 03.12.2026: die
  Beschäftigten wählen, meist Auszahlung → Vorgabe Auszahlung; je Person und Monat
  Freizeitausgleich möglich über `overtime_choices`, Konzept 4.9 - Migration und
  `PUT /api/dienstplan/lohn/:employeeId/:month/ueberstunden` hier; bei `freizeit` keine Kosten,
  Zeitguthaben ausgewiesen);
  Urlaub/„abwesend“ mit Tages-Soll als Näherung (beschriftet, § 11 BUrlG nennt den
  13-Wochen-Schnitt); Feiertag auf sonst offenem Wochentag mit Wochenstunden ÷ offene Wochentage;
  Schicht an einem Abwesenheitstag zählt nur die Schicht. Sachbezüge in der Reihenfolge des
  Gehaltszettels (Konzept 4.5): Verpflegung (amtlicher Wert) im steuer- und SV-pflichtigen Brutto,
  Gutschein bis zur Freigrenze frei; `payoutCents` = Netto − Sachbezüge (beide) − Abzüge.
- Netto mit/ohne Steuerfreiheit aus `benefitCheck().variants` berechnen und `payoutFromNet` nutzen.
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

- [x] Core-Tests mit erfundenen Personen: Vera Teilzeit ohne Zuschläge, Bernd Vollzeit mit Nacht
      und Sonntag, Mia Minijob, Theo Midijob, Person ohne Merkmale (Netto offen), Person mit
      Vertragswechsel im Monat, Monat mit Urlaub und Feiertag.
- [x] Test: Person mit Sachbezug Frühstück und Nachtzuschlag 25 % → Aufbau wie das Muster in
      Konzept 4.5 (erfundene Zahlen); Überstunden mit `freizeit` → 0 € Überstundenlohn, Guthaben.
- [x] Netto = Brutto − Steuern − SV-AN und Auszahlung = Netto − Sachbezüge − Abzüge (Invarianten
      im Test für jeden Fall); Überstunden nie doppelt im Brutto (Test Plan > Soll).
- [x] Jahr ohne Parameter → `no-config` mit deutschem Hinweis; nie 0.
- [x] Integrationstest der Routen inkl. 401/403.

## Ergebnis (09.12.2026)

- Monatsübersicht und Personendetail über die Dienstplan-API. Der Rechenkern
  `lohn-monat.core.js` setzt Plan, Soll, Tageslohn, Monatszulage, Zuschläge, Sachbezüge,
  Lohnsteuer, Sozialversicherung und Arbeitgeberkosten zusammen.
- Monatswahl für Überstunden mit additiver Migration. Auszahlung gilt ohne Eintrag.
  Das Audit nennt den Monat und die Auswahl.
- Teilmonate verwenden den Tages-PAP und anteilige SV-Tage. Offene Beträge und beide
  Gutscheinvarianten sind in der Antwort ausgewiesen.
- Kern-, API- und Migrationstests decken die Abnahme ab. P24 hält die Vorgabe für einen
  Wechsel der Beschäftigungsart im Monat fest. P12, P13 und P22 bleiben offen.
