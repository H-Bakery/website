---
id: TASK-060
title: Personalsteuerung B3 - Sachbezüge je Vertragsstand (Verpflegung und Gutschein)
slug: sachbezug-je-vertragsstand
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

# Personalsteuerung B3 - Sachbezüge je Vertragsstand (Verpflegung und Gutschein)

## Kontext

Konzept Abschnitte 4.5 (Muster eines echten Gehaltszettels) und 5.4. **Zwei Arten** (Ergänzung
03.12.2026 nach einem echten Gehaltszettel mit der Zeile „Sachbezug Frühstück“):

- **(a) Verpflegung mit amtlichem Sachbezugswert** (§ 2 SvEV, z. B. tägliches Frühstück als fester
  Monatsbetrag): steuer- und SV-pflichtig, Teil des Gesamtbrutto, **nicht ausgezahlt** (nach
  Steuern/SV wieder abgezogen), zählt nicht zur 50-€-Freigrenze.
- **(b) Sachbezug mit 50-€-Freigrenze** (Tankgutschein, unten): steuer- und SV-frei bis 50 €.

Zu (b): Der Inhaber denkt an einen Tankgutschein von 50 € im Monat. Freigrenze
§ 8 Abs. 2 Satz 11 EStG 50 € je Monat (Freigrenze, kein Freibetrag); nur „zusätzlich zum ohnehin
geschuldeten Arbeitslohn“ (§ 8 Abs. 4 EStG); Gutschein nach den Kriterien des BMF-Schreibens vom
15.03.2022. Offene Frage P7.

## Umfang

- **(a) Verpflegung:** Vertragsstand `meals` (Frühstück, Mittag-, Abendessen je ja/nein). Wert je
  Jahr aus `lohn-parameter.core.js` (TASK-061; bis dahin dort anlegen): Monatswert für einen
  vollen Monat, Tageswert × Kalendertage bei Ein-/Austritt im Monat; abweichender Wert je Monat von
  Hand (Box-DB). Kern `mealBenefit(month, contract, params)` → Betrag, steuer- und
  beitragspflichtig, im Minijob-Verdienst. Jahr ohne Wert → `no-config`, nie 0. Zuzahlung der
  Person und Pauschalversteuerung (§ 40 Abs. 2 EStG) `unsupported`.
- **(b) Gutschein:** Vertragsstand: `benefit_cents`, `benefit_kind` (`gutschein`, `sonstiges`), `benefit_confirmed`
  (Bedingungen - Gutschein-Kriterien, „zusätzlich“ - vom Steuerberater bestätigt). Ohne
  Bestätigung ist die Steuerfreiheit „offen“. Netto mit/ohne Steuerfreiheit rechnet TASK-065
  mit den Varianten aus `benefitCheck`.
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

- [x] Test (a): Frühstück im vollen Monat → amtlicher Monatswert im steuer- und SV-pflichtigen
      Brutto, Auszahlung = Netto − Sachbezug; Eintritt am 16. → Tageswert × Kalendertage;
      Frühstück + 50-€-Gutschein → Gutschein bleibt frei (Verpflegung zählt nicht zur Freigrenze).
- [x] Test: ein bestätigter 50-€-Gutschein erhöht das Gesamtbrutto und die Arbeitgeberkosten
      um 50 €. `payoutFromNet` zieht den Gutschein vom gegebenen Netto ab.
- [x] Tests: 50,00 € frei; 50,01 € ganz steuerpflichtig; zwei Sachbezüge zusammen über 50 € →
      Hinweis; Stand mit Lohnsenkung + Gutschein → Hinweis Gehaltsumwandlung.
- [x] Audit ohne Betrag; nur erfundene Werte.

## Ergebnis

- Vertragsstände mit drei Mahlzeiten, Sachbezugsart, Betrag und Bestätigung. Monatsabweichungen
  stehen in der Detailansicht unter „Stunden & Lohn“.
- Der Lohnkern liefert je Variante den Beitrag zum Gesamtbrutto, steuerpflichtigen Brutto,
  SV-Brutto und Minijob-Verdienst sowie die Kürzung der Auszahlung. Netto mit/ohne Steuerfreiheit
  rechnet TASK-065 mit diesen Varianten. Bei offenem Austritt bleibt die Minijob-Prüfung offen,
  wenn der Sachbezug je nach letztem Beschäftigungsstand unterschiedlich zählt.
- Die persönlichen Inhaber-Routen schreiben Beträge in SQLite. Vertragsaudit und Audit der
  Monatsabweichung enthalten nur das Gültigkeitsdatum bzw. den Monat.
- Die Auswahl des Gutscheinmodells und die Zuordnung bei einem Wechsel der Beschäftigungsart
  bleiben zur Bestätigung beim Inhaber bzw. Steuerberater (P7).
