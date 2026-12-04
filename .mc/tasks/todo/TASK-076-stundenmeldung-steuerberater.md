---
id: TASK-076
title: Personalsteuerung B4 - Monatliche Stundenmeldung an den Steuerberater
slug: stundenmeldung-steuerberater
status: backlog
priority: 2
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
  - personalsteuerung
sprint: ''
depends_on:
  - TASK-059
due_date: ''
created: 2026-12-04
updated: 2026-12-05
---

# Personalsteuerung B4 - Monatliche Stundenmeldung an den Steuerberater

## Kontext

Konzept [`docs/domains/personalsteuerung.md`](../../../docs/domains/personalsteuerung.md)
Abschnitte 4.3, 5.2, 5.4 und 8.5. Anlass (Inhaber, 04.12.2026): Bei einigen Beschäftigten fehlen
Zuschläge, weil die handschriftlichen Stundenzettel an den Steuerberater keine Nacht- und
Sonntagsstunden ausweisen - der Steuerberater kann sie dann nicht abrechnen. Ein Bäcker bekommt
die Zeilen „Nachtzuschlag 25 %“ und „Nachtzuschlag 40 %“, andere offenbar keine. Diese Aufgabe
macht aus den Schichten im Dienstplan je Person und Monat eine Meldung, die alle
zuschlagsrelevanten Stunden nennt. Sie bringt sofort etwas und kommt deshalb **direkt nach
TASK-059**, vor dem Rechenkern (C).

**Voraussetzung:** Die Backstube muss im Dienstplan tatsächlich geplant werden - heute hat sie
keine Schichten. Ohne Schichten ist die Meldung einer Person „keine Schichten geplant“, nie 0 h.
Später (TASK-073/074) kommen die Stunden aus der eigenständigen Zeiterfassung (`../zeiterfassung`,
Vertrag v1, Stand Entwurf `1.0.0-draft.2`): für einen dort abgeschlossenen Monat übernimmt die
Meldung die Ist-Minuten je Fenster aus `months/{JJJJ-MM}/summary` (`minutes.buckets`:
`estg_night_25`, `estg_night_40`, `estg_sunday_50`, `estg_holiday_125`, `estg_holiday_150`;
`arbzg_night` für den Prüfhinweis) und die Urlaubsminuten aus `minutes.absence.urlaub` statt sie
aus dem Plan zu rechnen. Die Fenster im Vertrag §4 entsprechen den Vorgaben unten (20-6, 0-4 bei
Beginn vor 0 Uhr, Sonntag, Feiertag 125/150 %, 24./31.12. ab 14 Uhr). Ohne Zeiterfassung, bei
`minutes: null` oder für Tage außerhalb ihrer `coverage` bleibt es beim Plan, gekennzeichnet „aus
dem Dienstplan (Plan)“ - nie 0 h.

## Umfang

- Kern (`lohn.core.js`, mit den Zeitfenstern aus TASK-059 - keine zweite Rechnung):
  `monthHoursReport({ month, employee, contracts, shifts, absences, days, rules })` → je Person:
  - **Grundstunden** (alle gearbeiteten Stunden nach Pause),
  - **Nachtstunden 25 %** im Fenster der Zuschlagsregel - Parameter, **Vorgabe 20-6 Uhr** (§ 3b
    EStG; so rechnet der Steuerberater laut Abgleich eines echten Gehaltszettels, 04.12.2026; die
    ArbZG-Nachtzeit 22-5 Uhr bestimmt nur, wer Nachtarbeitnehmer ist),
  - **Stunden 0-4 Uhr bei Beginn vor Mitternacht** (40 %; nur mit Schichten über Mitternacht,
    TASK-075 - bis dahin „Beginn vor 0 Uhr nicht erfasst“ statt 0),
  - **Sonntagsstunden** (50 %) - **kumulativ zu den Nachtstunden**: eine Sonntagsstunde im
    Nachtfenster zählt in beiden Spalten (§ 3b EStG erlaubt beide Zuschläge für dieselbe Stunde),
  - **Feiertagsstunden** getrennt nach 125 % und 150 % (25./26.12., 1.5., 24.12. ab 14 Uhr; 31.12.
    ab 14 Uhr 125 %); ein Feiertag **ersetzt** den Sonntag (keine doppelte Zählung als Sonntag
    und Feiertag, wie Vertrag §4 der Zeiterfassung), die Nachtstunden kommen dazu,
  - **Sachbezug Frühstück** ja/nein (aus dem Vertragsstand, TASK-060; ohne TASK-060 „offen“),
  - **Urlaubstage** und **„abwesend“-Tage** (aus den Abwesenheiten; keine Krankheitsdaten).
    Stunden als Dezimalstunden mit zwei Nachkommastellen; Pause wie in TASK-059 verortet
    (Vorgabe Mitte der Schicht), die Meldung sagt das („Pause in der Schichtmitte angenommen“).
