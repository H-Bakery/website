---
id: TASK-099
title: Recherche - eigenes Kassensystem statt Vectron (was Gesetz und Finanzamt verlangen, was es kostet)
slug: eigenes-kassensystem-recherche
status: todo
priority: 3
owner: ''
projects: []
customers: []
tags:
  - kasse
  - recherche
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# Recherche: eigenes Kassensystem

## Kontext

Inhaber, 2026-12-15: „Wir ersetzen früher oder später das Kassensystem.“ Die App kennt Sortiment,
Vorbestellungen, Kundenkarten (TASK-105) und Partner (TASK-106); eine eigene Kasse würde Doppelpflege
(TASK-098) und Doppelbuchungen von Rabatten beenden. Vorher muss klar sein, was rechtlich nötig ist.

## Fragen

1. Pflichten in Deutschland: KassenSichV / §146a AO (zertifizierte TSE), Belegausgabepflicht,
   DSFinV-K-Export, Meldepflicht der Kasse beim Finanzamt (seit 2025), GoBD, Kassennachschau,
   Aufbewahrung. Was davon muss eine Eigenentwicklung leisten?
2. TSE-Optionen: Cloud-TSE (z. B. fiskaly, Deutsche Fiskal, A-Trust) vs. Hardware-TSE; Kosten,
   Ausfallverhalten, Anbindung (API).
3. Kartenzahlung: Terminal-Anbindung (ZVT, Anbieter mit API), Kosten.
4. Hardware: Tablet/Touch-PC, Bondrucker, Kassenschublade, Waage (Eichrecht!).
5. Gibt es Kassen-Software mit offener API, die wir statt einer Eigenentwicklung anbinden könnten?
6. Aufwand, Risiken, Übergang (Parallelbetrieb), Kosten im Vergleich zu Vectron heute.

## Ergebnis

Bericht in hq (`projects/PROJ-002-bakery-2026/specs/kassensystem-recherche.md`) mit Quellen (Gesetze,
BMF-Schreiben, Anbieterseiten mit Datum), einer Empfehlung und den Fragen für den Steuerberater.
