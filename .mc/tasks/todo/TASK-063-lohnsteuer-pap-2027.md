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
updated: 2026-12-11
---

# Personalsteuerung C3 - Lohnsteuer nach dem PAP 2027

## Kontext

Konzept Abschnitt 6.2. Gleiches Verfahren wie TASK-062 für das Jahr 2027.

**Stand 09.12.2026 geprüft.** Der endgültige PAP 2027 und seine XML fehlen. Der BMF-Rechner
bietet 2027 noch nicht an. Für den Lohnsteuerabzug ab Januar 2027 gelten vorläufig die PAP 2026,
der Abzug ist später in der Regel nach § 41c EStG zu korrigieren. Die App zeigt bis zum endgültigen
PAP oder einer anderslautenden Entscheidung des Inhabers „Lohnsteuer 2027 offen“ (P22).
[BMF-Schreiben vom 04.12.2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/Steuern/Steuerarten/Lohnsteuer/Programmablaufplan/2026-12-04-berechnung-ermittlung-LSt-ab-Januar-2027.pdf?__blob=publicationFile&v=3)

**Stand 11.12.2026 geprüft.** Der endgültige PAP 2027 ist weiterhin unveröffentlicht.
Die BMF-Schnittstelle (bmf-steuerrechner.de, „XML-Pseudocode“) listet nur 2025 und 2026.
`Lohnsteuer2027.xml` und die Schnittstelle `2027Version1` liefern jeweils eine Fehlerseite.
Die Übergangsregelung mit den PAP 2026 aus dem BMF-Schreiben vom 04.12.2026 gilt weiter.
Das Einkommensteuerreformgesetz 2027 ist noch nicht verabschiedet (Bundesrat am 18.12.2026).
Nächste Prüfung nach dem 18.12.2026.
[BMF-XML-Pseudocodes](https://www.bmf-steuerrechner.de/interface/pseudocodes.xhtml) ·
[Gesetzgebungsverfahren](https://dip.bundestag.de/vorgang/entwurf-eines-einkommensteuerreformgesetzes-2027/338787)

Nach Veröffentlichung die Originaldatei als `tools/lohnsteuer/pap/Lohnsteuer2027.xml` ablegen und
`npm run lohnsteuer:generate` ausführen. Die amtliche Prüftabelle und die Monatsfälle der
BMF-Schnittstelle als Fixtures ergänzen, den PAP in `PAP_BY_YEAR` eintragen und mit
`npm run lohnsteuer:check` sowie den gezielten Jest-Tests prüfen.

## Umfang

- `lohnsteuer-2027.core.js` mit dem Generator aus TASK-062 erzeugen; Unterschiede des PAP 2027
  (neue/geänderte Eingaben) im Generator nachziehen, falls nötig.
- `wageTax` wählt den PAP nach dem Jahr des Abrechnungsmonats; Jahr ohne PAP → `no-config`.
- Parameter 2027 in `lohn-parameter.core.js` gegen die endgültigen Quellen prüfen.

## Abnahme

- [ ] 20-30 erfundene Fälle gegen den BMF-Lohnsteuerrechner 2027 centgenau.
- [ ] Die Fälle 2026 bleiben grün; ein Monat 2028 → `no-config`.
