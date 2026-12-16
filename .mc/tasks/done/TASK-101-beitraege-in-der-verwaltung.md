---
id: TASK-101
title: Beiträge in der Verwaltung - Entwürfe vom Marketing-Agenten, Freigabe durch Backstube, Verkauf, Inhaber
slug: beitraege-in-der-verwaltung
status: done
priority: 2
owner: ''
projects: []
customers: []
tags:
  - marketing
  - verwaltung
  - freigabe
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# Beiträge in der Verwaltung

## Kontext

Inhaber, 2026-12-15: Das Marketing soll weitgehend automatisch laufen: ein **Morgengruß** („Gruß aus
der Backstube“), **Verkaufsstart** (was gibt es heute), **Angebot des Tages** / Sonderangebot, am
Schluss **Ausverkauf**, dazu weitere Stories. Kanäle: **WhatsApp (Status/Kanal), Instagram,
Facebook** (TASK-102). Die Entwürfe schreibt ein Marketing-Agent auf der lokalen KI (TASK-100), Videos
kommen aus Vorlagen (TASK-103). Freigabe: **„im System“, sodass Backstube und Verkauf auch freigeben
können.**

## Umfang

**Datenmodell:** `beitraege` (Art: `morgengruss`, `verkaufsstart`, `angebot`, `ausverkauf`, `story`,
`sonstiges`; Text je Kanal; Medien; Kanäle; geplanter Zeitpunkt; Status `entwurf` → `freigegeben` →
`geplant` → `veroeffentlicht` | `fehler` | `verworfen`; erstellt von Agent/Person; freigegeben von;
Ergebnis je Kanal mit Link/Fehler). Medien als Dateien unter `/var/lib/bakery/medien` (Größen- und
Typlimits, Bilder verkleinert, Videos bis z. B. 60 s / 100 MB).

**Seite „Beiträge“** (Navigation unter Laden oder eigener Punkt; mobil zuerst, denn Backstube und
Verkauf nutzen das Handy):

- Heute/Geplant/Erledigt; jeder Beitrag mit Vorschau je Kanal (Story 9:16, Feed 4:5, WhatsApp).
- Freigeben, Text ändern, Zeit ändern, Verwerfen. Freigeben dürfen `inhaber`, `backstube`, `verkauf`
  (welche Rollen genau, stellt der Inhaber ein). Jede Freigabe im Audit.
- **„Foto/Video aus der Backstube“:** hochladen vom Handy (Kamera), Art wählen; daraus macht der
  Agent einen Entwurf (TASK-100/103).
- **„Ausverkauf melden“** (Verkauf): was ist noch da (Produkte aus dem Sortiment, grobe Menge), ab
  wann, optional Rabatt → Entwurf „Ausverkauf“.
- Inhaber: Einstellungen (Kanäle an/aus, feste Zeiten je Art, wer freigeben darf, Freigabe nötig
  ja/nein je Art).

**Schnittstelle für den Agenten** (Token wie beim WhatsApp-Eingang, nur über Loopback, Caddy 404 von
außen): Entwurf anlegen (Text, Kanäle, Medien-ID, Zeitpunkt), eigene Entwürfe lesen, offene
Anlässe lesen (neue Uploads, Ausverkauf-Meldungen), Tageskontext lesen (Sortiment, Backzettel des
Tages, Öffnungszeiten, Aktionen). Kein Zugriff auf Kunden-, Personal- oder Geldzahlen.

**Veröffentlichen:** Ein Job holt fällige freigegebene Beiträge und reicht sie an Kanal-Adapter
weiter. In dieser Aufgabe nur der Adapter **„Test“** (schreibt in eine Datei / ins Log). Echte Kanäle
in TASK-102.

## Fertig, wenn

- Modell, Migration, API (inkl. Agent-Token), Seite mit Freigabe und Uploads, Job mit Test-Adapter.
- Tests: Rechte je Rolle, Agent kann nichts freigeben, Statusübergänge, Upload-Limits, Zeitplan.
- E2E: Entwurf → Freigabe durch Verkauf → veröffentlicht im Test-Adapter. Screenshots nur synthetisch.

## Umsetzung (2026-12-15)

Ergänzung des Inhabers: Der WhatsApp-Status wird zuerst halbautomatisch gemacht - Knopf „Für
WhatsApp-Status teilen“ (Web Share API mit Datei und Text, Text zusätzlich in der Zwischenablage,
Fallback Download), danach „Als geteilt markieren“. Die echten Adapter bleiben TASK-102.

- **Daten:** Migration `20271001000100-beitraege.js` (`beitraege`, `beitrag_medien`,
  `beitrag_anlaesse`), Einstellungen in `app_settings`. Dateien unter `MEDIEN_DIR`.
- **Regeln:** `beitraege.core.js` (Übergänge, Rollen, Prüfungen), Dienst + Job `beitraege.service.ts`,
  Routen `beitraege.routes.ts`. API-Beschreibung: `docs/api/beitraege.md`.
- **Agent:** `/api/beitraege/agent/*` mit `MARKETING_AGENT_TOKEN` (Muster des WhatsApp-Eingangs,
  Caddy 404 von außen). Kontext, Anlässe, eigene Entwürfe lesen, Entwurf anlegen - kein Pfad zum
  Freigeben, Ändern oder Verwerfen (Test).
- **Verwaltung:** Seite „Beiträge“ (Gruppe Backen) mit Heute/Geplant/Erledigt/Anlässe/Einstellungen,
  Vorschau WhatsApp/Feed 4:5/Story 9:16, Freigeben, Text/Zeit ändern, Verwerfen, Foto/Video
  hochladen, Ausverkauf melden, Einstellungen (Inhaber).
- **Job:** jede Minute (`BEITRAEGE_JOB_MS`), nur Adapter „Test“ (Zeile in `BEITRAEGE_TEST_LOG`).
- **Bewusst nicht:** echte Kanäle (TASK-102), Videovorlagen (TASK-103), Aufräumen alter Medien,
  Entwurf-Text aus Ausverkauf-Meldung ohne Agent (der Agent schreibt ihn).

### Nachbesserung nach Review

Einstellungen nur mit persönlicher Sitzung; automatische Freigabe nur für Morgengruß/Verkaufsstart, höchstens
5 am Tag, nie mit Anlass-Freitext, frühestens 5 Minuten nach Anlage; Freitext für den Agenten als `nutzerText`;
veraltete Beiträge (über 2 h) werden nicht veröffentlicht („Abgelaufen“); Job mit Zeitlimit, sofort gespeicherten
Kanalergebnissen und eigenem Lease-Reset; Migration `20271001000100`; `MEDIEN_DIR` im Deploy (install.sh,
backup.sh, Startwarnung); Anlässe neueste zuerst, Ablauf nach 7 Tagen, Verwerfen; Medien-Aufräumen nach 14 Tagen
und Tageskontingent 500 MB; Upload-Vorabprüfung und Video-Streaming in eine Temp-Datei. Siehe `docs/api/beitraege.md`.
