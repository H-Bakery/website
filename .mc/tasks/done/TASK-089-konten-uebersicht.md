---
id: TASK-089
title: Kontenübersicht und Kontofilter in der Buchungsliste
slug: konten-uebersicht
status: done
priority: 3
owner: ''
projects: []
customers: []
tags:
  - finanzen
  - bank
sprint: ''
depends_on:
  - TASK-088
due_date: ''
created: 2026-12-13
updated: 2026-12-13
---

# Kontenübersicht und Kontofilter in der Buchungsliste

## Ziel

Der Inhaber sieht die zuletzt gemeldeten Kontostände aller Geschäftskonten mit Verlauf
und kann direkt zu den Buchungen eines einzelnen Kontos wechseln.

## Akzeptanzkriterien

- [x] Der Reiter „Konten“ zeigt pro Konto Stand, Standsdatum, Hinweise bei Überziehung,
      veralteten Daten und Abweichungen sowie einen Gesamtstand bei vollständigen Angaben.
- [x] Jahreswahl, Monatsübersichten und Tagesverlauf verwenden die exportierte Historie und
      importierten Buchungen. Interne Umbuchungen werden separat ausgewiesen.
- [x] Der Kontofilter steht als `konto` in der Adresse der Buchungsliste und lässt sich zurücksetzen.
- [x] Die Kontendaten sind nur mit persönlicher Inhaber-Sitzung abrufbar. Fehlende Daten
      erscheinen mit Grund und fehlende gemeldete Kontostände bleiben offen.
- [x] Core, API-Routen, Zugriff und Oberfläche sind mit synthetischen Daten geprüft und dokumentiert.

## Umsetzung

`GET /api/finance/accounts?year=JJJJ` liest den Kontostandexport und die vorhandenen
Monatsdateien der Buchungen. Der Finanz-Core liefert geprüfte Aggregate ohne Kontonummern,
Quelldateien oder Einzelbuchungsdaten. Der neue Reiter nutzt dieselben Kontobezeichnungen
und Abzeichen wie die Buchungsliste. Beim laufenden Jahr steht zusätzlich der aktuelle Monat
auf den Kontokarten.

[Fachregeln](../../../docs/domains/finanzen.md#konten-adminfinancekonten-task-089)
