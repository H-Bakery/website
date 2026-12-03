---
id: TASK-083
title: Vorbestellungen nur noch in der App - Handy-Durchlauf für den Verkauf absichern
slug: vorbestellungen-am-handy-ohne-bestellbuch
status: backlog
priority: 2
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - vorbestellungen
  - verkauf
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-04
updated: 2026-12-04
---

# Vorbestellungen nur noch in der App - Handy-Durchlauf für den Verkauf absichern

## Kontext

Aus dem Mitarbeitergespräch vom 03.12.2026: Bestellungen sollen nur noch im Handy erfasst werden,
die App wird die einzige Quelle, das Bestellbuch fällt weg (Inhaber bestätigt den Stichtag noch).
Fachlich kann die App das schon (`docs/domains/vorbestellungen.md`: Erfassung mit Schnellwahl,
„Häufig“, Entwurf übersteht Sitzungsende, Abholliste, Druck als Papier-Notfall). Was fehlt, ist die
Absicherung, dass der **ganze Alltag einer Verkäuferin am Handy** ohne Buch funktioniert - mit der
Rolle `verkauf`, nicht als Inhaber - und eine kurze Anleitung für den Ausfall.

Die bestehende E2E-Suite hat ein Projekt `mobile` (Pixel 5) und den Ablauf an der Sammelstelle
(`apps/bakery-management-e2e/src/management-preorders.spec.ts`); der Laden-Ablauf mit der Rolle
`verkauf` am Handy ist nicht als Ganzes abgedeckt.

## Umfang

- **E2E (Projekt `mobile`, 390 px, Rolle `verkauf`, echte API auf dem synthetischen Katalog):**
  1. Anmelden → Start in `/admin/preorders`.
  2. Telefonbestellung erfassen: Name, Telefon, Produkt über die Suche, Menge über den Ziffernblock,
     Produkt mit Sorte, Abholtag über die Schnellwahl, Kanal „Telefon“, Speichern.
  3. Bestellung über die Suche nach dem Namen wiederfinden, eine Position ändern.
  4. Tagesübersicht des Abholtags zeigt die Summe; Abholliste: übergeben und „bezahlt“.
  5. Netzabbruch beim Speichern (Route blockieren) → Entwurf bleibt, erneutes Speichern legt
     keine zweite Bestellung an (`requestId`).
  6. Bei jedem Schritt: kein waagrechtes Scrollen der Seite, Knöpfe ≥ 44 px, nichts von der
     unteren Navigation verdeckt.
- **Was der Durchlauf an Hürden findet, beheben**, soweit klein (Layout, Fokus, Beschriftung); alles
  Größere als eigene Aufgabe notieren und im PR nennen.
- **Doku** in `docs/domains/vorbestellungen.md`, Abschnitt „Ohne Bestellbuch“: die App ist die
  einzige Quelle; fällt sie aus, Bestellung auf einem Zettel notieren und sobald möglich mit dem
  richtigen Kanal nachtragen; vor jedem Backtag die Abholliste drucken, falls die App morgens nicht
  erreichbar ist. Voraussetzungen: Handy im Laden-WLAN, eigenes Konto oder PIN an einem
  Laden-Gerät (Benutzer legt der Inhaber an).

**Nicht-Ziel:** Zugriff von außerhalb des Laden-WLANs (wartet auf das Zertifikat, Roadmap Q2),
Offline-Modus, Import alter Einträge aus dem Buch (werden von Hand erfasst).

## Abnahme

- [ ] E2E-Ablauf oben grün im Projekt `mobile` (und `chromium`), mit Rolle `verkauf` und nur
      erfundenen Kundennamen und Telefonnummern.
- [ ] Netzabbruch-Fall: genau eine Bestellung in der Liste.
- [ ] Gefundene Hürden behoben oder als Aufgabe im PR genannt.
- [ ] `docs/domains/vorbestellungen.md` mit „Ohne Bestellbuch“.
- [ ] `npm run test:e2e:management`, Lint, Typprüfung grün.
