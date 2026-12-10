---
id: TASK-074
title: Personalsteuerung F2 - Ist aus der Zeiterfassung statt Plan, Vergleich Plan ↔ Ist
slug: ist-statt-plan
status: done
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
updated: 2026-12-10
---

# Personalsteuerung F2 - Ist aus der Zeiterfassung statt Plan, Vergleich Plan ↔ Ist

## Kontext

Konzept Abschnitt 9. Die Ist-Zeiten kommen aus der eigenständigen Zeiterfassung (TASK-073,
Vertrag `../zeiterfassung/docs/integration/contract-v1.md`, Zielversion `1.0.0`, umgesetzt 05.12.2026).
Dort wird der Monat auch **abgeschlossen**; die Zeiterfassung rechnet die Ist-Stunden je Zuschlagsfenster
(`GET /months/{JJJJ-MM}/summary`). Die Verwaltung rechnet diese Zuschläge **nicht** aus den
Rohzeiten nach („jede Formel genau einmal“), sondern übernimmt die Minuten und bewertet sie mit
ihren Stundensätzen und Zuschlagsprozenten (TASK-058/059, Rechenkern TASK-065).

## Umfang

- **Abruf** im Client aus TASK-073: `GET /months/{JJJJ-MM}/status` und `…/summary` (Scope
  `months:read`) auf Anfrage der Ansicht, mit kurzer Zeitbegrenzung; gleiche Hüllen- und
  Fehlerbehandlung (`parseEnvelope`, Fehlerhülle `{ success: false, error, message }`, Codes
  `unauthorized`, `forbidden`, `not_found`, `bad_request`, `rate_limited`, `internal` → Ist
  „nicht erreichbar“, Plan bleibt). Jeder gültige Monat `JJJJ-MM` antwortet `200`: ein Monat vor
  der Inbetriebnahme, in der Zukunft oder ohne Erfassung kommt als `status: "no-data"` mit
  `persons: []`, nie als `404` (`not_found` heißt nur „unbekannter Pfad“, also falsche URL); ein
  ungültiger Monat (`2027-13`) ist `400 bad_request`. Erwartete `schema`: `zeiterfassung-monat/v1` bzw.
  `zeiterfassung-monatssumme/v1`; andere Hauptversion → abgelehnt, „Unbekannte Version der
  Zeiterfassung.“. `coverage` (Pflicht in jeder Antwort) wird wie in TASK-073 ausgewertet: Tage des
  Monats außerhalb von `coverage` sind „keine Daten“, nie 0.
- **Monatsstand** aus der Zeiterfassung, nicht in der Verwaltung gesetzt:
  - `abgeschlossen` → die Lohnschätzung (`monthPayroll`) rechnet mit Ist. Die Summe wird mit
    `closeHash` als Schnappschuss gespeichert (Migration `ze_month_snapshots`: `month`,
    `close_hash`, `payload` mit `coverage` und nur den bekannten Schlüsseln, `fetched_at`), damit
    abgeschlossene Monate auch ohne erreichbare Zeiterfassung da sind. Ändert sich `closeHash` (dort wieder geöffnet und neu
    abgeschlossen) → neuer Schnappschuss, Hinweis „In der Zeiterfassung geändert am …“, Audit
    „Ist-Stand 01/2027 neu übernommen“ ohne Zahlen.
  - `offen` → Lohnschätzung bleibt bei Plan; Ist als „vorläufig“ daneben; Lücken aus `status`
    (`openSessions`, `daysWithWarnings`) als Liste („2 Sitzungen ohne Gehen“).
  - `no-data`, nicht erreichbar oder nicht eingerichtet → nur Plan, Ist „offen“/„keine Daten“,
    **nie 0 h**. `persons` nennt jede Person, die die Zeiterfassung kennt; `minutes: null` bei
    einer Person (kein Vertrag in Kraft) → „keine Daten“ für diese Person.
  - **Offene Tage:** Solange ein Monat Tage ohne fertigen Eintrag hat (z. B. Gehen vergessen), sind
    `minutes.worked` und `minutes.balanceDelta` `null` und `minutes.openDays` (ganze Zahl) nennt
    die Zahl der offenen Tage. Dann ist Ist „offen (n Tage)“, nie 0; `soll`, `absence` und
    `buckets` sind immer Zahlen.
- **Zuordnung der Fenster** (Kern `lohn.core.js`, keine zweite Rechnung). Die Bucket-Ids, Fenster
  und Bedingungen stehen im Vertrag §4 (Netto-Minuten, halboffene Intervalle, Ortszeit
  Europe/Berlin; die Werte sind dort datierte Konfiguration, die Verwaltung übernimmt die Minuten,
  wie sie kommen):

  | Bucket-Id          | Fenster laut Vertrag §4                                                 | Verwendung in der Verwaltung |
  | ------------------ | ----------------------------------------------------------------------- | ---------------------------- |
  | `estg_night_25`    | 20-6 Uhr, ohne die Minuten aus `estg_night_40`                          | Nachtzuschlag 25 %           |
  | `estg_night_40`    | 0-4 Uhr, nur bei Beginn vor 0 Uhr des Tages (ersetzt 25 %)              | Nachtzuschlag 40 %           |
  | `estg_sunday_50`   | Sonntag 0-24 Uhr, dazu Montag 0-4 Uhr bei Beginn vor 0 Uhr              | Sonntagszuschlag             |
  | `estg_holiday_125` | RLP-Feiertag 0-24 Uhr; 31.12. ab 14 Uhr; Folgetag 0-4 bei Beginn vor 0  | Feiertagszuschlag 125 %      |
  | `estg_holiday_150` | 24.12. ab 14 Uhr; 25.12., 26.12., 01.05.; Folgetag 0-4 bei Beginn vor 0 | Feiertagszuschlag 150 %      |
  | `arbzg_night`      | 22-5 Uhr (Nachtzeit Bäckereien, § 2 Abs. 3 ArbZG)                       | nur Hinweis § 6 Abs. 5 ArbZG |

  Häufung wie in der Zeiterfassung gerechnet: Nacht kommt zu Sonntag oder Feiertag dazu; Feiertag
  **ersetzt** Sonntag; 150 % schlägt 125 %; 40 % ersetzt 25 %. Unbekannte Bucket-Ids werden
  ignoriert. Hat ein Zuschlagsprofil der Person ein Fenster, das die Zeiterfassung nicht liefert,
  ist dieser Zuschlag „offen“ statt 0.

