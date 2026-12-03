---
id: TASK-055
title: Dienstplan - Reiter „Plan · Mitarbeiter“ statt Schaltfläche
slug: dienstplan-reiter-plan-mitarbeiter
status: done
priority: 4
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - navigation
  - dienstplan
sprint: ''
depends_on:
  - TASK-050
due_date: ''
created: 2026-12-02
updated: 2026-12-04
---

# Dienstplan - Reiter „Plan · Mitarbeiter“ statt Schaltfläche

## Kontext

Das freigegebene Navigationskonzept
([`docs/konzepte/navigation-verwaltung.md`](../../../docs/konzepte/navigation-verwaltung.md))
sieht für **Büro › Dienstplan** die Reiter **Plan · Mitarbeiter** vor. TASK-050 hat das
zurückgestellt; heute führt die Schaltfläche **Mitarbeiter** in `DienstplanClient.tsx` zur Liste
`/admin/dienstplan/mitarbeiter`, das Profil `/admin/dienstplan/mitarbeiter/[id]` hat einen
Zurück-Link.

Der Dienstplan ist nur für den persönlich angemeldeten Inhaber (`ROLE_ACCESS`,
`PERSONAL_ONLY_ROUTES`); andere Rollen sind nicht betroffen. Muster wie bei TASK-054:
`SectionTabs` + Liste in `navigationTabs.ts` + kleines `…PageLayout`.

## Umfang

- `DIENSTPLAN_TABS`: **Plan** (`/admin/dienstplan`, `match: 'exact'`) und **Mitarbeiter**
  (`/admin/dienstplan/mitarbeiter` samt Profil).
- Reiter auf Plan, Mitarbeiterliste und Profil; die Schaltfläche „Mitarbeiter“ in der Kopfzeile
  entfällt. Der Hinweis „Noch keine Mitarbeiter … Zur Mitarbeiterliste“ im leeren Plan bleibt.
- `docs/domains/verwaltung.md` und `docs/domains/dienstplan.md`, falls sie die Schaltfläche nennen.

**Nicht-Ziel:** Adressen, Rechte, Dienstplan-Logik, Stundenberechnung.

## Abnahme

- [x] Inhaber (persönlich) sieht auf Plan, Liste und Profil die Reiter „Plan · Mitarbeiter“, der
      richtige ist markiert, der Menüeintrag „Dienstplan“ bleibt markiert.
- [x] An der PIN-Station und für andere Rollen bleibt der Dienstplan unerreichbar wie bisher
      (`roles.spec.ts` unverändert grün).
- [x] Jest für die Reiter grün; nur synthetische Mitarbeiter in Tests und Bildschirmfotos.

## Ergebnis

Umgesetzt in PR #209 (`feat/dienstplan-reiter`), auf Wunsch des Inhabers („übersichtlicher, vielleicht
mit Reitern“) über den Umfang hinaus: drei Reiter **Plan · Stunden & Lohn · Mitarbeiter**
(`DIENSTPLAN_TABS`, `DienstplanPageLayout`). „Stunden & Lohn“ ist die neue Seite
`/admin/dienstplan/stunden?monat=JJJJ-MM&bereich=` mit der Monatsübersicht je Person, die vorher
unter dem Kalender stand; die Reiter nehmen Monat und Bereich mit. Der Plan ist entrümpelt
(Stundenspalte nur Plan/Soll/Differenz, Besetzung kompakt mit immer sichtbaren Lücken und
„Details“, KW-Richtwert aufklappbar). Die Schaltfläche „Mitarbeiter“ ist entfallen, der Hinweis im
leeren Plan geblieben. Alle bisherigen Adressen und Rechte unverändert; `roles.spec.ts` grün (um den
neuen Pfad ergänzt), Jest und Playwright (`management-dienstplan.spec.ts`) grün.
