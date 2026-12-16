---
id: TASK-105
title: Kunden-App (PWA) - Stempelkarte, Gutscheine und Aktionen, Vorbestellen
slug: kunden-app
status: done
priority: 2
owner: ''
projects: []
customers: []
tags:
  - kunden-app
  - pwa
  - marketing
sprint: ''
depends_on:
  - TASK-104
due_date: ''
created: 2026-12-15
updated: 2026-12-16
---

# Kunden-App (PWA)

## Kontext

Inhaber, 2026-12-15: Eine eigene Kunden-App, getrennt von der Webseite, zum Installieren (zuerst als
PWA). Startumfang: **digitale Stempelkarte, Gutscheine + Aktionen, Vorbestellen + Angebote.**
Push kommt später (TASK-102).

## Grundsätze

- **Ohne Registrierung starten.** Beim ersten Öffnen legt die App eine Karte an (zufällige Karten-ID +
  Geheimnis, im Gerät gespeichert). Keine persönlichen Daten nötig. Optional später: E-Mail zum
  Wiederherstellen. Für eine Vorbestellung gibt der Kunde Name und Telefon pro Bestellung an, wie im
  Warenkorb der Webseite.
- **Kasse bleibt Vectron.** Rabatte aus der App müssen an der Kasse zusätzlich gebucht werden. Die
  Theke sieht nach dem Scan genau, was sie in der Kasse eingeben muss („10 % auf ein Brot“).
- **Nur Rabatt-Gutscheine**, keine Wertgutscheine (Geldwert, steuerlich und kassenseitig anders).

## Umfang

**Kunden-App `apps/bakery-kunden` (unter `/app/`, TASK-104):**

- Start: Tagesangebot, Öffnungszeiten, eigene Stempelkarte mit QR-Code.
- **Stempelkarte:** z. B. 10 Stempel = 1 Gratis-Kaffee. Regeln stellt der Inhaber in der Verwaltung
  ein (Name, Anzahl Stempel, Prämie, aktiv). Mehrere Karten möglich (Kaffee, Brot).
- **Gutscheine + Aktionen:** Liste der gültigen Coupons (Zeitraum, Bedingungen), Einlösen per QR an der
  Theke, einmalig je Karte.
- **Vorbestellen + Angebote:** Sortiment aus `/api/extern/oeffentlich/sortiment`, Warenkorb, Abholtag
  und -zeit (Öffnungszeiten, Vorlauf), Absenden. Die Bestellung landet im **Eingang der Verwaltung**
  (wie WhatsApp-Eingang, Quelle `app`), erst „Übernehmen“ macht eine Vorbestellung daraus. Status in
  der App: eingegangen → bestätigt/Rückfrage.
- Installierbar (Manifest, Icons, offline: Karte + QR auch ohne Netz).

**Verwaltung / Theke:**

- „Kundenkarte scannen“ für die Rollen `verkauf` und `inhaber` (Kamera des Thekenhandys/-tablets):
  Stempel geben (Anzahl wählen) oder Prämie/Gutschein einlösen, mit klarer Anzeige, was in die Kasse
  muss. Schutz: höchstens N Stempel je Karte und Tag (einstellbar), Audit je Buchung.
- Inhaber: Stempelregeln und Gutscheine anlegen; Auswertung (aktive Karten, Stempel, Einlösungen).

## Offene Fragen (Defaults, falls keine Antwort)

- Name der App: Default „Bäckerei Heusser“ (Icon = Logo).
- Gutschein für Neukunden/Geburtstag: Geburtstag braucht ein Datum → Default nur Aktionen ohne
  persönliche Daten.
- Native App (App Store/Play Store) später, z. B. über eine Hülle um die PWA.

## Fertig, wenn

- App, API, Theke und Verwaltung mit Tests (Unit + E2E gegen Mock); offline zeigt die Karte ihren QR.
- Missbrauchsfälle getestet: Karte zweimal einlösen, fremde Karte, zu viele Stempel, abgelaufener Coupon.
- Nur synthetische Daten in Tests und Screenshots.

