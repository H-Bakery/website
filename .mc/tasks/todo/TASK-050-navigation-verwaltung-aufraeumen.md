---
id: TASK-050
title: Navigation der Verwaltung aufräumen - Gruppen nach Tagesablauf, Reiter, untere Leiste, „Heute"
slug: navigation-verwaltung-aufraeumen
status: todo
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - navigation
  - ux
  - mobil
  - rollen
sprint: ''
depends_on: []
due_date: ''
created: 2026-11-29
updated: 2026-11-29
---

# Navigation der Verwaltung aufräumen - Gruppen nach Tagesablauf, Reiter, untere Leiste, „Heute"

## Kontext

Der Inhaber: „den aufräumen, quasi die Navigation". Die Seitenleiste der Verwaltung
(`apps/bakery-management`) ist mit jedem Feature um einen Eintrag gewachsen - Backzettel,
Vorbestellungen, Sammelstelle Mörsbach, Rest am Abend, Abgleich, Backschrank (CAP), Dienstplan,
Finanzen, Belege, Rechnungen … Heute ist sie eine **flache Liste ohne Gruppen**: der Inhaber sieht im
Pilotbetrieb **25 Einträge** (an der PIN-Station 17), Verkauf 10, Backstube 7, Fahrer 5. Die
Reihenfolge folgt der Baugeschichte, Finanzen stehen als fünf Einträge da, Rest/Abgleich an drei
Stellen, Beschriftungen sind uneinheitlich („Dashboard", „Verkaufspartner" vs. „Backschrank"), und
unter 900 px (Handy, Tablet hochkant) liegt alles hinter „☰".

Bestand, Recherche (NN/g, Material/Android, Apple HIG, Lightspeed, Square, Toast) und der
vollständige Vorschlag mit Vorher/Nachher-Tabelle:
**[`docs/konzepte/navigation-verwaltung.md`](../../../docs/konzepte/navigation-verwaltung.md)**.
Offene Fragen: [`docs/offene-fragen.md`](../../../docs/offene-fragen.md#task-050---navigation-der-verwaltung-entschieden).

## Ziel

- Fünf Gruppen nach dem Tagesablauf - **Backen · Laden · Auswertung · Büro · Sortiment** - plus
  „Heute" oben und Benutzer & Stationen / Einstellungen / Hilfe unten. Inhaber **25 → 18** Einträge,
  keine Gruppe mehr als vier.
- Zusammengehörige Seiten als **Reiter** auf der Seite (Finanzen, Kasse, Rest & Abgleich,
  Vorbestellungen mit Sammelstelle, Backzettel mit Grundmengen, Dienstplan mit Mitarbeitern).
- Rollen **filtern dieselbe Gliederung** (`ROLE_ACCESS`), keine eigenen Menüs je Rolle; Rechte
  ändern sich nicht.
- Unter 900 px eine **untere Leiste mit 3–4 Zielen je Rolle** plus „Menü".
- **„Heute"** ersetzt das Dashboard: die nächsten Aufgaben des Tages statt Schnellzugriff-Kacheln.

**Nicht-Ziel:** Adressen umbenennen, Rechte ändern, neue Fachfunktionen. Der Mikrofon-Knopf
(„Sprache", TASK-048/049) bleibt in „Rest am Abend" und wird kein Menüeintrag.

## Umsetzung (kleine PRs, Reihenfolge im Konzept §5)

1. Gruppen + Reihenfolge, `PILOT_UPCOMING_NAVIGATION` in die Hauptliste falten, doppelte Symbole
   ersetzen (keine Umbenennung).
2. Reiter Finanzen (Übersicht · Buchungen · Belege · Monat · Jahr · Tagesziel).
3. Reiter Kasse (Kassenberichte + Analysen) und Rest & Abgleich.
4. Sammelstelle als Reiter in Vorbestellungen (nach Antwort N1).
5. Namen vereinheitlichen, Hilfe-Texte/Onboarding/E2E nachziehen.
6. Untere Leiste je Rolle unter 900 px (nach Antwort N3).
7. „Heute"-Startseite (nach Antwort N3/N5).
8. Optional: „Springen zu …" (N6).

## Abnahme

- [ ] Seitenleiste ab 900 px mit Gruppenüberschriften in der Reihenfolge Heute · Backen · Laden ·
      Auswertung · Büro · Sortiment · (unten) Benutzer & Stationen, Einstellungen, Hilfe; leere
      Gruppen erscheinen nicht.
- [ ] Inhaber (persönlich) höchstens 18 Einträge, PIN-Station höchstens 14, Verkauf höchstens 9,
      Fahrer höchstens 4; nachgewiesen in `layout.roles.spec.tsx`/`roles.spec.ts`.
- [ ] An einer PIN-Station fehlt die Gruppe „Büro" samt Benutzer; ein grauer Hinweis sagt, dass sie
      nur mit persönlicher Anmeldung erscheint.
- [ ] Finanzen, Kasse, Rest & Abgleich (und nach N1 Vorbestellungen) haben Reiter; der Eintrag der
      Seitenleiste bleibt auf jeder Unterseite markiert (`aria-current`).
- [ ] **Keine Adresse bricht:** jede heutige Route öffnet dieselbe Seite; wird doch eine verschoben,
      steht sie in `OLD_PAGE_REDIRECTS` mit Test in `oldPageRedirects.spec.ts`.
- [ ] Rollen-Matrix unverändert (`roles.spec.ts` grün ohne Änderung an `ROLE_ACCESS`-Routen).
- [ ] Ein Name je Sache in Seitenleiste, Pfadzeile, Seitentitel, „Heute", Hilfe (`spickzettel.ts`)
      und `docs/onboarding.md`; keine englischen Menünamen außer „Social Media" (falls N2 so
      entschieden).
- [ ] Keine zwei Einträge mit demselben Symbol.
- [ ] Unter 900 px untere Leiste je Rolle mit Beschriftung, Touch-Ziele ≥ 48 px, im Druck
      ausgeblendet; Playwright bei 390, 820 und 1180 px in hell und dunkel ohne waagrechtes
      Scrollen.
- [ ] „Heute" zeigt je Rolle nur Karten, deren Seite die Rolle öffnen darf (gleiche Regel wie heute
      `allowed()` im Dashboard), und keine Schnellzugriff-Kacheln mehr.
- [ ] `docs/domains/verwaltung.md` beschreibt die neue Gliederung; nur synthetische Daten in Tests
      und Bildschirmfotos.
