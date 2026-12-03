---
id: TASK-063
title: Personalsteuerung C3 - Lohnsteuer nach dem PAP 2027
slug: lohnsteuer-pap-2027
status: backlog
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
  - personalsteuerung
sprint: ''
depends_on:
  - TASK-062
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung C3 - Lohnsteuer nach dem PAP 2027

## Kontext

Konzept Abschnitt 6.2. Gleiches Verfahren wie TASK-062 für das Jahr 2027. **Wartet:** Stand
03.12.2026 gibt es nur den Entwurf des PAP 2027 (BMF, 08.10.2026), der XML-Pseudocode fehlt, und
das Einkommensteuerreformgesetz 2027 (Grundfreibetrag, Pauschbetrag, Tarif) ist nicht
beschlossen. Erst mit dem endgültigen PAP und seiner XML beginnen. Bis dahin ist die Lohnsteuer
2027 in der App „offen“.

## Umfang

- `lohnsteuer-2027.core.js` mit dem Generator aus TASK-062 erzeugen; Unterschiede des PAP 2027
  (neue/geänderte Eingaben) im Generator nachziehen, falls nötig.
- `wageTax` wählt den PAP nach dem Jahr des Abrechnungsmonats; Jahr ohne PAP → `no-config`.
- Parameter 2027 in `lohn-parameter.core.js` gegen die endgültigen Quellen prüfen.

## Abnahme

- [ ] 20-30 erfundene Fälle gegen den BMF-Lohnsteuerrechner 2027 centgenau.
- [ ] Die Fälle 2026 bleiben grün; ein Monat 2028 → `no-config`.
