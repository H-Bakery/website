---
id: TASK-109
title: Dokumente per Foto erkennen - Lieferscheine, Rechnungen und eigene Zettel (Kassenabschluss, Backzettel) mit lokalem Bildmodell
slug: dokumente-erkennen-gpu-rechner
status: todo
priority: 2
owner: ''
projects: []
customers: []
tags:
  - ocr
  - belege
  - ki
  - kasse
  - backzettel
sprint: ''
depends_on:
  - TASK-045
due_date: ''
created: 2026-12-19
updated: 2026-12-19
---

# Dokumente per Foto erkennen - Lieferscheine, Rechnungen und eigene Zettel mit lokalem Bildmodell

## Kontext

TASK-045 hat Belege (Eingangsrechnungen) eingeführt: XML (ZUGFeRD/XRechnung) und PDF-Textschicht
werden gelesen, für Fotos ist im Extraktor bereits die Art `vlm_local` vorgesehen
(`apps/bakery-api/src/services/receipt-extractors.ts`), die Recherche-Tabelle dort nennt
Qwen-VL-Modelle als Kandidaten. Auf der Bäckerei-Box (Pi 5, 4 GB) läuft so ein Modell nicht.

Der Inhaber hat im Tailnet einen eigenen GPU-Rechner (siehe TASK-108; dort läuft schon das
lokale Sprachmodell aus TASK-095/TASK-100). Dort soll ein **Bildmodell** laufen, das Fotos und
Scans in Felder übersetzt. Neben Lieferantenrechnungen geht es um Papier, das heute von Hand
abgetippt oder gar nicht erfasst wird.

## Dokumentarten (Reihenfolge = Priorität, mit dem Inhaber bestätigen)

1. **Rechnungen** ohne XML/Textschicht (Foto, Scan) → Felder von TASK-045 (Lieferant, Nummer,
   Datum, Netto/USt/Brutto je Satz), weiter in den bestehenden Abgleich mit der Bank.
2. **Lieferscheine** (Mehl, Backmittel, Getränke, Molkerei …) → Lieferant, Datum, Positionen
   (Artikel, Menge, Einheit, ggf. Preis). Später: Abgleich Lieferschein ↔ Rechnung, Wareneinsatz
   je Produktgruppe (z. B. Kaffee/Milch aus Sammelrechnungen herausrechnen).
3. **Eigene Dokumente:**
   - **Kassenabschluss / Z-Bon / Zählprotokoll** → Datum, Kasse, Summen, Bar/Karte, gezählter
     Bestand; Abgleich mit den automatisch geladenen Kassendaten (Abweichung = Hinweis).
   - **Backzettel / Arbeitsblatt** (Foto des ausgedruckten oder handschriftlich ergänzten
     Zettels) → Mengen je Posten als **Vorschlag** neben dem Backzettel der App.
   - Weitere nach Bedarf (Bestellbuch-Seite, Tafel-Notiz).

## Grundsätze (wie TASK-045)

- **Die Maschine schlägt vor, der Mensch bestätigt - immer.** Nichts wird still gebucht oder
  überschrieben; jedes Feld trägt Herkunft und Unsicherheit.
- Bilder und Texte verlassen nie das Tailnet; kein Cloud-Anbieter, keine Bild-/Text-Logs.
- Original-Datei unverändert mit SHA-256 aufbewahren (GoBD-Muster aus TASK-045).
- Fällt der GPU-Rechner aus, bleibt der Beleg „unerkannt“ und kann von Hand erfasst oder später
  erneut erkannt werden.

## Umfang

1. **Modell-Recherche + Benchmark** (zuerst): Kandidaten z. B. Qwen3-VL 8B/32B, olmOCR,
   Granite-Docling, PaddleOCR + Sprachmodell; prüfen, ob das schon laufende Sprachmodell selbst
   Bilder versteht. Kriterien: deutsche Handyfotos (schräg, Knick, Thermopapier), Handschrift auf
   Zetteln, Tabellen, VRAM neben Sprachmodell + Whisper, Dauer je Seite, Lizenz.
   Testsatz im Repo nur **synthetisch** (erfundene Rechnungen/Lieferscheine/Z-Bons, selbst
   gesetzt und abfotografiert); echte Dokumente des Inhabers nur lokal.
2. **Dienst auf dem GPU-Rechner** (Betrieb): OpenAI-kompatible Vision-API hinter derselben
   Freigabe wie TASK-108.
3. **API:** Extraktor `vlm_local` mit JSON-Schema je Dokumentart, serverseitige Prüfung
   (Summen = Positionen, USt-Sätze plausibel, Datum nicht in der Zukunft); Zweifel → Feld-Flag.
4. **Verwaltung:** Upload „Dokument fotografieren“ mit Auswahl der Art (oder Vorschlag),
   Prüfmaske je Art; Lieferscheine und Kassenabschlüsse als eigene Listen.
5. **Anna:** Fotos, die über Telegram kommen, kann sie an denselben Weg geben (Upload als
   Entwurf), nicht selbst auslesen.

## Offene Fragen an den Inhaber

- Welche Lieferanten schicken Papier-Lieferscheine, welche Rechnungen kommen nur als Foto?
- Kassenabschluss: Welche Zettel gibt es (Z-Bon, Zählprotokoll, Kassenbuch)? Wer fotografiert?
- Backzettel-Fotos: nur Archiv oder Mengen als Vorschlag übernehmen?

## Abnahme

- Benchmark-Tabelle liegt vor, Modell gewählt.
- Synthetische Rechnung, Lieferschein und Z-Bon werden als Vorschlag mit korrekten Feldern
  angelegt; falsche Summen werden markiert, nicht korrigiert.
- GPU-Rechner aus → Upload klappt, Status „unerkannt“.

## Ergebnis

_noch offen_
