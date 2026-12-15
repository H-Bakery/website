---
id: TASK-094
title: WhatsApp-Antworten an Kunden - Reaktionen, Bestätigung und Rückfragen aus der Verwaltung
slug: whatsapp-antworten-an-kunden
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
depends_on:
  - TASK-093
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# WhatsApp-Antworten an Kunden - Reaktionen, Bestätigung und Rückfragen aus der Verwaltung

## Kontext

TASK-093 bringt Warenkorb-Bestellungen, die per WhatsApp an die Ladennummer gehen, als Eintrag in
den „WhatsApp-Eingang“ der Verwaltung. Der Empfänger auf der Box (Pi-seitig, nicht in diesem Repo:
`agent/fleet/whatsapp-eingang/`) liest bisher nur. Der Kunde merkt nichts davon, bis das Team ihm
von Hand am Ladenhandy antwortet.

Inhaber, 2026-12-15: Eine eingegangene Bestellung soll sofort sichtbar quittiert werden; sobald sich
eine Verkäuferin darum gekümmert hat, bekommt der Kunde „Bestellung erfolgreich“ oder eine Rückfrage.
Die Verkäuferin soll Rückfragen direkt aus der Verwaltung stellen können. **Bearbeitet wird jede
Bestellung immer von einem Menschen.**

## Entscheidungen des Inhabers (2026-12-15)

- **Reaktionen statt Eingangs-Text:** Das System setzt an die Kundennachricht eine Reaktion. Eine neue
  Reaktion ersetzt die alte, der Kunde sieht also den Stand:
  - 💤 eingegangen **außerhalb** der Öffnungszeiten,
  - 👀 eingegangen während der Öffnungszeiten (bzw. 💤 → 👀, sobald geöffnet wird),
  - ✅ eine Verkäuferin hat die Bestellung übernommen und gespeichert.
- **Automatische Reaktion nur bei Warenkorb-Bestellungen** (`source = whatsapp`). Spätere KI-Einträge
  (TASK-095) bekommen keine automatische Eingangs-Reaktion; ✅ nach der Übernahme schon.
- **Texte kommen aus der App:** Die Verkäuferin bestätigt einen vorbereiteten Text („Bestellung
  bestätigt …“) oder schreibt eine Rückfrage; das System sendet über die Ladennummer. Das kleine
  Risiko, dass WhatsApp die Nummer wegen eines inoffiziellen Clients einschränkt, ist akzeptiert -
  dafür gibt es die Schutzregeln unten.
- **Anrede „Sie“.**

## Umfang

### 1. Vertrag Empfänger ↔ API (fest, beide Seiten bauen dagegen)

Alle neuen Pfade liegen unter `/api/eingang/whatsapp/…` (damit greift der Caddy-404-Block aus
TASK-093 schon), Bearer `WHATSAPP_EINGANG_TOKEN`, vor dem Sitzungs-Guard, nur loopback.

a) **`POST /api/eingang/whatsapp`** (bestehend) bekommt zwei **optionale** Felder:
`chatJid: string` (das rohe `key.remoteJid`, z. B. `…@s.whatsapp.net` oder `…@lid`) und
`messageKey: { id: string, remoteJid: string, participant?: string }`. Ohne sie verhält sich alles
wie bisher (alte Empfänger-Version). Gespeichert und mit den anderen Personendaten anonymisiert.

b) **`POST /api/eingang/whatsapp/nachricht`** - jede **andere** Text-Nachricht aus einem Einzelchat
(keine Gruppe, kein Status, nicht von uns selbst):
`{ messageId, chatJid, messageKey, from: string|null, pushName?, text, receivedAt,
   kontext?: [{ text, receivedAt }] }`. `kontext` = bis zu 5 vorige Nachrichten **desselben Chats**
aus den letzten 2 Stunden, nur im Speicher des Empfängers gehalten (für TASK-095).
Antworten: **201** an einen Eintrag angehängt (`{ entryId }`); **204** nicht zugeordnet - **nichts
wird gespeichert oder geloggt**; **503** `llm_unavailable` (erst ab TASK-095: Empfänger soll
wiederholen); 400/401/413 wie gehabt. Der Empfänger wiederholt Nachrichten höchstens **6 Stunden**
(danach verwerfen) und wartet bis zu **90 s** auf die Antwort.
Zuordnung in dieser Aufgabe: gleicher `chatJid` wie ein Eintrag (`neu` oder `uebernommen`), dessen
letzte eingehende Nachricht höchstens 7 Tage alt ist → als Folgenachricht an diesen Eintrag.

