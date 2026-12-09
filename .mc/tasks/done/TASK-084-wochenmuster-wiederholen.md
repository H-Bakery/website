---
id: TASK-084
title: Dienstplan - Wochenmuster wiederholen (Stammplan)
slug: wochenmuster-wiederholen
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
  der Samstag, also die Nacht von Freitag auf Samstag) - so zeigt es der Dialog auch an.
  Ende vor Beginn endet am Folgetag (TASK-075, siehe Umsetzung). Für jede erzeugte Schicht
  gelten `checkShiftTimes` und der Pausenhinweis aus TASK-077.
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

**Nicht-Ziel:** Gespeicherter Stammplan mit „gültig ab“,
Rotation über mehrere Wochen (A/B-Woche), automatisches Nachplanen bei neuen Abwesenheiten.

## Umsetzung

Nachtschichten werden als bewusste Abweichung von der ursprünglichen Aufgabe wiederholt.
Wochentag und Zielzeitraum beziehen sich auf das Startdatum. Der Dialog kennzeichnet ein
Ende am Folgetag. Schließ- und Sondertage werden nach `shiftMainDate` geprüft. Abwesenheit,
auch halbtägig, und Beschäftigung werden für jeden Tag mit Arbeitsminuten geprüft.
`shiftsOverlap` prüft Konflikte über Mitternacht. Überschneiden sich zwei Musterzeilen
derselben Person, wird das ganze Muster mit Angabe der Zeilen abgelehnt. So hängt das
Ergebnis nicht von der Reihenfolge der Zeilen ab.

Die Quellwoche liefert Person, Startwochentag, Uhrzeiten und Pause. Notizen bleiben bei
der ursprünglichen Schicht, da sie sich auf deren Einsatz beziehen können. Die Vorschau
schreibt nichts. Die Übernahme liest und prüft erneut und speichert Lauf, Schichten
und Audit in einer Transaktion.

Ein echtes Schicht-PATCH setzt `batch_edited` dauerhaft, auch bei einer reinen Notizänderung
oder Verschiebung aus dem Laufzeitraum. Damit schützt die Rücknahme auch Schichten, deren
ursprüngliche Werte später wiederhergestellt wurden. Ein PATCH ohne Änderung setzt das
Merkmal nicht. Gelöschte Schichten werden übergangen. Im Kalenderkopf stehen die letzten
fünf Läufe. Die fachlichen Vorgaben bis zur Entscheidung stehen in
[`docs/offene-fragen.md`](../../../docs/offene-fragen.md).

## Abnahme

- [x] Unit-Test (erfundener Bernd, Muster Di-Fr 02:00-08:00, Sa 00:00-08:00, vier Wochen ohne
      Feiertag): 20 Schichten, alle am richtigen Datum, Sa ab 00:00 am Samstag.
- [x] Unit-Test: Zeitraum mit Weihnachten - 25./26.12. übersprungen mit Feiertagsname; ein
      Schließtag aus dem Kalender übersprungen mit Notiz; Montag (Ruhetag) nie angelegt.
- [x] Unit-Test: Urlaub Mi-Fr → diese Tage `abwesend`; halber Tag ebenfalls übersprungen und
      benannt.
- [x] Unit-Test: bestehende Schicht Di 03:00-07:00 → Konflikt, nichts überschrieben; bestehende
      Schicht Di 14:00-16:00 → neue Schicht trotzdem angelegt.
- [x] Unit- und Integrationstests für Nachtschichten: Di 22:00-06:00 über zwei Wochen
      beginnt an beiden Dienstagen und endet am Folgetag. So 23:00-05:00 entfällt wegen
      Ruhetag Montag, Mo 23:00-05:00 wird angelegt. Überschneidungen und Urlaub am Folgetag
      werden erkannt, ebenso ein Beschäftigungsende am Starttag. Beginn gleich Ende und
      überlappende Musterzeilen werden abgelehnt.
- [x] Integrationstest: `dryRun` schreibt nichts; Anlegen in einer Transaktion; Rückgängig löscht
      nur unveränderte Schichten des Laufs und nennt die geänderten; 403 für andere Rollen und an
      der PIN-Station.
- [x] Komponenten-Test: Vorschau zeigt Zahlen und Listen, „Rückgängig“ nach dem Anlegen.
- [x] Migrationstest für Bestandsschichten, Index und Rückbau.
- [x] Gezielte Jest-Tests in API und Verwaltung, Lint, Typprüfung und Prettier grün.
      Die Tests verwenden erfundene Personen.
