---
id: TASK-050
title: Navigation der Verwaltung aufräumen - Gruppen nach Tagesablauf, Reiter, untere Leiste, „Heute"
slug: navigation-verwaltung-aufraeumen
status: done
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

## Umgesetzt

1. Seitenleiste nach Tagesablauf gruppiert (#199).
2. Finanzen mit sechs Reitern gebündelt (#200).
3. Reiter für Kasse und Rest & Abgleich eingeführt (#201).
4. Sammelstelle Mörsbach in Vorbestellungen aufgenommen (#202).
5. „Heute“ mit Karten je Rolle und Belegfoto für den persönlich angemeldeten Inhaber
   eingeführt. Der Verkauf startet auf „Heute“ (#203).
6. Untere Leiste je Rolle für Handy und Tablet hochkant eingeführt (#204).
7. Namen, Symbole und zugehörige Texte vereinheitlicht (#205).
8. Untermenü-Code entfernt, Abnahmetests ergänzt und die Navigation dokumentiert.

Die Suche „Springen zu …“ ist gemäß N6 zurückgestellt. Die Reiter „Tage · Grundmengen“ im
Backzettel und „Plan · Mitarbeiter“ im Dienstplan sind optionale Folgearbeit. Die bestehenden
Schaltflächen „Grundmengen“ und „Mitarbeiter“ führen weiterhin zu den entsprechenden Seiten.

## Abnahme

- [x] Seitenleiste ab 900 px mit Gruppenüberschriften in der Reihenfolge Heute · Backen · Laden ·
      Auswertung · Büro · Sortiment · (unten) Benutzer & Stationen, Einstellungen, Hilfe; leere
      Gruppen erscheinen nicht.
- [x] Im Pilotbetrieb für Inhaber (persönlich) höchstens 18 Einträge, PIN-Station höchstens 14,
      Verkauf höchstens 9, Fahrer höchstens 4. Das prüft `layout.roles.spec.tsx`.
- [x] An einer PIN-Station fehlt die Gruppe „Büro" samt Benutzer; ein grauer Hinweis sagt, dass sie
      nur mit persönlicher Anmeldung erscheint.
- [x] Finanzen, Kasse, Rest & Abgleich (und nach N1 Vorbestellungen) haben Reiter; der Eintrag der
      Seitenleiste bleibt auf jeder Unterseite markiert (`aria-current`).
- [x] **Keine Adresse bricht:** Jede bisherige Route bleibt erreichbar. `oldPageRedirects.spec.ts`
      prüft alle 25 früheren Menüadressen gegen die Seiten und `OLD_PAGE_REDIRECTS`.
- [x] Rollen-Matrix unverändert (`roles.spec.ts`). Der neue Startpunkt für den Verkauf steht
      zuerst in der vorhandenen Liste seiner Startseiten.
- [x] Ein Name je Sache in Seitenleiste, Pfadzeile, Seitentitel, „Heute", Hilfe (`spickzettel.ts`)
      und `docs/onboarding.md`; keine englischen Menünamen außer „Social Media" (falls N2 so
      entschieden).
- [x] Keine zwei Einträge mit demselben Symbol.
- [x] Unter 900 px untere Leiste je Rolle mit Beschriftung, Touch-Ziele ≥ 48 px, im Druck
      ausgeblendet; Playwright bei 390, 820 und 1180 px in hell und dunkel ohne waagrechtes
      Scrollen (`management-bottom-navigation.spec.ts`, Inhaber und Verkauf; lokal und in der
      CI grün). Fahrer und Backstube wurden bei TASK-050 per Jest geprüft (kein E2E-Konto).
      Die Playwright-Abdeckung dafür ergänzt [TASK-052](./TASK-052-untere-leiste-e2e-backstube-fahrer.md).
- [x] „Heute“ zeigt je Rolle nur Karten mit erlaubten Linkzielen. Die früheren
      Schnellzugriff-Kacheln sind entfernt.
- [x] `docs/domains/verwaltung.md` beschreibt die neue Gliederung; nur synthetische Daten in Tests
      und Bildschirmfotos.
