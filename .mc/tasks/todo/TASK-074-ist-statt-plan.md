---
id: TASK-074
title: Personalsteuerung F2 - Ist statt Plan im Monat, Vergleich Plan ↔ Ist
slug: ist-statt-plan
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
  - TASK-073
  - TASK-065
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung F2 - Ist statt Plan im Monat, Vergleich Plan ↔ Ist

## Kontext

Konzept Abschnitt 9. Sobald Ist-Zeiten da sind, rechnet die Lohnschätzung mit Ist statt Plan.

## Umfang

- „Monat abschließen“ (Inhaber): nur wenn jede Schicht/jeder Tag eine Ist-Zeit oder eine
  Abwesenheit hat, sonst Liste der Lücken. Abgeschlossener Monat → `monthPayroll` mit Ist-Zeiten
  (Zeitfenster und Zuschläge aus den Zeitstempeln, Pause wie erfasst).
- „Stunden & Lohn“ zeigt Plan ↔ Ist je Person (Stunden, Nachtminuten, Δ Lohn).
- Wieder öffnen möglich (Audit „Monat geöffnet“).

## Abnahme

- [ ] Core-Tests: Ist über Mitternacht mit 40-%-Fenster; Ist kürzer als Plan; Lücke verhindert
      Abschluss.
- [ ] Jest der Plan-↔-Ist-Ansicht; erfundene Zeiten.
