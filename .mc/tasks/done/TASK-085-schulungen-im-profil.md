---
id: TASK-085
title: Schulungen im Profil (Hygiene, IfSG-Belehrung) mit Fälligkeit
slug: schulungen-im-profil
status: done
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
  - haccp
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-04
updated: 2026-12-09
---

# Schulungen im Profil (Hygiene, IfSG-Belehrung) mit Fälligkeit

## Kontext

Aus dem Mitarbeitergespräch vom 03.12.2026: Das Personal soll eine Hygieneschulung bekommen, und
es soll festgehalten sein, **wer wann** geschult bzw. belehrt wurde. Heute steht das nirgends in
der App. Zwei Pflichten:

- **Belehrung nach [§ 43 IfSG](https://www.gesetze-im-internet.de/ifsg/__43.html):** Erstbelehrung
  durch das Gesundheitsamt, die Bescheinigung darf bei Arbeitsbeginn höchstens drei Monate alt
  sein (Abs. 1); danach belehrt der Arbeitgeber nach Aufnahme der Tätigkeit und **alle zwei
  Jahre** und dokumentiert das (Abs. 4); Bescheinigung und Dokumentation liegen im Betrieb vor
  (Abs. 5).
- **Hygieneschulung** (VO (EG) 852/2004 Anhang II Kap. XII, § 4 LMHV): Abstand legt der Betrieb
  fest; das HACCP-Konzept in hq sieht **jährlich** vor, Nachweis aufbewahren 3 Jahre.

Domänen-Doku: [`docs/domains/dienstplan.md`](../../../docs/domains/dienstplan.md) (Profil,
Personendaten nur in der SQLite der Box, nie in `hq`).

## Umfang

- Migration (additiv) `employee_trainings`: `employee_id`, `kind` (`ifsg_erstbelehrung`,
  `ifsg_belehrung`, `hygieneschulung`, `sonstige`), `title` (nur bei `sonstige`, ≤ 120 Zeichen),
  `date`, `created_at`. Keine Freitext-Notizen, keine Scans (die Papiere bleiben im Ordner).
- Kern (`vacation.core.js` oder eigene `trainings.core.js`, eine Implementierung):
  `trainingStatus(employee, trainings, today)` → je Pflicht `{ kind, last, due, state }` mit
  `state` = `ok` | `bald` (fällig in ≤ 60 Tagen) | `ueberfaellig` | `offen` (nie erfasst - nie
  `ok`).
  - IfSG: fällig 2 Jahre nach der letzten Belehrung (Erst- oder Folgebelehrung). Erstbelehrung mehr
    als 3 Monate vor dem Eintritt → Hinweis „Bescheinigung bei Arbeitsbeginn älter als 3 Monate“.
  - Hygieneschulung: fällig 12 Monate nach der letzten (Vorgabe nach HACCP-Konzept, eine Konstante
    mit Quellenkommentar).
  - Für wen (Vorgabe, Inhaber bestätigen): Bereiche **Verkauf und Backstube**; Büro und Fahrer
    können erfasst werden, gelten aber nicht als „offen“.
- API: `GET/POST /api/dienstplan/employees/:id/trainings`, `DELETE …/:trainingId`,
  `GET /api/dienstplan/trainings` (Übersicht aller aktiven Personen mit Status). Nur `inhaber` mit
  persönlicher Sitzung wie der übrige Dienstplan; Fehler mit `message` und `error`; Audit
  „Schulung erfasst/gelöscht“ mit Art und Datum, ohne Namen.
- Oberfläche: Profil-Abschnitt „Schulungen“ (Liste, „Schulung eintragen“, Status je Pflicht mit
  Fälligkeit); Mitarbeiterliste mit Chip „Schulung fällig“ / „überfällig“ / „offen“ (Text, nicht
  nur Farbe); Druckansicht „Schulungsnachweis“ (A4, wer, was, wann, Stand) für den Ordner und die
  Lebensmittelkontrolle, immer hell.
- `docs/domains/dienstplan.md`, `docs/api/dienstplan.md` nachziehen.

**Nicht-Ziel:** Erinnerung per Telegram/E-Mail, Upload der Bescheinigungen, Schulungsinhalte,
eigene Rolle für Personalthemen (offene Frage, ob jemand aus dem Büro diese Seite sehen soll).

## Abnahme

- [x] Unit-Tests `trainingStatus` (erfundene Vera): IfSG-Belehrung 10.01.2025 → fällig
      10.01.2027, am 15.11.2026 `bald`, am 11.01.2027 `ueberfaellig`; nichts erfasst → `offen`;
      Hygieneschulung vor 13 Monaten → `ueberfaellig`; Erstbelehrung 4 Monate vor Eintritt →
      Hinweis.
- [x] Unit-Test: Person im Bereich Büro ohne Eintrag → nicht `offen`.
- [x] Integrationstests für die Routen inkl. 400 (Art unbekannt, Datum in der Zukunft), 403 (andere
      Rolle, PIN-Station), 404; Audit ohne Namen.
- [x] Komponenten-Test Profil und Liste; Druckansicht zeigt alle aktiven Personen.
- [x] `npx nx test bakery-api`, `npx nx test bakery-management`, Lint, Typprüfung grün; nur
      erfundene Personen.

Lokal: gezielte Jest-Läufe für API und Verwaltung, Lint, beide Typprüfungen und die neue
Playwright-Spec `management-schulungen.spec.ts` (Chromium + Pixel 5) grün; die vollständigen
Läufe macht CI. Büro und Fahrer: erfasste Schulungen zeigen ihre Fälligkeit, eine fehlende ist
dort nie `offen` (`required: false`).
