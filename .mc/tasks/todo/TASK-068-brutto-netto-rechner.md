---
id: TASK-068
title: Personalsteuerung D3 - Brutto↔Netto-Rechner für Gehaltsgespräche
slug: brutto-netto-rechner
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
  - TASK-065
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung D3 - Brutto↔Netto-Rechner für Gehaltsgespräche

## Kontext

Konzept Abschnitte 6.4 und 7.4. Beschäftigte verhandeln in Netto; der Inhaber braucht schnell das
nötige Brutto, den Stundensatz und die Kosten für den Betrieb.

## Umfang

- Kern: `grossFromNet({ year, targetNetCents, profile, weeklyHours, benefitCents, surcharges })` -
  kleinstes Brutto in Cent mit Netto ≥ Ziel (Intervallhalbierung über `netFromGross`); Ergebnis
  mit erreichtem Netto, Stundensatz (Brutto ÷ Wochenstunden × 3/13), AG-Kosten, Hinweis an
  Sprungstellen (Minijob-Grenze, Übergangsbereich). `netFromGross` = derselbe Weg wie TASK-065.
- API `POST /api/dienstplan/lohn/rechner` (rechnet nur, speichert nichts, kein Audit).
- Seite `/admin/dienstplan/stunden/rechner`: Richtung wählen, Merkmale aus Person übernehmen oder
  als **Annahme** eingeben (steht im Ergebnis), Wochenstunden, Sachbezug, typische Nachtstunden je
  Woche mit Zuschlagsprofil. Ergebnis: Brutto, Netto, Stundensatz, AG-Kosten, „1 € mehr netto
  kostet … €“.

## Abnahme

- [ ] Tests: Hin- und Rückweg (Netto → Brutto → Netto) trifft das Ziel auf den Cent oder
      liegt höchstens 1 Cent darüber; Sprungstelle Minijob/Midijob mit Hinweis.
- [ ] Jest der Seite; erfundene Annahmen; nichts wird gespeichert (Test auf DB-Schreibzugriffe).
