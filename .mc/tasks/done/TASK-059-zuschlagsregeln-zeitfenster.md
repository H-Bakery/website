---
id: TASK-059
title: Personalsteuerung B2 - Zuschlagsregeln und Zeitfenster aus Schichten
slug: zuschlagsregeln-zeitfenster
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

# Personalsteuerung B2 - Zuschlagsregeln und Zeitfenster aus Schichten

## Kontext

Konzept Abschnitte 4.3, 5.2, 5.3. Einige Beschäftigte bekommen heute schon einen Nachtzuschlag;
der Dienstplan rechnet keine Zuschläge. Nachtzeit für Bäckereien nach § 2 Abs. 3 ArbZG 22-5 Uhr;
steuerfrei nach § 3b EStG 25 % für 20-6 Uhr, 40 % für 0-4 Uhr bei Arbeitsbeginn vor 0 Uhr,
Sonntag 50 %, Feiertag 125 %, 25./26.12., 1.5. und 24.12. ab 14 Uhr 150 %, 31.12. ab 14 Uhr 125 %;
Grundlohn höchstens 50 €/h (Steuer), 25 €/h (SV, § 1 Abs. 1 Nr. 1 SvEV). Offene Fragen P3, P5.

**Reihenfolge (09.12.2026):** TASK-058, TASK-061 und der Schichtteil von TASK-075 sind umgesetzt.
TASK-059 verwendet den gültigen Stundensatz aus TASK-058 und liefert die Plan-Buckets für TASK-076.

**Antworten 03./04.12.2026:** P3 „ja, nach Arbeitszeitgesetz“, Satz nicht genannt. Der Abgleich
eines echten Gehaltszettels mit den Schichtzeiten zeigt: der Steuerberater rechnet 25 % im
**§ 3b-Fenster 20-6 Uhr** (nicht ArbZG 22-5) und 40 % für 0-4 Uhr → **Vorgabe 20-6 Uhr, 25 %**,
das Fenster ist ein Parameter der Regel (mit Inhaber/Steuerberater bestätigen). ArbZG 22-5 Uhr
bestimmt nur, wer Nachtarbeitnehmer ist (§ 2 Abs. 5, § 6 Abs. 5 ArbZG) - der Prüfhinweis nutzt
dieses Fenster, die Zuschlagsrechnung das Fenster der Regel. Echte
Gehaltszettel zeigen „Nachtzuschlag 25 %“, „Nachtzuschlag 40 %“ (etwa 0-4 Uhr der
Freitagsschichten) und „So-Zuschlag 50 % frei“ → **Sonntag 50 %** wird gezahlt. Feiertag noch
offen (Vorschlag beim Anlegen: § 3b-Sätze 125 %/150 %); für wen, ist offen. P4: Freitag→
Samstag Beginn um bzw. kurz vor 0 Uhr - Beginn vor Mitternacht wahrscheinlich, noch zu bestätigen
(TASK-075 voraussichtlich nötig). Tarifbindung: Annahme keine (P18), also § 6 Abs. 5 ArbZG.

**Update 05.12.2026:** Der Schichtteil von TASK-075 ist gebaut. Schichten über Mitternacht gibt
es; `shiftWorkIntervals(shift)` in `vacation.core.js` liefert die gearbeiteten Abschnitte je
Kalendertag (Pause in der Mitte, Ortszeit `start`/`end`, `startedPreviousDay` = Beginn vor
0 Uhr). `shiftSegments` hier soll darauf aufbauen, statt Pause und Mitternacht neu zu rechnen.

## Umfang

- Migrationen `surcharge_profiles`, `surcharge_rules` (`kind`, `from_time`, `to_time` - über
  Mitternacht erlaubt -, `percent`, `valid_from`, `requires_start_before_midnight`); Vertragsstand
  bekommt `surcharge_profile_id`. Neues Profil: Vorschlag „Nacht 20:00-06:00, 25 %“ vorausgefüllt
  und „Sonntag 50 %“ (wie auf den Gehaltszetteln), Feiertag mit den § 3b-Sätzen als Vorschlag
  (als Vorschlag beschriftet, der Inhaber bestätigt beim Speichern); keine automatische Zuordnung
  zu Personen.
- **40-%-Fenster 0-4 Uhr mit Bedingung:** Regel `kind` `nacht_0_4` (vertraglich, z. B. 40 %) und
  im steuerlichen Teil § 3b Abs. 3 Nr. 1 EStG: 40 % steuerfrei **nur, wenn die Arbeit vor 0 Uhr
  begonnen hat**; sonst ist für 0-4 Uhr nur der 25-%-Satz steuerfrei und der Rest eines vertraglich gezahlten 40-%-Satzes ist steuer- und beitragspflichtig.
  Dann zeigt die Ansicht „Beginn vor 0 Uhr nicht erfasst - 40 % nur teilweise steuerfrei“.
  Beim Vorschlag gilt der erhöhte vertragliche Satz nur für Schichten mit Beginn vor Mitternacht.
