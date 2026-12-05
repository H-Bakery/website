---
id: TASK-075
title: Personalsteuerung (voraussichtlich nötig) - Schichten über Mitternacht
slug: schichten-ueber-mitternacht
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
depends_on: []
due_date: ''
created: 2026-12-03
updated: 2026-12-05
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

- [x] Tests: 22:00-06:00 = 8 h am Starttag; Überschneidung mit einer Schicht am Folgetag 05:00
      erkannt. (Sa 22:00-So 06:00 → Nacht 25 %/40 % und Sonntag ab 0 Uhr: **TASK-059**.)
- [x] Test: 31.12. 22:00 - 01.01. 06:00 → 2 h im Dezember, 6 h im Januar. (Neujahr als
      Feiertag für Zuschläge: **TASK-059**.)
- [x] Bestehende Tests, die Schichten über Mitternacht ausdrücklich ablehnen
      (`tests/integration/dienstplan.test.ts`, `vacationCore.test.js`), werden bewusst angepasst.

## Ergebnis (05.12.2026)

Der **Schichtteil** ist vorgezogen und gebaut (Inhaber: Nachtschichten der Backstube ab Januar
2027 vor 0 Uhr, damit der 40-%-Satz für 0-4 Uhr steuerfrei sein kann). TASK-059 ist dafür keine
Voraussetzung mehr; umgekehrt baut TASK-059 auf diesem Teil auf.

- **Regel:** Ende vor Beginn = Ende am Folgetag; Ende 00:00 = Mitternacht des Starttags
  (18:00-00:00 = 6 h am Starttag); Ende gleich Beginn → 400 `same_start_end` (ersetzt
  `end_before_start`). Gilt auch für Schichtvorlagen. Keine Migration (Datum + `HH:MM` reichen).
- **Kern** (`vacation.core.js`): `shiftEndsNextDay`, `shiftSpanMinutes`, `shiftMinutes`,
  `shiftEndDate`, `shiftTimeText` („22:00-06:00 (+1)“), `shiftsOverlap` über die Tagesgrenze,
  `shiftBreakRange` (Pause in der Mitte, Konzept 5.2), **`shiftWorkIntervals`** (gearbeitete
  Abschnitte je Kalendertag mit Ortszeit `start`/`end` und `startedPreviousDay`),
  `shiftPresenceIntervals` (Besetzung), `shiftMinutesByDate`, `shiftMainDate`,
  `shiftDaysInPeriod`. Plan, Soll-Offen-Prüfung, Lohnkosten, Vertragsstand und Minijob zählen
  jede Minute an ihrem Kalendertag; die Besetzung des Verkaufs nur den Teil des Tages.
- **API:** Schicht mit `endsNextDay`, `endDate`; Überschneidung über Vortag/Folgetag (409 mit
  „22:00-06:00 (+1)“), jeder Arbeitstag in der Beschäftigung (auch beim Ändern des Austritts),
  Hinweis „abwesend“ für beide Tage, Hinweis „geschlossen“ für den Tag mit den meisten Minuten
  (So 23-5 → Montag; Mo 23-5 → kein Hinweis). Kalender, Stunden und Profil lesen den Vortag mit.
- **Verwaltung:** Woche, Monat (Tooltip), Profil, Menüs, Vorlagen zeigen „23:00–05:00 (+1)“; der
  Schichtdialog sagt unter „Ende“ „Früher als Beginn = endet am Folgetag.“ und nach der Eingabe
  „Endet am Folgetag (Sa, 09.01.2027).“; „Ende gleich Beginn.“ sperrt „Anlegen“.
- **Zeitumstellung:** Wanduhr - 23:00-05:00 sind immer 6 h (Ende März real 5 h, Ende Oktober 7 h),
  wie der Dienstplan schon jede Schicht rechnet; echte Zeit erst mit der Stechuhr (TASK-073).
- **Tests:** `vacationCore.test.js` (Block „Schichten über Mitternacht“), Integration
  `dienstplan.test.ts` (eigener Block), `DienstplanClient.spec.tsx`, `ShiftTemplatesDialog.spec.tsx`,
  Playwright `management-dienstplan.spec.ts` („Nachtschicht über Mitternacht eintragen“).

**Bleibt für TASK-059:** Zeitfenster (Nacht 20-6, 0-4 Uhr) und Zuschläge über beide Tage auf
`shiftWorkIntervals` schneiden; 40 % nur bei `startedPreviousDay` bzw. Schichtbeginn vor 0 Uhr;
Sonntags-/Feiertagszuschlag nach dem Kalendertag des Abschnitts (Sa 22:00-So 06:00 → Sonntag ab
0 Uhr; Neujahr als Feiertag). Die Tests dazu aus der Abnahme oben.
