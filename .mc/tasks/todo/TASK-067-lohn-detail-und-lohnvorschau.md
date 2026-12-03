---
id: TASK-067
title: Personalsteuerung D2 - Lohn-Detail je Person und Lohnvorschau zum Drucken
slug: lohn-detail-und-lohnvorschau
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
  - TASK-066
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung D2 - Lohn-Detail je Person und Lohnvorschau zum Drucken

## Kontext

Konzept Abschnitte 7.2 und 7.3. Der Inhaber will je Person und Monat eine druckbare
**Lohnvorschau** - ausdrücklich keine Lohnabrechnung.

## Umfang

- Seite `/admin/dienstplan/stunden/[id]?monat=` (Reiter „Stunden & Lohn“ bleibt markiert):
  Brutto-Aufbau mit Rechenweg (Stunden je Zeitfenster, Sätze, Zuschlagsteile), Abzüge, Netto,
  Arbeitgeberkosten, Prüfungen, Vertragsstand(e) des Monats; Monat blättern.
- **Lohnvorschau** als eigenes Druckdokument mit den Bausteinen aus `FinancePrint.tsx` (immer im
  DOM, `@page`-Fußzeile, feste Breiten): Kopf „Lohnvorschau - geschätzt - keine Lohnabrechnung“,
  Anzeigename, Monat, Posten, Parameter-Stand („Parameter 2027, Lohnsteuer nach PAP 2027“),
  „Erstellt am …“. PDF nur über den Druckdialog des Browsers; **keine Datei auf der Box**.
- Platz für den Vergleich mit der Abrechnung (gefüllt ab TASK-070/071).

## Abnahme

- [ ] Jest für Detailseite und Druckdokument (Stempel „keine Lohnabrechnung“ immer da).
- [ ] `page.pdf()`-Probe lokal mit Seed-Daten: eine Seite A4, Fußzeile; kein echtes PDF im Repo.
- [ ] Ohne Merkmale: Netto „offen“ auch im Druck, mit Grund.
