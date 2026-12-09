---
id: TASK-064
title: Personalsteuerung C4 - Steuer- und SV-Merkmale je Person (mit „gültig ab“)
slug: steuer-sv-merkmale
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
depends_on:
  - TASK-056
due_date: ''
created: 2026-12-03
updated: 2026-12-09
---

# Personalsteuerung C4 - Steuer- und SV-Merkmale je Person (mit „gültig ab“)

## Kontext

Konzept Abschnitte 4.4, 4.8, 10. Für Netto und Brutto↔Netto braucht der Rechenkern Steuerklasse,
Kinderfreibeträge, Kirchensteuerpflicht, Zusatzbeitrag und PV-Merkmale. Sie bleiben in der
SQLite der Box (D13), nur Inhaber, nie in `hq`, nie im Audit.

## Umfang

- Migration `employee_tax_profiles` (`employee_id`, `valid_from`, `tax_class`, `factor`,
  `child_allowances`, `church_tax`, `health_insurance`, `kv_additional_rate`, `pv_childless`,
  `pv_children_under_25`, `rv_exempt_minijob`, `minijob_flat_tax`, `monthly_allowance_cents`,
  `other_minijob_cents` - weitere Beschäftigung: Minijob bei anderem Arbeitgeber, voraussichtlicher
  Monatsbetrag, optional, saisonal über „gültig ab“; Konzept 5.5).
  Alles optional; Prüfung der Wertebereiche (Steuerklasse 1-6, Faktor nur bei IV, Zähler in
  0,5-Schritten 0-10, Zusatzbeitrag 0-5 %).
- **Nicht** anlegen: Steuer-ID, SV-Nummer, Geburtsdatum, Konfession, Kassenname (Konzept 4.8). Ein
  Test stellt sicher, dass die Tabelle keine solche Spalte hat.
- Minijob-Prüfung (`minijobCheck` in `vacation.core.js`, später `monthPayroll`): unser Verdienst +
  `other_minijob_cents` des Monats gegen die Grenze, Spielraum bei uns ausweisen; ohne Angabe
  Hinweis „weitere Beschäftigung nicht angegeben“. Test: erfundene Mia, zweiter Minijob im Winter
  fast an der Grenze → Hinweis schon bei kleinem Verdienst bei uns.
- API `GET/PUT /api/dienstplan/employees/:id/tax-profiles[/:validFrom]`, `DELETE`; `no-store`;
  Request-Bodies nicht loggen. Audit „Steuermerkmale ab … geändert“, ohne Werte.
- Oberfläche: Block „Steuer- und SV-Merkmale“ im Profil (nur auf der Seite der Person, mit
  Verlauf und „gültig ab“), Erklärungen (i) je Feld in einfacher Sprache („steht auf dem
  Gehaltszettel oben rechts“).

## Abnahme

- [x] Integrationstests: anlegen, ändern, Verlauf, Wertebereiche (400 mit deutscher `message`),
      403 an der PIN-Station.
- [x] Audit-Zeile ohne Steuerklasse/Prozentsatz (Test liest `audit_log.data`).
- [x] Jest für den Block; nur erfundene Merkmale.

## Ergebnis

- Datierten Verlauf im Mitarbeiterprofil und in der persönlichen Inhaber-API umgesetzt.
- Monatsprüfung berücksichtigt den anderen Minijob zum Monatsende oder am früheren Austritt.
  Leere Angabe bleibt unbekannt, 0 steht für keinen anderen Minijob.
- Schema, Rückbau, Zugriff, Audit und Request-Logging mit synthetischen Testdaten geprüft.
