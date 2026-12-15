---
id: TASK-098
title: Kassenpflege-Liste - Abweichungen zwischen Sortiment (hq) und Kasse finden
slug: kassenpflege-liste
status: todo
priority: 3
owner: ''
projects: []
customers: []
tags:
  - kasse
  - produkte
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# Kassenpflege-Liste

## Kontext

Inhaber, 2026-12-15: „Kassensync“ muss nicht automatisch sein. Gemeint ist eine **Aufgabe für die
Woche**: im Kassensystem einloggen, Preise anpassen, neue Artikel anlegen. Langfristig: „Wir ersetzen
früher oder später das Kassensystem“ (Recherche: TASK-099).

## Umfang

- Skript in hq (`data/reports/scripts/`), das die Artikel und Preise der letzten Kassenabschlüsse
  (aus `converted/`) mit dem Sortiment in hq vergleicht:
  - Preis in der Kasse ≠ Preis in hq,
  - Artikel in hq (verkaufbar) fehlt in der Kasse,
  - Artikel in der Kasse ohne Gegenstück in hq (Zuordnung über Name/PLU, Zuordnungstabelle in hq),
  - in hq diese Woche geändert (Git) und in der Kasse noch alt.
- Ausgabe als kurze Liste „Bitte in der Kasse ändern: …“, verwendet im Montagsplan an den Inhaber
  (TASK-097) und als Seite/Karte in der Verwaltung („Kassenpflege“, abhaken mit Datum).
- Nur lesen - nichts wird in die Kasse geschrieben.

## Fertig, wenn

- Skript mit Tests gegen synthetische Abschlüsse, Zuordnungstabelle, Abhaken in der Verwaltung.
