---
id: TASK-095
title: WhatsApp-Freitext-Bestellungen - lokale KI (Qwen) schlägt Einträge vor, die Verkäuferin entscheidet
slug: whatsapp-freitext-bestellungen-ki
status: in-progress
priority: 2
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - vorbestellungen
  - whatsapp
  - ki
sprint: ''
depends_on:
  - TASK-093
  - TASK-094
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# WhatsApp-Freitext-Bestellungen - lokale KI (Qwen) schlägt Einträge vor, die Verkäuferin entscheidet

## Kontext

TASK-093 erkennt nur Warenkorb-Nachrichten der Website. Die meisten Kunden schreiben aber frei
(„2 Krustis und ein Mischbrot für Samstag bitte“). Ein Sprachmodell soll solche Nachrichten als
**Vorschlag** in den WhatsApp-Eingang legen. Kundentexte dürfen dabei **nicht an einen Cloud-Anbieter**
gehen: Das Modell läuft lokal beim Inhaber (Qwen4-35B-A3B auf einem eigenen Rechner mit GPU, im
Tailnet erreichbar, OpenAI-kompatible API mit Schlüssel). Probelauf und Datenschutzprüfung dieses
Rechners: Ergebnisse werden hier unter „Probelauf“ nachgetragen.

## Entscheidungen des Inhabers (2026-12-15)

- Jede Bestellung bearbeitet **immer eine Verkäuferin**; die KI füllt nur die Maske vor.
- **Keine automatische Eingangs-Reaktion** für KI-erkannte Einträge (Irrtum = falsche Quittung).
  Nach Übernahme + Speichern gelten ✅ und der Bestätigungsdialog aus TASK-094 wie beim Warenkorb.
- Anrede „Sie“ (betrifft nur TASK-094-Texte).

## Umfang

1. **LLM-Client in der API** (`src/services/llm/`): OpenAI-kompatibles `/v1/chat/completions`,
   Umgebung `LLM_BASE_URL`, `LLM_API_KEY_FILE` (Datei, nie im Log), `LLM_MODEL`, Zeitlimit,
   `reasoning_effort` konfigurierbar (Standard aus/niedrig), Antwort per `response_format`
   JSON-Schema. Nicht konfiguriert = Funktion aus (Endpunkt antwortet 204 wie heute). **Nie** Text,
   Nummer oder Name im Log; nur Dauer, Ergebnis-Art, Fehlercode. Wiederverwendbar für TASK-096.
2. **`POST /api/eingang/whatsapp/nachricht`** (Vertrag aus TASK-094): Gehört die Nachricht zu einem
   bestehenden Eintrag → anhängen wie in TASK-094 (ohne LLM). Sonst, wenn LLM an: Nachricht + `kontext`
   an das Modell. Ist es eine Bestellung → neuer Eintrag `source = whatsapp-ki`, `attention = true`,
   Hinweis „KI-Vorschlag - bitte prüfen“, `order` in **derselben Form** wie der Warenkorb-Leser
   (`items[].match` gegen hq-Katalog, `problems`, `unparsed`), Rohtext + Kontext gespeichert.
   Keine Bestellung → **204, nichts gespeichert**. Modell nicht erreichbar → **503**
   `llm_unavailable` (Empfänger wiederholt bis 6 h).
3. **Ausgabe des Modells eingrenzen:** Schema mit `ist_bestellung`, Positionen mit Produkt-ID aus
   einer **Aufzählung der echten Katalog-IDs** (+ `unbekannt` mit Originaltext), Menge, Sorte,
   Abholtag als Datum (relativ zum Empfangszeitpunkt aufgelöst; die API prüft: nicht in der
   Vergangenheit, Ruhetag → Problem), Uhrzeit, Name, Unsicherheiten. Der Code prüft alles nach und
   macht aus Zweifeln `problems`, nie stille Annahmen. Änderungen/Stornos zu bestehenden
   Bestellungen erkennt das Modell nur als Hinweis („Kunde möchte ändern“), es ändert nichts.
4. **Verwaltung:** Kennzeichnung „KI-Vorschlag“ am Eintrag und in der Liste; Originaltext und Kontext
   sichtbar neben der vorausgefüllten Maske; Knopf „Kein Bestellwunsch“ (= verwerfen, zählt für die
   Auswertung der Trefferquote).
5. **Messung:** Zähler (ohne Inhalte): vorgeschlagen / übernommen / verworfen / Modellfehler, damit
   der Inhaber sieht, ob sich die KI lohnt.
6. **Tests** mit synthetischem Katalog und **Mock-LLM-Server** (kein echter Modellaufruf in CI);
   ein manuelles Prüfskript (`tools/…`, nicht in CI) schickt einen synthetischen Satz Nachrichten an
   ein echtes Modell und gibt Trefferquote + Dauer aus.

## Nicht-Ziele

- Automatisches Anlegen von Vorbestellungen, automatische Antworten mit KI-Text.
- Sprachnachrichten (später: lokale Transkription wie bei „Rest am Abend“).
- Gruppen, Status, eigene Nachrichten.

