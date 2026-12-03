---
id: TASK-054
title: Backzettel - Reiter „Tage · Grundmengen“ statt Schaltfläche
slug: backzettel-reiter-tage-grundmengen
status: backlog
priority: 4
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - navigation
  - backzettel
sprint: ''
depends_on:
  - TASK-050
due_date: ''
created: 2026-12-02
updated: 2026-12-02
---

# Backzettel - Reiter „Tage · Grundmengen“ statt Schaltfläche

## Kontext

Das vom Inhaber am 29.11.2026 freigegebene Konzept
([`docs/konzepte/navigation-verwaltung.md`](../../../docs/konzepte/navigation-verwaltung.md)) sieht
für **Backen › Backzettel** die Reiter **Tage · Grundmengen** vor. TASK-050 hat das als optionale
Folgearbeit zurückgestellt; heute führt auf `/admin/backzettel` die Schaltfläche **Grundmengen**
(`BackzettelOverviewClient.tsx`, `showGrundmengen`) zur Pflege.

Das Muster gibt es schon viermal: `SectionTabs` mit einer Liste in
`apps/bakery-management/src/app/admin/navigationTabs.ts` und einem kleinen `…PageLayout`
(Finanzen, Kasse, Rest & Abgleich, Vorbestellungen). `SectionTabs` filtert nach Rolle und
Pilotmodus und blendet die Leiste aus, wenn weniger als zwei Reiter erlaubt sind - der Verkauf
(liest den Backzettel, darf Grundmengen nicht öffnen) sieht also keine Reiterleiste.

## Umfang

- `BACKZETTEL_TABS`: **Tage** (`/admin/backzettel`, inklusive Tagesseite `/[datum]` und Backliste
  `/[datum]/backen`) und **Grundmengen** (`/admin/backzettel/grundmengen`).
- Reiter auf Übersicht, Tagesseite und Grundmengen; die Schaltfläche „Grundmengen“ entfällt dort, wo
  der Reiter sie ersetzt.
- Druckansichten bleiben unverändert (Reiter sind im Druck ausgeblendet).
- `/backstube` (Backstube-Tablet) bleibt unberührt.
- `docs/domains/verwaltung.md` (Absatz „Backzettel führt über die Schaltfläche Grundmengen …“) und
  `spickzettel.ts`/`docs/onboarding.md`, falls sie die Schaltfläche nennen.

**Nicht-Ziel:** Adressen, Rechte, Backzettel-Logik.

## Abnahme

- [ ] Inhaber, Backstube und Backstubenleitung sehen auf Übersicht, Tagesseite und Grundmengen die
      Reiter „Tage · Grundmengen“, der passende Reiter ist mit `aria-current` markiert, der
      Menüeintrag „Backzettel“ bleibt markiert.
- [ ] Der Verkauf sieht keine Reiterleiste und keinen Weg zu den Grundmengen (wie heute).
- [ ] Ausdruck von Tag, Backliste und Grundmengen unverändert.
- [ ] Jest (Reiter je Rolle) und die bestehenden Backzettel-Specs grün.
- [ ] Nur synthetische Daten in Tests und Bildschirmfotos.

## Offene Frage an den Inhaber

C1 (in [`docs/offene-fragen.md`](../../../docs/offene-fragen.md#sprint-dezember---vorbereitung)):
Während der Weihnachtszeit (Freeze M3 bis 24.12.) oder erst im Januar? Die Backstube arbeitet gerade
täglich mit dem Backzettel.
