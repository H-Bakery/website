---
id: TASK-059
title: Personalsteuerung B2 - Zuschlagsregeln und Zeitfenster aus Schichten
slug: zuschlagsregeln-zeitfenster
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
  - TASK-058
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung B2 - Zuschlagsregeln und Zeitfenster aus Schichten

## Kontext

Konzept Abschnitte 4.3, 5.2, 5.3. Einige Beschäftigte bekommen heute schon einen Nachtzuschlag;
der Dienstplan rechnet keine Zuschläge. Nachtzeit für Bäckereien nach § 2 Abs. 3 ArbZG 22-5 Uhr;
steuerfrei nach § 3b EStG 25 % für 20-6 Uhr, 40 % für 0-4 Uhr bei Arbeitsbeginn vor 0 Uhr,
Sonntag 50 %, Feiertag 125 %, 25./26.12., 1.5. und 24.12. ab 14 Uhr 150 %, 31.12. ab 14 Uhr 125 %;
Grundlohn höchstens 50 €/h (Steuer), 25 €/h (SV, § 1 Abs. 1 Nr. 1 SvEV). Offene Fragen P3, P5.

## Umfang

- Migrationen `surcharge_profiles`, `surcharge_rules` (`kind`, `from_time`, `to_time` - über
  Mitternacht erlaubt -, `percent`, `valid_from`); Vertragsstand bekommt `surcharge_profile_id`.
- Kern (`lohn.core.js`): `shiftSegments(shift, dayInfo)` - Pause in die Mitte der Schicht legen
  (Vorgabe), Minuten je vertraglicher Regel und je steuerlichem Fenster; `surchargeSplit(segments,
rules, baseRate, params)` → **drei Beträge getrennt**: vertraglich, steuerfrei, beitragsfrei
  (dazu steuer- und beitragspflichtiger Rest). `baseRate` = Grundlohn nach § 3b Abs. 2 / R 3b:
  Stundensatz + regelmäßige Monatszulagen ÷ regelmäßige Monatsstunden. Über 25 €/h ist ein Teil
  des steuerfreien Zuschlags beitragspflichtig (zählt dann auch zum Minijob-Verdienst). Ergebnis
  aus Plan-Schichten trägt `projected: true` und heißt in der Oberfläche „Prognose“. Nacht zusätzlich zu Sonntag/Feiertag; Sonntag und Feiertag nie zusammen.
  Feiertage aus `vacation.core.js`, Tagesart aus `kalender.core.js`.
- Die § 3b-Sätze und Grenzen stehen in `lohn-parameter.core.js` (TASK-061 oder hier angelegt).
- `GET /api/dienstplan/hours` liefert je Person und Monat die Zuschlags-Minuten und -Beträge
  (geschätzt); die bestehende Stunden-Ansicht zeigt eine Spalte „Zuschläge (geschätzt)“.
- Oberfläche: Zuschlagsprofile im Reiter „Mitarbeiter“ (neben Grundlohn & Stufen), Auswahl im
  Vertragsstand; Hinweis bei Nachtarbeit (mehr als 2 h zwischen 22 und 5 Uhr) ohne Profil.
- Kein Zuschlag für Urlaub/Feiertag ohne Arbeit (nur tatsächlich gearbeitete Zeit).

## Abnahme

- [ ] Test (Beispiel aus dem Konzept): Bernd Sa 02:00-10:00, 30 min Pause, 15,00 €/h, 25 % 22-5 →
      180 Nachtminuten, 11,25 € Zuschlag, ganz steuer- und beitragsfrei; bei 30 % 2,25 €
      steuerpflichtig.
- [ ] Tests: Sonntag 03:00-09:00 mit Nacht 25 % + Sonntag 50 % → beides steuerfrei; Feiertag am
      Sonntag → nur Feiertagssatz; 24.12. 12:00-16:00 → 150 % nur ab 14 Uhr; Grundlohn 60 €/h →
      Steuerbasis 50 €, SV-Basis 25 €.
- [ ] Test: Pause, die in ein Nachtfenster fällt, mindert die Nachtminuten.
- [ ] Profil ändern wirkt ab seinem Datum; Audit ohne Prozentsätze.
