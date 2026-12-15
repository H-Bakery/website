---
id: TASK-103
title: Video-Vorlagen mit HyperFrames - aus einem Backstuben-Video wird eine gebrandete Story/ein Reel
slug: video-vorlagen-hyperframes
status: done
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

## Umsetzung

Gebaut als `tools/marketing-video/` (kein Nx-Projekt: reine Node-Skripte, HyperFrames per `npx` fest auf 0.10.46,
keine neue Abhängigkeit in `package.json`). Details, JSON-Schema, Messwerte und Pi-Einschätzung stehen im README dort.

- Vier Vorlagen (`morgengruss`, `verkaufsstart`, `angebot`, `ausverkauf`), je 9:16 (1080x1920) und 4:5 (1080x1350), 10-14 s.
- CLI: `node tools/marketing-video/cli.mjs render --vorlage ... --daten x.json --aus out/` (auch `pruefen`, `vorlagen`).
  Ausgabe je Format MP4 (H.264, stumm) + PNG-Vorschau.
- Kein Text und keine Zahl außerhalb des JSON: Test pro Vorlage und Format; Texte sind fertige Strings.
- Medien: ffmpeg schneidet zu, kürzt, gleicht die Farbe leicht an, entfernt den Ton. Testmedien erzeugt ffmpeg selbst.
- Tests (`node --test`): Schema/Fehlermeldungen, Daten-Treue, CLI; CI-Job `test-marketing-video` mit Render-Smoke-Test (360x640, 8 s).
- Renderzeit Mac: 7-8 s für 10-14 s Video (Qualität `looks`). Pi 5: Schätzung 1,5-3 min je Format für 15 s, nicht gemessen;
  braucht auf arm64 das System-Chromium (`HYPERFRAMES_BROWSER_PATH`).
- Nicht gebaut: Musik (stumm), echte Backstuben-Clips, Einrichtung auf dem Pi oder einem Render-Rechner.
