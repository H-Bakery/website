---
id: TASK-069
title: Personalsteuerung D4 - Szenarien („Was wäre, wenn …“)
slug: lohn-szenarien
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
  - TASK-068
  - TASK-057
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung D4 - Szenarien („Was wäre, wenn …“)

## Kontext

Konzept Abschnitt 7.4. „Was kostet es, wenn Vera 5 Stunden mehr arbeitet?“, „… wenn Bernd einen
Tankgutschein über 50 € bekommt?“, „… wenn der Grundlohn für alle um 0,50 € steigt?“

## Umfang

- Stundenmodell: ändert das Szenario Wochenstunden, gelten Monatsstunden = Wochenstunden ×
  Öffnungstage des Monats ÷ offene Wochentage (wie das Soll); Zuschlagsminuten im Verhältnis des
  Plans (ohne Plan keine Zuschläge, beschriftet). Andere Änderungen rechnen auf dem Plan des Monats.
- Kern: `scenario({ base, changes })` - Änderungen am Vertragsstand (Wochenstunden, Grundlohn,
  Stufe, Zuschlagsprofil, Sachbezug, Steuerklasse) auf einen Monat anwenden und mit dem Plan
  vergleichen: Δ Brutto, Δ Netto, Δ AG-Kosten je Monat und × 12, Wechsel Minijob/Midijob,
  Mindestlohn, Hinweis „Gehaltsumwandlung“ (TASK-060). Grundlohn-Szenario für alle Personen mit
  `wage_mode = grundlohn`.
- API `POST /api/dienstplan/lohn/szenario` (speichert nichts, kein Audit).
- Oberfläche im Rechner: Reiter „Szenario“, Person + Monat, Änderungen als Chips, Ergebnis neben
  dem Plan; „Als Vertragsstand übernehmen“ öffnet den Dialog aus TASK-057 vorausgefüllt.

## Abnahme

- [ ] Tests: +5 h/Woche bei Teilzeit; +50 € Gutschein (Netto +50 €, AG-Kosten +50 €, keine SV);
      Grundlohn +0,50 € für drei erfundene Personen; Szenario schiebt Minijob über die Grenze.
- [ ] Jest der Szenario-Ansicht.
