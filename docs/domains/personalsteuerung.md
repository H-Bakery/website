# Personalsteuerung - Lohn schätzen, prüfen und steuern

**Stand 12.12.2026 – B1/B2/B3 (TASK-058/059/060), C1/C2/C4 (TASK-061/062/064), die Lohnschätzung (TASK-065), D1/D2/D3/D4 (TASK-066/067/068/069), E1/E2 (TASK-070/071), die Ist-Zeiten aus der Zeiterfassung (TASK-073/074) und die Minijob-Jahresprognose (TASK-079) umgesetzt.** Offen sind der Lohnsteuer-PAP 2027 (TASK-063, wartet auf die Veröffentlichung) und der Import des Lohnjournals (TASK-072, wartet auf P8). Die übrigen Teile sind hier als Konzept beschrieben.
Die Aufgaben stehen unter `.mc/tasks/`. Offene Fragen: [offene-fragen.md › Personalsteuerung](../offene-fragen.md#personalsteuerung)
(Antworten des Inhabers vom 03.12.2026 zu P1-P4, P6, P10, P15, P18, P19 sind unten eingearbeitet).
Baut auf dem [Dienstplan](dienstplan.md) auf (Schichten, Plan/Soll, Stundenlohn, geschätzte
Überstunden und Lohnkosten, Minijob-Grenze) und auf seinen Reitern **Plan · Stunden & Lohn ·
Mitarbeiter** (TASK-055, Branch `feat/dienstplan-reiter`, Seite `/admin/dienstplan/stunden`).

**Dieses Repo ist öffentlich.** Alle Personen und Beträge in diesem Dokument sind erfunden
(Vera, Bernd, Mia, Theo; Grundlohn „15,00 €“ usw.). Echte Löhne, Steuerklassen und Stunden stehen
nur in der SQLite der Box (D13), nie hier und nie in `hq`.

## 1. Kurzfassung

- **Wozu:** Der Inhaber will die Löhne **überprüfen und steuern**: Wer bekommt wie viel je Stunde,
  was kostet ein Monat wirklich (mit Arbeitgeberanteilen), was bleibt netto, stimmt die Abrechnung
  des Steuerberaters mit dem Plan und mit den Abbuchungen auf dem Konto überein - und was würde
  eine Änderung kosten („Vera +5 Stunden“, „Bernd 50 € Tankgutschein“).
- **Was es nicht ist:** keine Lohnabrechnung. Die **offizielle Abrechnung macht der
  Steuerberater** (Lohnabrechnung, Meldungen an Krankenkassen, Beitragsnachweise,
  Lohnsteuer-Anmeldung, Lohnsteuerbescheinigung). Jede Zahl der App ist **„geschätzt“**, die
  druckbare **Lohnvorschau** sagt groß „Keine Lohnabrechnung“. Nichts geht an eine Behörde.
- **Leitbild faire Bezahlung** (Entscheidung 03.12.2026): ungefähr **derselbe Brutto-Grundlohn je
  Stunde für alle**, mehr für mehr Verantwortung (**Verantwortungszulage**), dazu
  **Nachtzuschläge** (einige bekommen heute schon einen). Die App macht Abweichungen davon
  sichtbar, statt sie zu verbieten.
- **Fünf Bausteine:** (1) Vertragsstände mit „gültig ab“, (2) Lohnmodell aus Grundlohn-Tabelle,
  Zulage, Zuschlagsregeln und Sachbezug, (3) ein reiner Rechenkern (Brutto-Aufbau, SV, Lohnsteuer
  nach dem Programmablaufplan des BMF, Arbeitgeberkosten, Brutto↔Netto), (4) Ansichten im Reiter
  „Stunden & Lohn“, (5) Abgleich **Plan ↔ Abrechnung des Steuerberaters ↔ Bank**. Später (6)
  Ist-Stunden aus der eigenständigen Zeiterfassung (Abschnitt 9).
- **Zuerst das Fundament:** Heute schreibt eine Änderung der Wochenstunden das Soll vergangener
  Monate um. Das hört mit den Vertragsständen (TASK-056) auf - vor allem anderen.

## 2. Ausgangslage (was es schon gibt)

| Was             | Heute (`vacation.core.js`, `dienstplan.service.ts`)                                                                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stammdaten      | `employees`: `employment_type` (vollzeit, teilzeit, minijob, aushilfe), `weekly_hours`, `hourly_wage_cents`, Ein-/Austritt - **je ein aktueller Wert, ohne Verlauf**               |
| Schichten       | Beginn, Ende, Pause (Minuten, **ohne Uhrzeit**); seit TASK-075 auch **über Mitternacht** (Ende vor Beginn = Folgetag), jede Minute zählt an ihrem Kalendertag                      |
| Stunden         | Plan = Σ Schichten, Soll = Wochenstunden ÷ offene Wochentage je Öffnungstag, Differenz, Monat bis heute                                                                            |
| Geld            | geschätzte Überstundenbezahlung (Plan − Soll im Monat × Stundenlohn), Lohnkosten = Plan × Stundenlohn (**brutto, ohne Arbeitgeberanteile**), separate Zuschlagsprognose (TASK-059) |
| Minijob         | Warnung, wenn die geplanten Lohnkosten des Monats über `MINIJOB_LIMIT_CENTS` liegen (2026: 603 €, 2027: 633 €)                                                                     |
| Bank (Finanzen) | Kategorien aus hq `config/categories.json`: `personal/loehne` (Löhne & Gehälter), `personal/sozialversicherung`, `personal/berufsgenossenschaft`, `steuern/lohnsteuer`             |
| Zugriff         | nur `inhaber` mit persönlicher Sitzung; Personendaten nur in der SQLite der Box (D13); keine Steuer-ID, IBAN, Gesundheitsdaten                                                     |

**Das Problem mit dem Verlauf:** Soll, Überstunden, Lohnkosten und Minijob-Prüfung lesen für
jeden Tag den **heutigen** Wert. Wer Vera ab Februar von 20 auf 25 Wochenstunden setzt, ändert
damit rückwirkend ihr Soll für Januar - und die Überstunden, die im Januar bezahlt wurden.

## 3. Rechtlicher Rahmen 2026/2027

Die Lohnparameter für Sozialversicherung, Minijob, Mindestlohn, Zuschläge und Sachbezug
stehen je Jahr im Rechenkern (Abschnitt 6.1). Für ein unbekanntes Jahr liefert der Kern
`status: 'no-config'` und beispielsweise „Parameter 2028 nicht hinterlegt“.

**Stand Sozialversicherung 09.12.2026.** Die KV- und PV-Beitragsbemessungsgrenzen für 2027
unterscheiden sich nach geltendem Recht. Für den amtlichen Faktor F und die Vorgaben für
U1/U2 steht die Veröffentlichung noch aus. Der Rechenkern weist auf die geplanten Änderungen
durch das Pflegeneuordnungsgesetz und das Einkommensteuerreformgesetz 2027 hin. Die
Lohnsteuerschätzung nach dem amtlichen PAP 2026 ist umgesetzt (TASK-062).

### 3.1 Lohnsteuer

| Wert                                     | 2026                                                                                           | 2027                                          | Quelle                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PAP (maschinelle Lohnsteuer, Soli, KiSt) | BMF-Schreiben 12.11.2025, BStBl I 2025, 1948 - endgültig                                       | **Entwurf** 08.10.2026; endgültiger PAP folgt | [PAP 2026 (PDF)](https://www.bundesfinanzministerium.de/Content/DE/Downloads/Steuern/Steuerarten/Lohnsteuer/Programmablaufplan/2025-11-12-PAP-2026-anlage-1.pdf?__blob=publicationFile), [PAP 2027 Entwurf (PDF)](https://www.bundesfinanzministerium.de/Content/DE/Downloads/Steuern/Steuerarten/Lohnsteuer/Programmablaufplan/2026-10-08-PAP-2027-anlage-1-Entwurf.pdf?__blob=publicationFile) |
| Pseudocode (XML) für den Generator       | veröffentlicht                                                                                 | noch nicht veröffentlicht                     | [BMF-Steuerrechner › Pseudocodes](https://www.bmf-steuerrechner.de/interface/pseudocodes.xhtml)                                                                                                                                                                                                                                                                                                  |
| Prüffälle                                | „Prüftabelle“ (Jahreslohnsteuer je Steuerklasse) im PAP-PDF                                    | ebenso im Entwurf                             | PAP-PDF                                                                                                                                                                                                                                                                                                                                                                                          |
| Externe Schnittstelle des BMF-Rechners   | „ausschließlich für Programmtests“, kein Produktivbetrieb                                      | Rechner bietet 2027 noch nicht an             | [Schnittstelle](https://www.bmf-steuerrechner.de/interface/einganginterface.xhtml)                                                                                                                                                                                                                                                                                                               |
| Grundfreibetrag                          | 12.348 €                                                                                       | Entwurf 12.564 €                              | PAP; [Bundesregierung: Einkommensteuerreform 2027](https://www.bundesregierung.de/breg-de/aktuelles/einkommensteuerreform-2027-2451192)                                                                                                                                                                                                                                                          |
| Kinderfreibetrag + BEA je Elternteil     | 3.414 € + 1.464 € = 4.878 €                                                                    | Entwurf 5.028 €                               | [§ 32 EStG](https://www.gesetze-im-internet.de/estg/__32.html), PAP                                                                                                                                                                                                                                                                                                                              |
| Soli-Freigrenze (Jahreslohnsteuer)       | 20.350 € / 40.700 € (StKl III)                                                                 | unverändert im Entwurf                        | [§ 3 SolZG](https://www.gesetze-im-internet.de/solzg_1995/__3.html)                                                                                                                                                                                                                                                                                                                              |
| Arbeitnehmer-Pauschbetrag                | 1.230 €                                                                                        | Entwurf 1.430 €                               | § 9a EStG, PAP                                                                                                                                                                                                                                                                                                                                                                                   |
| Vorsorgepauschale                        | **ab 2026 ohne Mindestvorsorgepauschale**; KV/PV mit den tatsächlichen Sätzen, neu ein AV-Teil | gleiche Mechanik                              | PAP 2026 S. 2, 26-28                                                                                                                                                                                                                                                                                                                                                                             |
| Kirchensteuer Saarland                   | 9 % der Lohnsteuer (Bemessungsgrundlage aus dem PAP)                                           | 9 %                                           | [KiStG-Saar](https://kirchenrecht-evpfalz.de/document/14483), [Kirchensteuerbeschluss 2026](https://www.kirchenrecht-ekir.de/document/60934), [Kirchensteuerbeschluss 2027](https://kirchenrecht-rheinland.de/document/62124)                                                                                                                                                                    |
| Aktivrente (über der Regelaltersgrenze)  | bis 2.000 €/Monat steuerfrei (§ 3 Nr. 21 EStG)                                                 | gilt weiter                                   | [BMF-FAQ Aktivrente](https://www.bundesfinanzministerium.de/Content/DE/FAQ/FAQ-zur-Aktivrente.html) - in Stufe 1 „nicht unterstützt“                                                                                                                                                                                                                                                             |

**Stand 09.12.2026.** Für 2027 stehen der endgültige PAP und sein XML-Pseudocode aus. Die
externe Schnittstelle des BMF-Rechners bietet 2027 noch nicht an. Für den amtlichen
Lohnsteuerabzug verwenden Arbeitgeber ab Januar 2027 vorläufig die PAP 2026. Nach der
Übergangsregelung ist der Abzug in der Regel nach § 41c EStG zu korrigieren.
[BMF-Schreiben vom 04.12.2026, IV C 5 - S 2361/00025/017/034](https://www.bundesfinanzministerium.de/Content/DE/Downloads/Steuern/Steuerarten/Lohnsteuer/Programmablaufplan/2026-12-04-berechnung-ermittlung-LSt-ab-Januar-2027.pdf?__blob=publicationFile&v=3)

Die Schätzung in der App bleibt für 2027 bis zum endgültigen PAP „offen“. Ob die App während der
Übergangszeit ebenfalls den PAP 2026 verwenden soll, entscheidet der Inhaber.
[Offene Frage P22](../offene-fragen.md#personalsteuerung)

### 3.2 Sozialversicherung

| Wert                                          | 2026                                                                                                                                     | 2027                                                                                                                            | Quelle                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BBG KV/PV (Monat / Jahr)                      | KV und PV je 5.812,50 € / 69.750 €                                                                                                       | KV 6.375 € / 76.500 €, PV 6.075 € / 72.900 €. Für die PV ist nach § 55 Abs. 2 SGB XI die JAEG nach § 6 Abs. 7 SGB V maßgeblich. | [SV-Rechengrößen 2026](https://www.gesetze-im-internet.de/svbezgrv_2026/BJNR1160A0025.html), [BR-Drs. 576/26 §§ 2, 3, 5](https://www.bundesrat.de/SharedDocs/drucksachen/2026/0501-0600/576-26.pdf), Zustimmung Bundesrat am 20.11.2026, [§ 55 SGB XI](https://www.gesetze-im-internet.de/sgb_11/__55.html) |
| BBG RV/AV (bundeseinheitlich)                 | 8.450 € / 101.400 €                                                                                                                      | 8.850 € / 106.200 €                                                                                                             | ebenda                                                                                                                                                                                                                                                                                                      |
| Bezugsgröße (Monat)                           | 3.955 €                                                                                                                                  | 4.130 €                                                                                                                         | ebenda                                                                                                                                                                                                                                                                                                      |
| KV allgemein (je Hälfte AN/AG)                | 14,6 %                                                                                                                                   | 14,6 %                                                                                                                          | § 241 SGB V                                                                                                                                                                                                                                                                                                 |
| Ø-Zusatzbeitrag (je Hälfte)                   | 2,9 %                                                                                                                                    | 2,9 %                                                                                                                           | [BMG, BAnz AT 10.11.2025 B7](https://www.bundesanzeiger.de/pub/publication/oUJYVk8GYRXybnb9Y4h), [BMG 30.10.2026](https://www.bundesgesundheitsministerium.de/presse/pressemitteilungen/zusatzbeitragssatz-gkv-2027-festgelegt). Der Durchschnitt dient als Vorgabe bei fehlendem Kassensatz.               |
| RV                                            | 18,6 %                                                                                                                                   | 18,6 %                                                                                                                          | [Rentenversicherungsbericht 2026](https://www.bundesregierung.de/breg-de/bundesregierung/bundeskanzleramt/rentenversicherungsbericht-2026-2461526)                                                                                                                                                          |
| AV                                            | 2,6 %                                                                                                                                    | 2,6 %                                                                                                                           | § 341 SGB III                                                                                                                                                                                                                                                                                               |
| PV (je Hälfte, außer Sachsen)                 | 3,6 %                                                                                                                                    | 3,6 %                                                                                                                           | [§ 55 SGB XI](https://www.gesetze-im-internet.de/sgb_11/__55.html) mit Verordnung                                                                                                                                                                                                                           |
| PV-Kinderlosenzuschlag (nur AN, ab 23)        | 0,6 Punkte                                                                                                                               | 0,6 Punkte                                                                                                                      | [§ 55 Abs. 3 SGB XI](https://www.gesetze-im-internet.de/sgb_11/__55.html)                                                                                                                                                                                                                                   |
| PV-Abschlag je Kind (2. bis 5. Kind unter 25) | −0,25 Punkte vom AN-Anteil                                                                                                               | unverändert                                                                                                                     | § 55 Abs. 3 SGB XI                                                                                                                                                                                                                                                                                          |
| Insolvenzgeldumlage (nur AG)                  | 0,15 %                                                                                                                                   | 0,15 %                                                                                                                          | § 360 SGB III                                                                                                                                                                                                                                                                                               |
| U1 / U2 (nur AG, je Krankenkasse)             | Geschätzte Vorgabe AOK RPS: U1 4,1 % bei 80 % Erstattung, U2 0,59 %. Weitere U1-Tarife: 1,9 % (50 %), 2,4 % (60 %), 3,0 % (70 %).        | Offen bis zur Veröffentlichung der Sätze für 2027                                                                               | [AOK Rheinland-Pfalz/Saarland](https://www.aok.de/fk/rps/tools/weitere-inhalte/beitraege-und-rechengroessen-der-sozialversicherung/umlage-und-erstattungssaetze/), [§ 1 Abs. 1 AAG](https://www.gesetze-im-internet.de/aufag/__1.html)                                                                      |
| BG (BGN, nur AG)                              | Lohnsumme × Gefahrklasse × Beitragsfuß ÷ 1000, jährlich nachträglich; Bäckereien: Gefahrtarifstelle 9, Gefahrklasse 4,78 (Tarif ab 2025) | Beitragsfuß legt die BGN jährlich fest                                                                                          | [DGUV Beitragsberechnung](https://dguv.de/de/ihr_partner/unternehmen/beitragsberechnung/index.jsp), [BGN-Gefahrtarif](https://bgn.de/mitgliedschaft-beitrag/beitrag/gefahrtarife/Gefahrtarif_BGN_ab_2025.pdf)                                                                                               |

### 3.3 Minijob und Übergangsbereich (Midijob)

| Wert                               | 2026                                      | 2027                                                                                                   | Quelle                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Minijob-Grenze (Monat)             | 603 €                                     | 633 €                                                                                                  | [§ 8 Abs. 1a SGB IV](https://www.gesetze-im-internet.de/sgb_4/__8.html), [Minijob-Zentrale](https://magazin.minijob-zentrale.de/minijob-grenze-2027)                                                                                                                                                                               |
| Pauschale KV (AG)                  | 13 %                                      | **17,5 %** (14,6 % + Ø-Zusatzbeitrag, § 249b SGB V neu)                                                | [Minijob-Zentrale 25.11.2026](https://magazin.minijob-zentrale.de/minijob-pauschalbeitrag-zur-krankenversicherung-2027/)                                                                                                                                                                                                           |
| Pauschale RV (AG) / Eigenanteil AN | 15 % / 3,6 % (Befreiung möglich)          | unverändert                                                                                            | [Minijob-Zentrale: Abgaben](https://www.minijob-zentrale.de/DE/fuer-gewerbetreibende/abgaben-und-steuern/abgaben-und-steuern_node.html)                                                                                                                                                                                            |
| Pauschsteuer (inkl. Soli und KiSt) | 2 %                                       | 2 %                                                                                                    | [§ 40a Abs. 2 EStG](https://www.gesetze-im-internet.de/estg/__40a.html)                                                                                                                                                                                                                                                            |
| Umlagen Minijob U1 / U2            | 0,8 % / 0,22 %                            | Offen bis zur Veröffentlichung der Sätze für 2027                                                      | [Minijob-Zentrale: Abgaben 2026](https://magazin.minijob-zentrale.de/minijob-beitraege-2026/)                                                                                                                                                                                                                                      |
| Übergangsbereich                   | 603,01-2.000 €                            | 633,01-2.000 €                                                                                         | § 20 Abs. 2 SGB IV                                                                                                                                                                                                                                                                                                                 |
| Gesamt-Bemessung BE                | F·G + ([OG/(OG−G)] − [G/(OG−G)]·F)·(AE−G) | gleich                                                                                                 | § 20 Abs. 2a SGB IV                                                                                                                                                                                                                                                                                                                |
| AN-Bemessung                       | OG/(OG−G)·(AE−G)                          | gleich                                                                                                 | § 20 Abs. 2a SGB IV                                                                                                                                                                                                                                                                                                                |
| Faktor F                           | 0,6619                                    | Offen bis zur amtlichen Bekanntgabe durch das BMAS. Für 2027 liefert der Übergangsbereich `no-config`. | [BMAS vom 25.11.2025, BAnz AT 18.12.2025 B5](https://www.bundesanzeiger.de/pub/publication/tEVvKJtcxc4VdUgfyAg/content/tEVvKJtcxc4VdUgfyAg/BAnz%20AT%2018.12.2025%20B5.pdf), [DRV-Übergangsbereichsrechner](https://www.deutsche-rentenversicherung.de/SharedDocs/Online-Tools/DE/Rechner/Uebergangsbereichsrechner_download.html) |

Maßgeblich für die Einstufung als Midijob ist der bestätigte Vertragsstand mit dem
regelmäßigen Entgelt (Abschnitt 5.5). In einem bestätigten Midijob ab dem ersten Cent
über der Minijob-Grenze bis zur Obergrenze gilt die reduzierte Bemessung aus der Tabelle.
Der Gesamtbeitrag je Zweig ergibt sich aus der gerundeten Hälfte auf BE, anschließend
verdoppelt. Der Arbeitnehmeranteil verwendet die reduzierte AN-Bemessung. Der Arbeitgeber
trägt die Differenz. Allgemeiner KV-Beitrag und KV-Zusatzbeitrag werden jeweils separat
berechnet und gerundet. Der Kinderlosenzuschlag zählt allein zum AN-Anteil und wird auf BE
berechnet. Der Kinderabschlag nutzt die AN-Bemessung.

In einem bestätigten Midijob mit Entgelt bis zur Minijob-Grenze gilt BE = AE × F.
Der Arbeitgeber trägt den Gesamtbeitrag, die Arbeitnehmerin gegebenenfalls den
Kinderlosenzuschlag. Oberhalb der Übergangsgrenze gelten reguläre Beiträge. Im Teilmonat
wird für den Midijob zunächst das anteilige Entgelt auf den vollen Monat hochgerechnet
und auf Cent gerundet. Die daraus ermittelten Monatsbemessungen BE und AN-BE werden auf
Cent gerundet, dann mit den SV-Tagen anteilig zurückgerechnet und erneut gerundet.
[§ 2 BVV](https://www.gesetze-im-internet.de/beitrvv/BJNR113800006.html),
[Gemeinsames Rundschreiben vom 20.12.2022, Abschnitte 4.3.2.5 und 4.3.3, Beispiel 6](https://www.deutsche-rentenversicherung.de/SharedDocs/Downloads/DE/Fachliteratur_Kommentare_Gesetzestexte/summa_summarum/rundschreiben/2022/beschaeftigungen_im_uebergangsbereich_20_12_2022.pdf),
[GKV-Spitzenverband, Hinweise zur Pflegeversicherung vom 31.03.2025](https://www.gkv-spitzenverband.de/media/dokumente/pflegeversicherung/grundprinzipien/2025-03-31_GH_Beitragssatzdifferenzierung_sPV.pdf).

Im gewerblichen Minijob fällt die KV-Pauschale für gesetzlich Versicherte an. Bei RV-Pflicht
gilt im vollen Monat eine Mindestbemessung von 175 €. Im Teilmonat wird sie mit den SV-Tagen
anteilig berechnet und auf Cent gerundet. Ab der Mindestbemessung wird der AN-Eigenanteil
mit 3,6 % des Entgelts separat gerundet. Darunter ergibt er sich aus dem gerundeten
Mindestbeitrag abzüglich des gerundeten AG-Anteils auf das tatsächliche Entgelt.
Die Pauschsteuer bemisst sich nach dem sozialversicherungsrechtlichen Arbeitsentgelt.
[§ 163 Abs. 8 SGB VI](https://www.gesetze-im-internet.de/sgb_6/__163.html),
[Geringfügigkeits-Richtlinien 2026, C 3.2.1 und Beispiel 29](https://www.minijob-zentrale.de/SharedDocs/Downloads/DE/Rundschreiben/Geringfuegigkeitsrichtlinien-2026.pdf?__blob=publicationFile),
[R 40a.2 LStR](https://lsth.bundesfinanzministerium.de/lsth/2026/A-Einkommensteuergesetz/VI-Steuererhebung-36-47/2-Steuerabzug-vom-Arbeitslohn-Lohnsteuer-38-42g/Paragraf-40a/inhalt.html).

### 3.4 Zuschläge, Sachbezug, Mindestlohn, Arbeitszeit

| Regel                           | Inhalt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Quelle                                                                                                                                                                                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Steuerfreie Zuschläge           | Nacht 20-6 Uhr 25 %, 0-4 Uhr 40 % bei Arbeitsbeginn vor 0 Uhr; Sonntag 50 %; Feiertag und 31.12. ab 14 Uhr 125 %; 24.12. ab 14 Uhr, 25./26.12., 1.5. 150 %; 0-4 Uhr des Folgetags zählt bei Beginn vor 0 Uhr zum Sonn-/Feiertag                                                                                                                                                                                                                                                                                                                                                                            | [§ 3b EStG](https://www.gesetze-im-internet.de/estg/__3b.html)                                                                                                                                                                                                            |
| Grundlohn-Grenze                | Steuer: höchstens 50 €/h (Entwurf 2027: 75 €/h nur für Sonn-/Feiertag); SV: beitragsfrei nur, soweit steuerfrei und Grundlohn ≤ 25 €/h                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | § 3b Abs. 2 EStG; [§ 1 Abs. 1 Nr. 1 SvEV](https://www.gesetze-im-internet.de/svev/__1.html)                                                                                                                                                                               |
| Sachbezug                       | Freigrenze 50 €/Monat; Gutscheine nur „zusätzlich zum ohnehin geschuldeten Arbeitslohn“ (vier Bedingungen: keine Anrechnung, keine Lohnsenkung, kein Ersatz einer vereinbarten Erhöhung, keine Erhöhung bei Wegfall); Tankgutscheine erfüllen die Gutschein-Kriterien (begrenztes Waren-/Dienstleistungsspektrum, BMF 15.03.2022); in der SV ebenso frei                                                                                                                                                                                                                                                   | [§ 8 Abs. 2 S. 11 und Abs. 4 EStG](https://www.gesetze-im-internet.de/estg/__8.html), § 1 SvEV                                                                                                                                                                            |
| Sachbezugswerte Verpflegung     | amtlicher Wert, kein Freibetrag: 2026 Frühstück 71 €/Monat (2,37 €/Tag), Mittag-/Abendessen je 137 €/Monat (4,57 €/Tag); 2027: Frühstück 73 €/Monat (2,43 €/Tag), Mittag-/Abendessen je 141 €/Monat (4,70 €/Tag). Tageswerte entsprechen 1/30 des Monatswerts, kaufmännisch auf Cent gerundet. Individuell versteuert steuer- und beitragspflichtig; zählt **nicht** zur 50-€-Freigrenze (die gilt nur für Sachbezüge nach § 8 Abs. 2 Satz 1 EStG). Pauschalversteuerung mit 25 % (§ 40 Abs. 2 Satz 1 Nr. 1 EStG, dann beitragsfrei nach § 1 Abs. 1 Nr. 3 SvEV) ist möglich - in Stufe 1 nicht unterstützt | [§ 2 Abs. 1 und 6 SvEV](https://www.gesetze-im-internet.de/svev/__2.html), BGBl. 2026 I Nr. 324, gilt ab 01.01.2027 ([BR-Drs. 503/26](https://dserver.bundestag.de/brd/2026/0503-26.pdf)), [§ 8 Abs. 2 Satz 6, 11 EStG](https://www.gesetze-im-internet.de/estg/__8.html) |
| Mindestlohn                     | 13,90 € (2026), 14,60 € (2027)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | [MiLoV5](https://www.gesetze-im-internet.de/milov5/BJNR10C0A0025.html)                                                                                                                                                                                                    |
| Nachtzeit Bäckerei              | 22-5 Uhr; Nachtarbeit = mehr als 2 h davon                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | [§ 2 Abs. 3, 4 ArbZG](https://www.gesetze-im-internet.de/arbzg/__2.html)                                                                                                                                                                                                  |
| Ausgleich für Nachtarbeitnehmer | bezahlte freie Tage oder angemessener Zuschlag, wenn kein Tarifvertrag gilt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | [§ 6 Abs. 5 ArbZG](https://www.gesetze-im-internet.de/arbzg/__6.html)                                                                                                                                                                                                     |
| Arbeitszeiterfassung            | Pflicht aus § 3 ArbSchG (BAG 13.09.2022, 1 ABR 22/21), Form frei; eine Pflicht zur elektronischen Erfassung ist weder beschlossen noch im Bundestag (Arbeitsrechtspaket des Kabinetts vom 18.11.2026 ohne sie)                                                                                                                                                                                                                                                                                                                                                                                             | BAG; [IHK zum Arbeitsrechtspaket](https://www.ihk.de/osnabrueck/recht-und-fair-play/aktuelles/arbeitsrechtspaket-von-bundesregierung-beschlossen-7246084)                                                                                                                 |

Für 2027 stehen noch der amtliche Faktor F, die allgemeinen und die Minijob-Umlagen
U1/U2 sowie die Entscheidungen über die geplanten Änderungen aus. Der Entwurf des
Pflegeneuordnungsgesetzes sieht 0,9 Punkte Kinderlosenzuschlag und eine PV-BBG von
6.375 €/Monat vor. Im Entwurf des Einkommensteuerreformgesetzes 2027 stehen eine
Minijob-Pauschsteuer von 5 % und eine Grundlohn-Grenze von 75 €/h für Sonn- und
Feiertagszuschläge. [BT-Drs. 21/8869](https://dserver.bundestag.de/btd/21/088/2108869.pdf),
[BT-Drs. 21/8235](https://dserver.bundestag.de/btd/21/082/2108235.pdf).

## 4. Datenmodell

Alles in der SQLite der Box, additive Migrationen, nur Inhaber. Beträge in Cent (Ganzzahl),
Prozentsätze als Zahl mit zwei Nachkommastellen, Datumsfelder `DATEONLY`.

### 4.1 Vertragsstand („gültig ab“) - `employee_contracts`

Ein Vertragsstand gilt ab seinem Datum bis zum Tag vor dem nächsten Stand derselben Person.

| Feld                                                 | Inhalt                                                                                                                                                                                                      |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `employee_id`, `valid_from`                          | Person, gültig ab (eindeutig je Person und Datum; liegt in der Beschäftigung)                                                                                                                               |
| `employment_type`                                    | vollzeit, teilzeit, minijob, midijob (neu), aushilfe (= kurzfristige Beschäftigung), mitinhaber (= „Inhaber (unbezahlt)“, 4.10); leer = offen; vom Steuerberater bestätigt (`employment_confirmed` ja/nein) |
| `weekly_hours`                                       | vereinbarte Wochenstunden (0-60) oder leer = offen                                                                                                                                                          |
| `wage_mode`                                          | `grundlohn` (folgt der Grundlohn-Tabelle, 4.2) oder `individuell`                                                                                                                                           |
| `hourly_wage_cents`                                  | nur bei `individuell`: eigener Stundenlohn                                                                                                                                                                  |
| `responsibility_level_id`                            | Verantwortungsstufe (4.2) oder leer                                                                                                                                                                         |
| `surcharge_profile_id`                               | welche Zuschlagsregeln gelten (4.3), leer = keine                                                                                                                                                           |
| `benefit_cents`, `benefit_kind`, `benefit_confirmed` | Sachbezug mit **50-€-Freigrenze** je Monat (z. B. 5000 = 50 € Tankgutschein), Art (`gutschein`, `sonstiges`), Bedingungen vom Steuerberater bestätigt ja/nein; leer = keiner (5.4 b)                        |
| `meal_breakfast`, `meal_lunch`, `meal_dinner`        | Sachbezug **Verpflegung mit amtlichem Wert**: Frühstück, Mittag-, Abendessen je ja/nein (z. B. tägliches Frühstück); Wert aus den Parametern des Jahres, nie im Vertragsstand; leer = keine (5.4 a)         |
| `fixed_monthly_cents`                                | optional: festes Monatsgehalt statt Stundenlohn × Stunden (für später; zunächst leer)                                                                                                                       |

- **Regeln:** Soll, Lohn und Prüfungen eines Tages lesen den Stand, der an diesem Tag gilt. Ein
  Monat mit Wechsel wird tageweise geteilt (Soll je Tag nach dem dann gültigen Stand, Stunden nach
  dem Datum der Schicht). Ein neuer Stand ändert nichts vor seinem Datum.
- **Umgesetzt mit TASK-056.** Das Backend verwaltet die Vertragsstände mit den bisherigen
  Beschäftigungsarten, Wochenstunden, individuellem Stundenlohn und Bestätigung der
  Beschäftigungsart. Die API liefert für Stammdaten den am Box-Datum gültigen Stand.
  Sie rechnet Soll und Schichtlohn tageweise. Bei einem Lohnwechsel zählt für die geschätzte
  Überstundenbezahlung der Lohn am Monatsletzten. Die Minijob-Prüfung läuft, wenn an mindestens
  einem beschäftigten Tag des Monats ein Minijob-Stand gilt. Dafür zählen der Lohn und die
  beitragspflichtigen Zuschläge der Schichten sowie die anteilige Monatszulage an Tagen mit
  Minijob-Stand. Bei einer Änderung der Beschäftigungsart
  ohne mitgesendete Bestätigung wird die Bestätigung zurückgesetzt. Eine offene Beschäftigungsart
  kann nicht bestätigt werden.
- **Migration.** Je Person entsteht ein erster Stand aus `employment_type`, `weekly_hours`
  und `hourly_wage_cents`. Mit Eintritt zählt das früheste Datum aus Eintritt, erster Schicht
  und erster Abwesenheit. Ohne Eintritt zählt das früheste Datum aus erster Schicht, erster
  Abwesenheit und dem Berliner Kalendertag der Erstellung. Datumsanker müssen dem Format
  JJJJ-MM-TT entsprechen. Fehlen alle, gilt der Berliner Migrationstag. Der Stand beginnt
  spätestens am Austritt. Damit bleibt der Lohnsatz jeder vorhandenen Schicht erhalten.
  Für Soll-Tage oder Schichten vor dem ersten Stand bleibt das Soll offen. Die alten Spalten
  dienen als Spiegel und werden beim Schreiben eines Vertragsstands bestmöglich aktualisiert.
  Beim Rückbau bleibt nur der heute in Berlin gültige Stand erhalten. Fehlt er,
  setzt der Rückbau die alten Vertragswerte auf `NULL` (offen).
- **Bearbeiten:** „Bearbeiten“ im Profil fragt bei Wochenstunden, Beschäftigung, Lohn, Zulage,
  Zuschlägen oder Sachbezug **„gültig ab“**. Vorgabe ist der Erste des laufenden Monats bzw. der
  Eintritt, wenn er später liegt. Die Schnellwahl bietet „1. dieses Monats“, „heute“ und
  „1. nächsten Monats“. Ein Tippfehler
  im laufenden Stand wird korrigiert, ohne einen neuen Stand anzulegen („Korrektur“, auch
  rückwirkend - die Seite sagt, welche Monate sich dadurch ändern).
- **Audit:** „Vertragsstand ab 01.02.2027 angelegt/geändert/gelöscht“ - nie die Werte.

**Umgesetzt mit TASK-060.** Drei eigene Pflichtfelder mit Ja/Nein speichern die Mahlzeiten.
Das hält die Auswahl je Mahlzeit eindeutig und erlaubt, bestehende Stände ohne Verpflegung
zu übernehmen. Die API bündelt sie in `meals`. Betrag und Art des monatlichen Sachbezugs
gehören zusammen. Ändert sich einer der beiden Werte, setzt die API eine ausgelassene
Bestätigung zurück. Die Tabelle `employee_benefit_overrides` speichert je Person und Monat
den abweichenden Verpflegungswert und/oder Gutscheinbetrag. Im Audit stehen das Datum des
Vertragsstands bzw. der Monat der Abweichung.

### 4.2 Grundlohn und Verantwortung (umgesetzt mit TASK-058)

- **Grundlohn-Tabelle** (`wage_rates`: `valid_from`, `hourly_cents`): ein Brutto-Stundenlohn für
  alle, mit Verlauf (Beispiel, erfunden: ab 01.01.2027 15,00 €). Wer `wage_mode = grundlohn` hat,
  bekommt automatisch den neuen Satz ab seinem Datum.
- **Verantwortungsstufen** (`responsibility_levels`: Name) haben eine dauerhafte ID.
  Der Vertragsstand verweist auf diese ID. In `responsibility_level_rates` steht je Stufe
  und `valid_from` genau eine Zulage in `cents_per_hour` oder `cents_per_month`. Eine neue Zeile
  wirkt ab dem Datum für alle zugeordneten Vertragsstände. Eine Stufe mit Vertragsbezug lässt
  sich nicht löschen. Vor dem ersten Zulagensatz greift noch keine Zulage.
- **Einführung:** Die Lohntabellen starten leer. Bestehende Stände behalten `individuell` und
  ihren eigenen Lohn. Im Reiter „Mitarbeiter“ verwaltest du Grundlohn und Zulagen. Die
  Zuordnung erfolgt im Vertragsstand. Ohne gültigen Grundlohn bleibt der Stundensatz eines
  Grundlohn-Vertrags offen.
- **Stundensatz einer Person** = Grundlohn (oder individueller Lohn) + Zulage je Stunde. Eine
  Zulage je Monat verteilt sich nicht auf Stunden, sie steht als eigener Posten im Brutto.
- **Fairness-Ansicht:** je Person Stundensatz, Abstand zum Grundlohn, Stufe; `individuell` ist
  markiert („weicht vom Grundlohn ab: +0,50 €/h“). Keine Sperre - nur sichtbar.
- **Mindestlohn-Prüfung:** Grundlohn bzw. individueller Lohn unter dem Mindestlohn des Tages ist
  ein deutlicher **Prüfhinweis** in der Übersicht („unter Mindestlohn 2027: 14,60 € - prüfen“).
  Kein Urteil: manche Zulagen und Sonn-/Feiertagszuschläge können auf den Mindestlohn
  angerechnet werden (BAG 5 AZR 431/16). Die App vergleicht den vertraglichen Basislohn.
  Für ein Jahr ohne Jahreswert steht „Mindestlohn nicht hinterlegt“.

### 4.3 Zuschlagsregeln (umgesetzt mit TASK-059)

Ein Profil in `surcharge_profiles` hat datierte Regeln in `surcharge_rules`. Der
Vertragsstand referenziert es über `surcharge_profile_id`.

| Feld                             | Inhalt                                                                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `kind`                           | `nacht`, `nacht_0_4`, `sonntag`, `feiertag`, `feiertag_hoch`                                                               |
| `from_time`, `to_time`           | Ortszeit, z. B. 20:00–06:00. Ein leeres Ende, ein leerer Anfang oder gleiche Uhrzeiten stehen für ein ganztägiges Fenster. |
| `percent`                        | Vertraglicher Zuschlag in Prozent mit bis zu zwei Nachkommastellen. 0 % beendet den Zuschlag dieser Regelart.              |
| `valid_from`                     | Gültig ab diesem Kalendertag. Pro Regelart gilt die jüngste Regel am Datum der gearbeiteten Minute.                        |
| `requires_start_before_midnight` | Wenn aktiviert, greift die Regel nur in Zeitabschnitten am Kalendertag nach Schichtbeginn.                                 |

Eine Regeländerung ergänzt Zeilen mit späterem Datum als dem letzten Regelstand. Der
bisherige Verlauf bleibt erhalten. Der Vorschlag für ein neues Profil kommt aus den
Jahresparametern und wird erst mit der Bestätigung des Inhabers gespeichert. Vertragsstände
erhalten ein Profil durch ausdrückliche Auswahl.

**Nachtzuschlag (P3):** Der Inhaber sagte am 03.12.2026 „ja, nach Arbeitszeitgesetz“. Der
Abgleich eines echten Gehaltszettels mit den Schichtzeiten (04.12.2026) zeigt aber: die
25-%-Nachtstunden des Steuerberaters passen nur zum **steuerfreien Fenster nach § 3b EStG,
20-6 Uhr**, nicht zur ArbZG-Nachtzeit 22-5 Uhr; dazu kommt ein **Nachtzuschlag 40 %** für 0-4 Uhr
der Freitagsschichten (4.5, P4). **Vorgabe: Fenster 20:00-06:00 mit 25 %**, als Parameter der
Regel änderbar - mit Inhaber/Steuerberater bestätigen. Zwei Fenster, zwei Zwecke:

- **§ 3b EStG 20-6 Uhr** (0-4 Uhr bei Beginn vor 0 Uhr): bis zu welchem Satz der Zuschlag steuer-
  und beitragsfrei ist - das Fenster, das die Abrechnung tatsächlich nutzt;
- **§ 2 Abs. 3 ArbZG 22-5 Uhr**: wer **Nachtarbeitnehmer** ist (mehr als 2 h davon, regelmäßig) und
  damit Anspruch auf Zuschlag oder freie Tage hat (§ 6 Abs. 5 ArbZG, Prüfhinweis in 5.5). Der Vorschlag enthält
  auch die Regel „40 % von 0–4 Uhr, nur bei Beginn vor 0 Uhr“ (`nacht_0_4`).
  Mit dieser Bedingung greift bei späterem Beginn die normale Nachtregel. Ist die Bedingung
  im Vertrag ausgeschaltet, kann das Profil weiterhin 40 % zahlen. Der Anteil über dem
  steuerfreien Satz bleibt dann steuer- und beitragspflichtig (5.3).

**Sonntagszuschlag:** Ein zweiter echter Gehaltszettel zeigt „So-Zuschlag 50 % frei“ als eigene
Zeile - Sonntag **50 %** wird gezahlt (steuer- und beitragsfrei nach § 3b EStG / § 1 SvEV).
Sonntags backt zum Teil ein Gesellschafter der GbR - er ist kein Beschäftigter; Arbeit von
Nicht-Beschäftigten (Gesellschafter, Partner) gehört nicht in die Lohnschätzung, die
Stundenmeldung oder den Abgleich - dafür gibt es die Beschäftigungsart „Inhaber (unbezahlt)“
(4.10).
**Feiertag** ist noch offen; Vorschlag beim Anlegen sind die steuerfreien Sätze nach § 3b (125 %,
150 % am 25./26.12., 1.5. und 24.12. ab 14 Uhr). Für wen die Zuschläge gelten, ist offen - bis
dahin bekommt niemand automatisch ein Profil.

Der **vertragliche** Zuschlag ist, was der Inhaber zahlt. Davon trennt der Rechenkern den
**steuerfreien** und **beitragsfreien** Teil nach § 3b EStG / § 1 SvEV (Abschnitt 5.3). Ein
Zuschlag über dem steuerfreien Satz ist erlaubt; der Rest ist steuer- und beitragspflichtig.

### 4.4 Steuer- und SV-Merkmale – `employee_tax_profiles` (umgesetzt mit TASK-064)

Pflege die Merkmale im Mitarbeiterprofil unter **Steuer- und SV-Merkmale**. Jeder Stand hat ein
Datum **Gültig ab** innerhalb der Beschäftigung und gilt bis zum nächsten Stand. Ein neuer Stand
beginnt mit leeren Feldern. Bereits bekannte Angaben, die weiterhin gelten, kannst du beim
Anlegen übernehmen. Ein späterer Stand übernimmt frühere Werte nicht automatisch. Die Angaben
werden in der SQLite der Box gespeichert und sind im Profil nur mit persönlicher Inhabersitzung
sichtbar. Die Merkmale sind optional und bleiben bei fehlender Angabe offen. Die Schätzung kennzeichnet offene Beträge und nennt verwendete
Vorgaben (Abschnitt 6.5).

| Feld                      | Inhalt                                                                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tax_class`               | Steuerklasse 1 bis 6. Bei Klasse 4 ist `factor` von 0,001 bis 0,999 zulässig.                                                                      |
| `child_allowances`        | Kinderfreibetrags-Zähler laut ELStAM (0 bis 10 in 0,5-Schritten)                                                                                   |
| `church_tax`              | kirchensteuerpflichtig ja/nein (**keine Konfession**). Der Satz kommt aus dem Land (Saarland 9 %).                                                 |
| `health_insurance`        | `gesetzlich` (sonst „privat - nicht unterstützt“, Ergebnis offen)                                                                                  |
| `kv_additional_rate`      | voller Zusatzbeitrag der Krankenkasse (0 bis 5 % mit bis zu zwei Nachkommastellen). Bei offenem Wert nutzt die spätere Schätzung den Durchschnitt. |
| `pv_childless`            | Kinderlosenzuschlag ja/nein (statt Geburtsdatum)                                                                                                   |
| `pv_children_under_25`    | Kinder unter 25 als ganze Zahl von 0 bis 10                                                                                                        |
| `rv_exempt_minijob`       | Befreiung von der Rentenversicherungspflicht im Minijob (ja/nein)                                                                                  |
| `minijob_flat_tax`        | pauschal (Ja) oder individuell nach Steuerklasse (Nein)                                                                                            |
| `monthly_allowance_cents` | Lohnsteuerfreibetrag je Monat laut ELStAM in ganzen, nicht negativen Cent                                                                          |
| `other_minijob_cents`     | voraussichtlicher Monatsbetrag eines weiteren Minijobs in ganzen, nicht negativen Cent. Leer bedeutet unbekannt, 0 bedeutet kein weiterer Minijob. |

Die Eingabegrenze 10 für Kinder unter 25 fängt Tippfehler ab und lässt auch Kinderzahlen zu,
bei denen der Beitragsabschlag bereits gedeckelt ist. Die Deckelung bleibt Aufgabe des SV-Rechenkerns. Die Nutzung der Merkmale für die Lohnauswertung
folgt mit der Monatsschätzung.

Für Monatsfreibetrag und weiteren Minijob liegt die Eingabegrenze jeweils bei 10.000.000 Cent
(100.000 €). Sie fängt Tippfehler ab und hält die Monatsrechnung im exakten Ganzzahlbereich.

### 4.5 Abrechnung des Steuerberaters – `payroll_statements` (umgesetzt mit TASK-070)

Je Person und Abrechnungsmonat die Zahlen vom Gehaltszettel bzw. Lohnjournal:

`employee_id`, `month` (zusammen eindeutig), `hours_hundredths` (falls Stunden ausgewiesen), `gross_cents` (Gesamtbrutto),
`tax_gross_cents`, `sv_gross_cents`, `tax_free_surcharges_cents`, `meal_benefit_cents`
(Sachbezug Verpflegung, steuer-/beitragspflichtig), `benefit_cents` (Sachbezug mit Freigrenze),
`lohnsteuer_cents`, `soli_cents`, `kirchensteuer_cents`, `kv_an_cents`, `rv_an_cents`,
`av_an_cents`, `pv_an_cents`, `net_cents`, `deductions_cents` (z. B. VWL, Vorschuss),
`payout_cents` (Auszahlung), Arbeitgeber: `kv_ag_cents`, `rv_ag_cents`, `av_ag_cents`,
`pv_ag_cents`, `levies_cents` (U1, U2, Insolvenzgeld), `flat_rate_cents` (Pauschsteuer des Minijobs; die pauschale KV/RV steht wie in `lohn.core.js` bei KV/RV AG),
`employer_total_cents` (Summe der Arbeitgeberanteile), dazu `source` (`manuell`, `csv`, `pdf`),
`entered_at` und `updated_at`. Ein leeres Zahlenfeld bedeutet „nicht ausgewiesen“ (`null`).
Bei manueller Erfassung sind Gesamtbrutto, Netto und Auszahlung Pflicht. Sonstige Abzüge
dürfen negativ sein, wenn sie einen Nettobezug oder eine Erstattung darstellen.
Gemäß P9 speichert TASK-070 die abgetippten Werte. Die Migration lässt unvollständige
Abrechnungen für den späteren Import zu.

**Aufbau eines echten Gehaltszettels (Muster, 03.12.2026 an einem echten Zettel gesehen; Zahlen
hier erfunden):**

| Zeile                                          | Beispiel (erfunden) | steuer-/SV-pflichtig                  |
| ---------------------------------------------- | ------------------- | ------------------------------------- |
| Lohn/Gehalt (Grundlohn, Stunden × Satz)        | 1.800,00 €          | ja                                    |
| Nachtzuschlag 25 % (eigene Zeile)              | 90,00 €             | nein, soweit § 3b EStG / § 1 SvEV     |
| Nachtzuschlag 40 % (0-4 Uhr, eigene Zeile)     | 48,00 €             | nein, nur bei Arbeitsbeginn vor 0 Uhr |
| So-Zuschlag 50 % frei (nur bei Sonntagsarbeit) | -                   | nein, soweit § 3b EStG / § 1 SvEV     |
| Sachbezug Frühstück (amtlicher Monatswert)     | 71,00 €             | ja                                    |
| **Gesamtbrutto**                               | 2.009,00 €          |                                       |
| − Lohnsteuer, Soli, KiSt, SV-Anteile AN        | …                   |                                       |
| **= Netto**                                    | …                   |                                       |
| − Sachbezug (schon als Sache gewährt)          | − 71,00 €           |                                       |
| **= Auszahlungsbetrag** (geht auf das Konto)   | …                   |                                       |

Der Sachbezug steht also im Gesamtbrutto, wird versteuert/verbeitragt und vor der Auszahlung
wieder abgezogen. TASK-060 liefert die steuer- und beitragspflichtigen Anteile und leitet aus
einem gegebenen Netto die Auszahlung ab. Die vollständige Monatsschätzung folgt in TASK-065.

### 4.6 Ist-Auszahlungen (umgesetzt mit TASK-071)

- `cash_payouts`: `employee_id`, `month`, `amount_cents`, `paid_on` - „bar ausgezahlt“ bzw.
  anders als per Überweisung vom Geschäftskonto gezahlt. Laut Inhaber (03.12.2026, P10) wird
  „eigentlich keiner mehr bar bezahlt, vielleicht“; einige Minijobber erscheinen aber nicht als
  Überweisung auf dem Geschäftskonto. Die Eingabe bleibt deshalb; offen ist: **Wie werden die
  Minijobber ausgezahlt (anderes Konto?)** Die Eingabemaske speichert **einen Eintrag je Person
  und Lohnmonat** mit einem tatsächlichen Auszahlungsdatum und optionalem Vermerk. Erneutes
  Speichern korrigiert diesen Eintrag.
- `payee_links`: Gegenseite der Lohnüberweisung (wie in den Bankbuchungen) → `employee_id`, vom
  Inhaber bestätigt. Liegt in der Box, weil sie Namen mit Mitarbeitern verknüpft.
- `payment_assignments`: Buchungs-ID (16-stellige ID aus hq) → `employee_id`, `month` - nur, wo
  der Inhaber die automatische Zuordnung überschreibt (Korrektur für einen früheren Monat,
  falscher Monat im Verwendungszweck). Eine Einzelzuordnung bleibt beim Ändern der Gegenseite
  erhalten. Nach dem Zurücksetzen greifen Gegenseite und Buchungsdatum wieder.
- `payroll_reconciliations`: Markierung „geklärt“ mit optionalem Vermerk je Person und Monat,
  SV-Beitragsmonat oder Lohnsteuer-Anmeldungszeitraum. Der Vermerk bleibt zur Prüfung sichtbar,
  bis er geändert oder die Markierung aufgehoben wird.
- `payroll_tax_periods`: Anmeldungszeitraum der Lohnsteuer je Jahr (P11). Die Vorgabe ist
  vierteljährlich.

### 4.7 Ist-Stunden aus der Zeiterfassung (umgesetzt mit TASK-073 und TASK-074)

Die Verwaltung erfasst keine Arbeitszeit und hat keine Tabelle `time_entries`. Kommen/Gehen,
Pausen, Korrekturen und der Monatsabschluss liegen in der eigenständigen Zeiterfassung
(`../zeiterfassung`, eigener Pi). Die Verwaltung hält nur eine **Lesekopie**: `ze_work_sessions`
(Arbeitssitzungen je Revision, Zuordnung über `externalRef = "bakery-employee:<id>"`),
`ze_sync_state` (Cursor, `coverage`, Stand) und `ze_month_snapshots` (Monatssummen abgeschlossener
Monate mit `closeHash`). Krankheitsminuten kommen gar nicht erst an: die Verwaltung fordert den
Scope `absences-health:read` nie an, Krankheit steckt dann in `absence.sonstiges_bezahlt`; ein
trotzdem gelieferter Schlüssel `krank` wird verworfen. Abschnitt 9, TASK-073/074.

### 4.8 Was nie gespeichert wird

Steuer-ID, Sozialversicherungsnummer, IBAN, Geburtsdatum, Adresse, Telefonnummer,
**Konfession** (nur „kirchensteuerpflichtig ja/nein“), Name der Krankenkasse,
Arbeitsunfähigkeit und andere Gesundheitsdaten, Schwerbehinderung, Pfändungen, Gehaltszettel als
Datei (Stufe 1), ELStAM-Abrufe. Die App fragt nichts davon ab; die Felder gibt es nicht.

### 4.9 Überstunden: Auszahlung oder Freizeitausgleich (umgesetzt mit TASK-065)

Antwort des Inhabers (03.12.2026, P6): Die Beschäftigten dürfen wählen, ob Überstunden
ausgezahlt oder abgefeiert werden; meist werden sie ausgezahlt.

- **Vorgabe: Auszahlung.** Ohne Eintrag gilt für jede Person und jeden Monat „ausgezahlt“.
- `overtime_choices`: `employee_id`, `month`, `mode` (`auszahlung` | `freizeit`) - nur, wo ein
  Monat vom Vorgabewert abweicht. Bei `freizeit` kosten die Überstunden im Monat nichts und stehen
  als Zeitguthaben da. Die API löscht beim Zurückstellen auf Auszahlung die Abweichung.
  Das Audit nennt den Monat und die Auswahl, ohne Stunden oder Beträge.
- Noch offen: Mehrarbeitszuschlag und Übertrag von Plus-/Minusstunden in den nächsten Monat (bis
  dahin ohne Zuschlag, kein Übertrag).

### 4.10 Beschäftigungsart „Inhaber (unbezahlt)“ (umgesetzt mit TASK-091)

Gesellschafter der GbR arbeiten mit (Backstube, Verkauf, Sonntage), sind aber keine
Beschäftigten: Ihre Stunden sollen im Dienstplan stehen, Lohn, Abrechnung und Urlaubsanspruch
gibt es für sie nicht. Dafür gibt es die Beschäftigungsart **`mitinhaber`**, angezeigt als
**„Inhaber (unbezahlt)“**. Sie ist **nicht** die Benutzerrolle `inhaber` (Zugriffsrecht in der
App) - ein Gesellschafter kann einen Login mit jeder Rolle haben oder gar keinen.

Die Art hängt wie jede andere am Vertragsstand („gültig ab“, 4.1). Ein Wechsel, etwa von
Teilzeit zu „Inhaber (unbezahlt)“ ab dem 16.02., wirkt für die Lohnrechnung **wie ein Austritt am
Vortag**: Bis zum 15.02. wird alles wie bisher gerechnet, ab dem 16.02. nichts mehr. Der
Rückwechsel zu einer bezahlten Art wirkt wie ein Eintritt. Ein Tag ohne Vertragsstand gilt als
bezahlt (offen, nicht unbezahlt) - außer vor dem ersten Stand: Dort gilt dessen Art, damit ein
Gesellschafter ohne Eintrittsdatum (erster Stand am Tag der Anlage) nicht rückwirkend als
bezahlt gilt. Wie beim Lohn zählt der Kalendertag der Minuten: Eine
Nachtschicht über den Wechsel wird an Mitternacht geteilt, nur der bezahlte Teil kostet Lohn.
Wochenstunden sind für Gesellschafter freiwillig; ein unbezahlter Tag ohne Wochenstunden hat
kein Soll (nicht „offen“). Im Wechselmonat zeigt der Plan alle Stunden, Soll und Differenz
gelten nur für den bezahlten Teil (Hinweis „bezahlt 01.02.–15.02.“) - die Differenz ist die
Zahl, aus der Überstunden bezahlt werden. Sachbezüge rechnen ebenfalls nur den bezahlten Teil. Die Regel steht einmal im Kern
(`lohn.core.js`: `unpaidAt`, `paidWindow`, `paidPeriodView`).

| Bereich                               | Verhalten                                                                                                                                                                                                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vertragsstand                         | Die API leert beim Speichern Stundenlohn, Stufe, Zuschlagsprofil, Mahlzeiten, Sachbezug und die Bestätigung des Steuerberaters (`wageMode: individuell`). Die Wochenstunden bleiben (Soll, optional).                                                                                       |
| Schichten, Plan/Ist, Zeiterfassung    | unverändert - die Stunden werden geplant, erfasst und angezeigt.                                                                                                                                                                                                                            |
| Stunden & Lohn (Übersicht, Profil)    | Plan, Soll und Differenz wie bei allen; Überstunden-Bezahlung und Lohnkosten `unpaid` mit 0 € („unbezahlt (Inhaber)“), keine Hinweise „Soll offen“ oder „Stundenlohn offen“, keine Minijob-Prüfung, keine Wahl Auszahlung/Freizeitausgleich (HTTP 409). Summen: Plan zählt, Lohnkosten 0 €. |
| Mindestlohn                           | keine Prüfung (`minimumWage.status: unpaid`), keine Warnung.                                                                                                                                                                                                                                |
| Zuschläge, ArbZG-Hinweise             | an unbezahlten Tagen nicht ausgewertet.                                                                                                                                                                                                                                                     |
| Lohnschätzung, Brutto↔Netto, Szenario | Liste ohne Gesellschafter; Detail liefert `unpaid: true` ohne Beträge; Szenario lehnt ab (HTTP 400), auch eine geplante Änderung zu „Inhaber (unbezahlt)“. Im Wechselmonat rechnet die Schätzung bis zum Vortag (Ist-Minuten der Zeiterfassung bleiben in diesem Monat außen vor).          |
| Abrechnung des Steuerberaters (4.5)   | Liste ohne Gesellschafter (außer ein Monat hat schon eine erfasste Abrechnung); neu Erfassen ergibt HTTP 409 `unpaid_employee`, eine schon erfasste Abrechnung bleibt korrigierbar.                                                                                                         |
| Abgleich Plan ↔ Abrechnung ↔ Bank (8) | Monate ganz als Gesellschafter erwarten keine Auszahlung.                                                                                                                                                                                                                                   |
| Stundenmeldung (8.5)                  | Gesellschafter fehlen; im Wechselmonat nur die Tage davor (Schichten und Urlaub).                                                                                                                                                                                                           |
| Urlaubskonto                          | Kein Anspruch (`status: unpaid`); eingetragener Urlaub wird gezählt, aber nicht gegen einen Anspruch. Bei einem Wechsel im Jahr gilt der Anspruch anteilig für die vollen Monate je bezahltem Abschnitt; nur Urlaub darin zählt.                                                            |
| Steuer- und SV-Merkmale (4.4)         | nicht nötig; die Oberfläche sagt das. Die API nimmt sie weiter an.                                                                                                                                                                                                                          |
| Kennzahlen                            | Personalkosten kommen aus den Bankbuchungen und bleiben unberührt; „Umsatz je Personalstunde“ zählt die Gesellschafterstunden mit (offene Frage).                                                                                                                                           |

In der Verwaltung lässt „Neuer Mitarbeiter“ und „Neuer Stand“ bei dieser Art die Lohnfelder weg;
„Eintritt fehlt“ entfällt in der Liste, die Fairness-Liste und der Brutto↔Netto-Rechner führen
Gesellschafter nicht.

## 5. Lohnmodell

### 5.1 Brutto eines Monats (geschätzt, umgesetzt mit TASK-065)

**Umgesetzt mit TASK-058:** Der Dienstplan bewertet Schichtminuten mit dem am Kalendertag
gültigen Stundenlohn einschließlich Stundenzulage. Bei einem Wechsel verwendet die
Überstunden-Schätzung den Satz am Monatsletzten. Die Monatszulage steht gesondert im Brutto.
Dazu summiert der Kern die je Kalendertag gültigen Monatsbeträge innerhalb von Beschäftigung
und zugeordnetem Vertragsstand. Er teilt die Summe durch
die Anzahl aller Kalendertage des Monats und rundet auf Cent. Bis heute zählt der Anteil der
Tage bis einschließlich heute. Die Minijob-Prüfung zählt den Anteil der Tage mit Minijob-Stand.

Je Person und Monat, aus Plan-Stunden (später Ist, Abschnitt 9) und dem je Tag gültigen
Vertragsstand:

| Posten                    | Rechnung                                                                                                                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Grundlohn                 | bezahlte Normalstunden × Grundlohn (bzw. individueller Lohn) des Tages: mit Soll höchstens bis zum Soll des Monats, ohne Soll (Aushilfe) alle Schichtstunden; dazu bezahlte Abwesenheit (unten)                                                                    |
| Verantwortungszulage      | Σ Stunden × Zulage je Stunde, oder Zulage je Monat (anteilig bei Eintritt/Austritt im Monat)                                                                                                                                                                       |
| Überstunden               | max(0, Plan − Soll des Monats) × Stundensatz (+ Mehrarbeitszuschlag, falls vereinbart, P6) - **nur bei Auszahlung** (Vorgabe, 4.9); bei Freizeitausgleich für Person und Monat Zeitguthaben ohne Kosten im Monat. Nie doppelt: die Grundlohn-Zeile endet beim Soll |
| Zuschläge steuerfrei      | Abschnitt 5.3                                                                                                                                                                                                                                                      |
| Zuschläge steuerpflichtig | vertraglicher Zuschlag über dem steuerfreien Satz                                                                                                                                                                                                                  |
| Sachbezug                 | (a) Verpflegung mit amtlichem Wert - steuer- und beitragspflichtig; (b) Gutschein bis 50-€-Freigrenze - frei (Abschnitt 5.4). Beide im Gesamtbrutto, beide nicht in der Auszahlung                                                                                 |
| **Gesamtbrutto**          | Summe; daraus **steuerpflichtiges Brutto** und **SV-Brutto** (ohne steuer-/beitragsfreie Teile)                                                                                                                                                                    |

**Bezahlte Abwesenheit** (Urlaub, Feiertag) - eine beschriftete **Näherung**:

- **Urlaub** und **„abwesend“** (auch Krankheit, die nicht gespeichert wird): Tages-Soll als
  bezahlte Stunden zum Stundensatz, ohne Zuschläge. Gesetzlich richtet sich das Urlaubsentgelt nach
  dem Durchschnitt der letzten 13 Wochen einschließlich regelmäßiger Zuschläge (§ 11 BUrlG) - die
  Näherung liegt bei Nachtarbeit darunter; der Abgleich zeigt die Differenz.
- **Feiertag:** Das Soll ist heute 0 (geschlossen). Feiertagslohn ist für die Arbeit geschuldet,
  die wegen des Feiertags ausfällt (§ 2 EFZG); die Schätzung setzt Wochenstunden ÷ offene
  Wochentage für einen Feiertag an, der auf einen sonst offenen Wochentag fällt.
- **Schicht an einem Abwesenheitstag** (heute ein Hinweis, kein Fehler): bezahlt wird die Schicht,
  die Abwesenheit des Tages zählt nicht zusätzlich. Für die Lohnschätzung bleibt in diesem
  Fall das Tagessoll stehen. So wird die Schicht durch den Abwesenheitseintrag nicht in
  Mehrarbeit umgewandelt.
- **Herleitung:** Das reguläre Arbeitssoll aus `plannedHours` ist bereits um Urlaub und
  „abwesend“ gekürzt. Diese Abwesenheitsminuten und Feiertagsminuten bezahlt die Schätzung
  gesondert zum Satz des jeweiligen Tages, ohne Zuschläge. Die frühesten Schichtminuten
  füllen das verbleibende Arbeitssoll. Minuten darüber gelten als Mehrarbeit zum Satz am
  letzten Beschäftigungstag des Monats. Tagesgewichte und die Rundung des Arbeitssolls
  bleiben wie in der Stundenansicht. Die Schätzung führt gebrochene Abwesenheitsminuten
  als exakte Brüche. Sie rundet die Summe aus Normalarbeit und bezahlter Abwesenheit
  kaufmännisch auf Cent.
- **Fehlendes Soll:** Bei Auszahlung und unverändertem Stundensatz kann die Schätzung
  alle Schichtminuten zum Tagessatz im Brutto berücksichtigen. Die Aufteilung in
  Grundlohn und Überstunden bleibt offen. Bei Freizeitausgleich oder Satzwechsel ist
  der Schichtlohn offen. Aushilfen ohne Soll erhalten alle Schichtminuten als Normalarbeit.
  Ohne Tagessoll bleibt bezahlte Abwesenheit offen.
- **Offener Austritt:** Ab dem Monat der Deaktivierung bleiben ohne Austrittsdatum
  beschäftigungsabhängige Ansprüche wie bezahlte Abwesenheit, Monatszulage und Verpflegung
  offen. Als Untergrenze zählen belegte Beträge, etwa bewertbare geplante Schichten bei
  Auszahlung und gleichem Satz oder erfasste Sachbezugsabweichungen.

### 5.2 Zeitfenster aus den Schichten

Für jede Schicht rechnet der Kern die Minuten je Zeitfenster aus Beginn und Ende:

1. **Pause verorten:** Die Pause hat keine Uhrzeit. **Vorgabe:** Sie liegt in der Mitte der
   Schicht (Schicht 02:00-10:00 mit 30 min → 05:45-06:15). Später darf eine Schichtvorlage eine
   feste Pausenzeit tragen (P5).
2. **Fenster schneiden:** gearbeitete Minuten je vertraglicher Regel (z. B. Nacht 20-6) und je
   steuerlichem Fenster (20-6, 0-4, Sonntag 0-24, Feiertag 0-24, 24.12./31.12. ab 14 Uhr).
3. **Tag bestimmen:** Sonntag aus dem Datum; Feiertag aus `vacation.core.js` (Saarland), die Art
   des Tages aus dem Kalender der Bäckerei (`kalender.core.js`). Eine Sonderöffnung am Feiertag
   ist trotzdem Feiertagsarbeit.
4. **Über Mitternacht:** `shiftSegments` in `lohn.core.js` nutzt `shiftWorkIntervals` aus
   TASK-075. Dieser Kern liefert die Abschnitte je Kalendertag in Ortszeit mit mittiger Pause
   und `startedPreviousDay`. Ein Fenster wie 20:00–06:00 greift am Abend und am Morgen.
   Der Nacht-Bucket mit 40 % ersetzt den mit 25 %. Nacht kann mit genau einem Sonntags- oder
   Feiertags-Bucket zusammenfallen. Bei Überschneidungen hat der besondere Feiertag Vorrang
   vor dem Feiertag, der Feiertag vor dem Sonntag. Bei Beginn vor Mitternacht verlängert
   sich das Sonn- oder Feiertagsfenster bis 04:00 Uhr des Folgetags. Die Prognose wendet
   diese Verlängerung auch vertraglich an, sofern das Zeitfenster der Regel die Minute
   einschließt. Die Vorgabe ist beim Inhaber und Steuerberater zu bestätigen.

Die Plan-Buckets aus `shiftWindowMinutes` und `monthWindowMinutes` verwenden dieselben
Schlüssel wie der Zeiterfassungsvertrag § 4. `arbzg_night` verwendet 22–5 Uhr. Der
Saarland-Kalender der Verwaltung bestimmt die Feiertage für den Plan. Die Zeiterfassung
verwendet derzeit Rheinland-Pfalz. Die Abweichung ist unter
[Offene Fragen](../offene-fragen.md#personalsteuerung) festgehalten.

**Beispiel (erfunden):** Bernd, Samstag 02:00-10:00, 30 min Pause (05:45-06:15), Grundlohn 15,00 €,
Profil „Backstube Nacht“ 25 % von 20-6 Uhr (Vorgabe, 4.3).

| Fenster                             | Minuten | vertraglich      | steuerfrei (§ 3b)                                       |
| ----------------------------------- | ------- | ---------------- | ------------------------------------------------------- |
| 02:00-05:45 (Nacht, Pause ab 05:45) | 225     | 25 % → 14,06 €   | 25 % (liegt in 20-6) → 14,06 € steuer- und beitragsfrei |
| 06:15-10:00                         | 225     | -                | -                                                       |
| Summe gearbeitet                    | 450     | Zuschlag 14,06 € | steuerpflichtiger Rest 0,00 €                           |

Zahlte der Inhaber 30 % statt 25 %, wären 5 Prozentpunkte (2,81 €) steuer- und beitragspflichtig.
Mit dem ArbZG-Fenster 22-5 wären es nur 180 Minuten - darum zählt für die Abrechnung das Fenster
der Regel, nicht die ArbZG-Nachtzeit.

### 5.3 Steuerfreier und beitragsfreier Teil (§ 3b EStG, § 1 SvEV)

- Je Minute und Zuschlagsart gilt der kleinere Betrag aus vertraglichem Zuschlag und
  gesetzlichem Höchstbetrag. Der Höchstbetrag ergibt sich aus dem Satz nach § 3b für das
  Fenster, multipliziert mit dem auf die jeweilige Grenze gedeckelten Grundlohn.
  Die Steuer- und SV-Befreiung werden getrennt berechnet. Nacht und Sonntag oder Feiertag
  werden einzeln verglichen. An einem Feiertag hat der Feiertagssatz Vorrang vor Sonntag.
- Basis ist der **Grundlohn im Sinn von § 3b Abs. 2 EStG und R 3b LStR**: der laufende
  Arbeitslohn für die regelmäßige Arbeitszeit, auf eine Stunde umgerechnet - also Grundlohn +
  Zulage je Stunde plus regelmäßige Monatszulagen geteilt durch die Monatsstunden
  (Wochenstunden × 4,35 bei monatlicher Abrechnung). Der Kern begrenzt die Basis auf
  50 €/h für die Steuer und auf 25 €/h für die Beitragsfreiheit. Die Grenzwerte kommen
  aus den Jahresparametern.
  [Amtliches Lohnsteuer-Handbuch § 3b und R 3b](https://lsth.bundesfinanzministerium.de/lsth/2026/A-Einkommensteuergesetz/II-Einkommen-2-24b/2-Steuerfreie-Einnahmen-3-3c/Paragraf-3b/inhalt.html),
  [§ 1 SvEV](https://www.gesetze-im-internet.de/svev/__1.html).
- Der Kern gibt **vertraglich**, **steuerfrei**, **beitragsfrei**, **steuerpflichtig** und
  **beitragspflichtig** getrennt aus. Er addiert die Teilbeträge und rundet jeden
  Ergebnisposten kaufmännisch auf Cent. Bei fehlenden Wochenstunden basiert die
  Prognose allein auf dem Stundensatz und weist darauf hin. Bei fehlendem Profil
  oder Stundensatz bleiben betroffene Beträge offen. Fehlen die Jahresparameter,
  bleiben die Steuer- und SV-Teile mit `no-config` offen. Zum SV-Brutto und zum
  Minijob-Verdienst zählt der beitragspflichtige Teil. Er kann steuerfreie Teile
  umfassen, wenn der vertragliche Zuschlag den SV-Höchstbetrag überschreitet.
  [Deutsche Rentenversicherung zu § 8 SGB IV](https://rvrecht.deutsche-rentenversicherung.de/SharedDocs/rvRecht/01_GRA_SGB/04_SGB_IV/pp_0001_25/gra_sgb004_p_0008.html).
- Die Steuerfreiheit gilt nur für **tatsächlich geleistete** Arbeit zu den begünstigten Zeiten. Aus
  geplanten Schichten mit verorteter Pause ist die Aufteilung eine **Prognose** und so beschriftet;
  belastbar wird sie erst mit Ist-Zeiten (Abschnitt 9). Zuschläge für Urlaub/Feiertag ohne Arbeit
  sind steuerpflichtig - in der Schätzung gibt es sie nicht (vereinfacht, beschriftet).

### 5.4 Sachbezug: Verpflegung (amtlicher Wert) und Gutschein (50-€-Freigrenze)

Umgesetzt mit TASK-060 in `lohn.core.js`. Die Stundenansicht zeigt die Sachbezüge für den
ganzen ausgewählten Monat.

**(a) Verpflegung mit amtlichem Sachbezugswert** (z. B. „Sachbezug Frühstück“ für ein tägliches
Frühstück, so auf einem echten Gehaltszettel gesehen):

- Wert nach § 2 Abs. 1 SvEV je Jahr in den Parametern (2026: Frühstück 71 €/Monat bzw. 2,37 €/Tag,
  Mittag-/Abendessen je 137 €/Monat bzw. 4,57 €/Tag); die Vertragsstand-Felder sagen nur, welche
  Mahlzeiten es gibt.
- **Steuer- und beitragspflichtig**, Teil von Gesamtbrutto, steuerpflichtigem Brutto und SV-Brutto
  (auch beim Minijob-Verdienst). Zählt **nicht** zur 50-€-Freigrenze von (b).
- **Nicht in der Auszahlung:** wird nach Steuern und SV wieder abgezogen (Muster in 4.5).
- Vorgabe: Monatswert für einen vollen Monat; bei Ein-/Austritt im Monat Tageswert × Kalendertage
  der Beschäftigung. Bei einem Wechsel der Mahlzeiten im Monat zählt ebenfalls die Auswahl jedes
  Kalendertags mit Tageswerten. Fehlen amtliche Werte, bleibt der Betrag offen (`no-config`).
  Ein abweichender Wert lässt sich je Monat von Hand eintragen. Zahlt die
  Person etwas für das Essen zu, mindert das den Wert - in Stufe 1 nicht unterstützt (Abgleich
  zeigt es). Der Kern kennzeichnet Zuzahlungen und Pauschalversteuerung mit 25 % (§ 40 Abs. 2
  EStG) als `unsupported`.

**(b) Sachbezug mit 50-€-Freigrenze (Tankgutschein):**

- Bis zur **Freigrenze von 50 € im Monat** (§ 8 Abs. 2 Satz 11 EStG) steuer- und beitragsfrei -
  zusammen mit allen anderen Sachbezügen dieses Monats, die unter die Freigrenze fallen. Eine
  Freigrenze, kein Freibetrag: 50,01 € machen den **ganzen** Betrag steuerpflichtig. Die App
  warnt ab 50,01 €.
- Nur **zusätzlich zum ohnehin geschuldeten Arbeitslohn** (§ 8 Abs. 4 EStG): kein Tausch gegen
  Lohn, keine Senkung des Stundenlohns gleichzeitig mit dem Gutschein. Ein Stand, der den
  Stundensatz senkt und zugleich einen Sachbezug einführt oder erhöht, löst den Hinweis „Gehaltsumwandlung - der Gutschein wäre steuerpflichtig“ aus. Speichern bleibt
  möglich. Bei der Prüfung zählt der wirksame Stundensatz einschließlich Stundenzulage.
- Der Gutschein muss die Bedingungen für Sachbezüge erfüllen (ZAG-Kriterien, z. B. Gutschein
  einer Tankstellenkette; keine frei verwendbare Geldkarte). Das prüft der Steuerberater; die App
  fragt **„Bedingungen bestätigt (Steuerberater)“ ja/nein** ab. Ohne Bestätigung bleibt die
  Steuerfreiheit „offen“. `benefitCheck` liefert für beide Varianten den Beitrag zum
  Gesamtbrutto, zum steuerpflichtigen Brutto, zum SV-Brutto und zum Minijob-Verdienst sowie
  die Kürzung der Auszahlung. Die Monatsschätzung (TASK-065) weist mit diesen Varianten
  das Netto mit und ohne Steuerfreiheit aus.
- Maßgeblich ist der im Monat **tatsächlich gewährte** Betrag: Vorgabe der Betrag des Vertragsstands
  am Monatsende bzw. am letzten Beschäftigungstag. Auch bei Ein- oder Austritt zählt der volle
  Betrag. Ein abweichend gewährter Betrag lässt sich je Monat von Hand eintragen. Das Feld gilt
  für denselben Sachbezug und übernimmt deshalb die Bestätigung des maßgeblichen Stands.
- In der Schätzung steht der Sachbezug im Brutto und im **Netto** (steuerfreier Posten), aber
  **nicht in der Auszahlung**.

**Für beide Arten:** Auszahlung = Netto − Sachbezüge (a + b) − Abzüge. Die Arbeitgeberkosten
steigen um ihren Wert (bei (a) zusätzlich um die AG-Anteile der SV darauf). Der Abgleich mit der
Bank vergleicht deshalb Auszahlung, nie Netto.

**Minijob.** Verpflegung zählt an Tagen mit Minijob-Stand. Bei einem durchgehend gleichen oder
manuell erfassten Monatswert und wechselnder Beschäftigungsart zählen die Kalendertage mit
Minijob-Stand anteilig. Der volle beitragspflichtige Gutschein zählt, wenn am letzten
Beschäftigungstag ein Minijob-Stand gilt. Bei offener Steuerfreiheit zeigt die App die Prüfung
mit und ohne Beitragspflicht. Fehlt bei einer deaktivierten Person das Austrittsdatum,
bleibt der Gutschein für diese Prüfung offen, wenn die möglichen letzten Beschäftigungsstände
zu unterschiedlichen Minijob-Beträgen führen. Ist Verpflegung nur im Teilzeitstand vereinbart,
bleibt ihr Minijob-Anteil bei 0 Cent, auch wenn der Monatswert wegen des fehlenden Austrittsdatums
offen ist. Eine fehlende Auswahl ergibt keinen Sachbezug.

### 5.5 Minijob, Midijob, Mindestlohn

- **Einordnung kommt vom Vertragsstand, nicht aus einem Monat.** Ob jemand Minijob, Midijob oder
  voll beitragspflichtig ist, hängt vom **regelmäßigen** Verdienst ab (vorausschauende
  Jahresbetrachtung, ggf. Zusammenrechnung mit anderen Jobs, § 8 SGB IV) - das bestätigt der
  Steuerberater. Die App rechnet mit der im Vertragsstand bestätigten Art und vergleicht nur:
  Prognose des Jahresverdiensts aus Vertragsstand und Plan gegen die Grenze, Monatswerte als
  **Hinweis**. Gelegentliches, nicht vorhersehbares Überschreiten (höchstens zwei Monate im
  Zeitjahr, § 8 Abs. 1b SGB IV) bewertet der Steuerberater.
- **Monatsprüfung im Dienstplan (TASK-059):** Geplanter Lohn und anteilige Monatszulage
  werden um beitragspflichtige Zuschläge der gearbeiteten Minuten an Tagen mit Minijob-Vertrag
  ergänzt. Sind diese Zuschlagsbeträge offen, bleibt die Grenzprüfung offen.
- **Minijob bei einem anderen Arbeitgeber** (umgesetzt mit TASK-064). Die App rechnet
  mehrere Minijobs bei verschiedenen Arbeitgebern zusammen (§ 8 Abs. 2 SGB IV); liegt die
  Summe über der Grenze, sind beide nicht mehr geringfügig. Beispiel: Mia hat einen zweiten Minijob,
  der im Winter fast die ganze Grenze verbraucht. Die Minijob-Prüfung rechnet deshalb **unseren
  Verdienst + `other_minijob_cents`** (4.4) gegen die Grenze. Maßgeblich ist der Stand am
  Monatsende bzw. am früheren Austrittstag. Die Anzeige nennt den anderen Verdienst gesondert
  und zeigt, wie viel Spielraum nach dem geplanten Verdienst bei uns bleibt. Ohne Angabe prüft
  sie unseren Teil und meldet „weitere Beschäftigung nicht angegeben“. Saisonale Beträge sind
  Stände mit „gültig ab“. Dieselben Stände gelten für die Jahresprognose.
- **Minijob-Jahresprognose (umgesetzt mit TASK-079):** Der Dienstplan vergleicht den erwarteten
  Verdienst aller Monate mit Minijob-Stand im Kalenderjahr mit der zwölffachen Monatsgrenze
  aus den Jahresparametern. Bei Minijob-Schichten verwendet er den Monatsverdienst aus der
  Lohnschätzung (TASK-065) einschließlich bezahlter Abwesenheiten, Feiertagslohn und Monatswahl
  für Überstunden.
  Ohne Minijob-Schichten bleiben vergangene Monate offen. Ab dem laufenden Monat schätzt er
  in diesem Fall nach Vertrag (Wochenstunden × 13 ÷ 3 × Stundensatz, tageweise gewichtet).
  Beitragsfreie Zuschläge bleiben außen vor. Monatszulagen, beitragspflichtige Sachbezüge und
  der angegebene Nebenverdienst zählen mit. Bei unbekanntem Nebenverdienst gilt der
  Monatshinweis „nach den bekannten Angaben“. Fehlt an einem Beschäftigungstag der
  Vertragsstand, für die Rechnung der Stundensatz oder beim Vertragswert die Wochenstundenzahl,
  bleibt auch die Jahressumme offen. Mehr als zwei Monate über der
  Monatsgrenze sollen mit dem Steuerberater geklärt werden. Der Prognosezeitraum ist
  vorläufig das Kalenderjahr.
  [Offene Frage P25](../offene-fragen.md#personalsteuerung)
- **Saisonale Stunden** (z. B. Oktober-März 10 h/Woche, März-Oktober 2 h/Woche, erfunden) sind
  zwei Vertragsstände je Jahr (4.1, TASK-056) - kein eigenes Modell.
- **Aushilfe** heißt in der App künftig ausdrücklich „kurzfristige Beschäftigung“ (höchstens drei
  Monate oder 70 Arbeitstage im Kalenderjahr, § 8 Abs. 1 Nr. 2 SGB IV) - in Stufe 1 **nicht
  unterstützt** (Brutto und Lohnkosten ja, Netto/SV „offen“).
- **Minijob:** Verdienst = Brutto ohne steuer- und beitragsfreie Teile.
  Arbeitgeber zahlt Pauschalen (KV, RV, Pauschsteuer, Umlagen; die KV-Pauschale steigt 2027
  von 13 % auf 17,5 % und folgt künftig dem Ø-Zusatzbeitrag), Beschäftigte den RV-Eigenanteil,
  wenn nicht befreit.
- **Midijob (Übergangsbereich):** In einem bestätigten Midijob gilt die Beitragsberechnung
  nach Abschnitt 3.3 für das jeweilige Entgelt. Der Faktor F stammt aus den Jahresparametern.
  Bei einer regulär versicherungspflichtigen Beschäftigung gilt auch in Monaten mit
  niedrigerem Entgelt die reguläre Berechnung.
- **Mindestlohn (umgesetzt mit TASK-058):** Der Prüfhinweis aus 4.2 verwendet die Jahreswerte
  aus `lohn-parameter.core.js` gemäß [§ 1 MiLoV5](https://www.gesetze-im-internet.de/milov5/__1.html).
- **Nachtarbeit nach dem ArbZG:** Für Bäckereien ist Nachtzeit 22-5 Uhr, Nachtarbeit mehr als
  zwei Stunden davon. **Nachtarbeitnehmer** im Sinn von § 2 Abs. 5 ArbZG (normalerweise
  Nachtarbeit in Wechselschicht oder an mindestens 48 Tagen im Jahr) haben Anspruch auf bezahlte
  freie Tage **oder** einen angemessenen Zuschlag (§ 6 Abs. 5 ArbZG), falls kein Tarifvertrag
  etwas regelt. Annahme (P18, 03.12.2026): **keine Tarifbindung** (der Inhaber meint nein, ist
  sich aber nicht sicher - mit dem Steuerberater bestätigen); es gilt also § 6 Abs. 5 ArbZG. Der
  Inhaber zahlt einen Nachtzuschlag nach ArbZG (P3, Abschnitt 4.3). Die App zeigt bei Personen mit regelmäßiger Nachtarbeit ohne
  Zuschlagsprofil einen Prüfhinweis („Ausgleich für Nachtarbeit geregelt? Zuschlag oder freie
  Tage“). Die Monatsschätzung prüft die gearbeiteten ArbZG-Nachtminuten je Schicht über
  Mitternacht hinweg. Bei mehr als 120 Minuten weist sie auf Nachtminuten ohne wirksame
  Nachtregel hin. Sonntags- oder Feiertagsregeln decken die Nachtminuten für diese
  Prüfung nicht ab. Ein Monat allein reicht nicht aus, um die Regelmäßigkeit im
  ganzen Jahr oder eine Wechselschicht festzustellen.

## 6. Rechenkern

### 6.1 Module

Wie bei allen Formeln (CLAUDE.md): **genau einmal**, dependency-freies CommonJS in
`apps/bakery-api/src/services/`, genutzt von API und Tests; die Verwaltung rechnet nichts.

| Modul                                                                                   | Inhalt                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vacation.core.js` (besteht)                                                            | Soll/Plan je Tag mit dem gültigen Vertragsstand (`contractAt`). Re-exportiert `MINIJOB_LIMIT_CENTS` aus `lohn-parameter.core.js`.                                                                                          |
| [`lohn-parameter.core.js`](../../apps/bakery-api/src/services/lohn-parameter.core.js)   | Gebaut. `lohnParameter(year)` liefert tief eingefrorene Jahresparameter (Abschnitt 3) oder `null`. Geldbeträge stehen in Cent, Beitragssätze in Tausendstel Prozent und der Faktor F in Zehntausendsteln.                  |
| `lohnsteuer-2026.core.js` (gebaut), `lohnsteuer-2027.core.js` (offen)                   | Lohnsteuer, Solidaritätszuschlag und Bemessungsgrundlage der Kirchensteuer nach dem **Programmablaufplan (PAP)** des BMF für das Jahr - aus dem XML-Pseudocode des BMF erzeugt, Ganzzahl-/Dezimalrechnung ohne Fremdpaket. |
| [`lohn.core.js`](../../apps/bakery-api/src/services/lohn.core.js)                       | Gebaut sind `wageTax(input)` (6.2), `socialInsurance(input)` und `employerCost(input)` (6.3) sowie Zuschlagsfenster und Aufteilung (5.2/5.3).                                                                              |
| [`lohn-monat.core.js`](../../apps/bakery-api/src/services/lohn-monat.core.js)           | TASK-065. Gemeinsamer Brutto-Aufbau aus Stunden, Vertragsständen und Sachbezügen, Schätzung der Abzüge und Arbeitgeberkosten sowie Summen mit Angabelücken.                                                                |
| [`lohn-ist.core.js`](../../apps/bakery-api/src/services/lohn-ist.core.js)               | TASK-074. Monatsminuten der Zeiterfassung für den Brutto-Aufbau und Plan-Ist-Vergleich. Nutzt die gemeinsame §-3b-Aufteilung.                                                                                              |
| [`lohn-rechner.core.js`](../../apps/bakery-api/src/services/lohn-rechner.core.js)       | TASK-068. Brutto↔Netto-Rechner mit Suche je Beschäftigungsart. Nutzt den gemeinsamen Rechenweg über `lohn-monat.core.js` für Brutto-Aufbau, Abzüge, Auszahlung und Arbeitgeberkosten.                                      |
| [`lohn-abrechnung.core.js`](../../apps/bakery-api/src/services/lohn-abrechnung.core.js) | Feldreihenfolge, Validierung und Plausibilitätsprüfungen der erfassten Abrechnung sowie Summen mit Angabelücken für den späteren Abgleich (TASK-070).                                                                      |

### 6.2 Lohnsteuer nach dem PAP (Teillohnzahlungszeitraum umgesetzt mit TASK-065)

`wageTax` schätzt die Abzüge für laufenden Monatslohn. `PAP_BY_YEAR` wählt den veröffentlichten
PAP für das Jahr. Der Generator übersetzt den amtlichen XML-Pseudocode von 2026 in
`lohnsteuer-2026.core.js`. Der Kopf enthält Quelle, Version, Stand und SHA-256 der Originaldatei.
Die BigDecimal-Rechenschritte des PAP laufen mit BigInt.
Die Lohnsteuerberechnung folgt ausschließlich dem übersetzten PAP.

**PAP eines neuen Jahres**

1. Die amtliche XML-Datei unverändert als `tools/lohnsteuer/pap/LohnsteuerJJJJ.xml` ablegen.
2. Mit `npm run lohnsteuer:generate` alle abgelegten XML-Dateien übersetzen. Die erzeugte
   Jahresdatei einchecken. `npm run lohnsteuer:check` und der Jest-Test prüfen die Identität.
3. Die Prüftabellen aus dem PAP-PDF und 20–30 erfundene Monatsfälle vom BMF-Steuerrechner als
   Fixtures ergänzen. `tools/lohnsteuer/bmf-fixture.mjs` dient dem einmaligen manuellen Abruf
   für Programmtests.
   App, Tests und CI arbeiten ohne Aufrufe an die BMF-Schnittstelle.
4. Den Jahres-PAP in `PAP_BY_YEAR` ergänzen und geänderte Merkmale gegen den endgültigen PAP prüfen.

**Zuordnung für den laufenden Monatslohn**

| PAP-Felder                  | Eingaben und Vorgaben                                                                                                                                                                                                             |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LZZ`, `RE4`, `STKL`        | `LZZ = 2` (Monat), `monthlyTaxGrossCents` in ganzen Cent, `taxClass` aus dem Profil. Eine fehlende Steuerklasse führt zu `no-tax-profile`.                                                                                        |
| `af`, `f`, `ZKF`, `R`       | In Klasse IV aktiviert `factor` mit bis zu drei Nachkommastellen das Faktorverfahren. `childAllowances` ist der Kinderfreibetragszähler. `churchTax` setzt den Merker bei Kirchensteuerpflicht auf 1, bei bestätigtem Nein auf 0. |
| `KVZ`, `PVZ`, `PVA`, `PVS`  | `kvAdditionalRate` in Prozent, sonst amtlicher Durchschnitt mit Annahmehinweis. `PVZ` und `PVA` nutzen dieselbe Ableitung aus `pvChildless` und `pvChildrenUnder25` wie die SV. `PVS = 0` für das Saarland.                       |
| `PKV`, `KRV`, `ALV`, `PKPV` | Regulär und im Midijob gelten `PKV = KRV = ALV = 0`. Bei individuell besteuertem Minijob gelten `PKV = ALV = 1`, `PKPV = 0`, `KRV = 1` bei RV-Befreiung, sonst 0.                                                                 |
| `LZZFREIB`, `ALTER1`        | `monthlyAllowanceCents` aus dem Profil. Ist kein ELStAM-Freibetrag eingetragen, gelten 0 Cent mit dem Hinweis „Kein Lohnsteuer-Freibetrag eingetragen.“ `ALTER1 = 0`. Weitere Felder verwenden ihre XML-Standardwerte.            |

Die Merkmale gelten zum Ende des Lohnzahlungszeitraums. Für die Vorsorgepauschale gilt der
Übergangsbereich steuerlich wie reguläre Beschäftigung. Im individuell besteuerten Minijob
ohne AN-KV-Beitrag entfallen die KV/PV- und AV-Teilbeträge. Der PAP benötigt dafür keine
PV-Merkmale. Bei RV-Befreiung entfällt auch der RV-Teilbetrag. Die tatsächlichen SV-Abzüge
werden in Abschnitt 6.3 ermittelt.
[PAP 2026, Anlage 1, Abschnitt 3.1](https://www.bundesfinanzministerium.de/Content/DE/Downloads/Steuern/Steuerarten/Lohnsteuer/Programmablaufplan/2025-11-12-PAP-2026-anlage-1.pdf?__blob=publicationFile),
[BMF-Schreiben zur Vorsorgepauschale vom 14.08.2025, Rn. 7, 11 und 16](https://lsth.bundesfinanzministerium.de/lsth/2026/B-Anhaenge/Anhang-30a/inhalt.html)

- **Ausgaben.** Der PAP liefert Lohnsteuer (`LSTLZZ`), Solidaritätszuschlag (`SOLZLZZ`) und die
  Bemessungsgrundlage der Kirchenlohnsteuer (`BK`) in Cent. Im Saarland beträgt die
  Kirchenlohnsteuer 9 % von `BK`. Die Schätzung rundet auf volle Cent ab. Die amtliche
  Rundungsregel für das Saarland konnte bisher nicht bestätigt werden.
- **Pauschal besteuerter Minijob.** `kind: 'pauschal'` liefert auch ohne Steuerklasse 0 Cent
  für alle Steuerabzüge des Arbeitnehmers und die Kirchensteuerbasis. `papInput` ist `null`.
  Die 2 % Pauschsteuer trägt der Arbeitgeber (Abschnitt 6.3).
- **Grenzen der Monatsschätzung.** Private Krankenversicherung bei versicherungspflichtiger
  Beschäftigung und kurzfristige Beschäftigung liefern `unsupported`. Altersentlastungsbetrag
  und Versorgungsbezüge sind in der Schätzung nicht unterstützt. Entsprechend Abschnitt 4.8
  speichert die App dafür weder Geburtsdatum noch Versorgungsmerkmale. Der PAP läuft mit
  `ALTER1 = 0` und den Standardwerten für Versorgungsbezüge. Sonstige Bezüge bleiben bis
  zur Umsetzung von P12 unberücksichtigt.
- **Eintritt/Austritt im Monat und „bis heute“.** Bei einem Teilmonat rechnet `wageTax`
  mit `LZZ = 4`. Der laufende steuerpflichtige Lohn wird durch die Kalendertage des
  Teillohnzahlungszeitraums geteilt. Für den Tagesfreibetrag wird der ELStAM-Monatsfreibetrag
  durch 30 geteilt. Beide Tageswerte werden vor dem PAP kaufmännisch auf Cent gerundet.
  Lohnsteuer, Soli und Kirchensteuerbasis des PAP werden mit den Kalendertagen multipliziert,
  danach wird die Kirchensteuer aus der Basis berechnet. Für eine durchgehende Beschäftigung
  im ganzen Monat bleibt `LZZ = 2`. Bei der SV zählen im vollen Monat 30 SV-Tage, sonst die
  Kalendertage der Beschäftigung im Zeitraum, höchstens 30 (§ 1 BVV).
- **Prüfung.** 516 Jahreslohn-Werte aus beiden amtlichen Prüftabellen und 24 synthetische
  Monatsfälle mit sämtlichen STANDARD- und DBA-Ausgaben laufen in Jest. Der Abgleich mit echten
  Abrechnungen läuft auf der Box (Abschnitt 8). Kleine Rundungsabweichungen zur Abrechnung
  berücksichtigt dessen Toleranz.

### 6.3 Sozialversicherung und Arbeitgeberkosten (Monatsschätzung umgesetzt mit TASK-065)

- `socialInsurance({ year, svGrossCents, employment, profile, svDays, params })` liefert
  Bemessungsgrundlagen sowie AN- und AG-Anteile je Zweig in Cent. Die Monatsschätzung ordnet
  `vollzeit`/`teilzeit` → `versicherungspflichtig`, `midijob` → `midijob`,
  `minijob` → `minijob` und `aushilfe` → `kurzfristig` zu. Maßgeblich sind Vertragsstand
  und Steuermerkmale am Monatsende bzw. am früheren Austrittstag, auch „bis heute“. Ein
  unbestätigter Vertragsstand führt zum Hinweis „Beschäftigungsart nicht bestätigt“.
  Beim Wechsel im Monat gelten für Abzüge und Arbeitgeberanteile die Merkmale und die
  Beschäftigungsart dieses Stichtags für den gesamten Betrag (P24). Die Minijob-Grenzprüfung
  berücksichtigt dagegen nur die Beträge an Tagen mit Minijob-Stand und den angegebenen
  weiteren Minijob.
  Der Faktor F wird nur benötigt, wenn bei `midijob` das Monatsentgelt die Obergrenze
  des Übergangsbereichs nicht übersteigt. `svDays` umfasst 1 bis 30 Tage (Vorgabe 30).
  Der Parameter-Override dient amtlichen Vergleichsfällen in den Tests.
- KV-Anteile im gesetzlichen Beitragsverfahren sind je Seite in `kvParts: { allgemein, zusatz }`
  aufgeschlüsselt. `kv` enthält die Summe der beiden gerundeten Beiträge, beim Minijob
  die Pauschale des Arbeitgebers.
- `employerCost(input)` nimmt zusätzlich `grossCents` und optional `levyRates: { u1, u2 }`
  in Prozent. Es liefert das Gesamtbrutto inklusive AG-SV, Umlagen und gegebenenfalls
  Minijob-Pauschsteuer. Die Umlagen verwenden die RV-Bemessung. Im Minijob verwenden
  Umlagen und Pauschsteuer das tatsächliche SV-Entgelt (`svGrossCents`).
  Mit den allgemeinen U1/U2-Vorgaben erscheint „Umlagesatz geschätzt“. Bei
  offenen Umlagen bleibt der Einzelbetrag `null`, `missing` nennt die offenen
  Positionen und `minimum: true` kennzeichnet die Summe der bekannten Beträge.
- Die optionalen Profilfelder entsprechen Abschnitt 4.4 in camelCase. Der Aufrufer
  liefert die fertigen PV-Merkmale. Der Kinderlosenzuschlag gilt frühestens ab dem Folgemonat
  nach Vollendung des 23. Lebensjahres. Kinder zählen bis einschließlich des Monats, in dem
  sie 25 werden. Fehlen PV-Merkmale, bleiben AN-PV und AN-Summe offen, die AG-Anteile sind
  verfügbar. [§ 55 Abs. 3 SGB XI](https://www.gesetze-im-internet.de/sgb_11/__55.html).
- Kurzfristige Beschäftigungen sowie privat Versicherte in regulärer Beschäftigung oder im
  Midijob liefern `unsupported`. Im Minijob entfällt die KV-Pauschale bei privater Versicherung.
  Fehlen Angaben, erscheinen die Annahmen zur gesetzlichen KV und zur RV-Pflicht unter
  `assumptions`. Bei einem RV-pflichtigen Minijob und einem angegebenen weiteren Minijob bleiben
  der AN-RV-Beitrag, Netto und Auszahlung wegen der offenen gemeinsamen Mindestbemessung offen.
- Bei einem Kalendermonat ohne Arbeitsentgelt fallen keine entgeltabhängigen SV-Beiträge
  an. Im Minijob greift dann auch die RV-Mindestbemessung nach § 163 Abs. 8 SGB VI nicht.
  [Geringfügigkeits-Richtlinien 2026, C 3.2.1](https://www.minijob-zentrale.de/SharedDocs/Downloads/DE/Rundschreiben/Geringfuegigkeitsrichtlinien-2026.pdf?__blob=publicationFile#page=72)
- Die Typen, Status und Ergebnisfelder stehen in der [JSDoc von `lohn.core.js`](../../apps/bakery-api/src/services/lohn.core.js).
  Der BG-Beitrag ist offen (P13) und in den Arbeitgeberkosten nicht enthalten. Ist die SV
  insgesamt offen, kann die Monatsschätzung das bekannte Brutto als Untergrenze der
  Arbeitgeberkosten ausweisen.

### 6.4 Brutto ↔ Netto (umgesetzt mit TASK-068)

- **Netto aus Brutto:** Rechner und Monatsschätzung aus TASK-065 nutzen denselben Brutto-Aufbau
  und dieselben SV-, Steuer-, Auszahlungs- und Arbeitgeberkostenregeln.
- **Brutto aus Netto:** Der Kern sucht je Beschäftigungsart das kleinste Monatsgrundbrutto in Cent,
  das das Ziel erreicht. Die Beschäftigungsgrenzen beziehen sich auf das beitragspflichtige
  Entgelt. Ein eingetragener zweiter Minijob verkleinert den Spielraum im Minijob. Beim Wechsel
  in den Übergangsbereich kann das Netto zunächst sinken. Auch innerhalb einer Art kann
  SV- oder PAP-Rundung zu einzelnen Rückgängen führen. Die Intervallhalbierung berücksichtigt
  solche Rundungsstufen sowie den RV-Mindestbeitrag im Minijob. Ein PAP-Rundungssprung kann
  das Ziel selbst beim kleinsten passenden Brutto um mehr als einen Cent überschreiten.
  Die Rückrechnung liefert die Differenz als `overshootCents` und erklärt solche Sprünge.
  Liegt das Ziel unter dem Netto an der Untergrenze der Art, zeigt der Rechner das Ergebnis
  an dieser Untergrenze mit einem Hinweis. Wenn die Suche durch das technische Limit von
  100.000 € Grundbrutto begrenzt ist, meldet sie „Rechnerlimit erreicht“.
- Das Ergebnis zeigt Grundbrutto, Gesamtbrutto, Netto, Auszahlung, Stundensatz und Arbeitgeberkosten
  je Art. Netto aus Grundlohn, steuerfreie Nachtzuschläge und steuerfreier Sachbezug werden
  getrennt ausgewiesen. Sachbezug zählt zum Netto und wird vor der Auszahlung abgezogen.
- Der Stundensatz ist das Grundbrutto geteilt durch Wochenstunden × 13/3, kaufmännisch auf Cent
  gerundet. Bei offenen Wochenstunden bleibt der Satz offen. Für die Mehrkosten vergleicht der
  Rechner die Arbeitgeberkosten der angezeigten Zeile mit den Kosten beim kleinsten Brutto für
  das erreichte Netto plus 1 €.
  Sind diese Kosten offen oder ist das höhere Ziel in derselben Art unerreichbar, bleibt die
  Differenz offen.

### 6.5 Fehlende Angaben und Beschriftung

- Seit TASK-065 trägt jede Schätzung `estimated: true`. Status und Angabenlücken sind in der
  [Dienstplan-API](../api/dienstplan.md#lohnschätzung-je-person-und-monat-task-065) dokumentiert.
  Der PAP 2027 bleibt bis TASK-063 bzw. der Entscheidung zu P22 offen. Beim pauschal
  versteuerten Minijob sind 2027 Netto und Auszahlung mit vorhandenen Merkmalen berechenbar.
  U1 und U2 sind im hinterlegten Jahresstand offen. Arbeitgeberkosten sind deshalb eine
  Untergrenze und ihre Änderung für 1 € mehr Netto bleibt offen.
  Steuerklasse VI ist im PAP abgedeckt. Aktivrente, Werkstudium und Ausbildung benötigen
  eigene Regeln für Steuer oder SV.
- **Ohne Steuermerkmale** rechnet der Kern Brutto und Arbeitgeberkosten (die hängen nur am
  Zusatzbeitrag, sonst Durchschnitt), aber **Netto „offen“** - nie mit erfundener Steuerklasse.
  Ein ausdrücklich gewählter „Annahme“-Modus im Rechner (z. B. „Steuerklasse I, keine Kirche“)
  ist erlaubt und steht dann im Ergebnis.
- `wageTax` liefert bei offenen Einzelmerkmalen `status: 'ok'` und für die betroffenen Beträge
  `null`. `missing` nennt die offenen Merkmale. `assumptions` enthält Hinweise zu verwendeten
  dokumentierten Vorgaben.

  | Offenes Merkmal                       | Schlüssel in `missing` | Offene Ergebnisse                                                         |
  | ------------------------------------- | ---------------------- | ------------------------------------------------------------------------- |
  | Kirchensteuerpflicht                  | `kirchensteuer`        | Kirchensteuer und deren Bemessungsgrundlage                               |
  | Kinderfreibeträge                     | `kinderfreibetraege`   | Soli, Kirchensteuer und deren Bemessungsgrundlage                         |
  | PV-Merkmale für die Vorsorgepauschale | `pv-merkmale`          | Lohnsteuer, Soli, Kirchensteuer, deren Bemessungsgrundlage und `papInput` |

  Im PAP 2026 legt `UPLSTLZZ` die laufende Lohnsteuer vor der Korrektur um `ZKF` fest.
  `R` steuert in `MSOLZ` nur die Kirchensteuerbasis. Bei offenen Kirchensteuer- oder
  Kindermerkmalen wird daher nur der jeweils unabhängige Teil der PAP-Ausgabe verwendet.

- Summen über Personen mit offenen Werten heißen „mind. …“ wie beim Dienstplan.

## 7. Oberfläche

Alles unter **Büro › Dienstplan**, Reiter **Plan · Stunden & Lohn · Mitarbeiter** (TASK-055). Nur
Inhaber mit persönlicher Sitzung, an der PIN-Station gesperrt (wie heute).

### 7.1 Reiter „Stunden & Lohn“ → Lohnübersicht (umgesetzt mit TASK-066)

`/admin/dienstplan/stunden?monat=JJJJ-MM&sicht=stunden|lohn` öffnet die gewählte Ansicht.
Ohne Auswahl gilt „Stunden“. Der Bereich in `bereich` filtert Personen und Summen über die API.

- **Stunden** (wie heute, `HoursOverview`).
- **Lohn:** Tabelle Monat × Person (am Handy Karten), Spalten wie ein Lohnjournal: Stunden,
  Stundensatz, Grundlohn, Zulage, Zuschläge (steuerfrei / steuerpflichtig), Überstunden,
  Sachbezug, **Brutto**, Lohnsteuer, Soli, KiSt, SV Arbeitnehmer, **Netto**, SV Arbeitgeber,
  Umlagen und ggf. Minijob-Pauschsteuer, **Kosten Arbeitgeber**. Über der Summenzeile stehen
  die Einzelwerte. Die Kopfkennzahlen zeigen geschätzte Personalkosten, den Brutto- und
  Arbeitgeberanteil sowie steuerfreie Zuschläge. Jede Zelle ohne
  Wert zeigt „offen“ mit Grund (i). Banner „Geschätzt nach Dienstplan - keine Lohnabrechnung“.
  Im laufenden Monat ist „Bis heute“ vorausgewählt und „Ganzer Monat geplant“ umschaltbar.
  Am Handy sind Brutto, Netto und Arbeitgeberkosten sofort sichtbar. Die weiteren Werte
  lassen sich aufklappen. In der Tabelle bleibt beim Querrollen die Namensspalte stehen.
  Der Stundensatz gilt am letzten Beschäftigungstag des angezeigten Zeitraums. Das Datum
  steht beim Satz. Der Grundlohn folgt den Tagessätzen wie in Abschnitt 5.1.
  Bei einem fehlenden Vertragsstand bleibt der betroffene Sachbezug offen. Erfasste
  Monatswerte und belegte Teilbeträge gehen als Untergrenze in die Summe ein.
  [Offene Frage P27](../offene-fragen.md#personalsteuerung)
- **Abgleich:** TASK-071 ergänzt die dritte Auswahl (Abschnitt 8).
- **Jahr:** zwölf Monate Personalkosten geschätzt / laut Abrechnung / laut Bank als Balken
  (umgesetzt mit TASK-071).

### 7.2 Person im Detail

**Umgesetzt mit TASK-067.**

Person antippen → Seite `/admin/dienstplan/stunden/[id]?monat=` (Reiter bleibt „Stunden & Lohn“):
Brutto-Aufbau mit Rechenweg (Stunden je Zeitfenster und verwendete Sätze), Abzüge, Netto,
Auszahlung, Arbeitgeberkosten, Vertragsstände und Prüfungen. Die Pfeile wechseln den Monat.
Die Schätzung verwendet den ganzen geplanten Monat, auch im laufenden Monat
([P28](../offene-fragen.md#personalsteuerung)). Daneben stehen Brutto, Netto, Auszahlung und
Arbeitgeberkosten der erfassten Abrechnung. Fehlende Beträge bleiben offen. Ohne Eintrag
erscheint „Abrechnung fehlt“. Die Bewertung der Abweichungen folgt mit TASK-071.

Im **Profil** (Reiter „Mitarbeiter“) kommen dazu: Verlauf der Vertragsstände („ab 01.02.2027:
25 h, Grundlohn + Schichtleitung, Nacht“) mit „Neuer Stand“, und der Block **Steuer- und
SV-Merkmale** (bearbeiten, mit „gültig ab“). Werte nie in einer Liste aller Personen - nur auf der
Seite der Person.

### 7.3 Lohnvorschau (Druck)

**Umgesetzt mit TASK-067.**

Eigenes Druckdokument wie bei den Finanzen (`FinancePrint`-Bausteine, `@page`, immer im DOM):
Kopf **„Lohnvorschau - geschätzt - keine Lohnabrechnung“**, Person (Anzeigename), Monat,
Vertragsstände, Stunden je Zeitfenster, Brutto-Aufbau, Abzüge, Netto, Auszahlung und
Arbeitgeberkosten. Der Parameterstand und die Lohnsteuer-Methode oder der Grund für offene
Lohnsteuer kommen aus der API. Fehlen Steuer- und SV-Merkmale, steht auch im Druck „Netto offen“
mit Grund. Bei offener Aufteilung bleiben bekannte gemeinsame Beträge für Grundlohn und
Überstunden oder vertragliche Zuschläge sichtbar. Bezahlte Abwesenheit mit gebrochenen Minuten
steht in Dezimalminuten. Neben der Auszahlung steht der Hinweis zu den unberücksichtigten
sonstigen Abzügen. „Lohnvorschau drucken“ öffnet den Druckdialog des Browsers mit der Möglichkeit,
als PDF zu speichern. Die Fußzeile zeigt „Erstellt am …“ und „Seite X von Y“ in Browsern mit
Unterstützung für CSS-Seitenrandfelder. Auf der Box entsteht keine Datei.

### 7.4 Brutto↔Netto-Rechner und Szenarien

`/admin/dienstplan/stunden/rechner`:

- **Rechner (umgesetzt mit TASK-068):** Im Reiter „Stunden & Lohn“ Richtung und Monat wählen,
  Wochenstunden, Sachbezug und typische Nachtstunden mit Zuschlagsprofil eingeben. Die
  Steuer- und SV-Merkmale kommen vom Monatsende bzw. früheren Austritt oder aus einer
  ausdrücklich ausgewiesenen Annahme. Der Rechner zeigt die bestätigte Art der gewählten
  Person oben. Die Nachtstunden verteilen sich über das angegebene Zeitfenster und
  verwenden die Zuschlagsregeln am Monatsende (P26). Der Minijob wird mit Pauschalsteuer
  zu Lasten des Arbeitgebers geschätzt. Die Eingaben und Ergebnisse bleiben im Rechner.
- **Szenario (umgesetzt mit TASK-069):** Eine Person und einen Monat wählen oder den
  Grundlohn für alle Beschäftigten mit Grundlohn-Stand im Monat prüfen. Basis ist stets die
  Monatsschätzung aus dem Lohn-Detail mit gültigen Vertragsständen und Monatsabweichungen.
  Bei einem verwertbaren Monatsabschluss (TASK-074) gilt Ist, andernfalls Plan. Leere
  Änderungen ergeben für alle bekannten Beträge
  genau dieselbe Schätzung. Der Vergleich zeigt Brutto, Netto, Auszahlung und Arbeitgeberkosten.
  Die Jahreswerte sind eine Hochrechnung des gewählten Monats mal zwölf.
- **Stundenmodell im Szenario:** Geänderte Wochenstunden verwenden das Arbeitssoll der
  Beschäftigungstage. Die Sollrechnung gewichtet die Öffnungstage, zieht bezahlte Abwesenheiten
  vom Arbeitssoll ab und berücksichtigt halbe Tage. Bezahlte Abwesenheit und Feiertagslohn stehen
  wie in der Monatsschätzung separat. Die geplanten Zuschlagsminuten werden im Verhältnis
  modellierte Arbeitsminuten zu geplanten Arbeitsminuten skaliert. Schichten über Mitternacht
  zählen tageweise. Ohne Schichten im Monat zeigt das Modell den Hinweis „ohne Zuschläge“.
  Bei offenen Wochenstunden und allen anderen Änderungen bleibt die Stundenquelle der Basis
  maßgeblich. Das Szenario liest Live-Daten und vorhandene Schnappschüsse der Zeiterfassung
  ohne Schreibzugriff. Erkennt es eine Wiederöffnung, sperrt es den alten Schnappschuss
  im Arbeitsspeicher des API-Prozesses auch für das Lohn-Detail.
- **Hinweise und Übernahme:** Die Schätzung prüft Mindestlohn, Minijob-Grenze, Übergangsbereich
  und Gehaltsumwandlung. Die Beschäftigungsart wechselt nur bei einer ausdrücklich eingegebenen
  Änderung. Die Minijob-Prüfung zählt auch bei einem Wechsel der Beschäftigungsart die Tage
  mit Minijob-Stand. Für den Übergangsbereich rechnet die Schätzung das SV-Entgelt eines
  Teilmonats auf einen vollen SV-Monat hoch. Bei einem neuen oder höheren Gutschein prüft
  die App den wirksamen Stundensatz an allen Beschäftigungstagen. Bei einer Gehaltsumwandlung
  rechnet sie den Gutschein steuerpflichtig. Fehlt der erforderliche PAP für 2027, bleiben
  Netto, Auszahlung und ihre Differenzen offen.
  Bei offenen Umlagen kann die App die Differenz der bekannten Arbeitgeberanteile zeigen.
  „Als Vertragsstand übernehmen“ öffnet „Neuer Stand“ im Rechner mit den Vertragsfeldern aus
  der letzten Berechnung. Vorgabe für „Gültig ab“ ist der erste Beschäftigungstag im gewählten
  Monat (P30). Ist das Datum belegt, kann der Inhaber ein freies Datum wählen oder ausdrücklich
  zur Korrektur des vorhandenen Stands wechseln. Erst „Speichern“ im Dialog übernimmt die
  Änderungen. Steuer- und SV-Merkmale werden weiterhin im eigenen Profilabschnitt gepflegt.

### 7.5 „Wer ist da“ (umgesetzt mit TASK-090)

Der Inhaber sieht im Dienstplan (Karte oben auf `/admin/dienstplan`, auch am Handy), wer gerade
eingestempelt ist: „2 da, davon 1 in Pause“, je Person „seit 05:02 · 3:41 h“ oder „Pause seit
09:30“. Eine ungewöhnlich lange offene Sitzung steht getrennt unter „Ausstempeln fehlt“ mit
„eingestempelt seit Fr 11.12., 05:13“ (Darstellung seit TASK-092). Rechts steht „Stand: vor 1 min“.

- **Quelle:** nur die Lesekopie der Zeiterfassung (Abschnitt 4.7), über
  `GET /api/dienstplan/zeiterfassung/anwesend` (`docs/api/dienstplan.md`). Die Verwaltung stempelt
  nicht und schreibt nichts zurück. Gezeigt werden Sitzungen mit Status `laufend`.
- **Aktualität:** Die Box ruft die Zeiterfassung jede Minute ab (`ZEITERFASSUNG_POLL_MS=60000`),
  die Karte lädt alle 30 s nach, solange die Seite sichtbar ist, und sofort beim Zurückkommen.
  Ein Stempel erscheint also nach etwa einer Minute. Ist der letzte erfolgreiche Abruf älter als
  drei Abrufintervalle, sagt die Karte „Die Daten sind veraltet“; ist die Zeiterfassung nicht
  erreichbar oder nicht eingerichtet, steht das in klaren Worten da - nie eine leere Liste, die
  wie „niemand da“ aussieht. Leer heißt: „Gerade ist niemand eingestempelt.“
- **Gearbeitet bisher** = jetzt − Beginn − beendete Pausen − laufende Pause, in ganzen Minuten.
  Dafür speichert die Lesekopie seit TASK-090 die einzelnen Pausen jeder Sitzung; vorhandene
  Sitzungen werden beim ersten Abruf nach dem Update einmal von vorn gelesen und so nachgefüllt.
- **Eine Sitzung = Kommen bis Gehen.** Wer geht und innerhalb von zwei Stunden wieder kommt,
  hat in der Zeiterfassung eine neue Sitzung (die Lücke gilt dort als Pause des Arbeitstags).
  „da seit“ und „gearbeitet bisher“ zählen dann ab dem zweiten Kommen.
- **„Gehen vergessen?“** nach mehr als 11 h offener Sitzung oder wenn die Zeiterfassung selbst
  `GEHEN_VERGESSEN` meldet - nur ein Hinweis. Die Schwelle hat der Inhaber am 14.12.2026
  festgelegt (P34): § 3 ArbZG erlaubt höchstens 10 Stunden Arbeit am Tag, wer nach 11 Stunden
  noch eingestempelt ist, liegt auch mit 1 Stunde Pause darüber - das Gehen ist fast sicher
  vergessen.
- **Ohne Zuordnung:** Sitzungen ohne `externalRef` auf einen bekannten Mitarbeiter heißen
  „ohne Zuordnung“ mit den letzten vier Zeichen der ZE-Person, nie mit deren voller Kennung.
- **Zugriff:** wie alle Personaldaten nur der Inhaber mit persönlicher Sitzung, nicht an der
  PIN-Station.

## 8. Abgleich Plan ↔ Abrechnung ↔ Bank (umgesetzt mit TASK-071)

### 8.1 Drei Quellen

| Quelle         | Woher                                                                                                                                                                                                                                                           |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Plan**       | Schätzung aus Schichten, Vertragsstand, Regeln (Abschnitt 5/6)                                                                                                                                                                                                  |
| **Abrechnung** | Zahlen des Steuerberaters je Person und Monat (`payroll_statements`): erst von Hand, später Import                                                                                                                                                              |
| **Ist**        | Bankbuchungen aus hq (`finance/transactions`), Kategorien `personal/loehne`, `personal/sozialversicherung`, `steuern/lohnsteuer`, `personal/berufsgenossenschaft`; dazu **„bar ausgezahlt“** je Person und Monat (Box-DB) für alle, die nicht überwiesen werden |

### 8.2 Erfassen (Stufe 1: von Hand, umgesetzt mit TASK-070)

Im Reiter **Stunden & Lohn** zeigt „Abrechnung erfassen“ die Personen des gewählten Monats
und den Erfassungsstand. Die Erfassung führt am Handy schrittweise durch die Personen.
Gesamtbrutto, Netto und Auszahlung sind Pflicht. Die Felder folgen der Reihenfolge des
Gehaltszettels aus 4.5. Speichern ersetzt die Abrechnung der ausgewählten Person für diesen Monat.
Das Audit-Protokoll im Dialog zeigt „Abrechnung 01/2027 erfasst“, „geändert“ oder „gelöscht“,
mit Zeitpunkt und Person. Im gespeicherten Audit stehen als Änderungsdaten nur Personen-ID und
Monat.

Die API prüft Netto = Brutto − Steuern − SV-AN mit einer Toleranz von ± 1 €. Sie prüft außerdem
Auszahlung = Netto − beide Sachbezüge − sonstige Abzüge und die Summe der Arbeitgeberanteile
centgenau. Leer heißt „nicht ausgewiesen“, nie 0. Fehlen die Hauptgrößen, ist die jeweilige
Prüfung „nicht prüfbar“. Fehlen nur Einzelposten, meldet sie eine Abweichung nur, wenn kein
fehlender Posten sie erklären kann (z. B. Netto schon über Brutto − ausgewiesene Abzüge), sonst
„nicht prüfbar“ mit den Lücken. Wer einen Posten mit 0,00 € auf dem Zettel sieht, trägt 0 ein.
Hinweise lassen das Speichern zu.

**Import später:** DATEV-Lohnjournal oder Zahlungsliste als **CSV** mit gespeicherter
Spaltenzuordnung (zuerst), danach **PDF** über `pdftotext` (liegt auf der Box) mit einem Parser für
das Layout des Steuerberaters - erst, wenn ein echtes Beispiel vorliegt (lokal ansehen, die Tests
nutzen ein nachgebautes, erfundenes Beispiel). Personen werden über eine Zuordnung
„Personalnummer beim Steuerberater → Mitarbeiter“ verknüpft (in der Box gespeichert).

**„Bar oder anders ausgezahlt“:** In der Sicht „Abgleich“ je Person und Lohnmonat Betrag,
tatsächliches Auszahlungsdatum und optionalen Vermerk erfassen. Ohne Eintrag und ohne
zugeordnete Überweisung steht „Auszahlung fehlt“. Rest wartet auf P10.

### 8.3 Wie Lohnzahlungen auf dem Konto aussehen (Muster)

Der Abgleich muss mit diesen Mustern umgehen können (allgemein beschrieben; Beispiele in Tests
sind erfunden):

- **Netto je Person als eigene Überweisung**, Kategorie `personal/loehne`, Gegenseite = Name der
  Person, Verwendungszweck etwa „Lohn MM/JJJJ“ - teils in **„Abschlag“** (Monatsmitte) und
  **„Rest“** (Monatsende) geteilt, teils eine eigene **„Korrektur“** für einen früheren Monat. Der
  Monat im Verwendungszweck ist von Hand getippt und **kann falsch sein** - also über **Person +
  Buchungsdatum mit Toleranz** zuordnen, der Verwendungszweck ist nur ein Hinweis. Gesehen
  (03.12.2026): eine spätere „Korrektur“-Überweisung in Höhe eines vergessenen
  Sonntagszuschlags - der Abgleich muss solche Nachzahlungen dem **früheren** Monat zuordnen
  können (manuelle Zuordnung, 4.6), statt sie im Buchungsmonat als Abweichung zu zeigen.
- **Wer nicht überwiesen wird** (laut Inhaber wird kaum noch bar bezahlt, aber einige Minijobber
  erscheinen nicht als Überweisung auf dem Geschäftskonto - wie sie bezahlt werden, ist offen,
  P10), braucht je Person und Monat einen Eintrag **„bar ausgezahlt“** (Betrag, Datum) - sonst
  gibt es für ihn keine Ist-Seite.
- **Sozialversicherung** wird monatlich **je Krankenkasse** und von der **Minijob-Zentrale**
  (Knappschaft-Bahn-See) abgebucht - Summen, nicht je Person. **Erstattungen aus U1/U2** (AAG)
  kommen als **Gutschriften** in derselben Kategorie.
- **Lohnsteuer** geht je **Anmeldungszeitraum** an die Finanzkasse - monatlich, vierteljährlich
  oder jährlich, je nach Lohnsteuer des Vorjahres (§ 41a Abs. 2 EStG); fällig am 10. nach Ende
  des Zeitraums. Der Zeitraum ist eine Einstellung je Jahr (P11, Vorgabe vierteljährlich).
- **Berufsgenossenschaft** als jährlicher Vorschuss bzw. Bescheid - Vergleich nur im Jahr.

### 8.4 Was mit was verglichen wird

| Ebene                     | Plan (geschätzt)                                                                                     | Abrechnung (Steuerberater)          | Ist (Bank / bar)                                                                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **je Person und Monat**   | Auszahlung (`payoutCents`)                                                                           | Auszahlung (`payoutCents`)          | **Σ Überweisungen** an die Person (Abschlag + Rest, Korrekturen dem gemeinten Monat zugeordnet) **+ „bar ausgezahlt“**                     |
| **je Monat (Summe)**      | SV gesamt (AN + AG + Umlagen + Minijob-Abgaben)                                                      | dieselbe Summe aus den Abrechnungen | Σ Abbuchungen `personal/sozialversicherung` aller Kassen und der Minijob-Zentrale; **U1/U2-Erstattungen getrennt daneben**, nie verrechnet |
| **je Anmeldungszeitraum** | Σ LSt + Soli + KiSt (Minijob-Pauschsteuer geht an die Minijob-Zentrale, steckt also in der SV-Summe) | dieselbe Summe                      | Abbuchung `steuern/lohnsteuer` bis zum 10. nach Ende des Zeitraums (beim Quartal also im Folgequartal)                                     |
| **je Jahr**               | BG offen                                                                                             | offen                               | `personal/berufsgenossenschaft`                                                                                                            |

**Zuordnung Überweisung → Person und Monat** (Regeln einmal im Kern):

1. **Person:** eine Zuordnung „Gegenseite → Mitarbeiter“, beim ersten Mal vom Inhaber bestätigt
   (Vorschlag über Namensähnlichkeit mit dem Anzeigenamen), gespeichert in der **Box-DB** - nicht
   in hq. Unbekannte Gegenseiten in `personal/loehne` stehen als „nicht zugeordnet“ da.
2. **Monat:** Vorgabe ist der Monat, in dem die Buchung liegt (Abschlag Mitte M, Rest Ende M);
   Buchungen bis zum 5. zählen noch zum Vormonat, falls der Rest über ein Wochenende rutscht
   (Zahlungsfenster 6. M bis 5. M+1, P10). Ein „Lohn MM/JJJJ“ im Zweck erscheint als
   Hinweis. Eine Korrektur mit anderem Lohnmonat wird diesem Monat zugeordnet, wenn der
   Inhaber das bestätigt. Jede Zuordnung lässt sich von Hand ändern (Box-DB).
3. **Abschlag + Rest** einer Person im selben Fenster werden addiert.

**Plausibilitätsprüfungen** (Hinweise, nie Sperren):

- **„Beschäftigungsart passt nicht zur Auszahlung“:** Person steht als Minijob, bekommt aber
  regelmäßig mehr ausgezahlt, als bei der Minijob-Grenze netto möglich ist (oder eine Teilzeitkraft
  liegt dauerhaft unter der Grenze). „Regelmäßig“ heißt drei aufeinanderfolgende Monate mit
  belegter Auszahlung und derselben Beschäftigungsart. Die Netto-Grenze kommt aus dem
  Brutto-Netto-Rechner mit dem zum Lohnmonat gültigen Stand. Bekannte steuerfreie Zuschläge
  erhöhen die Vergleichsgrenze beim Minijob. Der Hinweis setzt die erforderlichen Merkmale
  voraus, einschließlich der Angabe zum Verdienst aus einem weiteren Minijob. Die Beschäftigungsart lässt sich mit dem Steuerberater prüfen.
- Person ohne zugeordnete Überweisung und ohne „bar oder anders ausgezahlt“ → „Auszahlung fehlt“.
- Auszahlung an eine Person ohne Schichten im Monat → „Zahlung ohne geplante Stunden“.
- Auszahlung der Abrechnung ≠ Σ Ist-Auszahlungen → Abweichung (Vorschuss, Pfändung, Korrektur?).

**Regeln für Abweichungen:**

- Schwellen (Vorgabe): Plan ↔ Abrechnung ab 2 % oder 10 € je Person und Monat; Abrechnung ↔ Ist
  ab 1 € je Person bzw. je Summe. Jede Markierung nennt mögliche Gründe (Einmalzahlung,
  Krankheit/Entgeltfortzahlung, Rückrechnung, Jahresausgleich, SV-Schätzung, Zahlung im anderen
  Monat, U1/U2-Erstattung) und lässt sich als „geklärt“ mit kurzem Vermerk abhaken (Vermerk nicht
  im Audit).
- **Beitragsmonat:** SV-Beiträge für Monat M sind am drittletzten Bankarbeitstag von M fällig
  (geschätzt, Korrektur im Folgemonat). Eine Abbuchung gehört zu dem Beitragsmonat, in dessen
  Fälligkeitsfenster sie liegt (drittletzter Bankarbeitstag ± 5 Tage, Vorgabe); eine Differenz,
  die sich im Nachbarmonat ausgleicht, wird als solche gezeigt. Bankarbeitstage sind Montag bis
  Freitag abzüglich der TARGET-Feiertage, der bundeseinheitlichen Feiertage sowie Heiligabend
  und Silvester. Gutschriften derselben Kategorie erscheinen als U1/U2-Erstattungen im
  Buchungsmonat, getrennt von den Abbuchungen und unabhängig von deren Fälligkeitsfenster.
- **Lohnsteuer:** Das Buchungsfenster umfasst den Kalendermonat nach dem Anmeldungszeitraum.
  Der Vergleich beginnt nach dem 10. dieses Monats. Im laufenden Buchungsmonat muss die
  Abdeckung bis zum Vortag reichen. Spätere Zahlungen innerhalb dieses Monats werden mitgezählt.
- **Jahresübersicht:** Die Balken zeigen geschätzte, abgerechnete und zugeordnete Ist-Auszahlungen.
  Bei Lücken sind die bekannten Beträge als Teilsummen mit der Anzahl der Monate gekennzeichnet.
  Für die Berufsgenossenschaft erscheinen die Buchungen des Kalenderjahres als Ist und der
  Plan bleibt offen.
- **Fehlende Daten:** Ohne Abrechnung steht „Abrechnung fehlt“. Ohne zugeordnete Auszahlung
  bleibt Abrechnung ↔ Ist offen. Plan ↔ Abrechnung vergleicht die beiden Beträge, sobald sie
  vorliegen. Der Bankvergleich braucht die Buchungsdateien und einen durch `period.from` und
  `period.to` belegten Zeitraum. Lücken im Zahlungsfenster erscheinen als unvollständige
  Bankdaten. Beträge aus vorliegenden Buchungen und erfasste andere Auszahlungen bleiben
  sichtbar. Für SV- und Lohnsteuersummen zählen auch Beschäftigte ohne geplante Schichten,
  etwa bei bezahltem Urlaub mit offenem Stundenlohn. Fehlt bei ihnen eine Abrechnung oder
  ein erforderlicher Einzelposten, bleibt die Gesamtsumme offen.

### 8.5 Monatliche Stundenmeldung an den Steuerberater (umgesetzt mit TASK-076)

Im Reiter **„Stunden & Lohn“** öffnet **„Stundenmeldung“** die Vorschau für den gewählten
Monat über alle Bereiche. Die Meldung umfasst die Beschäftigten des Monats. Arbeit von
Gesellschaftern und Partnern außerhalb eines Beschäftigungsverhältnisses bleibt außen vor
(Beschäftigungsart „Inhaber (unbezahlt)“, 4.10).
Bei Personen ohne Schichten steht „keine Schichten geplant“. Damit die Backstube in der
Meldung Stunden hat, müssen ihre Schichten im Dienstplan stehen. Bei deaktivierten Personen ohne
Austrittsdatum begrenzt das Deaktivierungsdatum aus dem Audit den Zeitraum. Fehlt auch dieses
Datum, belegt eine Schicht oder gemeldete Abwesenheit die Zugehörigkeit zum Monat.

- Die Meldung enthält Grundstunden nach Pause, Nachtstunden 25 % und 40 %, Sonntagsstunden
  50 %, Feiertagsstunden 125 % und 150 %, Frühstück sowie Urlaubs- und „Abwesend“-Tage.
  Die Stunde zählt an ihrem Kalendertag. Nacht kann zu Sonntag oder Feiertag hinzukommen.
  Feiertag hat Vorrang vor Sonntag. Für den Teil von 00:00 bis 04:00 Uhr bei Beginn vor
  Mitternacht und die Verlängerung des Sonn- und Feiertagsfensters gelten die Regeln aus
  Abschnitt 5.2. Die Meldung führt keine Geldbeträge.
- Für die 25-%-Stunden gilt je Kalendertag das Nachtfenster aus dem Zuschlagsprofil des
  gültigen Vertragsstands einschließlich der Bedingung „Nur bei Beginn vor 0 Uhr“, ohne
  Profil 20:00–06:00 Uhr. Hat ein zugewiesenes Profil an
  einem Arbeitstag noch kein gültiges Nachtfenster, bleiben die 25-%-Stunden offen.
  Zeiten im 40-%-Fenster sind aus den 25-%-Stunden herausgerechnet. Die Vorschau und der
  Druck nennen die verwendeten Fenster.
- Die Quelle lautet „aus dem Dienstplan (Plan)“ mit dem Hinweis „Pause in der Schichtmitte
  angenommen“. Der Kern nutzt die Abschnitte aus TASK-059 und TASK-075. Ergebnisse aus
  abgeschlossenen Ist-Monaten stehen in der Lohnschätzung (TASK-074).
- „Frühstück: ja“ bedeutet, dass es an mindestens einem Beschäftigungstag im Monat im
  gültigen Vertragsstand vereinbart war. Bei einer Lücke in den Vertragsständen bleibt
  die Angabe offen, wenn für keinen Tag ein Frühstück vereinbart ist. Urlaub und
  „abwesend“ zählen im Monatsfenster mit den Tagesgewichten aus dem Dienstplan, einschließlich
  halber Tage. Sind an einem Kalendertag Arbeitsminuten geplant, zählen für diesen Tag
  die Schichtstunden. Die Vorschau zeigt Konflikte mit eingetragenem Urlaub oder
  „abwesend“. Die Meldung enthält keine Krankheitsdaten.
- Eine Schicht mit mehr als zwei Arbeitsstunden im ArbZG-Fenster 22:00–05:00 Uhr löst
  die Aufforderung aus, die Regelmäßigkeit zu prüfen. Bei mehreren solchen Schichten
  zeigt die Meldung den Hinweis „Nachtarbeitnehmer haben nach § 6 Abs. 5 ArbZG Anspruch
  auf einen Zuschlag oder bezahlte freie Tage.“ Beide Hinweise erscheinen auch ohne Zuschlagsprofil.
- Der Inhaber prüft und bestätigt die Fassung in der Vorschau. Die SQLite speichert Monat,
  Zeitpunkt, Benutzer-ID und Prüfsumme. Änderungen an den Meldungswerten oder an den
  Schichten des Monats führen zu „geändert seit Bestätigung“, auch bei gleichen Monatssummen.
  Eine Schicht über einen Monatswechsel zählt zur Prüfsumme beider Monate, sofern sie in
  beiden Monaten Arbeitsminuten hat. Der Inhaber kann die neue Fassung bestätigen.
- „Drucken / als PDF speichern“ öffnet ein eigenes Druckdokument mit Monatskopf,
  Status und Fußzeile. PDF-Dateien entstehen über den Druckdialog des Browsers.
  Der CSV-Download aus der Vorschau prüft deren Prüfsumme. Hat sich die Fassung
  inzwischen geändert, lädt die Vorschau neu. Die CSV enthält eine Zeile je Person
  für Excel. Beide Ausgaben sind schon während der Prüfung verfügbar. Für die
  Weitergabe zuerst die Meldung bestätigen.

## 9. Ist-Stunden aus der Zeiterfassung (umgesetzt mit TASK-074)

- **Pflicht zur Arbeitszeiterfassung:** Nach dem BAG (13.09.2022, 1 ABR 22/21) müssen Arbeitgeber
  Beginn, Ende und Dauer der **tatsächlichen** Arbeitszeit aller Beschäftigten erfassen (§ 3 Abs. 2
  Nr. 1 ArbSchG, EuGH C-55/18); die Form ist derzeit frei. Zusätzlich: § 17 MiLoG für geringfügig
  Beschäftigte (und bestimmte Branchen) - Beginn, Ende, Dauer spätestens am siebten Tag nach der
  Arbeit, zwei Jahre aufbewahren; § 16 Abs. 2 ArbZG - Arbeitszeit über die werktägliche Grenze
  hinaus aufzeichnen, mindestens zwei Jahre aufbewahren. Der Dienstplan (Plan) ist keine Erfassung
  der tatsächlichen Zeit.
- **Erfassung in einem eigenen Projekt (Entscheidung 04.12.2026):** Gestempelt wird nicht in der
  Verwaltung, sondern in der eigenständigen **Zeiterfassung** (`../zeiterfassung`: eigener Pi mit
  RFID-Station und Handy-Web-App im WLAN, dort ADR 0001). Ein Deploy der Verwaltung hält die
  Stempeluhr so nie an. Korrekturen (mit Grund), Warnungen (ArbZG) und der Monatsabschluss
  passieren dort. Keine Stations-Route und kein Nachtrag in der Verwaltung.
- **Anbindung über Vertrag v1** (`../zeiterfassung/docs/integration/contract-v1.md`, Version
  `1.0.0`, umgesetzt 05.12.2026): Die Verwaltung **zieht** alle 10 Minuten neue/geänderte
  Arbeitssitzungen per Cursor (`GET /time-entries?since=…`, `Authorization: Bearer ze_int_…`,
  Token nur in `.env` der Box, angelegt vom Inhaber in seiner Sitzung in der Zeiterfassung, Scopes
  `time-entries:read` und `months:read`) und bei Bedarf Monatsstand und Monatssummen
  (`months/{JJJJ-MM}/status|summary`).
  - **Hülle** wie in `bakery-api`: Erfolg `{ success: true, schema, coverage, data }`, bei Listen
    mit `nextCursor`/`hasMore`; Fehler `{ success: false, error, message }` mit den Codes
    `unauthorized`, `forbidden`, `not_found`, `bad_request`, `invalid_cursor`, `rate_limited`,
    `internal`. Nur `invalid_cursor` setzt den Cursor zurück. `not_found` heißt nur „unbekannter
    Pfad“; ein Monat ohne Daten antwortet `200` mit `status: "no-data"`. Zugriff nur aus dem in
    der Zeiterfassung freigegebenen Netz (`ZE_INTEGRATION_ALLOWED_CIDRS`, sonst `403`).
  - **Version:** `schema` trägt die Hauptversion (`…/v1`); Zusatzfelder werden ignoriert, eine
    unbekannte Hauptversion wird abgelehnt (keine Daten übernommen).
  - **`coverage`** (`{ from, to }` oder `null`, in jeder Erfolgsantwort außer `/health`) nennt die Tage, für die
    die Zeiterfassung Daten hat. Ist die Zeiterfassung nicht eingerichtet oder nicht erreichbar,
    meldet sie `coverage: null` oder liegt ein Tag außerhalb von `coverage`, zeigt die Verwaltung
    `no-data` / „offen“. Abgeschlossene Monatswerte können bei einem vorübergehenden Ausfall aus
    einem gespeicherten Schnappschuss kommen. TASK-073 (umgesetzt 09.12.2026: Lesekopie, `GET /api/dienstplan/zeiterfassung/status` und
    `…/ist?monat=`, Statuszeile in „Stunden & Lohn“; Einrichtung im Runbook §3.6).
- **Ist statt Plan:** Ist ein Monat in der Zeiterfassung abgeschlossen, rechnet die Lohnschätzung
  mit den Ist-Minuten je Zuschlagsfenster aus der Monatssumme, sofern der Beschäftigungszeitraum
  im Monat ganz abgedeckt ist. Bei einer geplanten Schicht oder erfassten Sitzung über
  die Monatsgrenze bleibt die Lohnschätzung auf Planbasis. „Stunden & Lohn“ zeigt Plan ↔ Ist. Sätze und
  Prozente bleiben in der Verwaltung. Bucket-Ids und Fenster stehen im Vertrag §4 (`estg_night_25`
  20-6, `estg_night_40` 0-4 bei Beginn vor 0 Uhr, `estg_sunday_50`, `estg_holiday_125`,
  `estg_holiday_150`, `arbzg_night` 22-5); Abwesenheit kommt als `urlaub`, `feiertag`,
  `sonstiges_bezahlt`. Diese drei Gutschriften bestimmen die bezahlte Abwesenheit im Ist-Lohn.
  Das Soll basiert auf den tageweisen Vertragsständen der Verwaltung. Für den Vergleich mit
  der Zeiterfassung zählt das vertragliche Soll vor Abwesenheitsgutschriften einschließlich
  bezahlter Feiertage. Die Tageswerte werden als Brüche addiert und die Summe wird einmal gerundet.
  Der Ist-Lohn verrechnet die gelieferten Gutschriften gegen dieses Soll und bezahlt die
  Abwesenheitsminuten ohne §-3b-Zuschlag. Abweichungen beim Soll oder Saldo
  stehen bei vollständiger Abdeckung auch im offenen Monat im Personendetail. Ist der Monat
  offen, bleiben Schätzung und Zuschläge auf Planbasis.
  Vollständige Ist-Minuten sind dann vorläufig. Ist `worked` wegen offener Tage leer, bleibt
  die Ist-Summe offen und die Ansicht nennt die Zahl der Tage. Liegt kein Personenwert vor,
  steht „Keine Ist-Daten“.
- **Schnappschuss:** Ein erfolgreicher Abschluss liegt bereinigt in `ze_month_snapshots`.
  Eine neue Prüfsumme nach erneutem Abschluss erzeugt einen neuen Schnappschuss und ein Audit
  mit Monat und Meldung. Bei einem vorübergehenden Ausfall gilt der letzte gespeicherte Abschluss
  weiter, solange die Zeiterfassung keine Wiederöffnung oder geänderte Prüfsumme bestätigt.
  Ein gültiger Monatsstatus oder eine gültige Monatssumme reicht zur Sperre des alten
  Abschlusses aus. Abgelaufene Schnappschüsse werden beim Start, beim Lesen und täglich
  lokal gelöscht. Die tägliche Bereinigung läuft auch ohne Zeiterfassungskonfiguration.
  Lieferte der Token separate Krankheitsminuten, werden diese und der daraus rückrechenbare
  Quellsaldo verworfen. Die Statuszeile meldet die zu weit
  gefasste Berechtigung auch aus dem Schnappschuss.
- **Zuordnung der Beträge (P29):** Ein Ist-Bucket wird nur bewertet, wenn der vertragliche Satz,
  die Zuschlagsbasis und die Zuordnung zum Fenster über die abgedeckten Beschäftigungstage
  eindeutig sind. Die Summe eines Monats enthält keine Zuschlags- oder Abwesenheitsminuten je
  Datum. Bei einem Satzwechsel bleiben davon abhängige Beträge offen. Plan verwendet seine
  Tagesstände weiter. Für die Übersicht ist Δ Lohn die Differenz der geschätzten Bruttobeträge.
- **Personalstamm (offen, P17):** Wer die Mitarbeiterliste führt, entscheidet der Inhaber.
  _Vorschlag (offen):_ die Verwaltung ist führend; die Zeiterfassung holt die Liste optional über
  einen Endpunkt `bakery-personal/v1` mit Maschinen-Token und zeigt Neues/Geändertes nur als
  **Vorschlag**, den der Inhaber dort annimmt. Bis dahin führt die Zeiterfassung ihre eigene
  Liste, die Zuordnung `externalRef` trägt der Inhaber dort von Hand ein.
- **Mitarbeitende** sehen ihre eigenen Zeiten in der Zeiterfassung (Auskunftsrecht), nie Löhne
  anderer.
- **Vorher:** Information der Beschäftigten (Art. 13 DSGVO); falls es einen Betriebsrat gibt,
  ist die Zeiterfassung mitbestimmungspflichtig (§ 87 Abs. 1 Nr. 6 BetrVG). Aufbewahrung zwei
  Jahre, danach löschen (Vorgabe, auch für die Lesekopie).

## 10. Datenschutz und Zugriff

- **Wer:** nur `inhaber` mit persönlicher Sitzung (`requireRole('inhaber')` +
  `requirePersonalSession`, Seiten in `PERSONAL_ONLY_ROUTES`). Keine andere Rolle, keine
  PIN-Station, kein Steuerberater-Zugang (P20). **Möglicherweise später** (P20, 04.12.2026): eine
  Büro-Mitarbeiterin hat Personalaufgaben übernommen (Verträge, Lohnfragen mit dem Steuerberater).
  Soll sie Lohndaten sehen, braucht es eine **eigene Berechtigung** statt „nur Inhaber“ - z. B. eine
  Rolle `personal` oder ein Merkmal je Benutzer („darf Lohndaten sehen“), zentral in `ROLE_ACCESS`
  und in der API geprüft, immer mit persönlicher Sitzung und mit Audit. Der Inhaber entscheidet;
  bis dahin bleibt es bei „nur Inhaber“. Gestempelt wird nicht in der Verwaltung, sondern in der
  eigenständigen Zeiterfassung (Abschnitt 9); die Verwaltung liest Ist-Zeiten nur.
- **Wo:** Vertragsstände, Löhne, Merkmale, Abrechnungszahlen, Barauszahlungen, die Zuordnung
  „Gegenseite → Mitarbeiter“ und Ist-Zeiten nur in der SQLite der Box. Die Bankbuchungen selbst
  bleiben, wo sie sind (hq, privat); die App liest sie nur.
  **Nie in `hq`** (D13), nie im Repo, nie in Telegram oder bei den Agenten (Anna/Robin), nie in
  Logs (Request-Bodies dieser Routen werden nicht geloggt). Die Beratung (TASK-046) bekommt
  höchstens Monatssummen der Personalkosten, nie Werte je Person.
- **Antworten** mit `Cache-Control: no-store`; keine Werte in URLs (nur `monat`, `id`).
- **Audit:** wer, wann, was für eine Änderung („Steuermerkmale ab 01.01.2027 geändert“,
  „Abrechnung 01/2027 erfasst“, „Grundlohn ab … angelegt“) - **nie Beträge, Prozentsätze,
  Steuerklassen oder Notizen**.
- **Sicherung:** Die Box-Datenbank landet im restic-Backup (verschlüsselt); das Runbook nennt das,
  sobald Lohnzahlen in der DB liegen.
- **Pi:** Die App läuft auf dem Pi der Agenten. Wer dort als `robot` arbeitet (auch die Agenten
  mit sudo), könnte die Datenbank technisch lesen - dieselbe Lage wie beim Bank-PIN, die der
  Inhaber am 29.11.2026 akzeptiert hat. **Für Lohndaten akzeptiert** (P15, 03.12.2026); die
  Agenten fassen die Daten trotzdem nicht an (Skill-Regel).
- **Ausgeschiedene:** bleiben deaktiviert; Löschung der Lohndaten auf Wunsch nach Ablauf einer
  Frist (P16). Die offizielle Aufbewahrung (Lohnkonto) liegt beim Steuerberater.
- **Transparenz:** Die Beschäftigten werden informiert, dass ihre Lohn- und Arbeitszeitdaten zur
  Prüfung in der Verwaltung verarbeitet werden (Art. 13 DSGVO; P17).

## 11. Stufen und Aufgaben

Jede Aufgabe ist klein (S = bis ein Tag, M = zwei bis drei Tage), einzeln testbar und ein PR.

| Stufe             | Aufgabe                                                     | Größe | hängt ab von |
| ----------------- | ----------------------------------------------------------- | ----- | ------------ |
| **A Fundament**   | TASK-056 Vertragsstände mit „gültig ab“ (DB, Kern, API)     | M     | -            |
|                   | TASK-057 Vertragsstände im Profil                           | S     | 056, 055     |
| **B Lohnmodell**  | TASK-058 Grundlohn-Tabelle und Verantwortungsstufen         | M     | 056          |
|                   | TASK-059 Zuschlagsregeln und Zeitfenster aus Schichten      | M     | 056          |
|                   | TASK-060 Sachbezug je Vertragsstand                         | S     | 056          |
| **C Rechenkern**  | TASK-061 Lohn-Parameter 2026/2027 und Sozialversicherung    | M     | -            |
|                   | TASK-062 Lohnsteuer nach PAP 2026 (umgesetzt)               | M     | -            |
|                   | TASK-063 Lohnsteuer nach PAP 2027                           | S     | 062          |
|                   | TASK-064 Steuer- und SV-Merkmale je Person                  | M     | 056          |
|                   | TASK-065 Lohnschätzung je Person und Monat (API)            | M     | 058-062, 064 |
| **D Ansichten**   | TASK-066 Lohnübersicht im Reiter „Stunden & Lohn“           | M     | 065, 055     |
|                   | TASK-067 Lohn-Detail je Person und Lohnvorschau (Druck)     | M     | 066          |
|                   | TASK-068 Brutto↔Netto-Rechner                               | M     | 065          |
|                   | TASK-069 Szenarien                                          | M     | 068, 057     |
| **E Abgleich**    | TASK-070 Abrechnung des Steuerberaters von Hand erfassen    | M     | 055          |
|                   | TASK-071 Abgleich Plan ↔ Abrechnung ↔ Bank                  | M     | 065, 070     |
|                   | TASK-072 Import Lohnjournal (CSV, dann PDF)                 | M     | 070, P8      |
| **F Ist-Stunden** | TASK-073 Zeiterfassung anbinden (umgesetzt)                 | M     | ZE v1        |
|                   | TASK-074 Ist aus der Zeiterfassung statt Plan, Plan ↔ Ist   | M     | 073, 065     |
|                   | TASK-076 Monatliche Stundenmeldung an den Steuerberater     | M     | 059          |
|                   | TASK-090 „Wer ist da“ aus der Zeiterfassung (umgesetzt)     | S     | 073          |
| **Mitternacht**   | TASK-075 Schichten über Mitternacht (Schichtteil umgesetzt) | M     | P4           |

**Reihenfolge (entschieden 03.12.2026, P19):** A → C (061, 062 parallel zu A möglich) → TASK-070 früh (die echten
Abrechnungen prüfen den Rechenkern, bevor Ansichten gebaut werden) → B → 065 → D → 071 → 072 → F.
TASK-063 wartet auf den endgültigen PAP 2027 samt XML. Bis dahin bleibt die Lohnsteuer 2027
„offen“, Brutto, SV und Arbeitgeberkosten sind separat verfügbar (Abschnitt 3.1).
TASK-075: der Schichtteil (Schichten über Mitternacht, jede Minute an ihrem Kalendertag) ist
vorgezogen und gebaut (12/2026, Nachtschichten ab Januar 2027 vor 0 Uhr). TASK-059 nutzt
`shiftWorkIntervals` für Zeitfenster und Zuschläge über beide Tage.

**Ergänzung 04.12.2026 - Stundenmeldung zuerst:** TASK-076 bringt sofort etwas (fehlende
Zuschläge, Abschnitt 8.5) und kommt deshalb direkt nach TASK-059, **vor** dem großen Rechenkern:
TASK-059 ist umgesetzt und verwendet den Stundensatz aus TASK-058. TASK-076 kann die
Plan-Buckets aus diesem Kern verwenden. Voraussetzung für die Meldung sind geplante Schichten
der Backstube.

## 12. Nicht-Ziele

Keine offizielle Abrechnung, keine Meldungen (DEÜV, Beitragsnachweis, Lohnsteuer-Anmeldung,
Sofortmeldung), kein ELStAM-Abruf, keine Lohnüberweisung, keine Pfändung, keine betriebliche
Altersversorgung, kein Kurzarbeitergeld, keine Entgeltfortzahlung im Krankheitsfall (es gibt
keine Krankheitsdaten), keine Ausbildungsvergütung in Stufe 1 (P1), keine Ansicht für
Mitarbeitende außer später den eigenen Zeiten.
