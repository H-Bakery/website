---
id: TASK-092
title: Dienstplan übersichtlicher
slug: dienstplan-uebersicht
status: done
priority: 2
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
  - ux
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-14
updated: 2026-12-14
---

# Dienstplan übersichtlicher

## Kontext

Die Seite `/admin/dienstplan` war mit „Wer ist da“ (TASK-090) und Inhabern ohne Lohn (TASK-091)
voll: drei Zeilen Bedienelemente, ein doppelter Link zu Stunden & Lohn, ein Dauertext, viele
leere Zeilen, lange Texte in Stunden- und Besetzungsspalte, am Handy eine breite Tabelle.
Nur Layout, Hierarchie und Dichte - jede Funktion und jede API bleibt.

## Umfang

1. **Eine Leiste:** Pfeile mit „KW 51“ als Titel (Datumsbereich darunter), Kalender-Symbol,
   „Heute“, Ansicht, Bereich. Schichtvorlagen, Wiederholen, Letzte Wiederholungen hinter „Mehr“;
   Link „Stunden & Lohn für …“ entfällt (Reiter reicht); Hinweis hinter (i).
2. **Wer ist da:** Kopfzeile „2 da, davon 1 in Pause“ + Stand; Anwesende mit „seit 05:02 ·
   3:41 h“, Pause als Ring „Pause seit 09:30“; vergessenes Ausstempeln getrennt in Gelb
   („eingestempelt seit Fr 11.12., 05:13 - Ausstempeln fehlt“); leer = eine Zeile.
3. **Dichte:** Personen ohne Eintrag in der Woche je Bereich in einer Zeile mit Namen und
   „Einblenden“.
4. **Stunden:** „Plan / Soll“ und die Differenz farbig darunter; „–“ statt „Soll offen“;
   `mitinhaber` ohne Soll nur Plan. Voller Satz für Screenreader.
5. **Besetzung Verkauf:** kurzer Status („besetzt“, „Lücke“, „Pause offen“), voller Text als
   Hinweis, im Druck und für Screenreader; Tag antippen blendet die Details ein.
6. **Ruhetag** ohne Einträge: schmale Spalte.
7. **Handy/Tablet:** unter 600 px Tag für Tag (Tagewahl, Besetzung, Eingeteilte, freie Namen
   zum Anlegen); Tablet: Stunden unter dem Namen statt waagrecht scrollen; Ziele ≥ 44 px.
8. **Bug:** Nach dem Anlegen eines `mitinhaber` kein „Im Profil den Urlaubsanspruch eintragen“.

## Nicht-Ziel

Neue Funktionen, API-Änderungen, Monats- und Jahresansicht neu gestalten (nur die Leiste).

## Abnahme

- [x] Screenshots 1440/820/390 vorher/nachher mit synthetischen Daten (PR).
- [x] Komponenten-Tests: Leiste/Mehr/Hinweis, zusammengefasste Zeilen, schmaler Ruhetag,
      Handy-Tagesansicht, Stunden-Zahlen, Besetzungsstatus, Wer ist da, Mitinhaber-Meldung.
- [x] E2E `management-dienstplan.spec.ts` an Leiste, Handy-Tagesansicht und eingeklappte
      Zeilen angepasst.
- [x] Doku: `docs/domains/dienstplan.md` (Oberfläche), `docs/domains/personalsteuerung.md` 7.5.
