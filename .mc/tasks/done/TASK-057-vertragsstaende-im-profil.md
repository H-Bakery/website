---
id: TASK-057
title: Personalsteuerung A2 - Vertragsstände im Mitarbeiter-Profil
slug: vertragsstaende-im-profil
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
  - TASK-056
  - TASK-055
due_date: ''
created: 2026-12-03
updated: 2026-12-04
---

# Personalsteuerung A2 - Vertragsstände im Mitarbeiter-Profil

## Kontext

Konzept Abschnitt 4.1 und 7.2. TASK-056 liefert Vertragsstände in DB und API. Das Profil liegt
nach TASK-055 unter dem Reiter „Mitarbeiter“ (`/admin/dienstplan/mitarbeiter/[id]`).

## Umfang

- Block **„Vertragsstände“** im Profil: Liste neueste zuerst („ab 01.02.2027 · Teilzeit · 25 h ·
  15,00 €/h“, laufender Stand markiert, künftiger Stand „ab …, noch nicht gültig“).
- „Neuer Stand“: Dialog mit **gültig ab** (Vorgabe: Erster des laufenden Monats bzw. Eintritt, wenn
  später. Schnellwahl „1. dieses Monats“, „heute“, „1. nächsten Monats“), Beschäftigung,
  Wochenstunden, Stundenlohn. „Bearbeiten“ an einem Stand; „Korrektur“ im laufenden Stand mit
  Hinweis, welche Monate sich ändern („ändert Soll und Lohnkosten ab Januar 2027“).
- Der bisherige „Bearbeiten“-Dialog der Stammdaten fragt bei Wochenstunden, Beschäftigung oder
  Lohn nach „gültig ab“ oder „Korrektur“.
- **Seit TASK-056 nötig:** Bis diese Aufgabe gebaut ist, lehnt die API Änderungen an
  Wochenstunden, Beschäftigung oder Lohn aus dem bisherigen Dialog mit `400 valid_from_required`
  ab (der Dialog schickt kein `validFrom`). Der Dialog schickt künftig `validFrom` oder
  `correction: true`; unveränderte Werte darf er weiter mitschicken.
- Überstunden-Schätzung: liefert die API `wageChangedInMonth: true` (Lohnwechsel im Monat), zeigt
  die Stunden-Ansicht „Stundenlohn am Monatsletzten“ neben dem Betrag.
- Die Bestätigung der Beschäftigungsart (`employmentConfirmed`, „vom Steuerberater bestätigt“)
  ist im Stand-Dialog ein Schalter; ein Wechsel der Art setzt sie zurück (API-Regel).
- Texte deutsch, du-Form wie `dienstplanInfo.ts`; Erklärung (i) „Warum gültig ab?“.

**Nicht-Ziel:** Grundlohn-Tabelle, Merkmale, Zuschläge.

## Abnahme

- [x] Stand anlegen, ändern, löschen (nicht den letzten) im Profil; Fehler der API stehen am Feld.
- [x] Neuer Stand ab nächstem Monat ändert die Stunden des laufenden Monats nicht (sichtbar).
- [x] Stammdaten-Dialog: Änderung der Wochenstunden fragt „gültig ab“ / „Korrektur“, kein 400.
- [x] Lohnwechsel im Monat → Hinweis „Stundenlohn am Monatsletzten“ bei der Überstunden-Schätzung.
- [x] Handy: Dialog bedienbar, Flächen ≥ 44 px; Dark Mode nach CLAUDE.md.
- [x] Jest-Specs für Liste und Dialog; Bildschirmfotos nur mit erfundenen Personen.

## Ergebnis

Umgesetzt in PR #213 (`feat/task-057-vertragsstaende-profil`, gestapelt auf #212). **#212 und #213
zusammen mergen und deployen.**

- Profil: Block „Vertragsstände“ (Anker `#vertragsstaende`) mit Liste neueste zuerst, laufender und
  künftiger Stand markiert; „Neuer Stand“, „Bearbeiten“, „Korrektur“ am laufenden Stand (Datum fest,
  Hinweis auf die betroffenen Monate), Löschen (nicht den letzten). API-Fehler stehen am Feld.
- „Gültig ab“: Vorgabe Erster des laufenden Monats (bzw. Eintritt, wenn später), Schnellwahl
  „1. dieses Monats“, „heute“, „1. nächsten Monats“ (Entscheidung Inhaber).
- Stammdaten-Dialog: Änderung an Art, Wochenstunden oder Lohn fragt „Gilt ab“ / „Korrektur“; der
  Vergleich läuft wie in der API gegen den Stand am gewählten Datum (`contractAt` aus
  `vacation.core.js`).
- Stunden & Lohn und Profil: „Vertrag geändert ab TT.MM.“ (aus `contractChange` der API,
  `contractChangeInMonth` in `vacation.core.js`) und „Stundenlohn am Monatsletzten“ bei
  `wageChangedInMonth`. Mitarbeiterliste: Chip „Eintritt fehlt“.
- Tests: Jest (Management, API-Kern und -Integration), Playwright
  `management-vertragsstaende.spec.ts` auf Desktop und Handy.
