---
id: TASK-062
title: Personalsteuerung C2 - Lohnsteuer nach dem PAP 2026 (Generator und Tests)
slug: lohnsteuer-pap-2026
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
depends_on: []
due_date: ''
created: 2026-12-03
updated: 2026-12-09
---

# Personalsteuerung C2 - Lohnsteuer nach dem PAP 2026 (Generator und Tests)

## Kontext

Konzept Abschnitt 6.2. Die Lohnsteuer wird nicht nachgebaut, sondern aus dem
**Programmablaufplan (PAP)** des BMF für die maschinelle Lohnsteuerberechnung übersetzt. Der BMF
veröffentlicht ihn mit Pseudocode (XML) auf der Schnittstellenseite des Lohnsteuerrechners
(Quellen im Konzept, Abschnitt 3).

## Umfang

- `tools/lohnsteuer/generate.mjs` (nur Entwicklungszeit, kein Laufzeitpaket): liest den
  XML-Pseudocode des Jahres und schreibt `apps/bakery-api/src/services/lohnsteuer-2026.core.js`
  (dependency-freies CommonJS, eigene kleine Dezimal-/Rundungshilfe für die BigDecimal-Schritte
  des PAP). Die erzeugte Datei wird eingecheckt; der Kopf nennt Quelle, Version und Datum.
- Export `lohnsteuer2026(input)` mit den Eingaben des PAP (LZZ, RE4, STKL, f, af, ZKF, R, KVZ, PVZ,
  PVA, PKV, KRV, ALTER1, LZZFREIB …) und Ausgaben (LSTLZZ, SOLZLZZ, BK); dünne Hülle
  `wageTax({ year, monthlyTaxGrossCents, employment, profile, params })` in `lohn.core.js` mit Kirchensteuer 9 %
  (Saarland) auf BK und `unsupported` für nicht abgedeckte Fälle.
- Tests: die **Prüftabelle** im PAP-PDF 2026 (Jahreslohnsteuer je Steuerklasse, S. 39-40) und
  **20-30 erfundene Monatsfälle**, deren Sollwerte mit dem BMF-Lohnsteuerrechner 2026 ermittelt
  wurden (Fixture mit Datum, Rechner-Version, Eingaben). Die externe Schnittstelle des Rechners ist
  nur für Programmtests freigegeben: höchstens ein Skript zum Erzeugen der Fixture, nie ein Aufruf
  aus App oder CI.
- Seit 2026 ohne Mindestvorsorgepauschale (KV/PV mit tatsächlichen Sätzen, AV-Teil) - die
  Merkmale aus TASK-064 gehen direkt in den PAP.
- Kein zweiter Rechenweg, keine Tabellen-Näherung.

## Abnahme

- [x] Alle Fixture-Fälle centgenau (Steuerklassen I-VI, Faktor, Kinder, Kirche, über BBG,
      Minijob individuell, Midijob).
- [x] Neu-Erzeugen aus derselben XML ergibt eine identische Datei (Test oder npm-Skript).
- [x] PR nennt die XML-Quelle; keine neue Abhängigkeit.
