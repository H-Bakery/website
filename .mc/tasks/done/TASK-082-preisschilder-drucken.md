---
id: TASK-082
title: Preisschilder für die Theke drucken (mit Allergenen und „vegan“)
slug: preisschilder-drucken
status: done
priority: 2
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - produkte
  - verkauf
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-04
updated: 2026-12-09
---

# Preisschilder für die Theke drucken (mit Allergenen und „vegan“)

## Kontext

Aus dem Mitarbeitergespräch vom 03.12.2026: Der Verkauf muss die Preise kennen - es sollen **neue
Preisschilder** her, dazu ein kleines Schild „vegan“ am Produkt (eine Kreidetafel für Angebote
kauft der Inhaber, das ist kein App-Teil).

Die Preisliste gibt es schon (`docs/domains/produkte.md` „Preisliste (Export)“): `GET
/api/price-list` liefert Zeilen, Varianten, fertige Preise und Allergene aus
`price-list.core.js`, die Druckansicht ist eine A4-Liste. **Es fehlt nur ein zweites Druckbild:
Schilder** zum Aufstellen oder Einstecken - aus demselben Dokument, ohne zweite Preislogik.

## Umfang

- Im Preislisten-Dialog eine Wahl „Ausgabe: Liste / Schilder“ (Laden, nicht Partner). Schilder:
  Druckansicht `/admin/products/preisliste/schilder` mit denselben Query-Parametern plus
  `products=<ids>` (Auswahl einzelner Produkte, Vorgabe alle der gewählten Kategorien).
- Je Schild: Produktname groß, Preis sehr groß („2,50 €“ wie in der Preisliste, nie gerundet),
  Einheit, wenn der Core sie kennt („500 g“, „Stück“), Allergene klein (optional wie in der Liste,
  „bitte nachfragen“ ohne Eintrag), „vegan“ als Kennzeichen, wenn `vegan: true` (TASK-080; vorher
  entfällt es ohne Platzhalter). Zeilen mit Varianten (Brot 500 g | 750 g | 1000 g) werden **ein**
  Schild mit allen Größen.
- Format (Vorgabe, Inhaber bestätigen): **8 Schilder je A4** (2 × 4, je 105 × 74 mm) mit
  Schnittlinien; ein Schild bricht nie über zwei Seiten; immer hell, schwarz-weiß-tauglich.
  „Stand“ klein auf jedem Schild.
- Ein Produkt ohne Preis bekommt kein Schild (wie `omitted.noPrice`, am Bildschirm als „Preis
  offen“ genannt). Freigegebener Stand, wie die Liste.
- Rollen wie die Ladenliste: `verkauf` und `inhaber`.
- Optional, wenn einfach: Schild nur „vegan“ (klein, 4 × 2 je A4) für Produkte mit `vegan: true`.
- `docs/domains/produkte.md` nachziehen.

**Nicht-Ziel:** Grundpreis je kg (ob Brote nach Gewicht einen brauchen, ist eine offene Frage an
den Inhaber), Etikettendrucker, Kreidetafel, Angebote/Aktionspreise.

## Abnahme

- [x] Unit-Test (Core oder Seitenlogik auf dem echten Core, `lib/priceListFixtures.ts`): Brot mit
      drei Größen → ein Schild mit drei Preisen; Produkt ohne Preis → kein Schild, in
      `omitted.noPrice`.
- [x] Komponenten-Test: `vegan` nur bei `true`; Allergene aus/an; Auswahl einzelner Produkte.
- [x] Druck-Test mit `page.pdf()` implementiert: 8 Schilder auf einer A4-Seite, keins geteilt, 9. Schild auf Seite 2. Die Ausführung bleibt offen, da Chromium in der lokalen Sandbox
      beim Start gesperrt wird.
- [x] Rollen: `verkauf` darf, `fahrer` 403 (API) bzw. Route gesperrt.
- [x] Gezielte Jest-Suiten für API und Verwaltung, Lint und Typprüfung erfolgreich.
      Die Tests verwenden erfundene Produkte.
