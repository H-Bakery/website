---
id: TASK-102
title: Beiträge veröffentlichen - Instagram, Facebook, WhatsApp (Status/Kanal), später Push in der Kunden-App
slug: beitraege-veroeffentlichen
status: in-progress
priority: 3
owner: ''
projects: []
customers: []
tags:
  - marketing
  - instagram
  - facebook
  - whatsapp
sprint: ''
depends_on:
  - TASK-101
due_date: ''
created: 2026-12-15
updated: 2026-12-16
---

# Beiträge veröffentlichen

## Kontext

Freigegebene Beiträge aus TASK-101 sollen automatisch auf den Kanälen erscheinen, die der Inhaber
gewählt hat: **WhatsApp Status/Kanal, Instagram + Facebook**.

## Adapter

| Kanal           | Weg                                                                       | Voraussetzung (Inhaber)                                            | Risiko / Hinweis                                                                                                                  |
| --------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Facebook-Seite  | Graph API, Seiten-Token                                                   | Facebook-Seite, Meta-App (Entwicklermodus reicht für eigene Seite) | Token läuft ab → Erneuerung + Warnung                                                                                             |
| Instagram       | Graph API Content Publishing (Feed, Reels, Stories)                       | Business-/Creator-Konto, mit der FB-Seite verbunden                | **Medien müssen unter einer öffentlichen URL liegen** → kurzlebige Links über `/api/extern/medien/<token>` (TASK-104), 1 h gültig |
| WhatsApp Kanal  | Baileys (inoffiziell), über den Empfänger aus TASK-093 oder eigenes Modul | Kanal angelegt                                                     | gleiches Sperr-Risiko wie bei TASK-094, Inhaber muss es bestätigen                                                                |
| WhatsApp Status | Baileys `status@broadcast`, Empfängerliste nötig                          | —                                                                  | Status sehen nur gespeicherte Kontakte; Risiko wie oben                                                                           |
| Kunden-App Push | Web Push (VAPID)                                                          | TASK-105 live                                                      | später                                                                                                                            |

- Jeder Adapter einzeln schaltbar, Fehler landen am Beitrag (Status `fehler` + Text) und als eine
  Telegram-Zeile an den Inhaber.
- Zugangsdaten in `/etc/bakery/` (root:bakery 640), nie im Repo, nie im Log.
- Grenzen je Kanal und Tag (Instagram: 50 Beiträge/24 h laut Meta; wir: höchstens 6).

## Offene Fragen an den Inhaber

- Gibt es eine Facebook-Seite und ein Instagram-Business-Konto? Wer verwaltet sie?
- WhatsApp: Kanal (öffentlich, folgen) oder Status (nur Kontakte) oder beides? Risiko für die
  Ladennummer erneut bestätigen.

## Fertig, wenn

- Adapter mit Tests gegen Attrappen der APIs, echte Probe je Kanal mit einem Testbeitrag (Inhaber),
  Runbook: Token anlegen, erneuern, Kanal abschalten.

## Entscheidungen des Inhabers (2026-12-15)

- **Instagram: ja** (Konto vorhanden). Facebook-Seite unklar; die Instagram-API braucht ein
  Business-/Creator-Konto **mit verbundener Facebook-Seite** - notfalls eine Seite nur dafür anlegen.
- **WhatsApp: Status.** Ein Mitarbeiter darf ihn von Hand hochladen (kein Sperr-Risiko). Deshalb zuerst
  **halbautomatisch**: In „Beiträge“ gibt es je freigegebenem Beitrag „Für WhatsApp-Status teilen“
  (Web Share API mit fertigem Bild/Video + Text in der Zwischenablage, Fallback Download). Ein Tipp
  auf dem Ladenhandy → WhatsApp → Status. Vollautomatisch (Baileys `status@broadcast`) nur als
  abschaltbare Option später; eine offizielle API für den Status gibt es nicht.

## Umsetzung (PR #273)

Gebaut: Instagram-Adapter (Feed-Bild, Reel, Story, Karussell; Container, Status, veröffentlichen) und
Facebook-Seiten-Adapter (Text, Foto, Video, mehrere Bilder) über die Graph API (`GRAPH_VERSION` als
Konstante); Zugangsdaten nur aus Dateien (`META_TOKEN_FILE`, `IG_USER_ID`, `FB_PAGE_ID`, App-Daten für
`debug_token`), nie im Log; Token-Ablauf (190) ergibt „fehler“ mit „Token erneuern“; Fehlercodes auf
deutsche Texte abgebildet; CLI `meta-check`; Tagesgrenze je Kanal (Standard 6); Bilder serverseitig
umgewandelt (sRGB-JPEG, Seitenverhältnis, Größe); signierte Einstunden-Medienlinks je Beitrag und
Variante mit eigenem Router-Baustein (TASK-104 hängt ihn ein); Container-ID sofort im Kanalergebnis,
Zeitbudget und Abbruch über das Job-Zeitlimit; Facebook prüft nach unklarem Netzfehler `published_posts`;
Einstellungen mit Kanalzustand (nur Inhaber); Tests mit Attrappe der Graph API; Runbook und
`docs/api/beitraege-kanaele.md` mit Quellen (abgerufen 2026-12-16).

Bewusst nicht gebaut: WhatsApp vollautomatisch (nur als spätere Option beschrieben), Facebook-Seiten-
Stories, Telegram-Zeile bei Fehlern (der Fehler steht am Beitrag).

**Noch offen (deshalb `in-progress`):** die echte Probe je Kanal mit einem Testbeitrag (Inhaber, Runbook
„Instagram und Facebook veröffentlichen“, Schritt 5) - dort werden auch die in der Meta-Doku
widersprüchlichen Punkte (Token-Art, `debug_token`-Felder, Reel-/Videoformate) bestätigt. Danach
Status `done` und Aufgabe nach `done/` verschieben.
