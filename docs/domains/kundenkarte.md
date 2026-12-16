# Kundenkarte und Kunden-App (TASK-105)

Die Kunden-App (`apps/bakery-app`, auf der Seite unter `/app/`) gibt jeder Kundin eine Karte ohne
Registrierung: Stempel sammeln, Rabatt-Gutscheine zeigen, vorbestellen. Gestempelt und eingelöst wird
nur an der Theke in der Verwaltung („Kundenkarte scannen“).

**Code:** Regeln `apps/bakery-api/src/services/kundenkarte.core.js` (eine Quelle für API, App und
Tests); Dienst `kundenkarte.service.ts`; Routen `routes/kunden-app.routes.ts`; Bestellungen über den
Eingang (`eingang.service.ts`, `source = app`). Verwaltung: `app/admin/kundenkarte/` (Theke) und
`app/admin/kundenkarte/einstellungen/` (Inhaber). Design: `docs/design/kunden-und-partner/`.

## Karte

- **Anlegen** ohne Name, E-Mail oder Passwort: die API vergibt eine Kartennummer (6 Zeichen ohne
  0/O/1/I, angezeigt `K7Q4-M2`) und ein Geheimnis (32 Zufallsbytes). In der Datenbank steht nur der
  SHA-256 des Geheimnisses; das Handy hält Nummer + Geheimnis im `localStorage` und holt sich damit
  Sitzungen (`extern_sessions`, Art `kunde`, wie TASK-104).
- **Auf ein neues Handy:** „Mehr“ → Link `…/app/#karte=<NR>.<GEHEIMNIS>` (das Fragment geht an keinen
  Server). Wer den Link hat, hat die Karte - die App sagt das.
- **Sperren** (Inhaber, `PUT /api/kundenkarten/karten/:nr/status`) beendet alle Sitzungen der Karte.

## QR-Code und Prüfcode (Sicherheit)

- Der QR-Code trägt `HK1:<KARTENNR>:<PRÜFCODE>[:G<gutscheinId>]`. Der Prüfcode ist ein HOTP
  (HMAC-SHA-256, 6 Ziffern) über die Minute; der Schlüssel je Karte ist aus einem Server-Geheimnis
  abgeleitet (`EXTERN_JWT_SECRET` bzw. aus `JWT_SECRET`), nie gespeichert, und geht an das Handy
  (`qrSchluessel`). So zeigt die App den QR-Code **auch offline**; ein Screenshot ist nach etwa zwei
  Minuten wertlos (Fenster ±2 Minuten).
- **Die Kartennummer allein reicht für nichts.** Stempel, Prämie und Gutschein gehen nur an der Theke:
  Verwaltungssitzung (Verkauf/Inhaber) **und** gültiger Prüfcode → `POST /scan` gibt ein Scan-Token
  (5 Minuten, signiert, an Karte **und** Benutzer gebunden). Jede Buchung braucht dieses Token; die Karte
  kommt nur aus ihm.
- Falsche Prüfcodes: nach 5 Fehlern in 10 Minuten ist die Karte 10 Minuten für Scans gesperrt (429).
- Die App kann nicht buchen - es gibt unter `/api/extern/kunde` keinen Endpunkt dafür.
- Wird das Server-Geheimnis gewechselt, ändern sich alle QR-Schlüssel; die App holt den neuen beim
  nächsten Öffnen mit Netz.

## Stempelkarte

- Der Inhaber legt sie an (Einstellungen; Vorschlag „Tagesbrot-Karte“: 10 Felder, höchstens 2 am Tag,
  Prämie „1 Tagesbrot gratis“). Das Modell kann mehrere Karten; die App zeigt die erste aktive.
- **Felder:** `name`, `stempelZiel` (2–20), `tageslimit` (1–10), `praemie`, `beschreibung` (App),
  `stempelHinweis` (Theke), `kassenHinweis` („In die Kasse“, Freitext des Inhabers), `aktiv`.
- Stand = Summe der nicht zurückgenommenen Buchungen (`stempel` +n, `praemie` −Ziel). Mehr als das Ziel
  geht nicht; die Prämie erst bei voller Karte.

## Gutscheine

- Rabatte für alle Karten, **einmal je Karte** (keine Wertgutscheine): `wert` („10 %“, „2 für 1“ - kein
  €-Betrag), `titel`, `bedingung`, `gueltigVon`/`gueltigBis`, `kassenHinweis`, `aktiv`.
- Himbeere ist in App und Theke **nur** für Rabatte (Inhaber 12/2026).

## Theke

`/admin/kundenkarte` (Verkauf und Inhaber, im Pilot freigegeben):

1. QR-Code scannen - Hand-Scanner (tippt den Text + Enter in das Feld), Kamera (nur mit HTTPS und
   `BarcodeDetector`, z. B. Chrome auf Android) - oder Kartennummer + Prüfcode vom Handy abtippen.
2. Stempel (+1/+2, so viele das Tageslimit erlaubt), Prämie oder Gutschein.
3. Groß: **„Jetzt in die Kasse“** - beim Stempel „Nichts extra“, sonst der Freitext des Inhabers.
4. 60 Sekunden „Rückgängig“ (wer gebucht hat oder der Inhaber); danach nur noch der Inhaber in der
   Datenbank. Rückgängig setzt `storniert_at`, gelöscht wird nichts.

Jede Buchung, jeder falsche Prüfcode und jedes Rückgängig steht im `audit_log` (Karten-ID, keine
Personendaten).

## Bestellen aus der App

- Artikel aus dem freigegebenen hq-Stand (`/oeffentlich/sortiment`), höchstens 30 Positionen à 20 Stück;
  Abholung im Laden an einem offenen Tag (Öffnungszeiten der Verwaltung, sonst Standard; geschlossene
  Tage aus dem Bäckereikalender), bis 14 Tage voraus, heute mit 60 Minuten Vorlauf. Name und Telefon
  sind Pflicht.
- Die Bestellung landet im **Eingang** (`source = app`, Bestell-Nr. `A-XXXX`, Badge „Kunden-App“),
  zählt **nicht** im Backzettel, bis jemand „Übernehmen“ + Speichern drückt (Kanal „Online-Shop“).
  Dieselbe `bestellId` legt nie einen zweiten Eintrag an.
- „Rückfrage in der App“ statt WhatsApp: der Text erscheint in der App mit Anruf-Knopf.
- Status in der App: eingegangen → Rückfrage → bestätigt (mit gespeichertem Abholtermin) / nicht
  möglich (verworfen). Anonymisiert wie jeder Eingangs-Eintrag (14/30 Tage); dann löst sich auch die
  Verbindung zur Karte.

## Auswertung

Einstellungen → Auswertung (letzte 30 Tage, ohne Personendaten): Karten gesamt/neu/mit Buchung,
Stempel, Prämien, Einlösungen je Gutschein, Bestellungen aus der App.
