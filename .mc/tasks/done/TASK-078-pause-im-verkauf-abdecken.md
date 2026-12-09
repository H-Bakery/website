---
id: TASK-078
title: Dienstplan - Pause im Verkauf abgedeckt? (Besetzung)
slug: pause-im-verkauf-abdecken
status: done
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
sprint: ''
depends_on:
  - TASK-077
due_date: ''
created: 2026-12-04
updated: 2026-12-09
---

# Dienstplan - Pause im Verkauf abgedeckt? (Besetzung)

## Kontext

Aus dem Mitarbeitergespräch vom 03.12.2026: Steht eine Verkäuferin länger als 6 h allein im Laden,
muss sie trotzdem 30 min Pause machen. Dann muss entweder jemand anderes den Laden übernehmen oder
der Laden ist in der Zeit zu. **Entscheidung des Inhabers offen:** Vertretung, Schluss um 13:00
statt 13:30 oder eine kurze Mittagsschließung. Eine feste Pausenzeit gibt es nicht.

Vor TASK-078 zählte die „Besetzung Verkauf“ eine Schicht von Beginn bis Ende. Ein Tag
mit einer einzigen 8-h-Schicht im Verkauf hieß deshalb „durchgehend besetzt“, obwohl
während der Pause niemand im Laden war.

## Umfang

- Kern (`vacation.core.js`, in der Besetzungsrechnung): je Schicht im Verkauf, die nach
  `breakCheck` (TASK-077) eine Pause braucht oder eine geplant hat, prüfen, ob eine andere Person
  im Verkauf die Pause abdecken kann. **Pausenfenster:** die Pause muss so liegen, dass davor und
  danach höchstens 6 h Arbeit liegen - Beginn der Pause frühestens `Ende − 6 h − Pause`, spätestens
  `Beginn + 6 h` (Schicht 05:30-13:30 mit 30 min → Pausenbeginn 07:00-11:30). Abgedeckt ist sie,
  wenn eine andere Person im Verkauf von einem Pausenbeginn in diesem Fenster an mindestens die
  Pausenlänge (geplant, sonst die nötige) **zusammenhängend** da ist. Ergebnis je Tag:
  `breakCover: [{ employeeId, breakMinutes, window: { from, to } | null, covered, coveredBy: [...] }]`.
  Zwei nahtlose Schichten derselben Vertretung zählen zusammen. Eine feste Pause der
  Vertretung unterbricht ihre Anwesenheit. Ein leeres Fenster ergibt `covered: false`.
- Passt die ganze Pause bei einem Beginn im Fenster vor die Öffnung oder nach den Ladenschluss,
  gilt sie als abgedeckt. Die Anzeige sagt „Pause außerhalb der Öffnungszeit möglich“.
- Oberfläche: in der Zeile „Besetzung Verkauf“ je Tag zusätzlich „Pause von Vera nicht abgedeckt“
  (Warnzeichen + Text, Kurzname wie bisher) bzw. „Pause von Vera: Bernd 10:00-12:00“. Ein Tag mit
  nicht abgedeckter Pause heißt nicht mehr „durchgehend besetzt“.
- (i)-Erklärung in `src/lib/dienstplanInfo.ts`: Eine Vertretung muss die ganze Pause
  am Stück übernehmen können. Eine vollständige Pause bei geschlossenem Laden ist
  ebenfalls möglich.
- `docs/domains/dienstplan.md` nachziehen.

**Mittagsschließung abgetrennt → TASK-087.** Die Entscheidung zu einer Unterbrechung der
Öffnungszeit oder zu früherem Ladenschluss steht in
[TASK-087](../todo/TASK-087-mittagsschliessung-verkauf.md).

## Abnahme

- [x] Unit-Test: eine Person 05:30-13:30 mit 30 min allein im Verkauf → `covered: false`, Tag
      nicht „durchgehend besetzt“.
- [x] Unit-Test: zweite Person 10:00-12:00 im Verkauf → `covered: true`, `coveredBy` nennt sie.
- [x] Unit-Test: zweite Person nur 20 min überlappend bei 30 min Pause → `covered: false`.
- [x] Unit-Test: Vertretung nur 05:30-06:30 (vor dem Pausenfenster 07:00-11:30) → `covered: false`.
- [x] Unit-Test: Schicht 04:00-11:00 mit 30 min, Öffnung 05:30 → Fenster 04:30-10:00 beginnt vor
      dem Öffnen → abgedeckt mit Text „Pause außerhalb der Öffnungszeit möglich“.
- [x] Unit-Test: Schicht ≤ 6 h ohne Pause → kein Eintrag; Backstube zählt nicht als Vertretung.
- [x] Unit- und Integrationstest: Nachtschicht mit Fenster über Mitternacht erscheint
      einmal am Folgetag und kann vollständig außerhalb der Öffnungszeiten pausieren.
- [x] Unit-Tests: dieselbe Person bei nahtlosen Schichten, leeres Pausenfenster und
      feste Pausen von Vertretungen.
- [x] Integrationstest: ausgeschiedene Vertretung außerhalb des Abfragezeitraums
      liefert nur eine Namensreferenz in `substitutes`.
- [x] Komponenten-Test: Text in der Besetzungszeile, Details und (i)-Erklärung.
      Gezielte Jest-Läufe für API und Verwaltung, Lint und Typprüfung. Nur erfundene Personen.