- **Soll** kommt weiter aus den Vertragsständen der Verwaltung (TASK-056); `minutes.soll`/
  `minutes.balanceDelta` der Zeiterfassung werden nur zur Kontrolle angezeigt, wenn sie abweichen.
  `minutes.worked` sind die Ist-Netto-Minuten (`null` bei offenen Tagen, siehe oben).
- **Abwesenheit:** `minutes.absence` hat die Schlüssel `urlaub`, `feiertag`, `sonstiges_bezahlt`
  (angerechnete Soll-Minuten, keine § 3b-Minuten); angezeigt als „Urlaub“, „Feiertag“, „sonstige
  bezahlte Abwesenheit“. Ohne den Scope `absences-health:read` - den die Verwaltung **nie**
  anfordert - steckt Krankheit in `sonstiges_bezahlt` und es kommt kein Schlüssel `krank`.
  Taucht trotzdem ein `krank` auf (falsch angelegter Token), wird er beim Einlesen verworfen, nie
  gespeichert oder angezeigt, und die Statuszeile meldet „Token hat zu viele Rechte - bitte ohne
  Krankheitsminuten neu anlegen“ (Konzept 4.8, keine Gesundheitsdaten in der Verwaltung).
- **„Stunden & Lohn“ zeigt Plan ↔ Ist** je Person: Stunden, Nachtminuten, Sonntag/Feiertag,
  Δ Lohn; je Tag (aus den Sitzungen von TASK-073) Plan-Schicht ↔ Ist-Netto-Minuten, Warnungen als
  Symbol. Personen ohne Zuordnung stehen gesondert („nicht zugeordnet“).

**Nicht-Ziel:** Monat in der Verwaltung abschließen oder öffnen, Ist-Zeiten korrigieren
(beides in der Zeiterfassung), Zuschläge aus Rohzeiten nachrechnen.

## Abnahme

- [x] Core-Tests mit erfundenen Summen: abgeschlossener Monat → `monthPayroll` mit Ist-Minuten
      (Nacht 25 %/40 %, Sonntag kumulativ zur Nacht, Feiertag statt Sonntag); `absence` mit
      `urlaub`/`feiertag`/`sonstiges_bezahlt`; `offen` → Plan mit „Ist vorläufig“;
      `no-data` und `minutes: null` → „keine Daten“, nie 0; unbekannte Bucket-Id ignoriert;
      fehlendes Fenster → Zuschlag „offen“.
- [x] Integrationstests gegen eine **gemockte Zeiterfassung** (Fixtures aus den kopierten
      Testvektoren, Stand `1.0.0`: `abgeschlossen` mit `closeHash`, `no-data` mit `persons: []`
      für einen Monat vor dem Start und in der Zukunft, `400 bad_request` für einen ungültigen
      Monat; dazu eigene synthetische Ergänzungen: `offen` mit `openDays > 0` und
      `worked: null`, eine Person mit `minutes: null`, `coverage` nur bis Monatsmitte): Schnappschuss
      bei `abgeschlossen`, danach Zeiterfassung nicht erreichbar → Werte aus dem Schnappschuss; neuer
      `closeHash` → neuer Schnappschuss + Audit ohne Zahlen; Tage nach `coverage.to` → „keine
      Daten“; `schema: "zeiterfassung-monatssumme/v2"` → abgelehnt, Plan bleibt; eine
      Antwort mit `absence.krank` (Token mit zu vielen Rechten) → `krank` steht weder in der DB noch in der
      Antwort, Hinweis auf den Token.
- [x] Jest der Plan-↔-Ist-Ansicht (abgeschlossen, offen, keine Daten, nicht zugeordnet); nur
      erfundene Personen und Zeiten.

## Ergebnis (10.12.2026)

- Lohnübersicht und Personendetail lesen den Monatsstand. Für abgeschlossene Ist-Minuten
  nutzen sie die Lohnschätzung mit Vertrags-Soll, Ist-Gutschriften und fertigen
  Zuschlagsminuten. Vorläufige oder fehlende Werte führen zur Lohnschätzung nach Plan.
- Schnappschüsse abgeschlossener Monate enthalten geprüfte Felder und die Abdeckung.
  Bei einer neuen Prüfsumme nennt das Audit nur den Monat. Ein zu weit gefasster Token
  löst den Hinweis zur Erneuerung aus.
- „Plan ↔ Ist“ steht als eigener Abschnitt in „Stunden & Lohn“. Die Monatswerte sind
  direkt vergleichbar. Die Zeile der Person öffnet den Vergleich der Schichten und
  Sitzungen nach Starttag.
- Offene Entscheidung P29: Minuten nach Vertragsabschnitt. Bis zur Klärung bleiben
  Grundlohn oder Zuschläge offen, sofern ihre Monatsminuten nicht eindeutig bewertbar sind.
