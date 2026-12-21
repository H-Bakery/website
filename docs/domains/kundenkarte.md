# Kundenkarte und Kunden-App (TASK-105)

Die Kunden-App (`apps/bakery-app`, auf der Seite unter `/app/`) gibt jeder Kundin eine Karte ohne
Registrierung: Stempel sammeln, Rabatt-Gutscheine zeigen, vorbestellen. Gestempelt und eingelöst wird
nur an der Theke in der Verwaltung („Kundenkarte scannen“).

**Code:** Regeln `apps/bakery-api/src/services/kundenkarte.core.js` (eine Quelle für VM, Box, App und
Tests); Kundenwege auf der VM `src/vm/kunde.store.ts` (Routen `routes/extern-kunde.routes.ts`, API:
[api/extern.md](../api/extern.md)); Theke und Inhaber auf der Box `kundenkarte.service.ts` und
`routes/kundenkarten.routes.ts`; Bestellungen landen im Eingang der Box (`eingang.service.ts`,
`source = app`).

**Wer macht was (seit TASK-111):** die **VM** legt Karten an, führt die Anmeldung und nimmt Bestellungen
entgegen; die **Box** hat keine Kundenwege (`/api/extern/kunde/*`) mehr und ist Quelle der Wahrheit für
Buchungen, Stempelkarten, Gutscheine und den Status der Bestellungen. Beide gleichen sich einmal
pro Minute aus (`services/extern-sync`, Vertrag: [api/extern-sync.md](../api/extern-sync.md)), die
Box immer ausgehend. Neue Karten und Bestellungen holt die Box ab; den `qr_schluessel`, den die VM
würfelt, speichert sie mit der Karte. Scannt die Theke eine unbekannte Karte, holt die Box sie sofort
ab (höchstens alle 10 s). Sperrt der Inhaber eine Karte, stößt die Box den Abgleich an; die VM beendet
danach die Sitzungen. Nach „Übernehmen“, Rückfrage oder Verwerfen geht der neue Status ebenfalls sofort
hoch. Steht die Box länger als 15 Minuten still, nimmt die VM für heute nichts mehr an
(`heute_nicht_online`); alles andere geht weiter und wird nachgeholt. Die Abschnitte unten beschreiben
das Verhalten der Kundschaft. Verwaltung: `app/admin/kundenkarte/` (Theke) und
`app/admin/kundenkarte/einstellungen/` (Inhaber). Design: `docs/design/kunden-und-partner/`. Ende-zu-Ende:
`apps-e2e/` (Box + VM + App).

## Karte

- **Anlegen** ohne Name, E-Mail oder Passwort: die VM vergibt eine Kartennummer (6 Zeichen ohne
  0/O/1/I, angezeigt `K7Q4-M2`) und ein Geheimnis (32 Zufallsbytes). In der VM-Datenbank steht nur der
  SHA-256 des Geheimnisses; das Handy hält Nummer + Geheimnis im `localStorage` und holt sich damit
  Sitzungen (`extern_sessions` der VM, Art `kunde`). Die Box übernimmt die Karte beim nächsten Abgleich;
  Kartennummern mit `Z` am Anfang vergibt nur die Box.
- **Auf ein neues Handy:** „Mehr“ → Link `…/app/#karte=<NR>.<GEHEIMNIS>` (das Fragment geht an keinen
  Server). Wer den Link hat, hat die Karte - die App sagt das. Liegt auf dem Handy schon eine
  **andere** Karte, fragt die App zuerst („Andere Karte öffnen?“, mit „Link der alten Karte sichern“);
  ersetzt wird nur nach ausdrücklicher Bestätigung, Name/Telefon der alten Karte gehen nicht mit.
- **Content-Security-Policy** als `<meta>` (statischer Export, `lib/csp.ts`): `connect-src` nur die
  eigene Seite und die API, `object-src 'none'`, `base-uri 'none'`. `script-src` braucht
  `'unsafe-inline'`, weil Next.js seine Daten als Inline-Skripte schreibt.
- **Sperren** (Inhaber, `PUT /api/kundenkarten/karten/:nr/status`) beendet alle Sitzungen der Karte.

## QR-Code und Prüfcode (Sicherheit)

- Der QR-Code trägt `HK1:<KARTENNR>:<PRÜFCODE>[:G<gutscheinId>]`. Der Prüfcode ist ein HOTP
  (HMAC-SHA-256, 6 Ziffern) über die Minute; der Schlüssel je Karte ist ein Zufallswert, den die VM
  beim Anlegen würfelt (`qr_schluessel`, die Box speichert ihn mit der Karte) und der an das Handy geht
  (`qrSchluessel`). So zeigt die App den QR-Code **auch offline**; ein Screenshot ist nach etwa einer
  Minute wertlos (Fenster ±1 Minute).
