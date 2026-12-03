---
id: TASK-072
title: Personalsteuerung E3 - Import Lohnjournal (CSV, dann PDF)
slug: import-lohnjournal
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
  - TASK-070
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung E3 - Import Lohnjournal (CSV, dann PDF)

## Kontext

Konzept Abschnitt 8.2. Wartet auf **P8**: Welches Programm nutzt der Steuerberater (DATEV LODAS /
Lohn und Gehalt o. a.), kann er monatlich ein Lohnjournal oder eine Zahlungsliste als CSV
liefern? Ohne ein echtes Beispiel (lokal angesehen, nie ins Repo) wird kein Parser geraten.

## Umfang

- **CSV zuerst:** Upload im Formular aus TASK-070, Spaltenzuordnung einmal festlegen und
  speichern (Box-DB), Personen über „Personalnummer beim Steuerberater → Mitarbeiter“ (Box-DB)
  verknüpfen, Vorschau mit Prüfhinweisen, erst „Übernehmen“ schreibt `payroll_statements`
  (`source: 'csv'`). Datei wird nach dem Einlesen nicht aufbewahrt.
- **PDF danach** (eigener PR, falls nötig): Text über `pdftotext` (auf der Box vorhanden), Parser
  für das Layout des Steuerberaters; unlesbare Felder bleiben leer.
- Tests mit einem **nachgebauten, erfundenen** Beispiel im Layout des echten Exports.

## Abnahme

- [ ] Import eines erfundenen Lohnjournals mit drei Personen: Vorschau, Zuordnung, Übernahme,
      zweiter Import desselben Monats überschreibt nur nach Bestätigung.
- [ ] Unbekannte Personalnummer → Zeile bleibt in der Vorschau „nicht zugeordnet“.
- [ ] Keine Datei bleibt auf der Box; Audit ohne Zahlen.
