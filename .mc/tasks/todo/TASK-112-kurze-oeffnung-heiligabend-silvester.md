---
id: TASK-112
title: Kürzere Öffnung an normalen Werktagen (24.12., 31.12.) - offen_bis ohne Typwechsel
slug: kurze-oeffnung-heiligabend-silvester
status: todo
priority: 1
owner: ''
projects: []
customers: []
tags:
  - kalender
  - dienstplan
  - wochenplan
  - oeffnungszeiten
sprint: ''
depends_on: []
due_date: 2026-12-23
created: 2026-12-21
updated: 2026-12-21
---

# Kürzere Öffnung an normalen Werktagen (24.12., 31.12.)

## Problem

Heiligabend und Silvester ist der Laden nur bis 12:00 offen. Dienstplan und Wochenplan zeigen
aber die normale Donnerstagszeit 05:30–13:30:

- Dienstplan, „Besetzung Verkauf“: Am 24.12. steht „Lücke“, obwohl der Verkauf bis 12:00 besetzt
  ist. Die Lücke wird gegen das Ende 13:30 gerechnet.
- Wochenplan (`GET /api/wochenplan/<KW>`, WhatsApp-Post `mitarbeiter-wochenplan`) zeigt
  „Do 24.12. · 05:30–13:30 Uhr“.

Gemeldet vom Inhaber am 21.12.2026. **Eilt:** Für den 24.12. muss es bis Mi 23.12. abends
stimmen, für den 31.12. bis Mi 30.12.

## Ursache

- `vacation.core.js` `dayInfo()` kürzt die Öffnungszeit bereits mit `k.openUntil`, wenn er
  kleiner als `hours.closes` ist.
- Aber `kalender.core.js` (Prüfung der `tage`, um Zeile 445) erlaubt `offen_bis` nur bei
  `typ: sonderoeffnung | wie-sonntag`.
- Für einen normalen offenen Werktag gibt es also keinen Weg, das Ende zu kürzen.
- hq `config/kalender.yaml` sagt dazu ausdrücklich: „Ein normaler Werktag mit kürzerer
  Öffnung (24.12., 31.12.) braucht keinen Eintrag“. Für den Backzettel stimmt das, für
  die Öffnungszeit nicht.
- `HALF_DAYS` in `vacation.core.js` kennt die beiden Tage nur als Urlaubsgewicht 0,5, nicht als
  Öffnungszeit.

## Lösung (Vorschlag)

1. **App (`kalender.core.js`):** Ein Eintrag ohne Typwechsel, der nur das Ende kürzt. Zwei Wege,
   beim Bauen entscheiden und hier festhalten:
   - neuer Typ `kurz`: offen, Tag bleibt sonst `normal`, `offen_bis` Pflicht; oder
   - `offen_bis` ohne `typ` erlauben (Eintrag ändert nur die Anzeige).
   - In beiden Fällen gilt: Backtag, Teigtag, `baseWeekday` und die Nachbarlogik (`before`)
     bleiben genau wie ohne Eintrag.
   - Für den 24.12. rechnet die App heute den „Samstags-Satz“ (Teig für So 27.12. und
     Di 29.12.). Der muss so bleiben.
   - Die Begründung dafür steht in hq `kalender.yaml`, Zeile 30.
   - `dayKindText` zeigt „offen bis 12:00 Uhr“, Label wie ein normaler Tag.
2. **Nicht** `sonderoeffnung` mit `wie: 4` als Abkürzung: das stellt den Backzettel für den
   24.12. auf Donnerstag-Mengen um.
3. **hq:** Erst nach dem Merge hier: `scripts/validate/sync-from-website.sh` (die Prüfung in hq
   ist eine Kopie von `kalender.core.js`), dann in `config/kalender.yaml` Einträge für
   2026-12-24 und 2026-12-31 mit `offen_bis: "12:00"` und Notiz. Den Kopfkommentar (Zeilen 22–24
   und 30/34) anpassen. In dieser Reihenfolge, sonst lehnt die hq-CI den Eintrag ab.
4. **Doku:** `docs/domains/dienstplan.md` (Abschnitt Öffnungszeit/Kalender) und das hq-Format
   im Kopf von `kalender.yaml`.

## Abnahme

- Unit-Tests (`kalenderCore.test.js`, `vacationCore` bzw. Dienstplan-Kern) für 24.12. und 31.12.:
  - `dayInfo(...).openingHours.closes === '12:00'`;
  - eine Besetzung bis 12:00 ergibt keine „Lücke“, eine bis 10:00 eine Lücke 10:00–12:00;
  - `GET /api/wochenplan/<KW>` liefert für den Tag `closes: "12:00"`.
- Backzettel unverändert: `computeDoughDay` / `dayKind` für 23.12.–29.12. und 30.12.–05.01. mit
  und ohne den neuen Eintrag gleich (Snapshot-Vergleich im Test).
- Prüfung: `offen_bis` an einem Ruhetag oder geschlossenen Tag bleibt ein Fehler; `offen_bis`
  nach dem regulären Ende verlängert weiter nicht.
- `whatsapp-eingang`: Antworttexte mit Öffnungszeiten (`app_settings.whatsapp_oeffnungszeiten`,
  nur je Wochentag) prüfen, ob sie am 24./31.12. 13:30 nennen. Falls ja, als eigene Folgeaufgabe
  notieren, nicht hier lösen.
- Nach Deploy + hq-Merge: Dienstplan KW 52 zeigt am 24.12. keine Lücke mehr, der Wochenplan
  „Do 24.12. · 05:30–12:00 Uhr“.

## Nicht Teil dieser Aufgabe

- Ein Hinweis an die Mitarbeiter-Gruppe in WhatsApp. Das entscheidet der Inhaber.
- Urlaubsgewicht 0,5 (`HALF_DAYS`) bleibt, wie es ist.