## Probelauf (2026-12-15)

Gegen das echte lokale Modell, 88 **synthetische** Nachrichten (49 zum Abstimmen, 18 zurückgehalten,
21 schwere Fälle), Katalog = 113 aktive hq-Produkte als ID-Aufzählung, `reasoning_effort: "none"`:

| Satz                | Bestellung erkannt (Precision/Recall) | falsch als Bestellung | Produkt + Menge | Datum | Uhrzeit |
| ------------------- | ------------------------------------- | --------------------- | --------------- | ----- | ------- |
| abgestimmt (49)     | 1,00 / 1,00                           | 0/14                  | 35/35           | 35/35 | 35/35   |
| zurückgehalten (18) | 1,00 / 1,00                           | 0/4                   | 14/14           | 13/14 | 14/14   |
| schwer (21, einmal) | 1,00 / 1,00                           | 0/5                   | 16/16           | 15/16 | 14/16   |

- Schema in 88/88 Fällen eingehalten, nie eine ID außerhalb der Aufzählung. `low` statt `none`
  bringt kaum etwas bei ~30 % mehr Dauer. Dauer p50 6–8 s, p90 8–13 s bei voll belegtem Server
  (ruhig ~4 s); ~3,6k Prompt-Token, ~130 Antwort-Token. Die Nachrichten sind selbst geschrieben →
  die Zahlen sind eine **Obergrenze**; echte Messung über die Zähler (Umfang 5).
- **Bewährtes Format** (in die API übernehmen): System-Prompt mit Regeln + Katalog (ID, Name,
  „auch genannt“); die Nutzer-Nachricht enthält Empfangszeitpunkt mit Wochentag, einen von der API
  berechneten **Kalender der nächsten 14 Tage** („Mi 2026-12-16; Do 2026-12-17; …“), den Verlauf
  (`kontext`) und die aktuelle Nachricht in Begrenzern (`<<<` … `>>>`). Größe nicht genannt → kleinste
  Größe + Unsicherheit. Vorlage (lokal, nicht im Repo): `agent/ki-probe/empfohlen/`.
- **Fehlerbilder → Regeln im Code:** (1) falsches Jahr bei absoluten Daten („zum 24.“, „Heiligabend“)
  → die API verwirft das Jahr des Modells und rechnet aus Monat/Tag + Empfangsdatum das nächste
  passende Datum; (2) „Montag in einer Woche“ unsicher → Datum ≥ 7 Tage voraus als Problem
  „Datum prüfen“ markieren; (3) Spitznamen/Dialekt („Wecke“, „Semmeln“) → **Spalte „auch genannt“**
  im hq-Katalog (vorhandene Alias-Felder nutzen, falls es sie gibt), vom Inhaber gepflegt;
  (4) gerechnete Uhrzeiten („kurz vor 12“ → 11:45) → nur übernehmen, wenn die Uhrzeit wörtlich im Text
  steht, sonst `null` + Hinweis.
- **Datenschutz Modell-Rechner (geprüft):** Prompts stehen in keinem Log, Journal oder Monitor;
  Metrik-Endpunkte zeigen keine Texte; kein Backup. Der Gesprächs-Cache schreibt Token-Folgen
  (rückübersetzbar!) auf die Platte, aber erst **ab 8192 Token** → Anfragen der Bäckerei auf
  höchstens **6000 Token** begrenzen (Katalog + Verlauf kürzen), keine Sitzungs-ID senden. Offen beim
  Inhaber: eigener API-Schlüssel für die Bäckerei, Tailnet-Regel „Port des Modells nur für die Box
  und eigene Geräte“.

## Abnahme

- API-Tests mit Mock-LLM: Bestellung → Eintrag, keine Bestellung → 204 ohne Spuren, Modell weg → 503,
  Ausgabe außerhalb des Schemas / unbekannte Produkt-ID → `problems`, Datumsauflösung, kein Inhalt in Logs.
- Verwaltung: E2E „KI-Vorschlag übernehmen“ und „Kein Bestellwunsch“; synthetische Daten.
- Docs: `docs/api/eingang.md`, Runbook (LLM-Umgebung, Schlüssel als Datei, Abschalten).

## Umsetzung (2026-12-15)

Gebaut: LLM-Client (`src/services/llm/`), Regeln in `order-freitext.core.js`, `EingangKi`, Eintrag `whatsapp-ki`
(immer „prüfen“, keine Reaktion), Zähler (`eingang_ki_counters`, `GET /api/eingang/ki-statistik`), Verwaltung
(KI-Badge, Originaltext + Verlauf, „Kein Bestellwunsch“, Zähler für den Inhaber), Mock-Modell
(`tools/e2e/mock-llm.js`), E2E, Probe `tools/llm-probe/`, Doku (`docs/api/eingang.md`, Runbook).
Offen für den Inhaber: Spitznamen als `auch_genannt` in hq pflegen (z. B. Brezen, Wecke), Modell-Env + Schlüsseldatei
auf der Box setzen (Runbook), echter Probelauf mit `tools/llm-probe`.
