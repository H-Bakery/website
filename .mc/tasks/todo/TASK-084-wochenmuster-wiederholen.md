---
id: TASK-084
title: Dienstplan - Wochenmuster wiederholen (Stammplan)
slug: wochenmuster-wiederholen
status: backlog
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
updated: 2026-12-04
---

# Dienstplan - Wochenmuster wiederholen (Stammplan)

## Kontext

Für die Backstube ist im Dienstplan bisher **keine einzige Schicht** geplant: rund 40 Schichten im
Monat einzeln anzulegen ist im Alltag nicht machbar. Ohne Schichten gibt es aber weder Stunden
noch Lohnkosten, und die Stundenmeldung mit Zuschlägen an den Steuerberater (TASK-076, PR #210)
hat nichts zu melden. Die Arbeitszeiten sind in der Regel jede Woche gleich, z. B. (erfunden)
Bernd „Di-Fr 02:00-08:00, Sa 00:00-08:00“, Vera „Di-Do 02:00-08:00“.

Heute gibt es nur Schichtvorlagen, die die Zeiten **einer** Schicht vorfüllen
(`docs/domains/dienstplan.md` „Regeln“, `ShiftTemplatesDialog.tsx`). Diese Aufgabe legt viele
Schichten auf einmal an - aus einer geplanten Woche oder aus einem Wochenmuster je Person.

## Umfang

- **Zwei Quellen, ein Dialog** „Wiederholen“ im Kopf des Kalenders (nur `inhaber`, persönliche
  Sitzung wie der ganze Dienstplan):
  1. **Woche übernehmen:** die gezeigte Woche (Mo-So) als Muster, wahlweise nur bestimmte
     Personen oder ein Bereich.
  2. **Wochenmuster je Person:** Person wählen, Wochentage als Chips, Beginn/Ende/Pause (auch über
     eine Schichtvorlage), mehrere Zeilen je Person möglich („Di-Fr 02:00-08:00“ und
     „Sa 00:00-08:00“). Vorgabe: das Muster wird nicht dauerhaft gespeichert (offene Frage, ob ein
     gespeicherter Stammplan gewünscht ist).
     Dazu Zeitraum: ab (Vorgabe: Montag nach der Quellwoche bzw. heute) bis zu einem gewählten Datum,
     höchstens 26 Wochen.
- **Kern** (`vacation.core.js`, eine Implementierung, rein):
  `repeatShifts({ pattern, from, to, days, employees, absences, existingShifts })` →
  `{ create: [...], skipped: [{ date, employeeId, reason }], conflicts: [{ date, employeeId, existingShiftId }] }`.
  Übersprungen wird mit Grund:
  - geschlossener Tag nach `dayInfo` (Ruhetag, gesetzlicher Feiertag, Schließtag des Kalenders):
    `geschlossen` mit Name des Tages;
  - Sondertag (`sonderoeffnung`, `wie-sonntag`, `teigtag`): `sondertag` - **nicht** automatisch
    angelegt, sondern „bitte von Hand“ (Vorgabe, offene Frage);
  - ganztägige Abwesenheit der Person (geplant oder genehmigt): `abwesend`; ein halber Tag ebenso
    (Vorgabe, steht als „halber Tag“ in der Liste);
  - außerhalb der Beschäftigung oder Person inaktiv: `nicht_beschaeftigt`.
    **Konflikt:** hat die Person an dem Tag schon eine Schicht, die sich mit der neuen überschneidet,
    wird **nichts überschrieben** - die neue Schicht entfällt und steht unter „Konflikte“. Eine
    nicht überschneidende Schicht am selben Tag bleibt stehen, die neue kommt dazu.
- **Uhrzeiten:** eine Schicht ab 00:00 gehört zu dem Tag, an dem sie beginnt („Sa 00:00-08:00“ ist
  der Samstag, also die Nacht von Freitag auf Samstag) - so zeigt es der Dialog auch an. Muster mit
  Ende vor Beginn (über Mitternacht) lehnt der Dialog ab mit Verweis auf TASK-075; die Regeln von
  `checkShiftTimes` gelten für jede erzeugte Schicht, ebenso der Pausenhinweis aus TASK-077, falls
  schon gebaut.
- **Erst Vorschau, dann anlegen:** `POST /api/dienstplan/shifts/repeat` mit `dryRun: true` liefert
  das Ergebnis des Kerns; der Dialog zeigt „n Schichten anlegen, m übersprungen, k Konflikte“ mit
  aufklappbaren Listen. „Anlegen“ schickt dasselbe ohne `dryRun`; die API rechnet **neu** auf dem
  aktuellen Stand und legt alles in **einer Transaktion** an.
- **Ein Rückgängig je Lauf:** Migration (additiv) `shift_batches` (`id`, `created_at`, `created_by`,
  Zeitraum, Anzahl) und `shifts.batch_id` (nullable). `DELETE /api/dienstplan/shift-batches/:id`
  löscht die Schichten des Laufs, **die seitdem nicht geändert wurden**; geänderte bleiben stehen
  und werden genannt. Nach dem Anlegen zeigt die Seite „42 Schichten angelegt - Rückgängig“; der
  Lauf bleibt danach im Kopf des Kalenders („Letzte Wiederholungen“) rückgängig zu machen.
- Fehler mit `message` (deutsch) und `error`; Audit „Wochenmuster übernommen: n Schichten,
  Zeitraum …“ und „Wiederholung rückgängig: n Schichten“, ohne Namen und Notizen.
- `docs/domains/dienstplan.md`, `docs/api/dienstplan.md` nachziehen.

**Nicht-Ziel:** Schichten über Mitternacht (TASK-075), gespeicherter Stammplan mit „gültig ab“,
Rotation über mehrere Wochen (A/B-Woche), automatisches Nachplanen bei neuen Abwesenheiten.

## Abnahme

- [ ] Unit-Test (erfundener Bernd, Muster Di-Fr 02:00-08:00, Sa 00:00-08:00, vier Wochen ohne
      Feiertag): 20 Schichten, alle am richtigen Datum, Sa ab 00:00 am Samstag.
- [ ] Unit-Test: Zeitraum mit Weihnachten - 25./26.12. übersprungen mit Feiertagsname; ein
      Schließtag aus dem Kalender übersprungen mit Notiz; Montag (Ruhetag) nie angelegt.
- [ ] Unit-Test: Urlaub Mi-Fr → diese Tage `abwesend`; halber Tag ebenfalls übersprungen und
      benannt.
- [ ] Unit-Test: bestehende Schicht Di 03:00-07:00 → Konflikt, nichts überschrieben; bestehende
      Schicht Di 14:00-16:00 → neue Schicht trotzdem angelegt.
- [ ] Unit-Test: Muster 22:00-06:00 → abgelehnt mit Verweis auf Schichten über Mitternacht.
- [ ] Integrationstest: `dryRun` schreibt nichts; Anlegen in einer Transaktion; Rückgängig löscht
      nur unveränderte Schichten des Laufs und nennt die geänderten; 403 für andere Rollen und an
      der PIN-Station.
- [ ] Komponenten-Test: Vorschau zeigt Zahlen und Listen, „Rückgängig“ nach dem Anlegen.
- [ ] `npx nx test bakery-api`, `npx nx test bakery-management`, Lint, Typprüfung grün; nur
      erfundene Personen.
