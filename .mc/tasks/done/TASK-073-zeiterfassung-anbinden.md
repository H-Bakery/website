---
id: TASK-073
title: Personalsteuerung F1 - Zeiterfassung anbinden (Contract v1 Reader)
slug: zeiterfassung-anbinden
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
depends_on: []
due_date: ''
created: 2026-12-03
updated: 2026-12-09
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
`../zeiterfassung/docs/integration/contract-v1.md`. Keine gemeinsame Datenbank, keine Importe über
die Grenze, kein zweiter Server im Monorepo.

**Zielversion:** Der Reader richtet sich nach Vertrag **v1, Stand `1.0.0`** (in der Zeiterfassung
umgesetzt am 05.12.2026, dort TASK-029; `1.0.1` vom 09.12.2026 ist nur ein Fix: Stempel zählen
minutengenau, alle Dauern sind ganze Minuten). Änderungen stehen dort in
`docs/integration/CHANGELOG.md`. Pfad `/api/integration/v1`; jede Antwort trägt `schema` mit
Hauptversion (`…/v1`). Zusätzliche Felder sind nicht brechend und werden ignoriert; eine
**unbekannte Hauptversion** (z. B. `zeiterfassung-zeiten/v2`) lehnt der Reader ab (Status
`error`, keine Daten übernommen).

Diese Aufgabe ersetzt die frühere „Stechuhr an der PIN-Station“ (`time_entries`, Stations-Route,
Nachtrag in der Verwaltung) - das alles entfällt hier.

**Voraussetzung (erfüllt):** Der Vertrag v1 ist in der Zeiterfassung umgesetzt und die
Testvektoren `packages/contract/vectors/integration-v1/*.json` liegen vor. Offene Frage **P17**
(Personalstamm) blockiert diese Aufgabe nicht: bis zur Entscheidung trägt der Inhaber die Zuordnung
`externalRef = "bakery-employee:<id>"` in der Zeiterfassung von Hand ein.

## Umfang

- **Konfiguration** nur über die Umgebung der Box (`.env`, nie im Repo): `ZEITERFASSUNG_URL`
  (Basis-URL bis einschließlich `/api/integration/v1`, nie fest im Code) und `ZEITERFASSUNG_TOKEN`
  (`ze_int_…`, Scopes `time-entries:read`, `months:read`). Fehlt eins davon → Status `no-config`,
  kein Abruf, keine Fehlermeldung in Schleife. Der Token erscheint nie in Logs, Audit oder Antworten.
  Den Token legt der Inhaber **nur aus seiner eigenen Sitzung** (Rolle `inhaber`) in der
  Zeiterfassung an; er wird dort einmal angezeigt. Der optionale Scope `absences-health:read`
  (getrennte Krankheitsminuten) wird **nie** angefordert - die Verwaltung speichert keine
  Gesundheitsdaten (Konzept 4.8).
- **Reiner Kern** `apps/bakery-api/src/services/zeiterfassung.core.js` (CommonJS, ohne
  Abhängigkeiten; einzige Stelle für diese Regeln):
  - `parsePersonRef('bakery-employee:7')` → `7`; `null`/fremdes Präfix → nicht zugeordnet.
  - `mergeSessions(existing, page)`: upsert nach `id`, höchste `revision` gewinnt, `deleted: true`
    entfernt; ältere Revision nach neuerer ändert nichts (idempotent bei Wiederholung).
  - `coverageStatus({ coverage, from, to })` → `ok` | `teilweise` | `no-data` für einen Zeitraum.
    `coverage` ist `{ from, to }` (lokale Daten `YYYY-MM-DD`, an denen die Zeiterfassung Daten hat:
    Inbetriebnahme … heute) oder `null` (noch nichts erfasst → alles `no-data`). Jeder Tag
    außerhalb von `coverage` ist „keine Daten“, nie 0.
  - `parseEnvelope(body, expectedSchema)`: prüft die Hülle des Vertrags - Erfolg
    `{ success: true, schema, coverage, data }` (bei Listen zusätzlich `nextCursor`, `hasMore`),
    Fehler `{ success: false, error, message }`. `coverage` ist in jeder Erfolgsantwort Pflicht,
    **außer bei `/health`** (Schema `zeiterfassung-health/v1`, die einzige Antwort ohne
    `coverage`); fehlt sie sonst → ungültige Antwort, `error`. `schema` mit anderer Hauptversion als erwartet →
    `unsupported_version`; unbekannte Felder werden ignoriert.
  - **Keine** Zuschlags- oder ArbZG-Rechnung aus den Rohzeiten: die Ist-Zuschläge rechnet die
    Zeiterfassung (`months/{month}/summary`, TASK-074) - „jede Formel genau einmal“.
