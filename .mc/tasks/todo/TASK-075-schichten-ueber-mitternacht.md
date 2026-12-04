---
id: TASK-075
title: Personalsteuerung (voraussichtlich nötig) - Schichten über Mitternacht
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
depends_on:
  - TASK-059
due_date: ''
created: 2026-12-03
updated: 2026-12-04
---

# Personalsteuerung (voraussichtlich nötig) - Schichten über Mitternacht

## Kontext

Konzept Abschnitt 5.2. Heute endet jede Schicht am selben Tag. Beginnt die Backstube vor 0 Uhr
(**P4**), braucht es Schichten über Mitternacht - erst dann greifen der 40-%-Satz für 0-4 Uhr und
der Sonntags-/Feiertagszuschlag für 0-4 Uhr des Folgetags.

**P4, Antwort 03.12.2026:** Meist beginnt die Backstube um 2:00; von Freitag auf Samstag um bzw.
kurz vor 0 Uhr. Ein echter Gehaltszettel enthält eine Zeile „Nachtzuschlag 40 %“ (etwa die Stunden
0-4 Uhr der Freitagsschichten), und der 40-%-Satz ist nach § 3b EStG nur bei Arbeitsbeginn vor
0 Uhr steuerfrei. Ein Beginn vor Mitternacht ist also wahrscheinlich - **noch beim Inhaber bzw.
Steuerberater bestätigen**. Darum ist diese Aufgabe für die Freitagsschichten **voraussichtlich
nötig**: in Stufe B direkt nach TASK-059 (die 40-%-Regel mit der Bedingung „Beginn vor 0 Uhr“
baut TASK-059; diese Aufgabe liefert den Beginn vor Mitternacht aus der Schicht). Bis dahin wird
ein Beginn um 0:00 als 00:00 am Samstag eingetragen.

## Umfang

- Schicht mit Ende < Beginn = endet am Folgetag (`checkShiftTimes`, `shiftMinutes`, Überschneidung
  über die Tagesgrenze, Besetzung des Verkaufs nur am Starttag bis Mitternacht bzw. am Folgetag
  ab 0 Uhr). **Anzeige** am Datum des Beginns; **Lohn, Monat, Vertragsstand, Sonn-/Feiertag** an
  Mitternacht geteilt - jede Minute zählt an ihrem Kalendertag (auch über Monats- und
  Jahreswechsel). Überschneidungsprüfung im Service über beide Tage (heute nur am selben Datum).
- Woche/Monat zeigen „22:00-06:00 (+1)“.
- Zeitfenster/Zuschläge aus TASK-059 über beide Tage; „Beginn vor 0 Uhr“ kommt aus der Schicht.

## Abnahme

- [ ] Tests: 22:00-06:00 = 8 h am Starttag; Überschneidung mit einer Schicht am Folgetag 05:00
      erkannt; Sa 22:00-So 06:00 → Nacht 25 %/40 % und Sonntag ab 0 Uhr.
- [ ] Test: 31.12. 22:00 - 01.01. 06:00 → 2 h im Dezember, 6 h im Januar (Neujahr: Feiertag).
- [ ] Bestehende Tests, die Schichten über Mitternacht ausdrücklich ablehnen
      (`tests/integration/dienstplan.test.ts`, `vacationCore.test.js`), werden bewusst angepasst.
