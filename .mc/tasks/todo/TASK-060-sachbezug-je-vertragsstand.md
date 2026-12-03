---
id: TASK-060
title: Personalsteuerung B3 - Sachbezug (Tankgutschein) je Vertragsstand
slug: sachbezug-je-vertragsstand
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
  - TASK-056
due_date: ''
created: 2026-12-03
updated: 2026-12-03
---

# Personalsteuerung B3 - Sachbezug (Tankgutschein) je Vertragsstand

## Kontext

Konzept Abschnitt 5.4. Der Inhaber denkt an einen Tankgutschein von 50 € im Monat. Freigrenze
§ 8 Abs. 2 Satz 11 EStG 50 € je Monat (Freigrenze, kein Freibetrag); nur „zusätzlich zum ohnehin
geschuldeten Arbeitslohn“ (§ 8 Abs. 4 EStG); Gutschein nach den Kriterien des BMF-Schreibens vom
15.03.2022. Offene Frage P7.

## Umfang

- Vertragsstand: `benefit_cents`, `benefit_kind` (`gutschein`, `sonstiges`), `benefit_confirmed`
  (Bedingungen - Gutschein-Kriterien, „zusätzlich“ - vom Steuerberater bestätigt). Ohne
  Bestätigung ist die Steuerfreiheit „offen“: der Kern rechnet Netto mit und ohne Steuerfreiheit.
- Gewährt im Monat: Betrag des Stands am Monatsende; abweichend gewährter Betrag je Monat von Hand
  (Box-DB).
- Kern: `benefitCheck(month, benefits, params)` → steuer-/beitragsfrei bis zur Freigrenze; ab
  50,01 € Hinweis „Freigrenze überschritten - ganzer Betrag steuerpflichtig“ und der Betrag zählt
  ins steuerpflichtige Brutto. Bei Ein-/Austritt im Monat voller Betrag (Gutschein ist monatlich).
- Hinweis „Gehaltsumwandlung“, wenn derselbe neue Stand den Stundenlohn senkt und einen Sachbezug
  einführt.
- Oberfläche: Feld im Vertragsstand-Dialog mit (i)-Erklärung; Spalte „Sachbezug“ in der
  Stunden-Ansicht bis TASK-066.

## Abnahme

- [ ] Test: ein bestätigter 50-€-Gutschein erhöht Netto und Arbeitgeberkosten um 50 €, die
      **Auszahlung bleibt gleich** (`payoutCents` = Netto − Sachbezug − Abzüge).
- [ ] Tests: 50,00 € frei; 50,01 € ganz steuerpflichtig; zwei Sachbezüge zusammen über 50 € →
      Hinweis; Stand mit Lohnsenkung + Gutschein → Hinweis Gehaltsumwandlung.
- [ ] Audit ohne Betrag; nur erfundene Werte.