c) **Ausgang:** `GET /api/eingang/whatsapp/ausgang` liefert bis zu 10 fällige Aufträge
`[{ id, art: 'reaktion'|'text', chatJid, messageKey?, emoji?, text? }]` und setzt sie für 2 Minuten
auf „in Arbeit“ (Lease; danach wieder fällig). `POST /api/eingang/whatsapp/ausgang/:id`
`{ ergebnis: 'gesendet'|'fehler', waMessageId?, fehler?: string }` (nur ein Code, kein Text),
wiederholbar. Nach 5 Fehlversuchen bleibt der Auftrag `fehler` und die Verwaltung zeigt es an.
Der Empfänger merkt sich gesendete Auftrags-IDs auf der Platte und sendet keine ID zweimal.

### 2. Schutzregeln (auf **beiden** Seiten, unabhängig voneinander)

- Gesendet wird nur in Chats, die **selbst zuerst geschrieben** haben (API: ein Eintrag mit diesem
  `chatJid`; Empfänger: der Chat hat in den letzten 7 Tagen eingehend geschrieben - gespeichert als
  SHA-256 des `chatJid` + Zeitpunkt, nach 14 Tagen gelöscht).
- Mengenbremse: je Chat höchstens 5 Texte pro Tag; insgesamt höchstens 20 Texte pro Stunde und 60
  pro Tag; Reaktionen getrennt (100 pro Tag). Der Empfänger sendet höchstens alle 3 s.
- Text höchstens 1000 Zeichen, **keine Links** (wird abgelehnt), keine Anhänge.
- Zwei Schalter, beide müssen an sein: API `WHATSAPP_ANTWORTEN=an` (Standard aus) und Empfänger
  `SENDEN=1` (Standard aus). Aus = es entstehen keine Aufträge bzw. der Empfänger holt keine ab.
- Weiterhin nie: Online-Status, Lesebestätigungen, „schreibt…“, Gruppen, Nachrichten an Fremde.

### 3. Reaktionen (API)

- Neuer Warenkorb-Eintrag (201, nicht beim 200-Duplikat) mit `messageKey`: Auftrag 👀 oder 💤 je nach
  Öffnungszeit.
- **Öffnungszeiten:** gibt es in App oder hq noch nicht maschinenlesbar - eine kleine Einstellung
  anlegen (Wochentag → Zeitfenster, Ruhetage aus der App beachten), in der Verwaltung für die Rolle
  `inhaber` editierbar. Ohne Einstellung: immer 👀.
- Beim Öffnen (Prüfung jede Minute im Prozess): offene Einträge mit 💤 → Auftrag 👀.
- Vorbestellung mit `inboxId` gespeichert → Auftrag ✅ (auch für KI-Einträge aus TASK-095).

### 4. Verwaltung

- Nach dem Speichern einer Vorbestellung aus dem Eingang: Dialog „Bestätigung an den Kunden senden?“
  mit vorbereitetem Text (Sie-Form; Bestell-Nr., Abholtag mit Wochentag, Uhrzeit falls angegeben,
  Positionen), editierbar, Knöpfe „Senden“ / „Nicht senden“. Der Laden-Name kommt aus der
  Konfiguration, nicht aus dem Code.
- Am Eintrag: **„Rückfrage stellen“** (Textfeld, ein paar Schnellvorlagen wie „Für welchen Tag
  dürfen wir die Bestellung vormerken?“, „Welche Sorte möchten Sie?“). Danach steht der Eintrag
  als „Rückfrage offen“.
- **Verlauf am Eintrag:** Ursprungsnachricht, Folgenachrichten des Kunden (aus 1b), gesendete Texte
  und Reaktionen mit Zustand (wartet / gesendet / Fehler). Kommt eine Antwort des Kunden, wird der
  Eintrag hervorgehoben („Antwort da“), auch auf der Kachel „Heute“.