- **Abruf-Dienst** `zeiterfassung-sync.service.ts` nach dem Muster der vorhandenen Timer
  (`setInterval` + `unref`, `start()`/`stop()`/`idle()` wie `hq-snapshots.service.ts`), alle
  10 Minuten (Parameter `ZEITERFASSUNG_POLL_MS`, Vorgabe 600000):
  - `GET /time-entries?since=<cursor>&limit=500` mit `Authorization: Bearer …` (`limit` 1-500,
    Vorgabe der Gegenseite 100); Seiten folgen, solange `hasMore` (dann sofort mit `nextCursor`
    als `since`); erster Abruf ohne Cursor und ohne `from` (alles von Anfang an; `from` gilt laut
    Vertrag nur beim ersten Aufruf, spätere Revisionen älterer Sitzungen kommen ohnehin über
    `since`).
  - Seite, neuer Cursor (`nextCursor`) und `coverage` werden **in einer Transaktion** gespeichert -
    bricht der Abruf ab, bleibt der alte Cursor, die nächste Runde wiederholt die Seite (upsert,
    keine Doppel). `coverage` wird aus jeder Erfolgsantwort übernommen.
  - Fehler nach dem Code im Feld `error` der Fehlerhülle `{ success: false, error, message }`, nicht
    nur nach dem HTTP-Status (beide 400er unterscheiden sich nur im Code):
    - `invalid_cursor` (400; unbekannter oder „zukünftiger“ Cursor, z. B. nach einer
      Wiederherstellung der Zeiterfassung) → Cursor verwerfen und in derselben Runde einmal von
      vorn lesen (upsert bleibt richtig).
    - `bad_request` (400) → Status `error` (Fehler auf unserer Seite), Cursor bleibt, kein Neustart.
    - `unauthorized` (401, Token fehlt/ungültig) → „Die Zeiterfassung lehnt den Zugangsschlüssel
      ab - bitte den Token prüfen.“; `forbidden` (403, Scope fehlt **oder** die Box steht nicht in
      `ZE_INTEGRATION_ALLOWED_CIDRS` der Zeiterfassung - der Netz-Check läuft vor dem Token, auch
      für `/health`) → „Die Zeiterfassung verweigert den Zugriff - Berechtigung des Tokens und
      freigegebenes Netz prüfen.“. Beides Status `error`, kein erneuter Versuch bis zur nächsten
      Runde.
    - `not_found` (404, nur unbekannter Pfad - also falsche `ZEITERFASSUNG_URL`) → Status `error`.
    - `rate_limited` (429), `internal` (500), Netzfehler, Zeitüberschreitung (Vorgabe 10 s) →
      Status `error`, alte Daten bleiben, Cursor bleibt.
    - Die deutsche `message` der Gegenseite wird nicht angezeigt und nicht gespeichert; gespeichert
      wird nur der Code.
  - Unbekannte Felder und unbekannte `warnings`-Codes werden ignoriert; `schema` muss
    `zeiterfassung-zeiten/v1` sein. Eine andere Hauptversion (oder fehlendes `schema`) → `error`
    „Unbekannte Version der Zeiterfassung.“, nichts wird übernommen, Cursor bleibt.
  - Optional beim Start: `GET /health` (ohne Token, aber auch hier gilt der Netz-Check) -
    `data.contract` muss mit `1.` beginnen, sonst ebenfalls „Unbekannte Version der
    Zeiterfassung.“
  - `id` und `personId` sind undurchsichtige Zeichenketten (keine Annahme über Präfixe); Zeiten
    kommen minutengenau (seit `1.0.1`), `breakMinutes`/`netMinutes` sind ganze Zahlen.
- **Migration** (additiv, nur Lesekopie, keine Erfassung):
  - `ze_work_sessions`: `id` (ZE-`id`, Text), `revision`, `employee_id` (nullable, aus
    `personRef`), `ze_person_id`, `work_date`, `start_at`, `end_at` (ISO mit Offset, wie geliefert),
    `status` (`laufend` | `abgeschlossen`), `break_minutes`, `net_minutes`, `corrected`,
    `warning_codes` (JSON), `month_closed`, `updated_at`; dazu `deleted` (Grabstein: eine
    gelöschte Sitzung bleibt als Zeile mit ihrer Revision stehen, wird nie angezeigt und hält eine
    später noch einmal gelieferte ältere Revision draußen) und `synced_at`.
  - `ze_sync_state` (eine Zeile): `cursor`, `coverage_from`, `coverage_to`, `last_attempt_at`,
    `last_success_at`, `last_error` (Code, kein Text der Gegenseite), `failing_since` (erster
    Fehler seit dem letzten Erfolg, für „nicht erreichbar seit …“). `coverage_from`/`_to` beide
    `NULL` = `coverage: null` der Gegenseite (noch nichts erfasst) bzw. noch kein Abruf.
  - Aufbewahrung wie die Quelle: Sitzungen älter als zwei Jahre löscht der Timer (Vorgabe).
