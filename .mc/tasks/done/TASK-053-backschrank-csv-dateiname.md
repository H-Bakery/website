---
id: TASK-053
title: Backschrank - CSV-Export heißt noch „partner-report-…“
slug: backschrank-csv-dateiname
status: done
priority: 4
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - verkaufspartner
  - backschrank
  - csv
sprint: ''
depends_on:
  - TASK-050
due_date: ''
created: 2026-12-02
updated: 2026-12-09
---

# Backschrank - CSV-Export heißt noch „partner-report-…“

## Kontext

TASK-050 hat nach Entscheidung N2 „Verkaufspartner“ in **„Backschrank“** umbenannt (Seitenleiste,
Pfadzeile, Titel, Hilfe). Der CSV-Export der Besuchsauswertung heißt aber weiter englisch und nach
dem alten Namen:

- API: `apps/bakery-api/src/routes/partner.routes.ts` setzt
  `partner-report-<slug>-<von>-bis-<bis>.csv` im `Content-Disposition`.
- Verwaltung: `reportCsvFileName()` in `apps/bakery-management/src/lib/partnerApi.ts` als Rückfall,
  wenn der Server keinen Namen nennt (`partner-report-<von>-bis-<bis>.csv`).

Die Adressen (`/admin/partners`, `/api/partners/...`) bleiben, wie in TASK-050 festgelegt.

## Umfang

- Dateiname in API und Rückfall auf die Vorgabe aus Frage B1 umstellen (Vorgabe:
  `backschrank-<slug>-<von>-bis-<bis>.csv`, ohne Slug im Rückfall).
- **Vertragstest:** `apps/bakery-api/tests/contract/partners.contract.test.ts` vergleicht den
  `Content-Disposition` mit der Aufnahme in `tests/contract/recorded/partners.json`. Die Aufnahme
  wird bewusst angepasst (nur dieses Feld) und die Änderung im PR genannt - kein zweiter Server,
  kein neues Mock.
- Specs anpassen (`partnerApi.spec.ts`, API-Tests des Exports).

**Nicht-Ziel:** Inhalt und Spalten der CSV, Routen, Rechte.

## Abnahme

- [x] Der Download auf `/admin/partners/<id>/report` speichert eine Datei mit dem neuen Namen; Inhalt
      byte-gleich wie vorher (BOM, Spalten). Geprüft: Dateiname im Browser-Download
      (`management-smoke.spec.ts`), CSV-Bytes samt BOM über den Vertragstest.
- [x] Vertragstest, API-Jest und `nx test bakery-management` grün (lokal gezielt: Vertragstest,
      Partner-Tests, `partnerApi`; vollständig in CI).
- [x] `grep -rn "partner-report" apps docs` findet nichts mehr außer bewusst historischen Stellen.
- [x] Nur synthetische Daten in Tests.

## Offene Frage an den Inhaber

B1 (in [`docs/offene-fragen.md`](../../../docs/offene-fragen.md#sprint-dezember---vorbereitung)):
Passt der Name, und verlässt sich irgendwo etwas auf den alten Dateinamen (Ordner, Excel-Vorlage,
Steuerberater)?
