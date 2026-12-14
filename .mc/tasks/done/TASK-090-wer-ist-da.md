---
id: TASK-090
title: Personalsteuerung - „Wer ist da“ live aus der Zeiterfassung
slug: wer-ist-da
status: done
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
  - personalsteuerung
  - zeiterfassung
sprint: ''
depends_on:
  - TASK-073
due_date: ''
created: 2026-12-14
updated: 2026-12-14
---

# Personalsteuerung - „Wer ist da“ live aus der Zeiterfassung

## Kontext

Der Inhaber will von zu Hause sehen, wer gerade arbeitet: da seit wann, in Pause seit wann, wie
lange schon. Die Verwaltung liest die eigenständige Zeiterfassung bereits (TASK-073, Lesekopie
`ze_work_sessions` + `ze_sync_state`, Vertrag v1); auf der Box läuft der Abruf jede Minute
(`ZEITERFASSUNG_POLL_MS=60000`). Jede Arbeitssitzung des Vertrags trägt `status`
(`laufend`/`abgeschlossen`), `startAt`, `endAt` und `breaks: [{ startAt, endAt|null }]` (eine Pause
ohne `endAt` läuft gerade). Die Lesekopie hielt bisher nur `break_minutes`, nicht die einzelnen
Pausen - das war die Lücke.

Konzept: [`docs/domains/personalsteuerung.md`](../../../docs/domains/personalsteuerung.md)
Abschnitt 7.5, API: [`docs/api/dienstplan.md`](../../../docs/api/dienstplan.md) „Wer ist da“.

## Umsetzung

- **Pausen in der Lesekopie:** Migration `20270815000000-ze-session-breaks.js` (additiv) fügt
  `ze_work_sessions.breaks` (JSON, `NULL` = unbekannt) hinzu. `normalizeBreaks` im Kern prüft und
  sortiert die Pausen; fehlende oder kaputte Pausen werden `NULL`, die Sitzung bleibt gültig.
- **Nachfüllen:** Die Migration setzt den Lesestand (`cursor`) einmal zurück, der nächste Abruf
  liest alles von vorn. `mergeSessions` ersetzt dabei eine lebende Zeile ohne Pausen durch
  **dieselbe** Revision mit Pausen (`fillsBreaks`); Grabsteine bleiben, ältere Revisionen gewinnen
  nie, `coverage` und Monatsschnappschüsse bleiben unberührt.
- **API:** `GET /api/dienstplan/zeiterfassung/anwesend` (nur Inhaber, persönliche Sitzung,
  `no-store`) - je offener Sitzung Name (oder „ohne Zuordnung“ mit den letzten vier Zeichen der
  ZE-Person), `anwesend`/`in_pause`, `since`, gearbeitete Minuten bisher, „Gehen vergessen?“ (mehr
  als 12 h offen oder Warnung `GEHEN_VERGESSEN` der Zeiterfassung); dazu `stand`, `stale` (älter
  als 3 × Abrufintervall), Status und Fehlertext. Rechnung in `presence`/`freshness` im Kern, Uhr
  über die Sync-Instanz injiziert.
- **Verwaltung:** Karte „Wer ist da“ oben im Dienstplan (`WerIstDaCard.tsx`), lädt alle 30 s nach,
  solange die Seite sichtbar ist, und sofort beim Zurückkommen; Chips „da seit 05:02 · 3:41 h“,
  „Pause seit 09:30“, „Gehen vergessen?“, „Stand: vor 1 min“; klare Hinweise bei nicht
  eingerichtet, wird verbunden, nicht erreichbar und veraltet; leer: „Gerade ist niemand
  eingestempelt.“

## Akzeptanzkriterien

- [x] Pausen jeder Sitzung werden gespeichert, vorhandene Zeilen beim nächsten Abruf nachgefüllt
      (idempotent, Grabsteine und Revisionsregel unverändert).
- [x] Endpunkt mit denselben Zugriffsregeln wie die übrigen Zeiterfassungsrouten (401/403,
      PIN-Station 403).
- [x] Zustand, „seit“, gearbeitete Minuten und „Gehen vergessen?“ aus einem reinen, getesteten Kern;
      Schwelle als benannte Konstante.
- [x] `stand`, `stale`, Status/Fehler; ohne Konfiguration `no-config` und niemand - nie erfundene
      Daten.
- [x] Karte am Handy nutzbar, Nachladen nur bei sichtbarer Seite, deutsche Texte.
- [x] Tests: Kern (Unit), API (Integration mit fester Uhr, Rollen, stale), Migration, Komponente.
- [x] Doku: `docs/api/dienstplan.md`, `docs/domains/personalsteuerung.md`, `docs/offene-fragen.md`.

## Offene Fragen

- **P34** Schwelle für „Gehen vergessen?“: Vorgabe 12 h; die Zeiterfassung warnt in ihrer
  Grundeinstellung erst nach 14 h (`docs/offene-fragen.md`).
  **Nachtrag 14.12.2026:** Inhaber hat entschieden: **11 h** (§ 3 ArbZG höchstens 10 h Arbeit am
  Tag, 11 h offen liegt auch mit 1 h Pause darüber). `FORGOTTEN_THRESHOLD_MINUTES` = 660, Tests
  und Doku nachgezogen.
