---
id: TASK-077
title: Dienstplan - Hinweis bei zu kurzer Pause (§ 4 ArbZG)
slug: pausenregel-arbzg-im-dienstplan
status: done
priority: 2
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-04
updated: 2026-12-09
---

# Dienstplan - Hinweis bei zu kurzer Pause (§ 4 ArbZG)

## Kontext

Aus dem Mitarbeitergespräch vom 03.12.2026: Arbeitszeiten und Pausen sollen stimmen; wer im
Verkauf mehr als 6 h arbeitet, muss Pause machen. Heute nimmt eine Schicht jede Pause an, die
kürzer als die Schicht ist (`checkShiftTimes` in `vacation.core.js`), auch 0 min bei 8 h. Der
Inhaber sieht nicht, dass eine geplante Schicht gegen das Arbeitszeitgesetz verstößt.

Regel nach [§ 4 ArbZG](https://www.gesetze-im-internet.de/arbzg/__4.html): Arbeitszeit **mehr als
6 h bis 9 h** → mindestens **30 min** Pause, **mehr als 9 h** → mindestens **45 min**. Die Pause
darf in Abschnitte von je mindestens 15 min geteilt werden; niemand darf länger als 6 h am Stück
ohne Pause arbeiten. Arbeitszeit = Ende − Beginn − Pause.

Domänen-Doku: [`docs/domains/dienstplan.md`](../../../docs/domains/dienstplan.md) („Regeln“,
„Oberfläche“). Baut auf dem Stand nach PR #209 (Reiter Plan · Stunden & Lohn · Mitarbeiter) auf,
falls der vorher gemergt ist.

## Umfang

- Kern (`vacation.core.js`, keine zweite Implementierung): `requiredBreakMinutes(workMinutes)` →
  0 / 30 / 45 und `breakCheck(shift)` → `{ ok, workMinutes, breakMinutes, requiredMinutes }`.
  Grenzen genau: 6:00 h Arbeit ohne Pause ist in Ordnung, 6:01 h nicht; 9:00 h mit 30 min in
  Ordnung, 9:01 h braucht 45 min. Gerechnet wird mit der **Arbeitszeit** (nach Abzug der Pause):
  Schicht 06:00-12:20 mit 20 min = 6:00 h Arbeit → ok.
- **Hinweis, kein Fehler:** Speichern bleibt erlaubt (wie Schicht an einem Abwesenheitstag). Die
  API liefert je Schicht `breakWarning` (oder `null`) in `GET /api/dienstplan` und in der Antwort
  auf Anlegen/Ändern, mit deutscher `message`, z. B. „Mehr als 6 h Arbeit: mindestens 30 min Pause
  (§ 4 ArbZG). Geplant: 0 min.“
- Oberfläche: Schicht in Woche und Monat mit Warnzeichen und Text (Farbe nie allein);
  Schichtdialog zeigt den Hinweis live beim Tippen, vor dem Speichern. Eine Zeile über dem Kalender
  zählt die Schichten mit Hinweis im Zeitraum („2 Schichten mit zu kurzer Pause“).
- (i)-Erklärung in `src/lib/dienstplanInfo.ts`: die Regel oben in zwei Sätzen, mit Hinweis, dass
  die App nur Plan-Schichten prüft und die Pause keine Uhrzeit hat (also die 6-h-am-Stück-Regel
  und die 15-min-Abschnitte nicht prüfen kann).
- Schichtvorlagen: der Vorlagen-Dialog zeigt denselben Hinweis, wenn eine Vorlage selbst schon zu
  wenig Pause hat.
- `docs/domains/dienstplan.md` nachziehen.

**Nicht-Ziel:** Pausenzeit mit Uhrzeit (P5), Prüfung „6 h am Stück“, Jugendarbeitsschutz,
Ruhezeit zwischen zwei Tagen (§ 5 ArbZG), Ist-Zeiten aus der Zeiterfassung. Ob die Pause im Verkauf
abgedeckt ist: TASK-078.

## Abnahme

- [x] Unit-Tests für `requiredBreakMinutes` und `breakCheck`: 6:00 h ohne Pause ist in Ordnung,
      6:01 h mit 29 min erzeugt einen Hinweis, 8 h mit 30 min ist in Ordnung, 9:01 h mit
      30 min erzeugt einen Hinweis, 10 h mit 45 min ist in Ordnung und 06:00–12:20 mit 20 min
      ist in Ordnung. Dazu kommen die drei Nachtschichtfälle 22:00–06:00, 23:00–05:00 und
      20:00–06:00 mit 30 min Pause.
- [x] Integrationstest: Anlegen einer 8-h-Schicht ohne Pause → 201 mit `breakWarning`. `GET`
      liefert den Hinweis an der Schicht. Nach Korrektur der Pause liefert die API `null`.
- [x] Komponententests für den Live-Hinweis beim Ändern der Endzeit, das Speichern mit Hinweis,
      die Schichtvorlage und die Warnzeichen mit Text in Woche und Monat.
- [x] Gezielte Jest-Läufe für API und Verwaltung gemäß Prüfvorgabe, beide Typprüfungen und
      Management-Lint erfolgreich. Die API hat kein Lint-Ziel (siehe
      [bekannte Einschränkungen](../../../docs/known-issues.md)). Alle Testdaten sind erfunden.