- **6 Ziffern, nicht 8** (Entscheidung Review #274): der Code wird an der Theke auch abgetippt. Gegen
  Raten helfen die Sperren unten - ein Konto trifft mit seinen 10 Versuchen je Stunde mit
  Wahrscheinlichkeit ≈ 0,003 % eine Karte.
- **Die Kartennummer allein reicht für nichts.** Stempel, Prämie und Gutschein gehen nur an der Theke:
  Verwaltungssitzung (Verkauf/Inhaber) **und** gültiger Prüfcode → `POST /scan` gibt ein Scan-Token
  (5 Minuten, signiert, an Karte **und** Benutzer gebunden). Jede Buchung braucht dieses Token; die Karte
  kommt nur aus ihm.
- Falsche Prüfcodes zählen in der Datenbank (`kunden_scan_fehler`, überleben einen Neustart):
  - **je Karte** 5 in 10 Minuten → die Karte ist 10 Minuten für Scans gesperrt (429 `zu_viele_versuche`);
  - **je Konto** 10 in einer Stunde (auch unbekannte Kartennummern) → dieses Konto kann eine Stunde
    nicht scannen (429 `theke_gesperrt`), der Inhaber sieht den Hinweis unter Einstellungen
    (Audit `scan_gesperrt`, einmal je Sperre) und kann dort **„Sperre aufheben“**
    (`POST /api/kundenkarten/sperren/:userId/aufheben`, nur Inhaber: löscht die Fehlversuche dieses
    Kontos aus der letzten Stunde, Audit `scan_entsperrt`).
  - Zählen, Prüfen und Merken laufen in **einer** Transaktion (SQLite `BEGIN IMMEDIATE`, nacheinander):
    auch gleichzeitige Scans kommen nicht über die Grenzen (40 parallele Fehlversuche → genau 10 geprüft).
- Die App kann nicht buchen - es gibt unter `/api/extern/kunde` auf der VM keinen Endpunkt dafür.
- Hinter dem QR-Schlüssel steht kein Server-Geheimnis mehr: er gehört zur Karte. Eine neue VM-Datenbank
  (Instanzwechsel) ist eine neue Instanz; die Box registriert ihre Karten dann neu.

## Stempelkarte

- Der Inhaber legt sie an (Einstellungen; Vorschlag „Tagesbrot-Karte“: 10 Felder, höchstens 2 am Tag,
  Prämie „1 Tagesbrot gratis“). Das Modell kann mehrere Karten; die App zeigt die erste aktive.
- **Felder:** `name`, `stempelZiel` (2–20), `tageslimit` (1–10), `praemie`, `beschreibung` (App),
  `stempelHinweis` (Theke), `kassenHinweis` („In die Kasse“, Freitext des Inhabers), `aktiv`.
- Stand = Summe der nicht zurückgenommenen Buchungen (`stempel` +n, `praemie` −Ziel), nicht bei 0
  abgeschnitten. Mehr als das Ziel geht nicht; die Prämie erst bei voller Karte.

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
4. 60 Sekunden „Rückgängig“ (wer gebucht hat oder der Inhaber). Danach nimmt nur der Inhaber eine
   Buchung zurück: „Zurücknehmen“ in „Heute an der Theke“ (Audit `korrektur`). Rückgängig setzt
   `storniert_at`, gelöscht wird nichts.
5. Ein Stempel, nach dem auf derselben Karte schon die Prämie eingelöst wurde, geht erst zurück, wenn
   die Prämie zurückgenommen ist (409 `praemie_danach`) - sonst wäre die Prämie geschenkt.

Jede Buchung, jeder falsche Prüfcode und jedes Rückgängig steht im `audit_log` (Karten-ID, keine
Personendaten).

## Bestellen aus der App

- Artikel aus dem freigegebenen hq-Stand (`/oeffentlich/sortiment`, der Snapshot der Box auf der VM), höchstens 30 Positionen à 20 Stück;
  Abholung im Laden an einem offenen Tag (Öffnungszeiten der Verwaltung, sonst Standard; geschlossene
  Tage aus dem Bäckereikalender), bis 14 Tage voraus, heute mit 60 Minuten Vorlauf. Name und Telefon
  sind Pflicht.
- Die Bestellung liegt zuerst auf der **VM**; die Box holt sie beim nächsten Abgleich ab (Name, Telefon
  und Anmerkung löscht die VM bei der Quittung). Dort landet sie im **Eingang** (`source = app`, Bestell-Nr. `A-XXXX`, Badge „Kunden-App“),
  zählt **nicht** im Backzettel, bis jemand „Übernehmen“ + Speichern drückt (Kanal „Online-Shop“).
  Dieselbe `bestellId` legt nie einen zweiten Eintrag an; die Bestell-Nr. wird bei einer Kollision neu
  gewürfelt.
- **Gegen Spam** (in der Datenbank gezählt): höchstens 3 offene Bestellungen je Karte (409
  `zu_viele_offen`), 30 offene App-Bestellungen insgesamt (429 `eingang_voll`, „bitte rufen Sie uns
  an“; Hinweis auf „Heute“ und unter Einstellungen), dazu 10 je Stunde und Karte und 20 je Stunde und
  IP.
- „Rückfrage in der App“ statt WhatsApp: der Text geht beim Abgleich auf die VM und erscheint in der
  App mit Anruf-Knopf.
- Status in der App: eingegangen → Rückfrage → bestätigt (mit gespeichertem Abholtermin) / nicht
  möglich (verworfen). Anonymisiert wie jeder Eingangs-Eintrag (14/30 Tage); dann löst sich auch die
  Verbindung zur Karte.

## Auswertung

Einstellungen → Auswertung (letzte 30 Tage, ohne Personendaten): Karten gesamt/neu/mit Buchung,
Stempel, Prämien, Einlösungen je Gutschein, Bestellungen aus der App.
