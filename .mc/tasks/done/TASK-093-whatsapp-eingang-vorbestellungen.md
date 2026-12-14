---
id: TASK-093
title: WhatsApp-Eingang - Warenkorb-Bestellungen vorläufig in der Verwaltung
slug: whatsapp-eingang-vorbestellungen
status: done
priority: 2
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - vorbestellungen
  - whatsapp
  - api
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-14
updated: 2026-12-14
---

# WhatsApp-Eingang - Warenkorb-Bestellungen vorläufig in der Verwaltung

## Kontext

Inhaber, 14.12.2026: Bestellungen, die per WhatsApp an die Ladennummer kommen, sollen „im
Hintergrund“ schon vorläufig im System liegen, damit das Team nicht mehr abtippt.

Heute schickt der Warenkorb der Landing-Page (TASK-047) eine **einheitliche Nachricht**
(`apps/bakery-landing/src/lib/order/order-message.ts`, Beispiel in
`docs/domains/vorbestellungen.md` „Kanal WhatsApp“). Das Team erfasst sie von Hand mit Kanal
„WhatsApp“. Die Doku sagt schon: „Die Übernahme des Nachrichtentexts in die Verwaltung ist als
eigener Schritt vorgesehen.“ Das ist dieser Schritt.

Auf dem Pi läuft dazu ein eigener, kleiner **Empfänger** (nicht in diesem Repo, sondern
`agent/fleet/whatsapp-eingang/`): ein zweites verknüpftes WhatsApp-Gerät, das nur
Warenkorb-Nachrichten erkennt und an die API weiterreicht. Kein Agent und kein Sprachmodell
sieht Kundennachrichten.

### Entscheidungen (14.12.2026)

- **Nur Warenkorb-Nachrichten**, erkannt am festen Format (Kopfzeile + `Bestell-Nr. W-XXXX`).
  Freie Texte („2 Weck für Samstag“) werden nicht ausgewertet, auch nicht mit KI.
- **Kein eigener Status in den Vorbestellungen.** Eine Vorbestellung zählt beim Anlegen sofort
  im Backzettel. Deshalb landet eine erkannte Nachricht in einem **eigenen Eingang** und wird
  erst durch „Übernehmen“ (Verkauf prüft und speichert in der bekannten Erfassungsmaske) zur
  Vorbestellung. Bis dahin zählt sie nirgends.
- **Bestätigung an die Kundschaft** bleibt von Hand im WhatsApp am Ladenhandy. Das System
  schreibt nie zurück.

## Umfang

### 1. Parser (rein, ohne I/O)

- `parseOrderMessage(text)` als Umkehrung von `buildOrderMessage`. Er liefert
  `{ reference, items: [{ name, quantity, note }], pickupDate (YYYY-MM-DD), pickupTime (HH:MM),
place, name, note, estimate }` oder einen Fehler mit Grund. Er muss tolerant sein gegenüber
  dem, was WhatsApp-Clients mit dem Text machen: CRLF, Leerzeichen am Zeilenende, fehlende
  Leerzeilen, `x` statt `×`, `-` statt `–`, ein Komma statt Punkt im Betrag.
- **Round-Trip-Test** gegen den echten `buildOrderMessage` (der Parser muss jede Nachricht lesen
  können, die der Korb baut, auch mit Notizen, ohne Anmerkung, mit „Summe offen“).
- Ort: dort, wo Landing und API ihn beide nutzen dürfen (Grenzen in `eslint`/`project.json`
  beachten). Liegt der Formatierer in der App, darf er in eine Lib wandern.
- **Abgleich mit dem Katalog** (in der API): Positionsname → hq-Produkt-ID + Sorte
  (`hq/config/backzettel.yaml`-Sorten, siehe `/api/preorders/variants`). Nicht eindeutig
  zuordenbare Positionen bleiben als Text stehen und sind markiert. Sie werden nie geraten.

### 2. API: Eingang

- Neue Tabelle (Migration) für Eingangs-Einträge. Felder: id, `source` (`whatsapp`),
  `messageId` (eindeutig → idempotent), `reference` (`W-…`), Absender-Telefon (E.164),
  WhatsApp-Anzeigename, Rohtext, geparstes Ergebnis (JSON), Status
  `neu → uebernommen | verworfen`, `preorderId` nach Übernahme, Zeitstempel, `handledBy`.
