---
id: TASK-056
title: Personalsteuerung A1 - Vertragsstände mit „gültig ab“ (DB, Kern, API)
slug: vertragsstaende-gueltig-ab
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
updated: 2026-12-04
---

# Personalsteuerung A1 - Vertragsstände mit „gültig ab“ (DB, Kern, API)

## Kontext

Konzept: [`docs/domains/personalsteuerung.md`](../../../docs/domains/personalsteuerung.md)
Abschnitte 2 und 4.1. Heute tragen `employees.weekly_hours`, `employment_type` und
`hourly_wage_cents` je einen aktuellen Wert. Soll, Überstunden, Lohnkosten und Minijob-Prüfung
lesen für **jeden** Tag diesen heutigen Wert - wer die Wochenstunden ändert, schreibt das Soll
vergangener Monate um. Das ist der Fehler, den diese Aufgabe behebt; alles Weitere der
Personalsteuerung baut darauf.

Anwendungsfall (04.12.2026, erfunden): saisonale Stunden wie Oktober-März 10 h/Woche und
März-Oktober 2 h/Woche sind einfach zwei Vertragsstände je Jahr.

## Umfang

- Migration `employee_contracts` (`employee_id`, `valid_from`, `employment_type`, `weekly_hours`,
  `wage_mode` = `individuell` vorerst, `hourly_wage_cents`, `employment_confirmed` - Art vom
  Steuerberater bestätigt ja/nein; Felder für Zulage, Zuschläge, Sachbezug
  kommen mit TASK-058/059/060). Eindeutig je Person und Datum, `valid_from` in der Beschäftigung.
- Datenübernahme: je Person ein Stand aus den heutigen Spalten, gültig ab Eintritt, sonst ab der
  ersten Schicht, sonst ab dem Migrationstag.
- **Kompatibilität:** Lesepfade (`GET /employees`, Profil, Kalender) liefern `weeklyHours`,
  `employmentType`, `hourlyWageCents` **aus dem am Tag gültigen Stand** (Box-Datum), nicht aus den
  alten Spalten - sonst wäre ein künftiger Stand, der inzwischen gilt, nie sichtbar. Die alten
  Spalten werden nicht mehr gelesen (Entfernen in einem späteren PR).
- **Anlegen:** `POST /employees` legt Person und ersten Stand in **einer** Transaktion an (gültig ab
  Eintritt, sonst heute).
- **Lücken:** Schichten vor dem ersten Stand bekommen für Soll/Lohn „offen“ (nie den Wert eines
  späteren Standes). Einen Stand löschen oder `valid_from` verschieben, sodass Schichten vor dem
  ersten Stand liegen, ergibt eine Warnung in der Antwort.
- Der bestehende Bearbeiten-Dialog (`EmployeeDialog.tsx`) schickt bei jeder Änderung die
  Vertragsfelder mit: unveränderte Werte lösen keinen neuen Stand und keinen 400 aus.
- `vacation.core.js`: `contractAt(contracts, date)`; `plannedHours`, `monthHours`,
  `hoursOverview`, `wageCost`, `overtimePay`, `minijobCheck` nehmen je Tag den gültigen Stand
  (Soll je Tag nach dessen Wochenstunden; Lohnkosten je Schicht nach dem Lohn ihres Tages;
  Überstunden-Bezahlung eines Monats mit gewechseltem Lohn: Vorgabe Lohn des Monatsletzten,
  beschriftet). Ein Stand wirkt nie vor seinem Datum.
- API: `GET/POST /api/dienstplan/employees/:id/contracts`, `PATCH/DELETE …/:id` (nicht den
  einzigen Stand löschen; 409 `last_contract`). `PATCH /employees/:id` mit Wochenstunden,
  Beschäftigung oder Lohn verlangt `validFrom` (400 `valid_from_required`) - außer
  `correction: true` (ändert den gültigen Stand in place). Fehler mit `message` (deutsch) und
  `error`.
- Audit: „Vertragsstand angelegt/geändert/gelöscht“ mit Datum, nie Werte.
- `docs/domains/dienstplan.md`, `docs/api/dienstplan.md` nachziehen.

**Nicht-Ziel:** Oberfläche (TASK-057), Grundlohn-Tabelle, Zuschläge.

## Abnahme

- [ ] Test: Vera (erfunden) 20 h bis 31.01., 25 h ab 01.02. → Soll Januar unverändert zu vorher,
      Soll Februar nach 25 h; ein Monat mit Wechsel am 15. teilt das Soll tageweise.
- [ ] Test: Lohn ab Monatsmitte geändert → Lohnkosten je Schicht nach dem Lohn ihres Tages.
- [ ] Migration auf einer Kopie mit Seed-Daten: alle Stunden- und Lohnzahlen der Seite vor und
      nach der Migration gleich (kein Verlauf vorhanden = ein Stand).
- [ ] Integrationstests für die neuen Routen inkl. 400/403/404/409; Audit ohne Werte.
- [ ] `npx nx test bakery-api`, Lint, Typprüfung grün; nur erfundene Personen.

## Ergebnis

Umgesetzt in PR #212 (`feat/task-056-vertragsstaende`), Oberfläche folgt mit TASK-057 (beide
zusammen mergen und deployen - ohne TASK-057 kann der Bearbeiten-Dialog Wochenstunden, Art und Lohn
nicht mehr ändern).

- Tabelle `employee_contracts`; Migration legt je Person einen ersten Stand mit den unveränderten
  bisherigen Werten an, gültig ab dem frühesten Datum aus Eintritt, erster Schicht und erster
  Abwesenheit (ohne Eintritt: Schicht, Abwesenheit, Anlagedatum; nie nach dem Austritt). Alte
  Spalten bleiben als Spiegel; `down()` schreibt den heute gültigen Stand zurück.
- `vacation.core.js`: `contractAt`, Soll je Tag, Lohnkosten je Schichtdatum, Überstunden mit dem
  Lohn am Monatsletzten (`wageChangedInMonth`), Minijob-Prüfung je Schichtdatum; Tage/Schichten
  ohne Stand bleiben „offen“.
- API: `GET/POST/PATCH/DELETE /api/dienstplan/employees/:id/contracts…`; `PATCH /employees/:id`
  verlangt `validFrom` oder `correction: true` bei geänderten Vertragsfeldern; Audit nur
  `validFrom`.
- Geprüft: Migration auf einer befüllten Kopie (Stand `main` → Branch), alle Stunden- und
  Lohnbeträge gleich; Codex-Review, Befunde behoben.
