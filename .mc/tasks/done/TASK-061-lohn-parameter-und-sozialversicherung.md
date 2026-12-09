---
id: TASK-061
title: Personalsteuerung C1 - Lohn-Parameter 2026/2027 und Sozialversicherung
slug: lohn-parameter-und-sozialversicherung
status: done
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - dienstplan
  - personalsteuerung
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-03
updated: 2026-12-09
---

# Personalsteuerung C1 - Lohn-Parameter 2026/2027 und Sozialversicherung

## Kontext

Konzept Abschnitte 3, 5.5, 6.1, 6.3. Alle Zahlen des Rechtsrahmens stehen **einmal** als
Parameter je Jahr mit Quellenkommentar; ein Jahr ohne Parameter rechnet nicht (`no-config`).

## Umfang

- `apps/bakery-api/src/services/lohn-parameter.core.js`: je Jahr (2026, 2027) BBG KV/PV und RV/AV
  (Monat), Beitragssätze KV allgemein, Ø-Zusatzbeitrag, RV, AV, PV mit Kinderlosenzuschlag und
  Abschlag je Kind, Minijob-Grenze (zieht `MINIJOB_LIMIT_CENTS` aus `vacation.core.js` um, dort
  re-exportieren), Minijob-Pauschalen und RV-Eigenanteil, Übergangsbereich (Grenzen, Faktor F),
  Mindestlohn, Insolvenzgeldumlage, U1/U2-Vorgabesätze (beschriftet „geschätzt“), § 3b-Sätze und
  -Grenzen, Sachbezugs-Freigrenze, **amtliche Sachbezugswerte Verpflegung** (§ 2 Abs. 1 SvEV,
  https://www.gesetze-im-internet.de/svev/__2.html): 2026 Frühstück 71 €/Monat bzw. 2,37 €/Tag,
  Mittag- und Abendessen je 137 €/Monat bzw. 4,57 €/Tag; 2027 laut Konzept 73 € / 141 € je Monat
  (Tageswerte und Stand am Tag des PR prüfen). Werte aus Konzept Abschnitt 3 - vor dem PR gegen die Quelle
  prüfen. Achtung 2027: Minijob-KV-Pauschale 17,5 % statt 13 %, Faktor F nach neuer Formel
  (amtlicher Wert aus dem Bundesanzeiger, nicht hergeleitet). Werte, die am Tag des PR nur Entwurf
  sind (Pauschsteuer 5 %, Kinderlosenzuschlag 0,9), **nicht** eintragen; geltendes Recht plus
  Hinweis „geplante Änderungen 2027 noch nicht berücksichtigt“.
- `lohn.core.js`: `socialInsurance({ year, svGrossCents, profile })` → AN- und AG-Anteile je
  Zweig, gedeckelt an der BBG; Minijob (Pauschalen AG, RV-Eigenanteil AN, Befreiung); Midijob nach
  § 20 Abs. 2a SGB IV (beitragspflichtige Einnahme mit F, AN-Anteil auf die reduzierte Einnahme,
  AG = Gesamtbeitrag − AN; Kinderlosenzuschlag auf BE, Kinderabschlag auf die AN-Bemessung -
  vorher im Gemeinsamen Rundschreiben bestätigen; Rundungsfolge nach § 2 BVV); Minijob-KV-Pauschale
  nur für gesetzlich Versicherte, RV-Mindestbemessung 175 € bei RV-Pflicht (§ 163 Abs. 8 SGB VI);
  Teilmonat mit anteiliger BBG nach SV-Tagen (§ 1 BVV); Umlagen; `employerCost(...)`.
- BBG PV 2027: nach geltendem Recht 6.075 €/Monat; 6.375 € erst, wenn das
  Pflegeneuordnungsgesetz beschlossen ist (KV 6.375 € ist beschlossen) - am Tag des PR prüfen.
- Rundung je Anteil auf den Cent (kaufmännisch), Beträge in Cent.

**Nicht-Ziel:** Lohnsteuer (TASK-062), API, Oberfläche.

## Abnahme

- [x] Tests je Jahr mit **von Hand nachgerechneten**, erfundenen Fällen: Vollzeit unter der BBG,
      über der BBG KV/PV, kinderlos ab 23, zwei/drei Kinder unter 25, Minijob mit/ohne RV-Befreiung,
      Midijob an Unter- und Obergrenze und in der Mitte für 2026. Der fehlende Faktor F für
      2027 liefert `no-config`. Vergleichsfälle des DRV-Übergangsbereichsrechners und des
      GKV-Spitzenverbands mit Quelle und Datum stehen in der Fixture.
- [x] Jahr 2028 → `no-config`, nie Vorjahreswerte.
- [x] Bestehende Minijob-Tests (`vacationCore.test.js`) unverändert grün.