- `POST /api/eingang/whatsapp`. Nur für den Empfänger auf demselben Rechner:
  - `Authorization: Bearer <token>`, Token aus der Umgebung (`WHATSAPP_EINGANG_TOKEN`). Ist er
    nicht gesetzt, antwortet der Endpunkt 503 `not_configured`. Vergleich in konstanter Zeit.
  - Body `{ messageId, from, pushName?, text, receivedAt }`.
  - Antworten: 201 `{ success, data: { id, status } }`, gleiche `messageId` noch einmal → 200
    mit dem bestehenden Eintrag, 422 `not_an_order` wenn der Text kein Warenkorb-Format ist
    (dann wird **nichts** gespeichert, auch nicht der Text). Größenlimit für `text` (z. B. 8 KB).
  - Eine schon bekannte `reference` von derselben Nummer (Kunde schickt doppelt) wird als
    Duplikat erkannt und nicht zweimal angezeigt.
- `GET /api/eingang?status=neu` (verkauf), `GET /api/eingang/:id`,
  `POST /api/eingang/:id/verwerfen` (verkauf), `POST /api/eingang/:id/uebernommen`
  `{ preorderId }` (verkauf; wird von der Erfassung nach erfolgreichem Speichern gesetzt, oder
  besser: `POST /api/preorders` nimmt optional `inboxId` und setzt den Eintrag in derselben
  Transaktion auf `uebernommen` - bitte so, wenn es sauber geht).
- **Datenschutz:** Einträge mit Status `uebernommen`/`verworfen` verlieren Rohtext, Telefon und
  Namen nach 14 Tagen, offene `neu`-Einträge nach 30 Tagen. Das läuft mit der bestehenden
  nächtlichen Anonymisierung (`preorders-maintenance.ts`). Keine Kundendaten in Logs.
- Audit wie bei den Vorbestellungen.

### 3. Verwaltung (bakery-management)

- **„WhatsApp-Eingang“**: Liste der offenen Einträge (Name, Abholtag, Anzahl Positionen,
  Eingang vor x Min., markiert, wenn etwas nicht zugeordnet ist) mit „Übernehmen“ und
  „Verwerfen“. Erreichbar aus den Vorbestellungen und mit einer Zahl („3 neu“) auf der
  Startseite „Heute“ für die Rolle verkauf.
- **„Übernehmen“** öffnet die bestehende Erfassungsmaske **vorausgefüllt**: Name, Telefon
  (Absender), Abholtag, Abholort, Positionen (zugeordnete als Produkt + Sorte + Menge,
  nicht zugeordnete als Hinweis über der Maske mit dem Originaltext), Anmerkung, Kanal
  „WhatsApp“. Die Bestell-Nr. `W-…` steht in der Anmerkung oder einem passenden Feld, damit
  man sie im Chat wiederfindet. Gespeichert wird nur über den normalen Weg (inkl.
  `requestId`).
- **„Aus WhatsApp einfügen“** in der Erfassungsmaske: ein Textfeld, in das man eine kopierte
  Warenkorb-Nachricht einfügt. Gleicher Parser, gleiche Vorausfüllung. Das hilft auch ohne den
  Empfänger.
- Mobil (Pixel 5) bedienbar wie in TASK-083 (Knöpfe ≥ 44 px, kein waagrechtes Scrollen).

### 4. Doku

- `docs/domains/vorbestellungen.md` „Kanal WhatsApp“: Eingang, Übernehmen, Einfügen.
- `docs/api/preorders.md` (oder eigene `docs/api/eingang.md`): Endpunkte, Token, Antworten.
- `docs/runbook.md`: `WHATSAPP_EINGANG_TOKEN` in der API-Umgebung, ohne Token bleibt der
  Eingang aus.

## Nicht-Ziel

- Freitext-Nachrichten auswerten, KI, automatische Antworten an die Kundschaft.
- Der Empfänger selbst (liegt in `agent/fleet/whatsapp-eingang/`, eigener Schritt).
- Eine Vorbestellung ohne menschliches „Speichern“ anlegen.

## Abnahme

- [x] Parser: Round-Trip gegen `buildOrderMessage` grün, Toleranzfälle grün, Unit-Tests.
- [x] API: Ingest mit/ohne/falschem Token, Idempotenz (`messageId`), 422 ohne Speicherung,
      Duplikat-Erkennung, Übernahme setzt `uebernommen` + `preorderId`, Anonymisierung.