## Umsetzung (2026-12-16)

- **API:** Kontoart `kunde` unter `/api/extern/kunde` (Karte ohne Registrierung, Anmeldung mit
  Nummer + Geheimnis, Stand, Bestellungen) und `/api/kundenkarten` hinter dem Guard der Verwaltung
  (Theke: Scan, Stempel, Prämie, Gutschein, 60 s rückgängig; Inhaber: Stempelkarte, Gutscheine,
  Auswertung, Karte sperren). Regeln in `kundenkarte.core.js`, Migration `20271020000000-kunden-app.js`.
- **Sicherheit:** QR = Kartennummer + Prüfcode (HOTP je Minute, Schlüssel je Karte aus dem
  Server-Geheimnis); Buchen nur mit Verwaltungssitzung + gültigem Prüfcode → Scan-Token (5 Min., an
  Karte und Benutzer gebunden); 5 Fehlversuche → 10 Min. Sperre; Tageslimit, Gutschein einmal je
  Karte; Missbrauchsfälle in `tests/integration/kundenApp.test.ts`.
- **Bestellungen** landen im Eingang (`source = app`, `A-XXXX`, Badge „Kunden-App“, Rückfrage in der
  App, Übernehmen mit Kanal „Online-Shop“); der Status steht in der App.
- **Kunden-App** in `apps/bakery-app` (statt eines neuen `bakery-kunden`): Willkommen, Stempelkarte,
  QR-Vollbild offline, Gutscheine, Vorbestellen, Bestellstatus, Karte übertragen.
- **Verwaltung:** „Kundenkarte“ (Theke, Verkauf + Inhaber, im Pilot frei) und Einstellungen (Inhaber).
- Doku: `docs/domains/kundenkarte.md`, `docs/api/extern.md`, `docs/apps/extern.md`.
- Bewusst nicht: Kamera-Scan ohne HTTPS/BarcodeDetector (kein neues Paket, Hand-Scanner und
  Abtippen gehen), Tagesangebot (keine Datenquelle), Push, mehrere Stempelkarten in der App.

### Nachbesserung nach dem Review (2026-12-16)

- Übertragen-Link einer anderen Karte: erst fragen, „Link der alten Karte sichern“, Kontakt nicht mitnehmen.
- Eingang: 3 offene je Karte, 30 offen insgesamt (Hinweis für den Inhaber), IP-Limit; `A-XXXX` eindeutig.
- Rückgängig: Stempel vor einer eingelösten Prämie erst nach der Prämie; Stand nicht mehr bei 0 abgeschnitten;
  nach 60 s korrigiert der Inhaber („Zurücknehmen“, Audit `korrektur`).
- Prüfcode: Fenster ±1, Fehlversuche in `kunden_scan_fehler` (je Karte 5/10 Min., je Konto 10/Std. → Hinweis);
  6 Ziffern bleiben (Abtippen an der Theke). Zählen + Merken atomar in einer Transaktion (Verify-Lauf:
  parallele Fehlversuche kamen sonst durch); „Sperre aufheben“ für den Inhaber unter Einstellungen.
- Migration down(): lässt die Spalten an `eingang_entries` stehen (kein `removeColumn`, vgl. TASK-107).
- CSP als `<meta>` in der App.

### Folgeaufgaben

- **Geheimnis beim Anmelden rotieren:** ein Übertragen-Link bleibt heute gültig, bis die Karte gesperrt wird.
  Besser: `POST /anmelden` gibt ein neues Geheimnis zurück und macht das alte ungültig (das alte Handy
  verliert die Karte dann - Ablauf mit dem Inhaber klären).
- CSP als HTTP-Header (mit `frame-ancestors`), sobald die App nicht mehr nur statisch ausgeliefert wird.
