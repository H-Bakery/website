---
id: TASK-091
title: Beschäftigungsart „Inhaber (unbezahlt)“
slug: beschaeftigungsart-inhaber
status: done
priority: 2
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
  - lohn
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-14
updated: 2026-12-14
---

# Beschäftigungsart „Inhaber (unbezahlt)“

## Kontext

Gesellschafter der GbR arbeiten mit (Backstube, Verkauf, Sonntage), sind aber keine
Beschäftigten. Ihre Stunden sollen im Dienstplan stehen, ohne dass Lohnschätzung, Abrechnung,
Stundenmeldung, Abgleich oder Urlaubskonto sie als fehlende Lohnangabe führen.

## Umfang

- Neue Beschäftigungsart `mitinhaber`, Anzeige „Inhaber (unbezahlt)“ - bewusst nicht `inhaber`,
  das ist die Benutzerrolle.
- Am Vertragsstand („gültig ab“): Ein Wechsel wirkt für jede Lohnrechnung wie ein Austritt am
  Vortag. Regel einmal im Kern (`lohn.core.js`: `unpaidAt`, `paidWindow`, `paidPeriodView`).
- API leert beim Speichern alle Lohnfelder; keine Mindestlohn-Warnung.
- Stunden & Lohn: Stunden ja, Bezahlung und Lohnkosten „unbezahlt (Inhaber)“ mit 0 €, keine
  Hinweise „Soll offen“/„Stundenlohn offen“.
- Lohnschätzung, Szenario, Abrechnung (409 `unpaid_employee`), Lohnabgleich und Stundenmeldung
  ohne Gesellschafter; im Wechselmonat nur bis zum Vortag.
- Urlaubskonto: kein Anspruch (`status: unpaid`), anteilig bei einem Wechsel im Jahr.
- Verwaltung: „Neuer Mitarbeiter“ und „Neuer Stand“ ohne Lohnfelder, Profil, Liste, Fairness-Liste,
  Rechner und Szenario angepasst.

## Nicht-Ziel

Gesellschafter-Vergütung, Entnahmen, kalkulatorischer Unternehmerlohn; Sperre der Steuer- und
SV-Merkmale in der API.

## Abnahme

- [x] Neue Person mit „Inhaber (unbezahlt)“: Stunden im Dienstplan, kein Lohn, keine Hinweise.
- [x] Wechsel per „gültig ab“: Lohn bis zum Vortag, danach nicht mehr (Unit- und API-Test).
- [x] Unit-Tests je Pfad (`lohnInhaberCore.test.js`), API-Test (`inhaberUnbezahlt.test.ts`),
      Komponenten-Tests (Mitarbeiterliste, Profil, `dienstplanApi`).
- [x] Doku: `docs/domains/personalsteuerung.md` 4.10, `docs/api/dienstplan.md`,
      offene Fragen in `docs/offene-fragen.md`.
