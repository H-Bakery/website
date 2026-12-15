---
id: TASK-106
title: „Bäckerei Heusser Partner“ - Portal für Geschäftskunden (Lieferungen, Rechnungen, Nachbestellen)
slug: baeckerei-heusser-partner
status: done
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
updated: 2026-12-16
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

## Umsetzung

- **Datenmodell:** eigene Tabelle `geschaeftskunden` (statt `Partners` zu erweitern: `Partners` trägt die
  Regeln des Backschranks, ein Verein hat sie nicht; Art `backschrank` verweist per `partner_id` auf den
  bestehenden Partner). `extern_partner_zugaenge` (Login + Einladung), `partner_bestellungen` (Eingang),
  `business_customer_id` an `invoices` und `preorders` (Migration 20271010, additiv, umkehrbar).
- **API:** `partner-portal.core.js` (Prüfregeln), `partner-portal.service.ts`, `partner-portal.routes.ts`:
  Kontoart `partner` unter `/api/extern/partner/*` (Anmeldung, Einladung einlösen, Start, Bestellungen,
  Vorlage „Nochmal bestellen“, Rechnungen + PDF, Backschrank) und Verwaltung `/api/geschaeftskunden`
  (Kunden, Einladung, Sperren, Zuordnung, Eingang übernehmen/verwerfen). Doku `docs/api/partner-portal.md`,
  `docs/domains/partnerportal.md`.
- **App `apps/bakery-partner`:** Hash-Routing (`#/…`, Einladung `#einladung=…`), Anmeldung, Einladung,
  Start, Bestellungen (Liste, Details, neu, wiederholen), Rechnungen (PDF), Backschrank; Zustände
  laden/leer/Fehler über die Lib, mobil nutzbar, bewusst ohne Optik-Feinschliff (Design-Tokens zentral in
  `libs/shared/extern-client`). Der Client bekam `download()` für PDFs.
- **Verwaltung:** `/admin/geschaeftskunden` als Reiter „Partnerportal“ neben „Rechnungen“ (der
  Menü-Deckel von 19 Einträgen bleibt): Anfragen übernehmen/verwerfen, Kunden anlegen/ändern, Einladungen,
  Sperren, Rechnungen zuordnen.
- **Tests:** API-Integration (`partnerPortal.test.ts`: zwei Partner, Trennung in beide Richtungen,
  Einladung/Login/Bremse, Eingang statt Backzettel, Sperren, Audit ohne Geheimnisse), Migration,
  Kern-Unit; App-Specs (Anmeldung, Einladung, Start, leer/Fehler, PDF, neue Bestellung); Verwaltungs-Spec.
  Keine Playwright-E2E (kein Mock für die externe API; der Ablauf Einladung → Login → PDF → wiederholen →
  Eingang ist in der API-Integration abgedeckt).
- **Offen / Standardannahmen:** Zahlungsstatus aus der Rechnung (von Hand in der Verwaltung);
  Partnerpreise = Katalogpreise (keine Partner-Preislisten vorhanden); Übernehmen legt die Vorbestellung
  mit Kanal `telefon` an (kein eigener Kanal); Vorbestellungen von Hand zuordnen nur per API.

