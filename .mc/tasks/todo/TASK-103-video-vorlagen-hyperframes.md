---
id: TASK-103
title: Video-Vorlagen mit HyperFrames - aus einem Backstuben-Video wird eine gebrandete Story/ein Reel
slug: video-vorlagen-hyperframes
status: todo
priority: 3
owner: ''
projects: []
customers: []
tags:
  - marketing
  - video
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# Video-Vorlagen mit HyperFrames

## Kontext

Inhaber, 2026-12-15: „Ich lade ein Video hoch und ein Agent baut daraus etwas, gebrandet für die
Bäckerei.“ Werkzeug: **HyperFrames** (HTML → Video, deterministisch gerendert).

## Umfang

Ein kleines Werkzeug `tools/marketing-video/` (oder Nx-Projekt, beim Bauen entscheiden):

- **Vorlagen** im Stil von `docs/brand-identity.md` (Farben, Schrift, Logo), je 9:16 (Story/Reel)
  und 4:5 (Feed), 8-20 s:
  1. **Morgengruß** - Clip aus der Backstube, Titel „Guten Morgen aus der Backstube“, Datum, Logo.
  2. **Verkaufsstart / Heute frisch** - 1-3 Clips oder Fotos + Liste von bis zu 5 Produkten.
  3. **Angebot** - Produkt, Preis alt/neu, Zeitraum, groß lesbar.
  4. **Ausverkauf** - „Nur noch heute bis …“, Restliste, Rabatt.
- **Eingabe als JSON** (Vorlage, Texte, Produkte, Preise, Medienpfade), Ausgabe MP4 (H.264, AAC
  oder stumm) + ein Standbild als Vorschau. Kein Text und keine Zahl, die nicht im JSON steht.
- **Medien vorbereiten:** Hochkant zuschneiden, Länge kürzen, Farbe leicht angleichen, Ton
  stumm oder leise Musik aus einer rechtefreien Bibliothek (Quelle je Datei notieren).
- CLI: `render --vorlage morgengruss --daten x.json --aus out/` ; Laufzeit messen (Mac und Pi 5).
- Rendern auf der Box, wenn es dort in vertretbarer Zeit geht (< 3 min für 15 s); sonst
  Render-Rechner des Inhabers als Option dokumentieren (nicht einrichten).

## Fertig, wenn

- Vier Vorlagen rendern aus Beispieldaten (synthetische Produkte, eigene Testclips ohne Personen).
- Tests: JSON-Schema, fehlende Felder → klarer Fehler, Render-Smoke-Test in CI (kurz, kleine Auflösung).
- README mit Beispiel-Ausgaben (Standbilder) und Messwerten.
