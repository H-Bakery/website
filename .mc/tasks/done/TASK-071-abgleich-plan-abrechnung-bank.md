---
id: TASK-071
title: Personalsteuerung E2 - Abgleich Plan ↔ Abrechnung ↔ Ist (Bank und bar)
slug: abgleich-plan-abrechnung-bank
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
  - TASK-065
  - TASK-070
due_date: ''
created: 2026-12-03
updated: 2026-12-10
---

# Personalsteuerung E2 - Abgleich Plan ↔ Abrechnung ↔ Ist (Bank und bar)

## Kontext

Konzept Abschnitt 8 (8.3 beschreibt die Muster der echten Lohnbuchungen, 8.4 die Regeln). Drei
Quellen: Schätzung (TASK-065), Abrechnung des Steuerberaters (TASK-070), Ist = Bankbuchungen aus
hq (`finance/transactions`, Kategorien `personal/loehne`, `personal/sozialversicherung`,
`steuern/lohnsteuer`, `personal/berufsgenossenschaft`; Regeln in hq `config/categories.json`,
siehe `docs/domains/finanzen.md`) plus „bar ausgezahlt“. Offene Fragen P10, P11.

**P10, Antwort 03.12.2026:** „eigentlich wird keiner mehr bar bezahlt, vielleicht“ - einige
Minijobber erscheinen aber nicht als Überweisung auf dem Geschäftskonto. Die Eingabe „bar
ausgezahlt“ bleibt (Beschriftung „bar oder anders ausgezahlt“, optional mit Vermerk, z. B.
„anderes Konto“). Offen: **Wie werden die Minijobber ausgezahlt (anderes Konto?)** Bis das
geklärt ist, steht bei ihnen ohne Eintrag „Auszahlung fehlt“. Der Vergleich Abrechnung ↔ Ist bleibt offen.

Muster, mit denen der Abgleich umgehen muss (Konzept 8.3; Tests nur erfunden):

- Netto je Person als eigene Überweisung, Gegenseite = Name, Zweck „Lohn MM/JJJJ“, teils
  „Abschlag“ + „Rest“, teils „Korrektur“ für einen früheren Monat; der Monat im Zweck kann falsch
  sein → Zuordnung über Person + Buchungsmonat, Zweck nur als Hinweis. Gesehen (03.12.2026): eine
  spätere „Korrektur“ in Höhe eines vergessenen Sonntagszuschlags - Nachzahlungen müssen sich
  einem früheren Monat zuordnen lassen.
- Wer nicht vom Geschäftskonto überwiesen wird (bar oder anderes Konto, P10) → Eintrag „bar
  ausgezahlt“.
- SV als Summen je Krankenkasse und Minijob-Zentrale, U1/U2-Erstattungen als Gutschriften;
  Lohnsteuer je Anmeldungszeitraum (Einstellung je Jahr: monatlich/vierteljährlich/jährlich,
  § 41a EStG, fällig am 10. nach Ende des Zeitraums); BG jährlich.

## Umfang

- Migrationen `cash_payouts`, `payee_links`, `payment_assignments` (Konzept 4.6), Box-DB.
- Kern `lohn-abgleich.core.js`:
  - `assignWagePayments({ transactions, payeeLinks, assignments, window })` → je Person und Monat
    die Überweisungen (Abschlag + Rest addiert, Fenster 6. M bis 5. M+1 als Vorgabe, Zweck-Monat
    nur Hinweis, manuelle Zuordnung gewinnt), Rest „nicht zugeordnet“.
  - `reconcileMonth(...)` → je Person Plan ↔ Abrechnung ↔ Ist-**Auszahlung** (Überweisungen +
    bar; verglichen wird `payoutCents`, nie Netto - Sachbezüge fließen nicht über das Konto), je
    Beitragsmonat SV-Summe ↔ Σ SV-Abbuchungen im Fälligkeitsfenster (U1/U2-Erstattungen als eigene
    Zeile, nicht verrechnet), je Anmeldungszeitraum Lohnsteuer, je Jahr BG. Schwellen und Fenster
    als Regeln, einmal.
  - Plausibilität: „Beschäftigungsart passt nicht zur Auszahlung“ (Minijob mit regelmäßig mehr
    Netto als bei der Grenze möglich, bzw. umgekehrt - nur ein Prüfhinweis, die Art wird nie
    umgestellt), „Auszahlung fehlt“, „Zahlung ohne geplante Stunden“.
  - Fehlende Quelle = „Abrechnung fehlt“ / „keine Bankdaten“ / „noch nicht fällig“, nie eine
    Differenz.
- Bankbuchungen über den bestehenden Finanz-Core (`finance-transactions.core.js`) lesen - keine
  zweite Kategorisierung; Rechte wie Finanzen (persönliche Inhaber-Sitzung).
- API `GET /api/dienstplan/lohn/abgleich?monat=` und `?jahr=`; `PUT …/payee-links`,
  `PUT …/payment-assignments/:transactionId`, `PUT/DELETE …/bar/:employeeId/:month`; Markierung
  „geklärt“ mit Vermerk (Vermerk nicht im Audit).
- Oberfläche: Sicht **Abgleich** im Reiter „Stunden & Lohn“: Tabelle je Person (Plan, Abrechnung,
  überwiesen, bar, Differenz, Hinweise), „nicht zugeordnete“ Lohnbuchungen mit „Person zuordnen“,
  Block SV (Monat) und Lohnsteuer (Quartal), Jahresbalken geschätzt / abgerechnet / Ist.

## Abnahme

- [x] Core-Tests mit erfundenen Buchungen: Abschlag + Rest; Rest am 3. des Folgemonats; Zweck mit
      falschem Monat; Korrektur für einen früheren Monat (manuell zugeordnet); Minijob bar; Person
      ohne Auszahlung; SV über drei Kassen + Minijob-Zentrale mit U1-Erstattung; Lohnsteuer im
      Quartal; Monat ohne Bankdaten.
- [x] Test „Beschäftigungsart passt nicht“: als Minijob geführte, erfundene Person mit
      gleichbleibend höherem Netto als bei der Grenze möglich → Hinweis.
- [x] Jest der Abgleich-Sicht; synthetische Fixtures (`finance-transactions.synthetic.js`
      erweitern), nie ein echter Auszug.

## Ergebnis (10.12.2026)

- Monatsabgleich je Person und für die Sozialversicherung, Lohnsteuer nach
  Anmeldungszeitraum und Jahresübersicht mit Berufsgenossenschaft.
- Zuordnungen, ein Eintrag „bar oder anders ausgezahlt“ je Person und Lohnmonat sowie
  Klärvermerke liegen in der Box-Datenbank. Das Audit führt nur Bezüge und Zeiträume.
- **Rest wartet auf P10.** Nach Bestätigung des Zahlungswegs klären, ob ein weiterer
  Bankexport benötigt wird, und ggf. dessen Buchungen ohne doppelte Erfassung anbinden.
  Ohne zugeordnete Überweisung oder manuellen Eintrag steht „Auszahlung fehlt“.
