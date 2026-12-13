---
id: TASK-088
title: Zweites Bankkonto (Bank 1 Saar) per FinTS einbinden
slug: zweites-bankkonto-bank-1-saar
status: done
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
updated: 2026-12-13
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

## Stand 11.12.2026 (vorbereitet, noch nicht in Betrieb)

**Erledigt (Code und Skripte):**

- hq-Skripte sind mehrkontenfähig (hq PR #57):
  - `fints_fetch.py --konto <name>` hat je Konto einen eigenen Zugang, eine eigene
    AqBanking-Einrichtung, eigene Freigabe-/Sperrmarken, einen eigenen Abrufzeitraum und die Ablage
    `data/finance/bank/<name>/fints/`.
  - `fints_pipeline.sh` holt mit `FINTS_KONTEN` beide Konten in einem Lauf. Danach folgen ein Import
    und ein Commit. Die Telegram-Zeile nennt jedes Konto, weiterhin ohne Beträge.
  - Ohne `FINTS_KONTEN` läuft der Sparkassen-Abruf unverändert.
- Import liest zusätzlich den Volksbank-CSV-Export (Atruvia). **Umbuchungen zwischen den eigenen
  Konten** werden an der Gegen-IBAN erkannt und als neutral gezählt (`umbuchung_intern`), also
  weder als Einnahme noch als Ausgabe. Die Auswertung zeigt je Konto Buchungen und
  Kontoveränderung.
- Überlappungstest je Konto vorbereitet (`fints_overlap.py --konto`, ausgeführt wird er beim Einrichten).
- Pi-Seite vorbereitet (`agent/fleet`, kein Repo):
  - `setup-fints-fetch.sh --konto/--aktivieren/--deaktivieren`
  - `deploy-fints-auth.sh --konto` (PIN tippt der Inhaber verdeckt)
  - `bakery-bank einrichten|freigabe|probe|entsperren <konto>` mit dem Ablauf für
    **VR SecureGo plus** (Direktfreigabe)
  - Schritt-für-Schritt-Anleitung `agent/fleet/BANK2-ANLEITUNG.md`
  - Auf dem Pi ist noch nichts ausgeführt.
- Recherche (öffentliche Quellen, Eckdaten in hq `data/finance/bank/README.md`):
  - Volksbank im Atruvia-Verbund, FinTS 3.0 PIN/TAN über den Atruvia-Server. Die Server-Adresse
    stammt aus einer öffentlichen Bankenliste und ist von der Bank nicht bestätigt.
  - Anmeldung mit VR-NetKey oder Alias.
  - TAN-Verfahren VR SecureGo plus (decoupled). Mit AqBanking ab 6.7.12 bei einer anderen
    Atruvia-Bank belegt.

**Noch offen, die Schritte macht der Inhaber (Anleitung `agent/fleet/BANK2-ANLEITUNG.md`):**

1. Klären, ob Banking-Software (FinTS) für den Zugang erlaubt ist. VR-NetKey/Alias, PIN und
   SecureGo plus bereithalten.
2. Pi vorbereiten (`setup-fints-fetch.sh --konto bank1saar`).
3. `deploy-fints-auth.sh --konto bank1saar` ausführen: PIN eingeben, dann die geführte Einrichtung.
   TAN-Verfahren „SecureGo plus (Direktfreigabe)“ wählen und in der App freigeben.
4. CSV der letzten 60 Tage nach hq legen und importieren.
5. Probelauf und Überlappungstest (`fints_overlap.py --konto bank1saar`). Bei Abweichungen die
   Abbildung anpassen (Folge-PR).
6. Erster echter Lauf (`bakery-bank freigabe bank1saar`), dann `--aktivieren bank1saar`.

Offen bis zum ersten Lauf:

- welche camt-Version die Bank liefert (beide Versionen werden gelesen)
- ob die Spalten des Volksbank-CSV genau dem bekannten Format entsprechen
- die genaue Nummer des TAN-Verfahrens

## Stand 13.12.2026: in Betrieb

- Eingerichtet (TAN-Verfahren SecureGo plus Direktfreigabe, volle Nummer 7946). Täglicher Abruf
  beider Konten ab 14.12. um 07:00 (`FINTS_KONTEN="bank1saar"`).
- Die Bank bietet Umsätze nur als camt (HKCAZ). AqBanking brauchte deshalb nach dem camt-Schalter
  neu geholte Kontenparameter. Die Einrichtung macht das jetzt selbst, nachträglich:
  `sudo bakery-bank konten <konto>`.
- Überlappungstest bestanden (52 Buchungen, nichts doppelt), nach zwei Korrekturen im Import
  (hq #62): Verwendungszweck mit hartem 140er-Schnitt; CSV-Eingänge ohne Gegen-IBAN.
- CSV-Historie 2026 importiert, Umbuchungen beider Richtungen neutral, Regeln für das zweite
  Konto (hq #61). Beim Abruf, Probelauf und Konten-Holen war keine Freigabe nötig
  (Bank: „Starke Kundenauthentifizierung nicht notwendig“).

## Offen beim Inhaber

- Genaue Bank und welches Konto (Geschäftskonto? Wofür wird es genutzt?).
- Online-Banking-Zugang vorhanden und FinTS/HBCI dafür freigeschaltet?
- Welches TAN-Verfahren (App-Freigabe, Kartenleser)?
- Gibt es CSV-Exporte der letzten Monate für den Überlappungstest und die Historie?

## Akzeptanzkriterien

- [x] Täglicher Abruf beider Konten läuft, Freigabe-/Sperrlogik wie bei TASK-044 je Konto.
- [x] Umsätze des zweiten Kontos in hq (Auswertung vorbereitet: Konten-Abschnitt, Umbuchungen neutral), Auswertung zeigt beide Konten und Summe, ohne Doppelzählung
      interner Umbuchungen.
- [x] Doku in hq `data/finance/docs/AUTOMATION.md` und `agent/CLAUDE.md` §10 ergänzt.
