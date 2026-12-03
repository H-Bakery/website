---
id: TASK-075
title: Personalsteuerung (optional) - Schichten über Mitternacht
slug: schichten-ueber-mitternacht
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
depends_on: []
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung (optional) - Schichten über Mitternacht

## Kontext

Konzept Abschnitt 5.2. Heute endet jede Schicht am selben Tag. Beginnt die Backstube vor 0 Uhr
(**P4**), braucht es Schichten über Mitternacht - erst dann greifen der 40-%-Satz für 0-4 Uhr und
der Sonntags-/Feiertagszuschlag für 0-4 Uhr des Folgetags. Nur bauen, wenn P4 „ja“ ist.

## Umfang

- Schicht mit Ende < Beginn = endet am Folgetag (`checkShiftTimes`, `shiftMinutes`, Überschneidung
  über die Tagesgrenze, Besetzung des Verkaufs nur am Starttag bis Mitternacht bzw. am Folgetag
  ab 0 Uhr). **Anzeige** am Datum des Beginns; **Lohn, Monat, Vertragsstand, Sonn-/Feiertag** an
  Mitternacht geteilt - jede Minute zählt an ihrem Kalendertag (auch über Monats- und
  Jahreswechsel). Überschneidungsprüfung im Service über beide Tage (heute nur am selben Datum).
- Woche/Monat zeigen „22:00-06:00 (+1)“.
- Zeitfenster/Zuschläge aus TASK-059 über beide Tage.

## Abnahme

- [ ] Tests: 22:00-06:00 = 8 h am Starttag; Überschneidung mit einer Schicht am Folgetag 05:00
      erkannt; Sa 22:00-So 06:00 → Nacht 25 %/40 % und Sonntag ab 0 Uhr.
- [ ] Test: 31.12. 22:00 - 01.01. 06:00 → 2 h im Dezember, 6 h im Januar (Neujahr: Feiertag).
- [ ] Bestehende Tests, die Schichten über Mitternacht ausdrücklich ablehnen
      (`tests/integration/dienstplan.test.ts`, `vacationCore.test.js`), werden bewusst angepasst.
