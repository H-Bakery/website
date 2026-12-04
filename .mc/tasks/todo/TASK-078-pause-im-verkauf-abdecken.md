---
id: TASK-078
title: Dienstplan - Pause im Verkauf abgedeckt? (Besetzung)
slug: pause-im-verkauf-abdecken
status: backlog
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
updated: 2026-12-04
---

# Dienstplan - Pause im Verkauf abgedeckt? (Besetzung)

## Kontext

Aus dem Mitarbeitergespräch vom 03.12.2026: Steht eine Verkäuferin länger als 6 h allein im Laden,
muss sie trotzdem 30 min Pause machen. Dann muss entweder jemand anderes den Laden übernehmen oder
der Laden ist in der Zeit zu. **Entscheidung des Inhabers offen:** Vertretung, Schluss um 13:00
statt 13:30 oder eine kurze Mittagsschließung. Eine feste Pausenzeit gibt es nicht.

Heute zählt die „Besetzung Verkauf“ eine Schicht von Beginn bis Ende; „die Pause hat keine
Uhrzeit und ist keine Lücke“ (`docs/domains/dienstplan.md`). Ein Tag mit einer einzigen
8-h-Schicht im Verkauf heißt deshalb „durchgehend besetzt“, obwohl der Laden während der Pause
leer ist.

## Umfang

- Kern (`vacation.core.js`, in der Besetzungsrechnung): je Schicht im Verkauf, die nach
  `breakCheck` (TASK-077) eine Pause braucht oder eine geplant hat, prüfen, ob eine andere Person
  im Verkauf die Pause abdecken kann. **Pausenfenster:** die Pause muss so liegen, dass davor und
  danach höchstens 6 h Arbeit liegen - Beginn der Pause frühestens `Ende − 6 h − Pause`, spätestens
  `Beginn + 6 h` (Schicht 05:30-13:30 mit 30 min → Pausenbeginn 07:00-11:30). Abgedeckt ist sie,
  wenn eine andere Person im Verkauf von einem Pausenbeginn in diesem Fenster an mindestens die
  Pausenlänge (geplant, sonst die nötige) **zusammenhängend** da ist. Ergebnis je Tag:
  `breakCover: [{ employeeId, breakMinutes, window: { from, to }, covered, coveredBy: [...] }]`.
- Liegt das Fenster ganz oder teilweise außerhalb der Öffnungszeit (Schicht beginnt lange vor dem
  Öffnen oder endet nach Ladenschluss), zählt dieser Teil als abgedeckt - der Laden ist dann zu -
  mit dem Text „Pause außerhalb der Öffnungszeit möglich“.
- Oberfläche: in der Zeile „Besetzung Verkauf“ je Tag zusätzlich „Pause von Vera nicht abgedeckt“
  (Warnzeichen + Text, Kurzname wie bisher) bzw. „Pause von Vera: Bernd 10:00-12:00“. Ein Tag mit
  nicht abgedeckter Pause heißt nicht mehr „durchgehend besetzt“.
- (i)-Erklärung in `src/lib/dienstplanInfo.ts`: die App kennt keine Pausenzeit und prüft nur, ob
  im möglichen Pausenfenster jemand anderes lange genug da ist (oder der Laden dann ohnehin zu
  ist).
- `docs/domains/dienstplan.md` nachziehen.

**Nicht-Ziel (wartet auf die Entscheidung):** Mittagsschließung als Öffnungszeit mit Unterbrechung
oder früherer Ladenschluss. Beides wäre eine Änderung in `opening-hours.core.js` **und**
`apps/bakery-landing/src/config/openingHours.ts` (der Test daneben verlangt Gleichstand) - eigene
Aufgabe, sobald der Inhaber entschieden hat. Hinweis für die Entscheidung: auch mit Schluss um
13:00 bleibt eine Frühschicht ab dem Öffnen über 6 h, die Pause also Pflicht.

## Abnahme

- [ ] Unit-Test: eine Person 05:30-13:30 mit 30 min allein im Verkauf → `covered: false`, Tag
      nicht „durchgehend besetzt“.
- [ ] Unit-Test: zweite Person 10:00-12:00 im Verkauf → `covered: true`, `coveredBy` nennt sie.
- [ ] Unit-Test: zweite Person nur 20 min überlappend bei 30 min Pause → `covered: false`.
- [ ] Unit-Test: Vertretung nur 05:30-06:30 (vor dem Pausenfenster 07:00-11:30) → `covered: false`.
- [ ] Unit-Test: Schicht 04:00-11:00 mit 30 min, Öffnung 05:30 → Fenster 04:30-10:00 beginnt vor
      dem Öffnen → abgedeckt mit Text „Pause außerhalb der Öffnungszeit möglich“.
- [ ] Unit-Test: Schicht ≤ 6 h ohne Pause → kein Eintrag; Backstube zählt nicht als Vertretung.
- [ ] Komponenten-Test: Text in der Besetzungszeile; `npx nx test bakery-api`,
      `npx nx test bakery-management`, Lint, Typprüfung grün; nur erfundene Personen.
