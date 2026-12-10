---
id: TASK-079
title: Minijob-Grenze über das Jahr prüfen (saisonale Stunden, zweiter Minijob)
slug: minijob-jahresprognose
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
  - TASK-056
  - TASK-057
due_date: ''
created: 2026-12-04
updated: 2026-12-09
---

# Minijob-Grenze über das Jahr prüfen (saisonale Stunden, zweiter Minijob)

## Kontext

Aus dem Mitarbeitergespräch vom 03.12.2026: Eine Minijobberin arbeitet im Winterhalbjahr deutlich
mehr Stunden als im Sommer, weil sie im Sommer noch einen zweiten Minijob bei einem anderen
Arbeitgeber hat und beide zusammen unter der Grenze bleiben müssen (vom Steuerberater zu
bestätigen).

- Den **Wechsel der Wochenstunden** bilden die Vertragsstände mit „gültig ab“ ab (TASK-056 Kern,
  TASK-057 Oberfläche): je Saison ein Stand. Das ist dort schon vollständig beschrieben und wird
  hier nicht wiederholt.
- **Neu ist die Prüfung:** Die App warnt heute je Monat, wenn die geplanten Lohnkosten über der
  Minijob-Grenze liegen (`minijobCheck`, `MINIJOB_LIMIT_CENTS` in `vacation.core.js`). Für
  schwankenden Verdienst zählt aber der **vorausschauende Jahresdurchschnitt** (Grenze × 12);
  gelegentliches, nicht vorhersehbares Überschreiten ist in höchstens zwei Monaten im Zeitjahr
  erlaubt (§ 8 Abs. 1b SGB IV). Mehrere Minijobs werden **zusammengerechnet** (§ 8 Abs. 2
  SGB IV). Konzept: [`docs/domains/personalsteuerung.md`](../../../docs/domains/personalsteuerung.md)
  Abschnitt 5.5 („Prognose des Jahresverdiensts aus Vertragsstand und Plan gegen die Grenze,
  Monatswerte als Hinweis“). Die rechtliche Bewertung bleibt beim Steuerberater - die App rechnet
  nur vor.

## Umfang

- Kern (`vacation.core.js`, nach TASK-061 mit der Grenze aus `lohn-parameter.core.js`):
  `minijobYearForecast({ year, contracts, shifts, otherMinijobCents, today })` →
  je Monat `{ month, source: 'ist-plan' | 'plan' | 'vertrag', earningsCents }`, Summe, Jahresgrenze
  (= Monatsgrenze × 12), `overLimit`, `monthsOver` (Monate über der Monatsgrenze).
  - Monate mit Schichten: geplante Lohnkosten wie heute (`wageCost`).
  - Laufender und künftige Monate ohne Minijob-Schichten: aus dem dann gültigen Vertragsstand,
    Wochenstunden × 13/3 × Stundenlohn, als „nach Vertrag“ beschriftet.
  - Fehlt an einem Beschäftigungstag der Vertragsstand, bleiben Monat und Jahressumme offen.
    Dasselbe gilt bei fehlendem Stundenlohn oder für vergangene Monate ohne Minijob-Schichten.
  - Vorgabe Zeitraum: **Kalenderjahr** (vorläufig, Inhaber/Steuerberater bestätigen).
- **Anderer Minijob:** optionales Feld am Vertragsstand „Verdienst aus anderem Minijob, wird
  zusammengerechnet (€/Monat, Angabe der Person)“, leer = nicht angegeben. Es zählt in Monats- und
  Jahresprüfung mit und steht in der Prüfung getrennt („davon anderer Minijob“). Personendaten:
  nur Inhaber, Audit ohne Betrag, nie in `hq`.
- Oberfläche (Profil und Hinweis über der Stundenübersicht): „Minijob-Grenze im Jahr: 6.800 € von
  7.236 € (Prognose)“ mit den Monaten als kleine Tabelle; die heutige Monatswarnung bleibt, heißt
  aber „Monat über der Grenze - im Jahresschnitt noch darunter“, wenn die Jahresprognose passt.
  Mehr als zwei Monate über der Monatsgrenze → zusätzlicher Hinweis „mit dem Steuerberater
  klären“. (i)-Erklärung in `src/lib/dienstplanInfo.ts`.
- `docs/domains/dienstplan.md` und `docs/domains/personalsteuerung.md` nachziehen.

**Nicht-Ziel:** Entscheidung, ob ein Minijob vorliegt (macht der Steuerberater), Hauptbeschäftigung
plus Minijob, kurzfristige Beschäftigung, Midijob.

## Abnahme

- [x] Unit-Test (erfundene Mia, 2026, Grenze 603 €, 14,00 €/h): Jan-März und Okt-Dez 10 h/Woche,
      Apr-Sept 2 h/Woche (Vertragsstände), im Januar Schichten mit 650 € Lohnkosten → Januar über
      der Monatsgrenze, Jahresprognose unter 7.236 € → Monatshinweis „im Jahresschnitt noch
      darunter“, kein Jahresalarm.
- [x] Unit-Test: dieselbe Person mit 600 €/Monat anderem Minijob in den Ständen Apr-Sept →
      Sommermonate werden zusammengerechnet, Jahresprognose über 7.236 € → Alarm, „davon anderer
      Minijob“ getrennt ausgewiesen.
- [x] Unit-Test: ein Monat ohne Stundenlohn → Summe „offen“, nie 0; künftiger Monat ohne Schichten
      → `source: 'vertrag'`.
- [x] Integrationstest: Feld „anderer Minijob“ speichern/lesen nur als Inhaber (403 sonst), Audit
      ohne Betrag.
- [x] Gezielte Jest-Suites für `bakery-api` (361 Tests) und `bakery-management` (148 Tests),
      Typprüfung und Formatprüfung erfolgreich. Nx-Lint für die Verwaltung und direkter ESLint
      für die geänderten API-Dateien ohne Fehler. Testdaten verwenden erfundene Personen und Beträge.

## Ergebnis

- **Anderer Minijob:** Der Betrag steht im vorhandenen Steuer- und SV-Merkmal
  `employee_tax_profiles.other_minijob_cents` aus TASK-064. Der Verlauf mit „Gültig ab“ bildet
  auch saisonale Beträge ab und verwendet die bestehenden Inhaberrechte und das Audit ohne
  Merkmalswerte. Monatsprüfung und Jahresprognose lesen dadurch denselben Betrag.
- Stundenübersicht und Profil zeigen die Prognose mit Quelle und anderem Verdienst je Monat.
  Das Profil zeigt das laufende Kalenderjahr, die Stundenübersicht das Jahr des gewählten Monats.
- Seit TASK-065 übernimmt die Prognose für Monate mit Minijob-Schichten den Monatsverdienst
  aus der Lohnschätzung einschließlich Abwesenheiten, Feiertagslohn und Überstundenwahl.
- Seit dem Review von PR #239 nennt die Monatstabelle fehlende Vertragsstände und fehlende
  Minijob-Schichten in vergangenen Monaten. Bei offenem Nebenverdienst ergänzt der
  Monatshinweis „nach den bekannten Angaben“.
- Vorläufig gilt das Kalenderjahr. Der Inhaber klärt den Zeitraum mit dem Steuerberater.
  [Offene Frage P25](../../../docs/offene-fragen.md#personalsteuerung)
