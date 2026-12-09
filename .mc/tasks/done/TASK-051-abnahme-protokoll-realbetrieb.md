---
id: TASK-051
title: Abnahme-Protokoll für den Realbetrieb - eine Checkliste für alle offenen Abnahmen
slug: abnahme-protokoll-realbetrieb
status: done
priority: 2
owner: ''
projects: []
customers: []
tags:
  - abnahme
  - doku
  - betrieb
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-02
updated: 2026-12-09
---

# Abnahme-Protokoll für den Realbetrieb - eine Checkliste für alle offenen Abnahmen

## Kontext

Seit November sind mehrere Funktionen gemergt und auf der Box, deren Abnahme im echten Betrieb noch
aussteht. Die Punkte stehen verstreut in den Task-Dateien und in
[`docs/offene-fragen.md`](../../../docs/offene-fragen.md):

| Funktion                      | Offene Abnahme (Quelle)                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| TASK-043 Abgleich in Euro     | F2: an einem echten Wochenende Umschalter „Euro“, Soll/Ist je Abschnitt plausibel?                                                       |
| TASK-045 Belege               | Frage 11: ein echter Monat Belege, Handytest (iPhone/Android), Restore-Probe                                                             |
| TASK-047 Warenkorb (WhatsApp) | Frage 10: Testbestellung mit drei Artikeln - im Laden ohne Rückfrage erfassbar?                                                          |
| TASK-050 Navigation           | untere Leiste und Seitenleiste auf den echten Geräten; Laden-Tablet hochkant oder quer (N3)                                              |
| TASK-083 Vorbestellungen      | [Handy-Durchlauf](../../../docs/domains/vorbestellungen.md#handy-durchlauf-im-laden) mit einer Verkäuferin am echten Handy im Laden-WLAN |

Die Abnahmen stehen bald an. Damit sie an einem Termin ohne Suchen durchlaufen, braucht es **eine**
Liste mit Schritten und erwartetem Ergebnis je Punkt.

## Umfang

- Neue Seite `docs/abnahmen.md`: je Funktion die Schritte, wer sie macht (Rolle, Gerät) und woran man
  „bestanden“ erkennt. Nur Schritte und Erwartungen - **keine echten Zahlen, Namen oder Beträge**
  (öffentliches Repo).
- Ergebnisse (Datum, bestanden/nicht bestanden, Befund) werden **in `hq`** festgehalten, nicht hier;
  die Seite nennt die Ablage (Vorgabe siehe Frage A2).
- Verweis aus `docs/README.md` und aus `docs/offene-fragen.md` („Sofort: Freigaben“).
- Abhängigkeiten sichtbar machen: die Restore-Probe für Belege braucht ein Backup-Ziel (Q4 /
  TASK-045 Frage 9); ohne Ziel bleibt dieser Punkt „offen“, nicht „bestanden“.

**Nicht-Ziel:** keine Code-Änderung, keine neuen Abnahmekriterien über die bestehenden hinaus.

## Abnahme

- [x] [`docs/abnahmen.md`](../../../docs/abnahmen.md) enthält alle Funktionen aus der Tabelle oben, je mit Schritten, Rolle,
      Gerät und Erwartung; jede Zeile verweist auf ihre Quelle (Task-Datei oder Frage).
- [x] Die Seite lässt sich ausdrucken (eine Tabelle oder Checkliste, keine Bilder mit echten Daten).
- [x] `docs/README.md` und `docs/offene-fragen.md` verlinken die Seite.
- [x] Keine echten Daten im Diff.

Die Liste enthält zusätzlich die Praxisprüfungen für TASK-054, TASK-073, TASK-082 und TASK-085.
Die E2E-Ergänzung TASK-052 steht bei der Navigation.

## Offene Fragen an den Inhaber

Siehe [`docs/offene-fragen.md`](../../../docs/offene-fragen.md#sprint-dezember---vorbereitung):
A1 Termin und Beteiligte, A2 Ablage der Ergebnisse, A3 Laden-Tablet hochkant oder quer.
