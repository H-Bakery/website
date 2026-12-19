---
id: TASK-108
title: Spracherkennung auf dem GPU-Rechner des Inhabers - größeres Whisper-Modell für Verwaltung und Anna
slug: spracherkennung-gpu-rechner
status: todo
priority: 2
owner: ''
projects: []
customers: []
tags:
  - sprache
  - rest-am-abend
  - ki
  - betrieb
sprint: ''
depends_on:
  - TASK-049
due_date: ''
created: 2026-12-19
updated: 2026-12-19
---

# Spracherkennung auf dem GPU-Rechner des Inhabers - größeres Whisper-Modell für Verwaltung und Anna

## Kontext

Die Bäckerei-Box (Raspberry Pi 5, 4 GB) erkennt Sprache seit TASK-049 lokal mit whisper.cpp
`ggml-small-q5_1.bin`. Die Verwaltung („Rest am Abend“ per Sprache) und Anna (Skill
`bakery-rest`, `rest.py transkribieren`) nutzen denselben Dienst.

Beim ersten echten Wochenabgleich (19.12.2026) zeigte sich:

- Kurze, ruhig gesprochene Listen (Brot, Brötchen) erkennt das Modell brauchbar: Namen verdreht,
  aber eindeutig zuzuordnen, Zahlen richtig.
- Eine schnell gesprochene Kaffeestückchen-Liste (~35 s) kam **ohne die meisten Zahlen** zurück
  („Apfeltasche, Puddingplunder, Marzipan-…“ statt „2 Apfeltaschen, 2 Puddingplunder, 2 …“).
  Anna hätte daraus nichts speichern können.
- Eine Stelle mit „Vier-Saat“ nach einer Zahl war mehrdeutig („5,4 Saat … 17, 4 Saat“).
- Dasselbe `small`-Modell **unquantisiert** (Mac, Beam 5) hat die Zahlen der schnellen Liste
  vollständig erkannt; die Vier-Saat-Stelle blieb auch dort unsicher.

Der Inhaber betreibt im Tailnet einen eigenen Rechner mit GPU, auf dem bereits das lokale
Sprachmodell für TASK-095/TASK-100 läuft (OpenAI-kompatible API mit Schlüssel, nur für die
Bäckerei-Box und eigene Geräte freigegeben). Dort soll ein **größeres** Whisper-Modell laufen.

## Ziel

1. Sprachnachrichten (Verwaltung und Anna) werden mit einem großen Modell erkannt, Zahlen und
   Produktnamen zuverlässig, auch bei schnell gesprochenen Listen.
2. Fällt der GPU-Rechner aus, erkennt die Box wie heute selbst (Rückfall, kein Ausfall).
3. Audio verlässt nie das Tailnet; kein Cloud-Anbieter.

## Umfang

1. **Dienst auf dem GPU-Rechner** (Betrieb, nicht in diesem Repo): whisper.cpp-`whisper-server`
   mit CUDA oder faster-whisper, Modell-Kandidaten `large-v3-turbo` und `large-v3`; hinter
   derselben Freigabe wie das Sprachmodell (Tailnet-ACL nur Bäckerei-Box + eigene Geräte,
   Schlüssel als Datei). Vorher klären: VRAM neben dem laufenden Sprachmodell, GPU-Planung
   (kein Konflikt mit anderen Diensten), Start beim Booten, keine Audio-/Text-Logs.
2. **Benchmark** vor der Entscheidung, mit **synthetischen** Aufnahmen im Repo (vorgelesene
   Rest-Listen mit erfundenen Zahlen: langsam/schnell, mit Hintergrundgeräusch, Brot,
   Brötchen, Kaffeestückchen, „Vier-Saat“/„Vital“/„Mehrkorn“-Fallen) und den echten
   Aufnahmen des Inhabers **nur lokal** (nie ins Repo). Messen: Zahlen-Trefferquote,
   Produkt-Zuordnung, Dauer. Vergleich: Box `small-q5_1` / Box `small` unquantisiert /
   GPU `large-v3-turbo` / GPU `large-v3`. Ergebnis hier unter „Ergebnis“ eintragen.
3. **API** (`apps/bakery-api`, Anbieter `local` aus TASK-049): zweite URL `STT_REMOTE_URL` +
   `STT_REMOTE_API_KEY_FILE`; erst Remote mit kurzem Zeitlimit, bei Fehler/Zeitüberschreitung
   die lokale Box. Ergebnis kennzeichnen (`erkannt_mit: gpu|box`), nie Audio oder Text im Log.
   Produktnamen-Prompt wie heute mitgeben.
4. **Anna** (`agent/fleet/skills/bakery-rest/rest.py`, nicht in diesem Repo): `transkribieren`
   über denselben API-Weg statt direkt `127.0.0.1:8178`, damit beide dasselbe Ergebnis sehen.
5. **Doku:** `docs/runbook.md` (Rückfall, Prüfung), Domain-Doc „Rest am Abend“.

## Nicht Teil davon

- Bild-/Dokumenterkennung (TASK-109).
- Änderungen an der Rest-Logik (halbe Stück, fehlende Zeilen): eigene Aufgabe.

## Abnahme

- Benchmark-Tabelle liegt vor; der Inhaber hat das Modell gewählt.
- Die schnelle synthetische Kaffeestückchen-Liste wird mit allen Zahlen erkannt.
- GPU-Rechner aus → Erkennung läuft auf der Box weiter, die Verwaltung zeigt keinen Fehler.
- Tests: Remote ok, Remote Zeitlimit → Box, Remote 401/5xx → Box, kein Text im Log.

## Ergebnis

_noch offen_
