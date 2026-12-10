---
id: TASK-067
title: Personalsteuerung D2 - Lohn-Detail je Person und Lohnvorschau zum Drucken
slug: lohn-detail-und-lohnvorschau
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
  - TASK-066
due_date: ''
created: 2026-12-03
updated: 2026-12-10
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
  Anzeigename, Monat, Posten, Parameterstand und Lohnsteuermethode bzw. Grund für offene Lohnsteuer,
  „Erstellt am …“. PDF nur über den Druckdialog des Browsers; **keine Datei auf der Box**.
- Brutto, Netto, Auszahlung und Arbeitgeberkosten der erfassten Abrechnung daneben anzeigen.
  Die Abweichungsbewertung folgt mit TASK-071.

## Abnahme

- [x] Jest für Detailseite und Druckdokument (Stempel „keine Lohnabrechnung“ immer da).
- [x] `page.pdf()`-Probe lokal mit Seed-Daten: eine Seite A4, Fußzeile; kein echtes PDF im Repo.
- [x] Ohne Merkmale: Netto „offen“ auch im Druck, mit Grund.

## Ergebnis

Das Lohnjournal verlinkt den Namen mit dem gewählten Monat. Das Detail zeigt den ganzen
geplanten Monat und übernimmt die Vergleichsbeträge der erfassten Abrechnung. Fehlende
Abrechnungsbeträge bleiben offen. Ob für den laufenden Monat zusätzlich „Bis heute“
angeboten werden soll, steht als [P28](../../../docs/offene-fragen.md#personalsteuerung)
zur Entscheidung.

Mit Playwright und synthetischen Daten geprüft: Der Lohnreiter bleibt aktiv, die Monatspfeile
ändern die URL. Je eine A4-Seite mit „Erstellt am …“ und „Seite 1 von 1“ für PAP 2026,
fehlende Steuer- und SV-Merkmale sowie offene Lohnsteuer 2027.
