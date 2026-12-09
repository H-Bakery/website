---
id: TASK-058
title: Personalsteuerung B1 - Grundlohn-Tabelle und Verantwortungsstufen
slug: grundlohn-und-verantwortungsstufen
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
due_date: ''
created: 2026-12-03
updated: 2026-12-09
---

# Personalsteuerung B1 - Grundlohn-Tabelle und Verantwortungsstufen

## Kontext

Konzept Abschnitt 4.2. Leitbild des Inhabers (03.12.2026): ungefähr derselbe Brutto-Grundlohn je
Stunde für alle, mehr für mehr Verantwortung. Offene Fragen P1, P2 - laut Inhaber (03.12.2026)
noch offen, er weiß es noch nicht: die Vorgaben gelten (ein Grundlohn für alle, Abweichungen
„individuell“; Zulage je Stunde, Stufen legt der Inhaber in der App an). Die Tabelle bleibt leer,
bis er Werte einträgt - kein Beispielwert in der Box.

## Umfang

- Migrationen `wage_rates` (`valid_from`, `hourly_cents`) und `responsibility_levels` (Name,
  `valid_from`, `cents_per_hour` oder `cents_per_month`); Vertragsstand bekommt `wage_mode`
  (`grundlohn` | `individuell`) und `responsibility_level_id`.
- Kern (`lohn.core.js`, neu, oder vorerst `vacation.core.js` - im PR begründen): `hourlyRateAt`
  = Grundlohn bzw. individueller Lohn + Zulage je Stunde am Tag; Zulage je Monat als eigener
  Posten, anteilig bei Ein-/Austritt im Monat (Kalendertage).
- **Mindestlohn-Prüfung** mit den Jahreswerten aus `lohn-parameter.core.js` (TASK-061; bis dahin
  eine Konstante dort anlegen): Grundlohn/individueller Lohn unter Mindestlohn ergibt den Prüfhinweis
  `below_minimum_wage` in der Antwort und kann gespeichert werden; Jahr ohne Wert prüft nicht („nicht hinterlegt“).
- API: `GET/POST/PATCH/DELETE /api/dienstplan/wage-rates`, `…/responsibility-levels`; Lohnkosten
  und Überstunden nutzen den Stundensatz aus Grundlohn + Zulage.
- Oberfläche: „Grundlohn & Stufen“ im Reiter „Mitarbeiter“ (Tabelle mit Verlauf, anlegen,
  ändern); im Vertragsstand Auswahl „Grundlohn“/„eigener Lohn“ und Stufe; **Fairness-Liste**:
  je Person Stundensatz, Abstand zum Grundlohn, Stufe, `individuell` markiert.
- Audit ohne Beträge.

## Abnahme

- [x] Test: Grundlohn 15,00 € ab 01.01., 15,50 € ab 01.07. (erfunden) → Bernd mit `grundlohn` hat
      ab Juli 15,50 €; Vera `individuell` bleibt.
- [x] Test: Stufe +1,00 €/h ergibt Stundensatz 16,00 €; Stufe 100 €/Monat bei Eintritt am 16.
      eines 30-Tage-Monats = 50 €.
- [x] Test: Lohn unter dem Mindestlohn des Jahres → Fehlerhinweis; Jahr ohne Mindestlohn → keiner.
- [x] Integrationstests der Routen; Jest der Oberfläche; nur erfundene Werte.

## Ergebnis

- Grundlohn und Stundenzulagen gelten ab ihrem jeweiligen Datum. Der Vertragsstand verweist
  auf eine feste Stufen-ID mit eigenem Zulagenverlauf. Monatszulagen werden nach
  Beschäftigung und gültiger Stufe kalendertaggenau anteilig gerechnet.
- Der Rechenkern `lohn.core.js` liefert die Sätze für Lohnkosten und Überstunden.
  Die Mindestlohn-Prüfung verwendet die Jahreswerte aus § 1 MiLoV5.
- Unter „Mitarbeiter“ stehen die Tabellen und die Fairness-Liste. Lohnmodell und Stufe werden
  im Vertragsstand gepflegt. Die Tabellen beginnen leer.
- P1/P2 bleiben wie in `docs/offene-fragen.md` festgehalten. Der allgemeine Grundlohn gilt für
  entsprechend ausgewählte Stände. Bei einer neuen Zulage ist „Je Stunde“ vorausgewählt.
