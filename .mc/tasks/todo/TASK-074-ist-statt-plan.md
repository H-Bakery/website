---
id: TASK-074
title: Personalsteuerung F2 - Ist aus der Zeiterfassung statt Plan, Vergleich Plan ↔ Ist
slug: ist-statt-plan
status: backlog
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
  - personalsteuerung
  - zeiterfassung
sprint: ''
depends_on:
  - TASK-073
  - TASK-065
due_date: ''
created: 2026-12-03
updated: 2026-12-05
---

# Personalsteuerung F2 - Ist aus der Zeiterfassung statt Plan, Vergleich Plan ↔ Ist

## Kontext

Konzept Abschnitt 9. Die Ist-Zeiten kommen aus der eigenständigen Zeiterfassung (TASK-073,
Vertrag `../zeiterfassung/docs/integration/contract-v1.md`). Dort wird der Monat auch
**abgeschlossen**; die Zeiterfassung rechnet die Ist-Stunden je Zuschlagsfenster
(`GET /months/{JJJJ-MM}/summary`). Die Verwaltung rechnet diese Zuschläge **nicht** aus den
Rohzeiten nach („jede Formel genau einmal“), sondern übernimmt die Minuten und bewertet sie mit
ihren Stundensätzen und Zuschlagsprozenten (TASK-058/059, Rechenkern TASK-065).

## Umfang

- **Abruf** im Client aus TASK-073: `GET /months/{JJJJ-MM}/status` und `…/summary` (Scope
  `months:read`) auf Anfrage der Ansicht, mit kurzer Zeitbegrenzung; gleiche Fehlerbehandlung.
- **Monatsstand** aus der Zeiterfassung, nicht in der Verwaltung gesetzt:
  - `abgeschlossen` → die Lohnschätzung (`monthPayroll`) rechnet mit Ist. Die Summe wird mit
    `closeHash` als Schnappschuss gespeichert (Migration `ze_month_snapshots`: `month`,
    `close_hash`, `payload` ohne Krankheitsminuten, `fetched_at`), damit abgeschlossene Monate auch
    ohne erreichbare Zeiterfassung da sind. Ändert sich `closeHash` (dort wieder geöffnet und neu
    abgeschlossen) → neuer Schnappschuss, Hinweis „In der Zeiterfassung geändert am …“, Audit
    „Ist-Stand 01/2027 neu übernommen“ ohne Zahlen.
  - `offen` → Lohnschätzung bleibt bei Plan; Ist als „vorläufig“ daneben; Lücken aus `status`
    (`openSessions`, `daysWithWarnings`) als Liste („2 Sitzungen ohne Gehen“).
  - `no-data`, nicht erreichbar oder nicht eingerichtet → nur Plan, Ist „offen“/„keine Daten“,
    **nie 0 h**. `minutes: null` bei einer Person → „keine Daten“ für diese Person.
- **Zuordnung der Fenster** (Kern `lohn.core.js`, keine zweite Rechnung): `buckets.estg_night_25`
  → Nachtzuschlag 25 %, `estg_night_40` → 40 %, `estg_sunday_50` → Sonntag, `estg_holiday_125` /
  `estg_holiday_150` → Feiertag; `arbzg_night` nur für den Hinweis § 6 Abs. 5 ArbZG. Unbekannte
  Bucket-Ids werden ignoriert. Hat ein Zuschlagsprofil der Person ein Fenster, das die
  Zeiterfassung nicht liefert, ist dieser Zuschlag „offen“ statt 0.
- **Soll** kommt weiter aus den Vertragsständen der Verwaltung (TASK-056); `soll`/`balanceDelta`
  der Zeiterfassung werden nur zur Kontrolle angezeigt, wenn sie abweichen.
- **Krankheit:** `absence.krank` wird beim Einlesen verworfen und nie gespeichert oder angezeigt
  (Konzept 4.8, keine Gesundheitsdaten in der Verwaltung).
- **„Stunden & Lohn“ zeigt Plan ↔ Ist** je Person: Stunden, Nachtminuten, Sonntag/Feiertag,
  Δ Lohn; je Tag (aus den Sitzungen von TASK-073) Plan-Schicht ↔ Ist-Netto-Minuten, Warnungen als
  Symbol. Personen ohne Zuordnung stehen gesondert („nicht zugeordnet“).

**Nicht-Ziel:** Monat in der Verwaltung abschließen oder öffnen, Ist-Zeiten korrigieren
(beides in der Zeiterfassung), Zuschläge aus Rohzeiten nachrechnen.

## Abnahme

- [ ] Core-Tests mit erfundenen Summen: abgeschlossener Monat → `monthPayroll` mit Ist-Minuten
      (Nacht 25 %/40 %, Sonntag kumulativ zur Nacht); `offen` → Plan mit „Ist vorläufig“;
      `no-data` und `minutes: null` → „keine Daten“, nie 0; unbekannte Bucket-Id ignoriert;
      fehlendes Fenster → Zuschlag „offen“.
- [ ] Integrationstests gegen eine **gemockte Zeiterfassung** (Fixtures aus den kopierten
      Testvektoren): Schnappschuss bei `abgeschlossen`, danach Zeiterfassung nicht erreichbar →
      Werte aus dem Schnappschuss; neuer `closeHash` → neuer Schnappschuss + Audit ohne Zahlen;
      `absence.krank` steht weder in der DB noch in der Antwort.
- [ ] Jest der Plan-↔-Ist-Ansicht (abgeschlossen, offen, keine Daten, nicht zugeordnet); nur
      erfundene Personen und Zeiten.
