---
id: TASK-088
title: Zweites Bankkonto (Bank 1 Saar) per FinTS einbinden
slug: zweites-bankkonto-bank-1-saar
status: todo
priority: 3
owner: ''
projects: []
customers: []
tags:
  - finanzen
  - bank
  - fints
  - pipeline
  - robot0
sprint: ''
depends_on:
  - TASK-044
due_date: ''
created: 2026-12-10
updated: 2026-12-10
---

# Zweites Bankkonto (Bank 1 Saar) per FinTS einbinden

## Ziel

Neben dem Sparkassen-Konto (TASK-044, live seit 29.11.2026) gibt es ein weiteres Geschäftskonto,
laut Inhaber bei der **Bank 1 Saar** (Name noch bestätigen). Auch dessen Umsätze sollen täglich
automatisch abgeholt werden und in dieselbe Auswertung einfließen, damit Kosten, Löhne und
Einnahmen vollständig sind.

## Vorgehen (Vorschlag)

- Gleicher Weg wie TASK-044: unverändertes `aqbanking-cli` als Benutzer `bakery-bank`, zweiter
  AqBanking-Benutzer für die zweite Bank, eigene PIN-Datei (PIN tippt der Inhaber, nie im Chat).
- Volksbanken nutzen meist einen gemeinsamen FinTS-Server und eine App-Freigabe
  (z. B. SecureGo plus) statt pushTAN – TAN-Verfahren und Freigabe-Ablauf beim Einrichten prüfen.
- Ablage in hq getrennt je Bank (heute `data/finance/bank/ksk/fints/`, neu z. B.
  `data/finance/bank/<bank>/fints/`), Import-Abbildung und `analyze_finance.py` für beide Konten.
- Umbuchungen zwischen den eigenen Konten nicht doppelt als Einnahme/Ausgabe zählen.
- Überlappungstest gegen einen CSV-Export dieses Kontos, wie bei TASK-044.
- Telegram-Statuszeile `bank-abruf` nennt beide Konten (weiterhin ohne Beträge oder Namen).

## Offen beim Inhaber

- Genaue Bank und welches Konto (Geschäftskonto? Wofür wird es genutzt?).
- Online-Banking-Zugang vorhanden und FinTS/HBCI dafür freigeschaltet?
- Welches TAN-Verfahren (App-Freigabe, Kartenleser)?
- Gibt es CSV-Exporte der letzten Monate für den Überlappungstest und die Historie?

## Akzeptanzkriterien

- Täglicher Abruf beider Konten läuft, Freigabe-/Sperrlogik wie bei TASK-044 je Konto.
- Umsätze des zweiten Kontos in hq, Auswertung zeigt beide Konten und Summe, ohne Doppelzählung
  interner Umbuchungen.
- Doku in hq `data/finance/docs/AUTOMATION.md` und `agent/CLAUDE.md` §10 ergänzt.
