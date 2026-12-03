---
id: TASK-073
title: Personalsteuerung F1 - Stechuhr an der PIN-Station (Ist-Stunden)
slug: stechuhr-pin-station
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
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung F1 - Stechuhr an der PIN-Station (Ist-Stunden)

## Kontext

Konzept Abschnitt 9. Arbeitszeit muss erfasst werden (BAG 13.09.2022, 1 ABR 22/21; § 17 MiLoG für
Minijobs; § 16 Abs. 2 ArbZG). Der Plan ist keine Erfassung. Wartet auf **P17** (wann, welches
Gerät, Information der Beschäftigten nach Art. 13 DSGVO).

## Umfang

- Migration `time_entries` (Konzept 4.7), Zeitstempel (über Mitternacht möglich).
- Station: nach der PIN der Person „Kommen“ / „Gehen“ (Person über die Verknüpfung Mitarbeiter ↔
  Login), Pause beim „Gehen“ in Minuten (Vorgabe); die Person sieht nur ihren heutigen Stand,
  keine Beträge, keine anderen Personen. Doppeltes „Kommen“ → Hinweis statt zweiter Buchung.
- Inhaber (persönliche Sitzung): Tagesliste, Nachtrag/Korrektur mit Pflichtgrund; Audit
  „Zeit nachgetragen“, ohne Zeiten.
- Aufbewahrung zwei Jahre, danach löschen (geplanter Job; Vorgabe).
- Rechte: eine **eigene Stations-Route** (nicht unter dem Inhaber-Router `/api/dienstplan`), die
  nur für den angemeldeten Login und den mit ihm verknüpften Mitarbeiter bucht; ohne Verknüpfung
  403 mit Hinweis „Bitte beim Inhaber verknüpfen lassen“, der Inhaber trägt nach. `roles.ts` und
  `roles.spec.ts` entsprechend.

## Abnahme

- [ ] Integrationstests: Kommen/Gehen, über Mitternacht, doppelt, fremde Person (403), Nachtrag
      ohne Grund (400), Löschung nach Frist.
- [ ] E2E an einer Test-Station mit erfundener Person.
- [ ] Datenschutz-Hinweis für die Beschäftigten als Text vorbereitet (in `hq`, nicht hier).