- Kern (`lohn.core.js`): `shiftSegments(shift, dayInfo)` teilt die gearbeiteten Abschnitte
  von TASK-075 in Minuten je vertraglicher Regel und je steuerlichem Fenster.
  `surchargeSplit(segments, rules, baseRate, params)` gibt den vertraglichen,
  steuerfreien, beitragsfreien, steuerpflichtigen und beitragspflichtigen Betrag aus. `baseRate` = Grundlohn nach § 3b Abs. 2 / R 3b:
  Stundensatz + regelmäßige Monatszulagen ÷ regelmäßige Monatsstunden. Über 25 €/h ist ein Teil
  des steuerfreien Zuschlags beitragspflichtig (zählt dann auch zum Minijob-Verdienst). Ergebnis
  aus Plan-Schichten trägt `projected: true` und heißt in der Oberfläche „Prognose“. Nacht zusätzlich zu Sonntag/Feiertag; Sonntag und Feiertag nie zusammen.
  Feiertage aus `vacation.core.js`, Tagesart aus `kalender.core.js`.
- Die § 3b-Sätze und Grenzen kommen aus `lohn-parameter.core.js` (TASK-061).
- `GET /api/dienstplan/hours` liefert je Person und Monat die Zuschlags-Minuten und -Beträge
  (geschätzt); die bestehende Stunden-Ansicht zeigt eine Spalte „Zuschläge (geschätzt)“.
- Oberfläche: Zuschlagsprofile im Reiter „Mitarbeiter“ (neben Grundlohn & Stufen), Auswahl im
  Vertragsstand; Hinweis bei Nachtarbeit (mehr als 2 h zwischen 22 und 5 Uhr) ohne Profil.
- Kein Zuschlag für Urlaub/Feiertag ohne Arbeit (nur tatsächlich gearbeitete Zeit).

## Abnahme

- [x] Test (Beispiel aus dem Konzept): Bernd Sa 02:00-10:00, 30 min Pause, 15,00 €/h, 25 % →
      mit Regel 20-6: 225 Nachtminuten, 14,06 € Zuschlag, ganz steuer- und beitragsfrei; bei 30 %
      2,81 € steuerpflichtig; mit Regel 22-5 (Parameter geändert): 180 Minuten, 11,25 €.
- [x] Test: Arbeit eines Nicht-Beschäftigten (kein `employees`-Eintrag) kommt nicht vor; Hinweis
      Nachtarbeitnehmer nach ArbZG 22-5 unabhängig vom Fenster der Regel.
- [x] Tests: Sonntag 03:00-09:00 mit Nacht 25 % + Sonntag 50 % → beides steuerfrei; Feiertag am
      Sonntag → nur Feiertagssatz; 24.12. 12:00-16:00 → 150 % nur ab 14 Uhr; Grundlohn 60 €/h →
      Steuerbasis 50 €, SV-Basis 25 €.
- [x] Test: Pause, die in ein Nachtfenster fällt, mindert die Nachtminuten.
- [x] Tests 40 %: Schicht Sa 00:00-06:00 mit Regel 40 % 0-4 Uhr → 240 min vertraglich 40 %,
      steuerfrei nur 25 %, 15 Punkte steuer- und beitragspflichtig; derselbe Fall mit Beginn
      Fr 23:30 (über den Kern-Eingang „Beginn vor 0 Uhr“, ab TASK-075 aus der Schicht) → 40 %
      steuerfrei für 0-4 Uhr, 25 % für 23:30-24:00.
- [x] Profil ändern wirkt ab seinem Datum; Audit ohne Prozentsätze.

## Ergebnis (09.12.2026)

- Inhaber verwalten Zuschlagsprofile mit Regelverlauf und wählen sie im Vertragsstand aus.
- Die Monatsprognose nutzt die Planarbeit nach Kalendertag mit den Bucket-Schlüsseln der
  Zeiterfassung. Sie weist vertragliche, steuerfreie, beitragsfreie und pflichtige Beträge aus.
- Die vertragliche Sonn- und Feiertagsregel kann bei Beginn am Vortag bis 04:00 Uhr des
  Folgetags greifen. Der Plan nutzt den bestehenden Feiertagskalender für Saarland.
  Beide Vorgaben sind in [Offene Fragen](../../../docs/offene-fragen.md#personalsteuerung)
  festgehalten.
