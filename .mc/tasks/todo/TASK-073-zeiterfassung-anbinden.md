---
id: TASK-073
title: Personalsteuerung F1 - Zeiterfassung anbinden (Contract v1 Reader)
slug: zeiterfassung-anbinden
status: backlog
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
depends_on: []
due_date: ''
created: 2026-12-03
updated: 2026-12-05
---

# Personalsteuerung F1 - Zeiterfassung anbinden (Contract v1 Reader)

## Kontext

Konzept [`docs/domains/personalsteuerung.md`](../../../docs/domains/personalsteuerung.md)
Abschnitte 4.7 und 9. Die Arbeitszeit muss erfasst werden (BAG 13.09.2022, 1 ABR 22/21; § 17 MiLoG;
§ 16 Abs. 2 ArbZG); der Dienstplan ist keine Erfassung.

**Entscheidung des Inhabers (04.12.2026):** Die Stechuhr baut die Verwaltung **nicht** selbst. Das
eigenständige Projekt `../zeiterfassung` (eigener Pi mit RFID-Station und Handy-Web-App im WLAN,
dort ADR 0001) erfasst Kommen/Gehen, Pausen, Korrekturen, Warnungen und schließt den Monat ab.
Die Verwaltung **liest** nur, über den versionierten Vertrag
`../zeiterfassung/docs/integration/contract-v1.md` (Stand: Entwurf `1.0.0-draft`). Keine gemeinsame
Datenbank, keine Importe über die Grenze, kein zweiter Server im Monorepo.

Diese Aufgabe ersetzt die frühere „Stechuhr an der PIN-Station“ (`time_entries`, Stations-Route,
Nachtrag in der Verwaltung) - das alles entfällt hier.

**Voraussetzung:** Der Vertrag v1 ist in der Zeiterfassung umgesetzt (dort Meilenstein M6) und die
Testvektoren `packages/contract/vectors/integration-v1/*.json` liegen vor. Offene Frage **P17**
(Personalstamm) blockiert diese Aufgabe nicht: bis zur Entscheidung trägt der Inhaber die Zuordnung
`externalRef = "bakery-employee:<id>"` in der Zeiterfassung von Hand ein.

## Umfang

- **Konfiguration** nur über die Umgebung der Box (`.env`, nie im Repo): `ZEITERFASSUNG_URL`
  (Basis-URL bis einschließlich `/api/integration/v1`, nie fest im Code) und `ZEITERFASSUNG_TOKEN`
  (`ze_int_…`, Scopes `time-entries:read`, `months:read`). Fehlt eins davon → Status `no-config`,
  kein Abruf, keine Fehlermeldung in Schleife. Der Token erscheint nie in Logs, Audit oder Antworten.
- **Reiner Kern** `apps/bakery-api/src/services/zeiterfassung.core.js` (CommonJS, ohne
  Abhängigkeiten; einzige Stelle für diese Regeln):
  - `parsePersonRef('bakery-employee:7')` → `7`; `null`/fremdes Präfix → nicht zugeordnet.
  - `mergeSessions(existing, page)`: upsert nach `id`, höchste `revision` gewinnt, `deleted: true`
    entfernt; ältere Revision nach neuerer ändert nichts (idempotent bei Wiederholung).
  - `coverageStatus({ coverage, from, to })` → `ok` | `teilweise` | `no-data` für einen Zeitraum.
  - **Keine** Zuschlags- oder ArbZG-Rechnung aus den Rohzeiten: die Ist-Zuschläge rechnet die
    Zeiterfassung (`months/{month}/summary`, TASK-074) - „jede Formel genau einmal“.
- **Abruf-Dienst** `zeiterfassung-sync.service.ts` nach dem Muster der vorhandenen Timer
  (`setInterval` + `unref`, `start()`/`stop()`/`idle()` wie `hq-snapshots.service.ts`), alle
  10 Minuten (Parameter `ZEITERFASSUNG_POLL_MS`, Vorgabe 600000):
  - `GET /time-entries?since=<cursor>&limit=500` mit `Authorization: Bearer …`; Seiten folgen,
    solange `hasMore`; erster Abruf ohne Cursor.
  - Seite und neuer Cursor werden **in einer Transaktion** gespeichert - bricht der Abruf ab, bleibt
    der alte Cursor, die nächste Runde wiederholt die Seite (upsert, keine Doppel).
  - `invalid_cursor` (400) → Cursor verwerfen und von vorn lesen (upsert bleibt richtig).
  - `401`/`403` → Status `error` mit „Die Zeiterfassung lehnt den Zugang ab - bitte den Token
    prüfen.“, kein erneuter Versuch bis zur nächsten Runde; `429`/Netzfehler/Zeitüberschreitung
    (Vorgabe 10 s) → Status `error`, alte Daten bleiben, Cursor bleibt.
  - Unbekannte Felder und unbekannte `warnings`-Codes werden ignoriert; `schema` muss
    `zeiterfassung-zeiten/v1` sein, sonst `error` „Unbekannte Version der Zeiterfassung.“
