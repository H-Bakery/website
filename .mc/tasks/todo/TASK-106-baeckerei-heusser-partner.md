---
id: TASK-106
title: „Bäckerei Heusser Partner“ - Portal für Geschäftskunden (Lieferungen, Rechnungen, Nachbestellen)
slug: baeckerei-heusser-partner
status: todo
priority: 2
owner: ''
projects: []
customers: []
tags:
  - partner
  - b2b
  - rechnungen
sprint: ''
depends_on:
  - TASK-104
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# „Bäckerei Heusser Partner“

## Kontext

Inhaber, 2026-12-15: Ein eigenes Portal (eigene App, nicht die Webseite), in dem Geschäftskunden
ihre Zusammenarbeit mit uns sehen und neu bestellen. Beispiele:

- **CAP-Markt** (Backschrank, TASK-037): sieht, was geliefert, was verkauft wurde und was er
  eingenommen hat, und seine Rechnungen.
- **Vereine** (z. B. ein örtlicher Sportverein, der für Feste bestellt): sieht frühere Bestellungen und
  Rechnungen und kann eine Bestellung **wiederholen** oder neu aufgeben.
- Später Gastro, Kantinen, Kitas.

Ziel: Partnerbeziehungen besser pflegen (B2B), weniger Telefon und WhatsApp für Routine.

## Datenmodell (Vorschlag, beim Bauen prüfen)

- Heute sind `Partners` = Backschrank-Partner (TASK-037). Rechnungen (`Invoices`) haben eine
  Kundenanschrift, aber keine Verknüpfung zu einem Partner. Vorbestellungen haben Name/Telefon.
- Neu: **Geschäftskunde** als gemeinsamer Begriff. Entweder `Partners` erweitern (Art: `backschrank`,
  `verein`, `gastro`, `sonstige`) oder eine eigene Tabelle mit Verweis auf `Partners`. Rechnungen und
  Vorbestellungen bekommen einen optionalen Verweis auf den Geschäftskunden. Entscheidung im PR
  begründen; bestehende Daten bleiben unverändert gültig.
- `extern_partner_zugaenge`: ein oder mehrere Logins je Geschäftskunde (E-Mail oder Benutzername,
  Passwort vom Partner selbst über einen Einladungslink gesetzt, Link 7 Tage gültig, einmalig).

## Umfang

**Verwaltung (Inhaber):**

- Geschäftskunde anlegen/bearbeiten, Rechnungen und Vorbestellungen zuordnen.
- Zugang einladen (Link erzeugen und anzeigen; der Inhaber schickt ihn selbst), sperren, entfernen.
- Neue Partner-Bestellungen landen in einem Eingang wie beim WhatsApp-Eingang: **erst „Übernehmen“
  macht daraus eine Vorbestellung**, die im Backzettel zählt.

**Partner-App `apps/bakery-partner` (unter `/partner/`, TASK-104):**

- Start: nächste Lieferungen/Bestellungen, offene Rechnungen.
- **Bestellungen:** Liste, Details, „Nochmal bestellen“ (kopiert in einen neuen Entwurf),
  neue Bestellung aus dem Sortiment mit Wunschtermin; Vorlauf und Ruhetage werden geprüft.
- **Rechnungen:** Liste mit Status, PDF (ZUGFeRD) herunterladen.
- **Backschrank** (nur Art `backschrank`): Besuche, geliefert/verkauft je Woche, Umsatz zum
  Abgabepreis, Zahlen aus `partner-stats.core.js` (keine zweite Formel).
- Nur eigene Daten: jeder Endpunkt filtert auf den Geschäftskunden des Tokens (Test mit zwei Partnern).

## Offene Fragen (Defaults, falls keine Antwort)

- Zahlungsstatus von Rechnungen: Default „offen/bezahlt“ von Hand in der Verwaltung; automatischer
  Abgleich mit der Bank später.
- Preise für Partner: Default die Abgabepreise, die für den Partner schon gelten (Backschrank) bzw.
  Ladenpreise.

## Fertig, wenn

- API + App + Verwaltung mit Tests (Unit + E2E gegen Mock), zwei Testpartner sehen nur ihre Daten.
- Ein eingeladener Testpartner kann sich anmelden, eine Rechnung laden und eine Bestellung
  wiederholen; die Bestellung erscheint im Eingang der Verwaltung.
- Nur synthetische Daten in Tests und Screenshots.