- **API** (nur `inhaber` mit persönlicher Sitzung, `Cache-Control: no-store`, Bodies nicht
  loggen; Hüllen wie überall `{ success, data }` / `{ success: false, error, message }`):
  - `GET /api/dienstplan/zeiterfassung/status` → `{ status: 'ok' | 'no-config' | 'pending' | 'error',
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
  `docs/runbook.md`: Token anlegen (in der Zeiterfassung, nur aus der Inhaber-Sitzung, einmal
  angezeigt, nur die Scopes `time-entries:read` und `months:read` - **nicht**
  `absences-health:read`), in `.env` der Box eintragen, Token wechseln.

**Nicht-Ziel:** Stechuhr, PIN-Station, `time_entries`, Nachtrag/Korrektur, Monatsabschluss (alles in
der Zeiterfassung); Ist-Zuschläge selbst rechnen; Webhooks (v1 hat keine). Der Endpunkt für den
Personalstamm (`bakery-personal/v1`, Vertrag §5) ist eine **eigene Folgeaufgabe** und kommt nur,
wenn P17 so entschieden wird.

## Abnahme

- [x] Core-Tests: `parsePersonRef` (gültig, `null`, fremdes Präfix); `mergeSessions` (neue
      Revision ersetzt, ältere nach neuerer ignoriert, `deleted` entfernt, doppelte Seite
      idempotent); `coverageStatus` (innen, teilweise, außerhalb → `no-data`, `coverage: null` →
      `no-data`); `parseEnvelope` (gültige Hülle; fehlendes `coverage` → ungültig; `schema` mit
      `/v2` → `unsupported_version`; unbekanntes Zusatzfeld ignoriert; Fehlerhülle liefert `error`).
- [x] Integrationstests des Dienstes gegen eine **gemockte Zeiterfassung** (lokaler Test-HTTP-Server
      oder gestubbtes `fetch`, kein echter Pi): zwei Seiten mit `hasMore: true` / `nextCursor`;
      Abbruch nach Seite 1 → nächste Runde setzt am gespeicherten Cursor fort;
      `{ success: false, error: "invalid_cursor" }` (400) → Neustart ohne Doppel;
      `bad_request` (400) → `error`, Cursor bleibt, kein Neustart; `unauthorized` (401),
      `forbidden` (403), `rate_limited` (429), `internal` (500) und Zeitüberschreitung → Status
      `error`, Daten und Cursor bleiben; `schema: "zeiterfassung-zeiten/v2"` → `error`, nichts
      übernommen; ohne `ZEITERFASSUNG_URL`/`_TOKEN` → `no-config`, kein Request.
- [x] Fixtures: die Testvektoren der Zeiterfassung (`packages/contract/vectors/integration-v1/*.json`,
      Stand `1.0.0`, unverändert) als **Kopie** unter den Fixtures der API (kein Import über die
      Repo-Grenze), nur erfundene Personen (z. B. „Vera Beispiel“, „Max Muster“), erfundene ids und
      Zeiten. Was die Vektoren nicht abdecken, ergänzen eigene synthetische Fixtures im selben
      Format. Zusammen enthalten sie mindestens: eine Seite mit `coverage`, `nextCursor` und `hasMore`; eine
      Antwort mit `coverage: null`; eine Revision 2 derselben `id` und einen Eintrag mit
      `deleted: true`; eine Schicht über Mitternacht (`workDate` = Tag des Beginns); `personRef: null`;
      Fehlerhüllen `{ success: false, error, message }` für `invalid_cursor`, `bad_request`,
      `unauthorized`, `forbidden` (Scope und Netz), `rate_limited`; `/health` ohne `coverage`; ein
      `schema` mit fremder Hauptversion.
- [x] Routen-Tests: `GET …/ist` ohne Konfiguration und für einen Monat außerhalb `coverage` →
      `no-data` (nie `0`); Person ohne Zuordnung erscheint in `unmatchedPersons`, nicht bei einem
      Mitarbeiter; 401 ohne Anmeldung, 403 für andere Rollen und an der Station.
- [x] Test: der Token steht in keiner Log-Zeile, keiner Antwort und keinem Audit-Eintrag.
- [x] Jest der Statuszeile (verbunden / nicht eingerichtet / nicht erreichbar).

## Umsetzung (09.12.2026)

Gegen Vertrag `1.0.0` (Zeiterfassung TASK-029; `1.0.1` ändert nur die Minutengenauigkeit).

- **Kern** `apps/bakery-api/src/services/zeiterfassung.core.js`: `parseEnvelope` (Hülle,
  Hauptversion, `coverage` Pflicht außer `/health`), `checkHealth` (`contract` `1.x`),
  `normalizeSession` (ein Eintrag, der nicht zum Vertrag passt, verwirft die ganze Seite),
  `mergeSessions` (Grabstein statt Löschen), `parsePersonRef`, `coverageStatus`/`coveredRange`,
  `unmatchedPersons`, `istMonth`, `parseConfig` (`ZEITERFASSUNG_URL`/`_TOKEN`; nur Host:Port bekommt
  `/api/integration/v1`; Token muss `ze_int_` + 43 Zeichen sein), deutsche Texte je Fehlercode.
- **Dienst** `zeiterfassung-sync.service.ts`: Runde alle 10 min (`ZEITERFASSUNG_POLL_MS`), Seite +
  Cursor + `coverage` in einer Transaktion, `invalid_cursor` → einmal von vorn, alle anderen Codes
  → `error` mit Cursor und Daten, Weiterleitungen abgelehnt, Log nur bei Zustandswechsel,
  `stop()` beendet eine laufende Runde nach der aktuellen Seite. Zusätzliche Codes neben denen
  des Vertrags: `network`, `timeout`, `invalid_response`, `unsupported_version`, `bad_config`
  (nur eins von URL/Token gesetzt oder ungültig - Status `error`, kein Abruf; die API startet
  trotzdem). Status `pending` = eingerichtet, aber noch keine Runde fertig.
- **Migration** `20270501000000-zeiterfassung-lesekopie.js` (additiv, idempotent, ohne Modelle);
  zusätzlich zu den geplanten Spalten `deleted`, `synced_at`, `failing_since`.
- **Routen** im Dienstplan-Router (Inhaber, persönliche Sitzung): `GET /zeiterfassung/status`,
  `GET /ist?monat=` (400 `validation_failed` bei falschem Monat). `/ist` liefert bei `no-data` einen
  `reason` (`no-config`, `not-synced`, `no-coverage`, `outside-coverage`) und `employees: null`,
  sonst Sitzungen je Mitarbeiter und Tag, `covered` und `sync` (Status des Abrufs).
- **`roles.ts`/`roles.spec.ts` unverändert:** die beiden API-Routen hängen am Dienstplan-Router
  (`requireRole('inhaber')` + `requirePersonalSession`), die Statuszeile sitzt in der schon
  geschützten Seite `/admin/dienstplan/stunden` - es gibt keinen neuen Seitenpfad. Die Zugriffstests
  der neuen Routen stehen in `dienstplan.test.ts` (Liste `PATHS`) und `zeiterfassung.test.ts`.
- **Oberfläche:** `ZeiterfassungStatusLine` in „Stunden & Lohn“.
- **Doku:** `docs/api/dienstplan.md` (Abschnitt „Ist-Zeiten aus der Zeiterfassung“), Runbook §3.6
  „Zeiterfassung“ (Token anlegen, Netzfreigabe `ZE_INTEGRATION_ALLOWED_CIDRS`, `bakery.env`,
  Wechsel, Abschalten), `deploy/bakery.env.example`.
- **Tests:** `tests/unit/zeiterfassungCore.test.js`, `tests/integration/zeiterfassung.test.ts`,
  `tests/migrations/zeiterfassung.test.ts`, `ZeiterfassungStatusLine.spec.tsx`; Fixtures
  `tests/fixtures/zeiterfassung-v1/` (Vektoren unverändert kopiert + synthetische Ergänzungen).

**Für den Inhaber offen:** Token in der Zeiterfassung anlegen und `ZEITERFASSUNG_URL` /
`ZEITERFASSUNG_TOKEN` in `/etc/bakery/bakery.env` eintragen (Runbook §3.6). Bis dahin zeigt
„Stunden & Lohn“ „Zeiterfassung: nicht eingerichtet“.
