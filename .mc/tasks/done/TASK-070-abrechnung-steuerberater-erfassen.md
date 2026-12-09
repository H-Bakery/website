---
id: TASK-070
title: Personalsteuerung E1 - Abrechnung des Steuerberaters von Hand erfassen
slug: abrechnung-steuerberater-erfassen
status: done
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
  - TASK-055
due_date: ''
created: 2026-12-03
updated: 2026-12-09
---

# Personalsteuerung E1 - Abrechnung des Steuerberaters von Hand erfassen

## Kontext

Konzept Abschnitte 4.5 und 8.2. Die offizielle Abrechnung macht der Steuerberater; der Inhaber hat
Gehaltszettel einiger Beschäftigter. Erst von Hand erfassen - das prüft früh, ob der Rechenkern
stimmt, und braucht kein Importformat. Offene Fragen P8, P9.

## Umfang

- Migration `payroll_statements` (Felder wie Konzept 4.5, Sachbezug getrennt in
  `meal_benefit_cents` - Verpflegung, steuer-/SV-pflichtig - und `benefit_cents` - mit Freigrenze -, alle optional außer Person, Monat,
  `source`), eindeutig je Person und Monat.
- Kern: `checkStatement(s)` → Hinweise (Netto ≠ Brutto − Steuern − SV-AN ± 1 €, Auszahlung ≠
  Netto − Abzüge, AG-Summe ≠ Summe der AG-Posten). Leer heißt „nicht ausgewiesen“, nie 0.
- API `GET /api/dienstplan/abrechnung?monat=`, `PUT …/:employeeId/:month`, `DELETE`; `no-store`,
  Bodies nicht loggen; Audit „Abrechnung 01/2027 erfasst/geändert/gelöscht“ ohne Zahlen.
- Oberfläche im Reiter „Stunden & Lohn“: „Abrechnung erfassen“ für den Monat - je Person ein
  Formular in der Reihenfolge eines Gehaltszettels (Pflicht: Brutto, Netto, Auszahlung), am Handy
  Schritt für Schritt; erfasste Monate erkennbar.
- **Kein Upload des Gehaltszettels** in dieser Stufe (Vorgabe P9).

## Abnahme

- [x] Integrationstests: erfassen, ändern, löschen, Prüfhinweise, 403 an der Station.
- [x] Audit ohne Beträge (Test liest `audit_log.data`).
- [x] Jest des Formulars; nur erfundene Gehaltszettel.

## Ergebnis

- Manuelle Abrechnung je Person und Monat im Reiter „Stunden & Lohn“, am Handy mit
  einem Schritt pro Person. Der Dialog zeigt die Prüfhinweise und das Monatsprotokoll.
- Migration und API erhalten leere Felder als `null`. Erfassung und Löschung werden gemeinsam
  mit dem Audit-Eintrag gespeichert.
- `statementsForMonths` und `statementTotals` liefern die Grundlage für TASK-071.
  Das Schema erlaubt unvollständige Abrechnungen aus dem späteren Import (TASK-072).
- Die Fragen P8, P9 und P23 sind in [offene-fragen.md](../../../docs/offene-fragen.md#personalsteuerung)
  festgehalten.
