---
id: TASK-086
title: Kennzahlen - Personalkostenquote und Wareneinsatzquote je Monat
slug: kennzahlen-personal-und-wareneinsatz
status: done
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - finanzen
  - kennzahlen
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-05
updated: 2026-12-05
---

# Kennzahlen - Personalkostenquote und Wareneinsatzquote je Monat

## Kontext

Erster, kleiner Schnitt aus dem Epic [TASK-046](TASK-046-agentische-baeckerei-beratung.md)
(Kennzahlen-Katalog: Personalkostenquote, Wareneinsatzquote, Hauptaufwand). Kein Agenten-Team, nur
eine rein lesende Seite für den Inhaber. Beide Quellen liegen schon in `hq`: Bankbuchungen nach
Kategorien (`finance-summary.json`) und die Kassenberichte (`converted/`, mit USt-Aufteilung je
Satz seit hq #51).

## Umfang (v1, nur lesen, nur Inhaber mit Passwort-Sitzung)

- Reiter **Kennzahlen** unter **Büro › Finanzen** (zwischen „Jahr“ und „Tagesziel“),
  `/admin/finance/kennzahlen`, Daten nur über `GET /api/finance/kennzahlen`.
- Tabelle der letzten zwölf Monate: Netto-Umsatz (Kasse + Rechnungen), Personalkosten und -quote,
  Wareneinsatz und -quote, Verpackung (eigene Spalte), Ware + Personal mit Quote. Je Quote das
  Mittel über drei vollständige Monate (Lohnsteuer wird quartalsweise gezahlt).
- Unvollständige Monate gekennzeichnet (fehlende Kassentage, fehlende Bankdaten, laufender Monat)
  und aus allen Mitteln herausgehalten. Fehlen höchstens zwei Kassenberichte, zählt der Monat mit
  Hinweis - die Lücken sind fast immer Schließtage, die nicht in `kalender.yaml` stehen.
- Kacheln für die letzten drei vollständigen Monate mit Richtwerten: Personal ≈ 45 %
  (Innungs-Betriebsvergleich 2023), Wareneinsatz 24–30 % (BMF-Richtsatz), Warnung über 32 %,
  Ware + Personal ≤ 65 % (Faustregel).
- USt: Kasse mit der USt aus dem Kassenabschluss; Rechnungen und Wareneinsatz ÷ 1,07, Verpackung
  ÷ 1,19, Personal ohne USt - als Annahme an einer Stelle (`kennzahlen.core.js`, `DEFAULTS`).
- Sichtbare Fußnote: Zahlungssicht aus Bank und Kasse, ohne Barlöhne, Barkäufe und
  kalkulatorischen Unternehmerlohn; genau erst mit BWA/Lohnjournal.

## Nicht-Ziel

Rohertrag, Energie, Liquidität, Empfehlungen, Agenten; Unternehmerlohn-Variante; Diagramme.

## Abnahme

- [x] Inhaber sieht den Reiter „Kennzahlen“ und die Seite lädt ohne Fehlerhinweis.
- [x] Monate ohne vollständige Kasse oder Bank sind grau mit Grund und zählen in keinem Mittel.
- [x] Unit-Tests für Monatszuordnung, Erstattungen, USt, gleitendes Mittel, Unvollständigkeit.
- [x] Doku in `docs/domains/finanzen.md` und `docs/api/hq-data.md`.