- Nur Beschäftigte: Sonntags backt zum Teil ein Gesellschafter der GbR - Arbeit von
  Nicht-Beschäftigten gehört nicht in die Meldung.
- **Prüfhinweis** in der Meldung bei Personen mit regelmäßiger Nachtarbeit nach dem ArbZG (mehr als
  2 h zwischen 22 und 5 Uhr): „Nachtarbeitnehmer haben nach § 6 Abs. 5 ArbZG Anspruch auf einen Zuschlag oder
  bezahlte freie Tage.“ - auch, wenn die Person kein Zuschlagsprofil hat (die Stunden stehen
  trotzdem in der Meldung).
- **„Inhaber bestätigt“:** Der Inhaber prüft die Meldung des Monats und bestätigt sie (Datum,
  wer); erst dann ist sie als „bestätigt“ gekennzeichnet. Eine Änderung an Schichten des Monats
  nach der Bestätigung setzt sie auf „geändert seit Bestätigung“ zurück. Migration
  `hours_reports` (`month`, `confirmed_at`, `confirmed_by`, Prüfsumme der Zahlen) - nur der Status,
  die Zahlen werden immer aus den Schichten gerechnet.
- **Ausgabe:**
  - **Druck/PDF:** eigenes Druckdokument wie bei den Finanzen (`FinancePrint`-Bausteine,
    `@page`), Kopf „Stundenmeldung MM/JJJJ - für den Steuerberater“, je Person eine Zeile bzw. ein
    Block, Fußzeile „Erstellt am … · bestätigt am … · Seite X von Y“. PDF über „Drucken › Als PDF
    sichern“; die Box legt keine Datei ab.
  - **CSV** (Semikolon, deutsche Dezimalzahlen, UTF-8 mit BOM für Excel), eine Zeile je Person,
    Spalten in der Reihenfolge oben. Dateiname `stundenmeldung-JJJJ-MM.csv`.
- API `GET /api/dienstplan/stundenmeldung?monat=JJJJ-MM` (JSON), `…/stundenmeldung.csv?monat=`,
  `PUT …/stundenmeldung/:month/bestaetigung`; nur `inhaber` mit persönlicher Sitzung,
  `Cache-Control: no-store`, Bodies nicht loggen; Audit „Stundenmeldung 01/2027 bestätigt“ ohne
  Zahlen.
- Oberfläche: im Reiter „Stunden & Lohn“ Knopf „Stundenmeldung“ für den Monat (Vorschau,
  Bestätigen, Drucken, CSV). Nur nach dem Merge von #209 (Reiter) bauen.
- `docs/domains/personalsteuerung.md` (8.5) und `docs/api/dienstplan.md` nachziehen.

**Nicht-Ziel:** Beträge (die rechnet der Steuerberater), Versand per E-Mail, Lohnschätzung.

## Abnahme

- [ ] Core-Tests mit erfundenen Personen: Bernd Sa 02:00-10:00 (30 min Pause) → 7,50 h, davon
      3,75 h Nacht (Vorgabe 20-6; mit Fenster 22-5: 3,00 h); Sonntag 02:00-08:00 ohne Pause →
      6,00 h Sonntag **und** 4,00 h Nacht
      (dieselben Stunden in beiden Spalten); Feiertag 26.12. →
      150 %-Stunden; 24.12. 12:00-16:00 → 2 h 150 %; Person ohne Schichten → „keine Schichten
      geplant“, nie 0; Urlaub und „abwesend“ als Tage.
- [ ] Test: regelmäßige Nachtarbeit ohne Zuschlagsprofil → Hinweis § 6 Abs. 5 ArbZG.
- [ ] Test: Bestätigung, danach Schicht geändert → „geändert seit Bestätigung“.
- [ ] CSV-Test (Spalten, Dezimalkomma, BOM); Integrationstests der Routen inkl. 401/403 an der
      Station; Audit ohne Zahlen; Jest der Vorschau; nur erfundene Personen.