- Ist der Versand aus (Schalter) oder hatte der Eintrag keinen `chatJid`: Knöpfe ausblenden bzw.
  erklären, warum nicht gesendet werden kann.

### 5. Datenschutz

Folgenachrichten, Rückfragen und Ausgangs-Texte gehören zum Eintrag und werden mit ihm anonymisiert
(14/30 Tage, TASK-093). Logs und Audit nie mit Text, Nummer, JID oder Name. Nicht zugeordnete
Nachrichten (204) hinterlassen keine Spur außer einem Zähler.

## Nicht-Ziele

- Freitext-Bestellungen erkennen (TASK-095), KI irgendeiner Art in dieser Aufgabe.
- Nachrichten, die das Team am Ladenhandy selbst schreibt, in den Verlauf übernehmen.
- Sprachnachrichten, Bilder, Gruppen.
- Offizielle WhatsApp-Business-API (eigene Recherche, falls die Nummer je eingeschränkt wird).

## Abnahme

- API-Tests: Vertrag 1a–c inkl. Lease, Wiederholung, Idempotenz, 204 ohne Spuren; Schutzregeln
  (fremder Chat, Mengenbremse, Link, Schalter aus); Reaktionen 👀/💤/✅ und 💤 → 👀 beim Öffnen;
  Anonymisierung deckt alle neuen Felder ab.
- Verwaltung: E2E für Bestätigungsdialog, Rückfrage, Verlauf mit Antwort; nur synthetische Daten.
- Docs: `docs/api/eingang.md`, `docs/domains/vorbestellungen.md`, Runbook (Schalter, Öffnungszeiten).
- Pi-Seite (eigene Sitzung, `agent/`): Empfänger nach Vertrag 1, Schutzregeln, Tests.

## Umsetzung App-Seite (2026-12-15)

Fertig sind API und Verwaltung (Vertrag 1a-c, Schutzregeln, Reaktionen, Öffnungszeiten,
Bestätigungsdialog, Rückfrage, Verlauf, Anonymisierung, Docs, Tests). Offen bleibt die **Pi-Seite**
(`agent/`, eigene Sitzung): Empfänger nach Vertrag 1, eigene Schutzregeln, Tests. Dokumentiert in
`docs/api/eingang.md` (Abschnitt „Antworten an die Kundschaft“), `docs/domains/vorbestellungen.md`,
`docs/runbook.md` (Schalter `WHATSAPP_ANTWORTEN`, Öffnungszeiten).

### Abweichungen vom Vertrag

- **Hülle und Auftrags-ID:** `GET /ausgang` und `POST /ausgang/:id` antworten wie die ganze API mit
  `{ success, data }`; `id` ist eine Zahl. Der Empfänger passt sich an (Beispiel in `docs/api/eingang.md`).
- **Nachsichtiger Eingang:** ein Einzelchat-`chatJid` ohne passenden `messageKey` (auch `messageKey.remoteJid`
  ungleich `chatJid`), eine Gruppe oder ein unlesbarer Schlüssel macht die Bestellung nicht ungültig - sie wird
  gespeichert und bekommt nur keine Antworten (statt 400).
- **7-Tage-Regel auch in der API:** Texte und Reaktionen gehen nur an Chats mit Nachricht in den letzten 7 Tagen;
  sonst Ablehnung beim Einreihen oder `fehler` `chat_inaktiv` beim Ausgeben.
- **Gleitende 24 Stunden** für die Tageszähler (nicht Kalendertag), gezählt beim Einreihen aus der Datenbank.
- **Fehlerbehandlung:** `fehler` vom Empfänger ist endgültig (Neuversuch = neuer Auftrag); nur `limit_*` wird
  zurückgestellt (ohne Versuch, höchstens 48 Stunden). Nicht abgeholte Aufträge (Lease 2 min) werden höchstens
  5-mal ausgegeben.
- **Eine Bestätigung je Eintrag** und erst nach dem Übernehmen.
- **Öffnungszeiten** in der neuen Tabelle `app_settings` (nur Inhaber); die Ladenzeiten der App sind nur ein Vorschlag.
- **Text:** höchstens 1000 Zeichen, gezählt in Codepoints.
