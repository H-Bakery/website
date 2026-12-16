---
id: TASK-098
title: Kassenpflege-Liste - Abweichungen zwischen Sortiment (hq) und Kasse finden
slug: kassenpflege-liste
status: done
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
updated: 2026-12-16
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

## Umsetzung

- hq (H-Bakery/hq PR #67): `data/reports/scripts/kassenpflege.py` (+ `--json`, Tests mit synthetischen
  Abschlüssen und Temp-git-Repo). Zuordnung: die bestehende `config/plu-produkte.yaml` (kein zweite
  Tabelle), neu das optionale Feld `stueck` für Packungstasten.
- API: `GET /api/kassenpflege` (inhaber), `PUT`/`DELETE /api/kassenpflege/erledigt/:key`
  (persönliche Sitzung, Audit), Tabelle `kassenpflege_erledigt`. Die API ruft das Skript im hq-Klon auf.
- Verwaltung: Seite „Kassenpflege“ (Sortiment), Punkte abhaken, „Erledigt“ mit Datum und Person,
  Punkt kommt wieder, wenn sich der Wert ändert. Doku: `docs/domains/kassenpflege.md`.
- Bewusst nicht: Schreiben in die Kasse; Hinweis „Kassenpflege offen“ auf „Heute“; Ausblenden der
  Getränke-Hinweise.
- Offene Fragen: siehe PR.
