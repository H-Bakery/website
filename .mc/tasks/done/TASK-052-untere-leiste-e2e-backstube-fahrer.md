---
id: TASK-052
title: Untere Leiste - E2E-Test auch für Backstube und Fahrer
slug: untere-leiste-e2e-backstube-fahrer
status: done
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - navigation
  - e2e
  - test
sprint: ''
depends_on:
  - TASK-050
due_date: ''
created: 2026-12-02
updated: 2026-12-09
---

# Untere Leiste - E2E-Test auch für Backstube und Fahrer

## Kontext

TASK-050 (#204) hat unter 900 px eine untere Leiste je Rolle eingeführt (`BOTTOM_NAV` neben
`ROLE_ACCESS`). Playwright prüft sie in
`apps/bakery-management-e2e/src/management-bottom-navigation.spec.ts` bei 390, 820 und 1180 px in
hell und dunkel - aber **nur für Inhaber und Verkauf**. Backstube und Fahrer sind nur per Jest
geprüft; die Abnahme von TASK-050 nennt als Grund „kein E2E-Konto“.

Stand im Code (02.12.2026): Das Global Setup (`apps/bakery-management-e2e/src/login.ts`,
`issueSessions()`) legt schon `e2e.backstube` (Sitzung `backstube`) an. Ein Fahrer-Konto fehlt;
der Typ `PilotRole` kennt `fahrer` bereits.

Ziele laut [`docs/domains/verwaltung.md`](../../../docs/domains/verwaltung.md) (N3):

| Rolle                           | Untere Leiste                        |
| ------------------------------- | ------------------------------------ |
| Backstube und Backstubenleitung | Backzettel · Backstube-Tablet · Menü |
| Fahrer                          | Abholliste · Vorbestellungen · Menü  |

## Umfang

- Global Setup: ein synthetisches Konto `e2e.fahrer` mit Rolle `fahrer` anlegen (wie
  `e2e.backstube` über `POST /api/users`) und als Sitzung `fahrer` ausgeben.
- `management-bottom-navigation.spec.ts`: Einträge für `backstube` und `fahrer` mit ihren Zielen und
  sichtbaren Gruppen. Startseite je Rolle beachten (Fahrer startet in der Abholliste, nicht auf
  „Heute“) - die feste Erwartung „Überschrift Heute“ wird je Rolle konfigurierbar.
- Keine Änderung an der App.

## Abnahme

- [x] Die Spec läuft für Inhaber, Verkauf, Backstube und Fahrer bei 360, 390, 820 und 1180 px, hell und
      dunkel, ohne waagrechtes Scrollen; Touch-Ziele ≥ 48 px wie bisher.
- [x] Die Beschriftungen der Leiste stimmen je Rolle mit der Tabelle oben überein.
- [x] `npx nx e2e bakery-management-e2e` CI grün (gegen die gebaute App); lokal siehe unten; keine
      anderen Specs werden langsamer oder rot, weil sich eine neue Sitzung mit bestehenden beißt.
- [x] Der Satz „Fahrer und Backstube sind per Jest geprüft (kein E2E-Konto)“ in der Abnahme von
      TASK-050 bekommt einen Verweis auf diesen Task.
- [x] Nur synthetische Konten und Daten.

Lokal (09.12.2026): `management-bottom-navigation.spec.ts` 18/18 grün (Chromium + Pixel 5), das
Global Setup legt `e2e.fahrer` idempotent an (409 bei Wiederverwendung). Die übrige Suite lief lokal
mit dem Dev-Server grün bis auf `management-rezepte.spec.ts` (Rezeptliste lädt im Dev-Server nicht
rechtzeitig, betrifft keine Sitzung dieses Tasks); maßgeblich ist der CI-Lauf gegen die gebaute App.