- [x] Verwaltung: Eingang → Übernehmen → Speichern ergibt genau eine Vorbestellung mit Kanal
      WhatsApp, der Eintrag ist danach weg aus „neu“. Einfügen-Feld füllt die Maske. E2E mit
      erfundenen Namen und Nummern (Projekte `mobile` und `chromium`).
- [x] Nur synthetische Daten in Tests, Fixtures, Screenshots, Commits.
- [x] Lint, Typprüfung, Unit- und E2E-Tests grün, CI grün.

## Umsetzung

- **API:** `order-message.core.js` (Leser, Umkehrung von `buildOrderMessage`, abhängigkeitsfrei,
  auch in Verwaltung und Landing-Test benutzt), Tabelle `eingang_entries` (Migration
  `20270901000000-eingang.js`), `eingang.service.ts`, `routes/eingang.routes.ts`
  (`POST /api/eingang/whatsapp` mit Bearer-Token `WHATSAPP_EINGANG_TOKEN`, vor dem Sitzungs-Guard;
  Eingang-Routen für verkauf), `inboxId` an `POST /api/preorders` (Übernahme in derselben
  Transaktion), Aufbewahrung im nächtlichen `anonymize-preorders` (14 Tage nach Erledigung, offene
  nach 30 Tagen). Doku: `docs/api/eingang.md`, `docs/domains/vorbestellungen.md`, Runbook.
- **Verwaltung:** Reiter „WhatsApp-Eingang“, Kachel auf „Heute“, Vorbelegung der Erfassungsmaske
  (`?eingang=<id>`), „Aus WhatsApp einfügen“.
- **Toleranz gegenüber dem Empfänger** (Filter auf der Box leitet den Rohtext weiter): unsichtbare
  Zeichen, WhatsApp-Markup, Zitat-Präfix, Kopfzeilen- und Bestell-Nr.-Varianten, CRLF/NBSP. Die
  Kopfzeile darf in **jeder** Zeile stehen (Gruß oder Zitat davor; diese Zeilen landen in
  `unparsed`, der Eintrag ist „bitte prüfen“). 422 nur, wenn **keine Bestell-Nr.** da ist (sie
  benennt den Eintrag, Spalte `reference` ist Pflicht); fehlt nur die Kopfzeile, wird gespeichert
  (Problem `header`). Parität zum Filter ist als Test festgehalten (`orderMessageParity.test.js`).
- **Nachbesserungen aus dem Review:** Bestell-Nr. genau `W-` + 4 Zeichen aus dem Alphabet der
  Landing-Page; Token unter 32 Zeichen gilt als nicht eingerichtet; Caddy beantwortet
  `/api/eingang/whatsapp` mit 404 (beide Caddyfiles; Weg auf die Box: `install.sh` + Caddy neu
  laden, `deploy.sh` warnt nur); verneinte Sorten („ohne Nuss“) bleiben offen; Datenbankfehler beim
  Anlegen loggen nur Art/Code und antworten 500; kein „Zwilling“ ohne Absendernummer; die Maske fragt,
  bevor ein Entwurf ersetzt wird (Eingang öffnen, Einfügen), löst erledigte Einträge (409 → „Ohne
  Verknüpfung speichern“, wiederhergestellter Entwurf) und verknüpft eingefügte Bestellungen mit dem
  offenen Eintrag derselben Bestell-Nr.
- **Tests:** Leser 39, API-Integration 34, Migration, Landing-Round-Trip 5, Verwaltung (Prefill,
  Liste, Maske, Einfügen, Heute, Reiter), E2E `management-whatsapp-eingang.spec.ts` in `chromium`
  und `mobile`; gesamte E2E-Suite der Verwaltung lokal grün.

**Offen / bewusst nicht gemacht**

- Der Empfänger auf der Box selbst (eigene Aufgabe); das Token muss in `bakery.env` stehen und beim
  Empfänger eingetragen werden - sonst ist der Eingang aus (503).
- Kein Rate-Limit am Empfänger-Endpunkt (nur Token, 8-KB-Grenze).
- Der Test `recipeFileCore` („echte Rezepte aus hq“) schlägt lokal ohne passenden hq-Stand fehl;
  unabhängig von dieser Aufgabe.
