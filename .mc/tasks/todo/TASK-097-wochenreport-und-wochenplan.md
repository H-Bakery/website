---
id: TASK-097
title: Wochenreport am Sonntag und Wochenplan am Montag
slug: wochenreport-und-wochenplan
status: todo
priority: 2
owner: ''
projects: []
customers: []
tags:
  - berichte
  - openclaw
  - dienstplan
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# Wochenreport am Sonntag und Wochenplan am Montag

## Kontext

Inhaber, 2026-12-15: Tagesbericht (Kasse) und Backzettel laufen schon über OpenClaw. Dazu sollen
kommen: ein **Wochenreport am Sonntag** und ein **Wochenplan am Montag für die Mitarbeiter**.

## Umfang

**Wochenreport (Sonntag, nach dem Kassenabschluss, Vorschlag 17:45 mit dem Nachlauf):**

- An den Inhaber (Telegram, alle Zahlen): Umsatz und Bons der Woche, je Tag, Vergleich Vorwoche und
  Vorjahreswoche, Top/Flop-Artikel, Rest am Abend/Restquote, Backschrank (geliefert/verkauft),
  Vorbestellungen, Personalstunden je 100 € Umsatz (aus TASK-086), Auffälligkeiten.
- An die Mitarbeitergruppe (WhatsApp): nur, was dort erlaubt ist (Umsatz, Bons, Vorwoche, Top 3,
  ein Dank) - gleiche Regeln wie `mitarbeiter-tagesbericht`.
- Alle Zahlen aus Skripten (hq `make_summary.py`, App-API), nie vom Modell. Agent nur zum Zustellen.

**Wochenplan (Montag, Vorschlag 08:00; Montag ist Ruhetag):**

- An die Mitarbeitergruppe: Öffnungszeiten der Woche (Feiertage, Sonderzeiten), Schichten je Tag aus
  dem Dienstplan, große Vorbestellungen und Partnerlieferungen je Tag, Aktionen der Woche (TASK-101),
  Hinweise des Inhabers (frei eingebbar in der Verwaltung bis Sonntagabend).
- An den Inhaber (Telegram): dasselbe plus offene Punkte: unbearbeitete Eingänge, offene Rechnungen,
  Freigaben, Kassenpflege-Liste (TASK-098), fehlende Dienstplan-Besetzung.
- Wird der Dienstplan geändert, nachdem der Plan raus ist: kein automatischer Nachtrag (später).

**App-Seite (website):** ein Endpunkt `GET /api/wochenplan/<KW>` (Rolle `inhaber`/Bot-Konto
`anna-bot` lesend), der alles für den Plan liefert, plus Feld „Hinweise der Woche“ in der Verwaltung.

**Pi-Seite (`agent/fleet/`):** Skripte nach dem Muster von `tagesbericht.py`, zwei Command-Jobs ohne
Modell, Marker gegen Doppelversand, `--datum`/`--probe`.

## Offene Frage an den Inhaber

- Schichten mit **Vornamen** in der Mitarbeitergruppe? Heute gilt für die Gruppe „keine
  Personaldaten“. Default bis zur Antwort: Schichten nur als Uhrzeit und Anzahl Personen, Namen
  nur im Telegram-Plan an den Inhaber.

## Fertig, wenn

- Endpunkt + Feld mit Tests; beide Skripte mit Tests gegen synthetische Daten; `--probe` zeigt den
  Text; Jobs registriert, aktiv nach Freigabe des Inhabers.

## Entscheidung des Inhabers (2026-12-15)

- Schichten in der Mitarbeitergruppe **mit Kürzel**: Anfangsbuchstaben von Vor- und Nachname (z. B.
  „AM“); bei gleichem Kürzel die ersten zwei Buchstaben des Vornamens + Nachname-Initiale („AnM“).
  Ohne Nachnamen: die ersten zwei Buchstaben des Vornamens. Volle Namen nur im Plan an den Inhaber.
