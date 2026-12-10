---
id: TASK-068
title: Personalsteuerung D3 - Brutto↔Netto-Rechner für Gehaltsgespräche
slug: brutto-netto-rechner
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
  - TASK-065
due_date: ''
created: 2026-12-03
updated: 2026-12-09
---

# Personalsteuerung D3 - Brutto↔Netto-Rechner für Gehaltsgespräche

## Kontext

Konzept Abschnitte 6.4 und 7.4. Beschäftigte verhandeln in Netto; der Inhaber braucht schnell das
nötige Brutto, den Stundensatz und die Kosten für den Betrieb.

## Umfang

- Kern: `grossFromNet({ year, targetNetCents, profile, weeklyHours, benefitCents, surcharges })` -
  **je Beschäftigungsart getrennt** (Minijob mit Pauschsteuer, Übergangsbereich, voll
  beitragspflichtig): kleinstes Brutto in Cent innerhalb der Grenzen dieser Art mit Netto ≥ Ziel
  (Intervallhalbierung über den gemeinsamen Nettoweg mit Prüfung von Rundungsstufen); Ergebnis je Art mit erreichtem
  Netto, Stundensatz (Brutto ÷ Wochenstunden × 3/13), AG-Kosten - oder `unreachable`.
  `netFromGross` = derselbe Weg wie TASK-065. Auch hier `netCents` und `payoutCents` getrennt.
- API `POST /api/dienstplan/lohn/rechner` (rechnet nur, speichert nichts, kein Audit).
- Seite `/admin/dienstplan/stunden/rechner`: Richtung wählen, Merkmale aus Person übernehmen oder
  als **Annahme** eingeben (steht im Ergebnis), Wochenstunden, Sachbezug, typische Nachtstunden je
  Woche mit Zuschlagsprofil. Ergebnis: Brutto, Netto, Stundensatz, AG-Kosten, „1 € mehr netto
  kostet … €“.

## Abnahme

- [x] Tests: Hin- und Rückweg (Netto → Brutto → Netto) trifft das Ziel abseits der
      Art-Untergrenzen und ohne Rundungssprung auf den Cent oder liegt höchstens 1 Cent
      darüber. Ein Rundungssprung kann beim kleinsten passenden Brutto mehr als 1 Cent
      Überschuss ergeben. Der Regressionstest für PAP 2026 und Steuerklasse VI prüft den
      Überschuss von 3 Cent und den Hinweis. Ziel knapp über dem Minijob-Netto → Minijob `unreachable`,
      Übergangsbereich mit Ergebnis; Fall, in dem ein höheres Brutto im Übergangsbereich weniger
      Netto bringt als der Minijob.
- [x] Jest der Seite; erfundene Annahmen; nichts wird gespeichert (Test auf DB-Schreibzugriffe).

## Ergebnis

- Der gemeinsame Lohnkern berechnet beide Richtungen mit getrenntem Netto und Auszahlung,
  Beschäftigungsgrenzen, Nachtzuschlägen, Sachbezug und Arbeitgeberkosten.
- Der Rechner steht im Reiter „Stunden & Lohn“ für persönliche Inhabersitzungen zur Verfügung.
  Annahmen bleiben sichtbar. Die API rechnet ohne Schreibvorgang oder Audit.
- P22 bleibt offen. Der pauschal besteuerte Minijob ist 2027 beim Netto berechenbar. Für das
  Nachtzeitfenster gilt die Vorgabe aus P26.
