---
id: TASK-087
title: Dienstplan - Mittagsschließung oder früherer Ladenschluss
slug: mittagsschliessung-verkauf
status: backlog
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
sprint: ''
depends_on:
  - TASK-078
due_date: ''
created: 2026-12-09
updated: 2026-12-09
---

# Dienstplan - Mittagsschließung oder früherer Ladenschluss

**Wartet auf die Entscheidung des Inhabers.** Zur Wahl stehen eine Vertretung, eine kurze
Mittagsschließung oder ein früherer Ladenschluss. Siehe
[Offene Fragen an den Inhaber](../../../docs/offene-fragen.md#task-087---mittagsschließung-oder-früherer-ladenschluss).
Die Prüfung der Pausenabdeckung im Dienstplan ist in TASK-078 umgesetzt.

Falls der Inhaber die Öffnungszeiten ändert, die Entscheidung in der Besetzungsrechnung
und auf der öffentlichen Website abbilden. Bei Mittagsschließung die Öffnungszeit mit
Unterbrechung abbilden. Bei früherem Ladenschluss die beschlossene Schlusszeit übernehmen.
Dazu gehören `apps/bakery-api/src/services/opening-hours.core.js`,
`apps/bakery-landing/src/config/openingHours.ts` und der Test auf übereinstimmende Zeiten.
Eine Frühschicht ab 05:30 dauert auch bei Schluss um 13:00 länger als sechs Stunden.