- **Migration** (additiv, nur Lesekopie, keine Erfassung):
  - `ze_work_sessions`: `id` (ZE-`id`, Text), `revision`, `employee_id` (nullable, aus
    `personRef`), `ze_person_id`, `work_date`, `start_at`, `end_at` (ISO mit Offset, wie geliefert),
    `status` (`laufend` | `abgeschlossen`), `break_minutes`, `net_minutes`, `corrected`,
    `warning_codes` (JSON), `month_closed`, `updated_at`.
  - `ze_sync_state` (eine Zeile): `cursor`, `coverage_from`, `coverage_to`, `last_attempt_at`,
    `last_success_at`, `last_error` (Code, kein Text der Gegenseite).
  - Aufbewahrung wie die Quelle: Sitzungen älter als zwei Jahre löscht der Timer (Vorgabe).
- **API** (nur `inhaber` mit persönlicher Sitzung, `Cache-Control: no-store`, Bodies nicht
  loggen; Hüllen wie überall `{ success, data }` / `{ success: false, error, message }`):
  - `GET /api/dienstplan/zeiterfassung/status` → `{ status: 'ok' | 'no-config' | 'error',
lastSuccessAt, coverage, unmatchedPersons }` (Anzahl und ZE-`personId`s ohne Zuordnung, keine
    Namen der Gegenseite).
  - `GET /api/dienstplan/ist?monat=JJJJ-MM` → je Mitarbeiter und Tag die Sitzungen (Beginn, Ende,
    Pause, Netto-Minuten, „korrigiert“, „läuft noch“, Warnungscodes) mit `status: 'ok' | 'teilweise'
| 'no-data'`. Ohne Konfiguration, ohne erfolgreichen Abruf oder außerhalb von `coverage` →
    `no-data`, **nie 0 h** und nie eine leere Liste, die wie „nicht gearbeitet“ aussieht.
  - Kein Schreiben in die Zeiterfassung: keine Korrektur, kein Nachtrag, kein Stempeln aus der
    Verwaltung. Korrekturen macht der Inhaber in der Zeiterfassung; die nächste Runde holt die neue
    Revision.
  - `roles.ts`/`roles.spec.ts`: die neuen Routen wie die übrigen `/api/dienstplan`-Routen
    (Inhaber-only, persönlich). Keine Stations-Route.
- **Oberfläche** (klein): im Reiter „Stunden & Lohn“ eine Zeile „Zeiterfassung: verbunden, Stand
  14:20“ / „nicht eingerichtet“ / „nicht erreichbar seit …“ und ein Hinweis bei Personen ohne
  Zuordnung („In der Zeiterfassung ohne Zuordnung: 2 Personen - dort `externalRef` setzen“).
- `docs/domains/personalsteuerung.md` (4.7, 9) und `docs/api/dienstplan.md` nachziehen;
  `docs/runbook.md`: Token anlegen (in der Zeiterfassung, einmal angezeigt), in `.env` der Box
  eintragen, Token wechseln.

**Nicht-Ziel:** Stechuhr, PIN-Station, `time_entries`, Nachtrag/Korrektur, Monatsabschluss (alles in
der Zeiterfassung); Ist-Zuschläge selbst rechnen; Webhooks (v1 hat keine). Der Endpunkt für den
Personalstamm (`bakery-personal/v1`, Vertrag §5) ist eine **eigene Folgeaufgabe** und kommt nur,
wenn P17 so entschieden wird.

## Abnahme

- [ ] Core-Tests: `parsePersonRef` (gültig, `null`, fremdes Präfix); `mergeSessions` (neue
      Revision ersetzt, ältere nach neuerer ignoriert, `deleted` entfernt, doppelte Seite
      idempotent); `coverageStatus` (innen, teilweise, außerhalb → `no-data`).
- [ ] Integrationstests des Dienstes gegen eine **gemockte Zeiterfassung** (lokaler Test-HTTP-Server
      oder gestubbtes `fetch`, kein echter Pi): zwei Seiten mit `hasMore`; Abbruch nach Seite 1 →
      nächste Runde setzt am gespeicherten Cursor fort; `invalid_cursor` → Neustart ohne Doppel;
      `401`/`403`/`429`/Zeitüberschreitung → Status `error`, Daten und Cursor bleiben; falsches
      `schema` → `error`; ohne `ZEITERFASSUNG_URL`/`_TOKEN` → `no-config`, kein Request.
- [ ] Fixtures: die Testvektoren der Zeiterfassung als **Kopie** unter den Fixtures der API (kein
      Import über die Repo-Grenze), nur erfundene Personen (z. B. „Vera Beispiel“, „Max Muster“),
      erfundene ids und Zeiten; eine Schicht über Mitternacht (`workDate` = Tag des Beginns).
- [ ] Routen-Tests: `GET …/ist` ohne Konfiguration und für einen Monat außerhalb `coverage` →
      `no-data` (nie `0`); Person ohne Zuordnung erscheint in `unmatchedPersons`, nicht bei einem
      Mitarbeiter; 401 ohne Anmeldung, 403 für andere Rollen und an der Station.
- [ ] Test: der Token steht in keiner Log-Zeile, keiner Antwort und keinem Audit-Eintrag.
- [ ] Jest der Statuszeile (verbunden / nicht eingerichtet / nicht erreichbar).
