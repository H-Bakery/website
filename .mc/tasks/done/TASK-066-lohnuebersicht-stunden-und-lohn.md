---
id: TASK-066
title: Personalsteuerung D1 - Lohnübersicht im Reiter „Stunden & Lohn“
slug: lohnuebersicht-stunden-und-lohn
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
  - TASK-065
  - TASK-055
due_date: ''
created: 2026-12-03
updated: 2026-12-10
---

# Personalsteuerung D1 - Lohnübersicht im Reiter „Stunden & Lohn“

## Kontext

Konzept Abschnitt 7.1. Der Reiter „Stunden & Lohn“ (`/admin/dienstplan/stunden`, TASK-055 /
Branch `feat/dienstplan-reiter`) zeigt heute Stunden und geschätzte Überstunden. Er bekommt einen
Umschalter **Stunden · Lohn · Abgleich** (Abgleich erst mit TASK-071).

## Umfang

- `?sicht=stunden|lohn` in der URL; Monat wie bisher.
- **Lohn:** Tabelle Person × Spalten eines Lohnjournals (Stunden, Stundensatz, Grundlohn, Zulage,
  Zuschläge steuerfrei/-pflichtig, Überstunden, Sachbezug, Brutto, LSt, Soli, KiSt, SV-AN, Netto,
  SV-AG + Umlagen, Kosten Arbeitgeber), Summenzeile, Kopfkennzahlen (Personalkosten, davon AG-Anteile,
  steuerfreie Zuschläge). Laufender Monat: bis heute / ganzer Monat geplant.
- Banner „Geschätzt nach Dienstplan - keine Lohnabrechnung“; „offen“ mit Grund (i) je Zelle;
  Summen „mind. …“. Prüfungen (Mindestlohn, Minijob, Freigrenze, Nacht ohne Zuschlag) als
  Hinweise über der Tabelle.
- Am Handy Karten je Person (Brutto, Netto, Kosten AG; Rest aufklappbar); breite Tabelle scrollt
  waagrecht mit stehender Namensspalte.
- Liest nur `GET /api/dienstplan/lohn`, rechnet nichts. Texte einmal in `dienstplanInfo.ts`.

## Abnahme

- [x] Jest: Tabelle, Summen, offene Werte, Banner, Handy-Karten.
- [x] Bereichsfilter wirkt auf Zeilen und Summen (von der API).
- [x] Dark Mode und 44-px-Flächen; Bildschirmfotos mit erfundenen Personen.

## Ergebnis (10.12.2026)

- „Stunden“ bleibt die Standardansicht. „Lohn“ zeigt im laufenden Monat zuerst „Bis heute“.
  TASK-071 ergänzt die Ansicht „Abgleich“. Die Detailseite je Person folgt mit TASK-067.
- Die bestehende Lohn-API liefert den Stundensatz mit Stichtag sowie die Summen für Sachbezüge
  und Arbeitgeberanteile. Zu Satzwechseln siehe [P27](../../../docs/offene-fragen.md#personalsteuerung).
- Die Desktop- und Handyaufnahmen entstanden aus der lokalen API mit synthetischer SQLite.
  Geprüft sind auch die stehende Namensspalte und die 44-px-Trefferflächen der neuen Bedienelemente.
