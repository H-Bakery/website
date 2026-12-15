---
id: TASK-101
title: Beiträge in der Verwaltung - Entwürfe vom Marketing-Agenten, Freigabe durch Backstube, Verkauf, Inhaber
slug: beitraege-in-der-verwaltung
status: todo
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
