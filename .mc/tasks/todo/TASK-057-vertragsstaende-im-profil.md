---
id: TASK-057
title: Personalsteuerung A2 - Vertragsstände im Mitarbeiter-Profil
slug: vertragsstaende-im-profil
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
  - TASK-056
  - TASK-055
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung A2 - Vertragsstände im Mitarbeiter-Profil

## Kontext

Konzept Abschnitt 4.1 und 7.2. TASK-056 liefert Vertragsstände in DB und API. Das Profil liegt
nach TASK-055 unter dem Reiter „Mitarbeiter“ (`/admin/dienstplan/mitarbeiter/[id]`).

## Umfang

- Block **„Vertragsstände“** im Profil: Liste neueste zuerst („ab 01.02.2027 · Teilzeit · 25 h ·
  15,00 €/h“, laufender Stand markiert, künftiger Stand „ab …, noch nicht gültig“).
- „Neuer Stand“: Dialog mit **gültig ab** (Vorgabe: Erster des nächsten Monats), Beschäftigung,
  Wochenstunden, Stundenlohn. „Bearbeiten“ an einem Stand; „Korrektur“ im laufenden Stand mit
  Hinweis, welche Monate sich ändern („ändert Soll und Lohnkosten ab Januar 2027“).
- Der bisherige „Bearbeiten“-Dialog der Stammdaten fragt bei Wochenstunden, Beschäftigung oder
  Lohn nach „gültig ab“ oder „Korrektur“.
- Texte deutsch, du-Form wie `dienstplanInfo.ts`; Erklärung (i) „Warum gültig ab?“.

**Nicht-Ziel:** Grundlohn-Tabelle, Merkmale, Zuschläge.

## Abnahme

- [ ] Stand anlegen, ändern, löschen (nicht den letzten) im Profil; Fehler der API stehen am Feld.
- [ ] Neuer Stand ab nächstem Monat ändert die Stunden des laufenden Monats nicht (sichtbar).
- [ ] Handy: Dialog bedienbar, Flächen ≥ 44 px; Dark Mode nach CLAUDE.md.
- [ ] Jest-Specs für Liste und Dialog; Bildschirmfotos nur mit erfundenen Personen.
