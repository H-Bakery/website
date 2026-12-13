# Finanzen, Jahresabschluss und Tagesziel-Ampel

`/admin/finance` zeigt Bankumsätze aus dem privaten `hq`-Repo (`hq/data/finance/finance-summary.json`,
`schema_version` 1) als Monatsreihe und Kostenstruktur; `/admin/finance/jahr` und
`/admin/finance/monat/[JJJJ-MM]` daraus den Jahresabschluss (vorläufig) und die Monatsanalyse;
`/admin/finance/buchungen` die einzelnen Bankbuchungen (`hq/data/finance/transactions/JJJJ-MM.json`);
`/admin/finance/konten` die Kontostände und die Bewegungen je Konto (`hq/data/finance/balances.json`);
`/admin/finance/kennzahlen` Personalkosten- und Wareneinsatzquote je Monat;
`/admin/finance/tagesziel` den Break-even als Tagesziel je Wochentag mit Ampel, rückblickend aus den
Kassenberichten ([kassenberichte.md](kassenberichte.md)).

Mit persönlicher Inhaber-Anmeldung führt **Menü › Finanzen** zu den Reitern **Übersicht**,
**Buchungen**, **Konten**, **Belege**, **Monat**, **Jahr**, **Kennzahlen** und **Tagesziel**. Die Reiter stehen auch auf den
Detailseiten für Buchungen, Belege und einzelne Monate. Die Tabulatortaste erreicht jeden Link.
Am Handy lässt sich die Liste waagrecht scrollen. Beim Öffnen einer Seite rückt der aktive Reiter
ins Sichtfeld und ist unterstrichen. Beim Drucken werden die Reiter ausgeblendet.

**Code:** Sanitizer/Formeln `apps/bakery-api/src/services/finance.core.js` · Jahr/Monat
`apps/bakery-api/src/services/finance-report.core.js` · Kennzahlen
`apps/bakery-api/src/services/kennzahlen.core.js` · Tagesziel
`apps/bakery-api/src/services/targets.core.js` · Routen `src/routes/finance.routes.js`,
`src/routes/targets.routes.js` (bis B12 `*.mock.js`, eingehängt über `hq-data.routes.ts`) ·
Management-App
`src/lib/financeApi.ts`, `src/lib/targetsApi.ts`, `app/admin/finance/FinanceClient.tsx`,
`app/admin/finance/tagesziel/TagesZielClient.tsx`, `components/targets/{TargetsTile,TargetStatusChip}.tsx`,
`app/admin/finance/{jahr,monat,kennzahlen}/**`, `src/lib/kennzahlenTypes.ts`, `components/finance/{FinanceCharts,FinancePrint,FinanceReportParts}.tsx`,
`src/lib/{financeTypes,financeCharts}.ts`, `app/admin/finance/buchungen/**` (Core
`apps/bakery-api/src/services/finance-transactions.core.js`).
API-Details: [`docs/api/hq-data.md`](../api/hq-data.md).

**Dieses Repo ist öffentlich, `hq` nicht.** Keine echten Beträge, IBANs oder Namen in Code, Tests,
Fixtures, Snapshots, Screenshots oder Commit-Messages.

## Finanzdaten (`/admin/finance`)

- **Nur das bereinigte Aggregat verlässt einen Server.** Der Sanitizer in `finance.core.js`
  (`sanitizeSummary`, über `parseSummary`) ist eine _Whitelist_: `accounts` (IBANs) und
  `top_counterparties` (Klarnamen) fallen komplett weg, `uncategorized` behält nur `count`/`amount`.
  Ein neues Feld im Export ist unsichtbar, bis es dort bewusst freigegeben wird.
- **Formeln genau einmal:** Der Core trägt auch Monatsreihe, Kostenstruktur und die Invariante
  `Einnahmen + Ausgaben + Neutral = Kontoveränderung` (`checkInvariant`).
- **Kein Fallback auf Beispieldaten.** Fehlt `hq` (CI), fehlt die Datei oder stimmt die
  `schema_version` nicht, antwortet der Server mit `status: 'no-data'` und loggt das; die Seite zeigt
  „Keine Finanzdaten vorhanden“. `HQ_FINANCE_DIR` überschreibt den Pfad `<website>/../hq/data/finance`.
- **Cashflow-Sicht nach Buchungsdatum, keine GuV** - der Hinweis steht bewusst in der Oberfläche.
  Nicht zugeordnete Buchungen sind gewollt und ein Info-Hinweis, keine Warnung.
- **Endpunkte:** `GET /api/finance/summary`, `GET /api/finance/months?from=&to=`. Fehler (401/403)
  als JSON mit `message` und `error`.
- **Rechte:** nur `inhaber` **mit Passwort-Sitzung** (`requireRole('inhaber')` plus
  `requirePersonalSession`, B3-Anmeldung); ohne Token 401, mit falscher Rolle oder an der
  PIN-Station 403 (`personal_session_required`). Die App zeigt dann „An der PIN-Station nicht
  verfügbar – bitte am Büro-PC oder eigenen Gerät mit Passwort anmelden.“
  (`PERSONAL_SESSION_HINT` in `financeApi.ts`). Der Hinweis enthält keinen Anmelde-Link.
- `apps/bakery-management/src/lib/finance.ts` ist ein serverseitiger Loader, der denselben Core per
  `require` mit `// nx-ignore-next-line` und `eslint-disable-line` lädt. **Beide Marker müssen an
  genau dieser Stelle bleiben**, sonst hängt `bakery-management` im Nx-Graph an `bakery-api` und
  `nx build` baut erst die API. (Die Finanzseite selbst liest über `financeApi.ts` die
  rollengeschützte API; den Loader importiert derzeit nur seine Spec.)

## Jahresabschluss (vorläufig) und Monatsanalyse (`/admin/finance/jahr`, `/admin/finance/monat`)

Aus derselben bereinigten `finance-summary.json` plus den Monatssummen der Kasse (Tagesberichte aus
`HQ_REPORTS_DIR`): `GET /api/finance/year[/:year]` (ohne Jahr das jüngste mit Bankdaten) und
`GET /api/finance/month[/:month]` (ohne Monat der jüngste vollständige), Rechte wie
`/api/finance/summary`, ungültige Eingabe 400 `validation`. Gerechnet wird **nur** in
`finance-report.core.js`; die Seiten zeigen an, auch die Hinweistexte (`notes`) kommen vom Server.

- **„Vorläufig“ ist ein Status, kein Etikett:** `final` nur, wenn die Bankdaten das ganze Jahr
  abdecken; `provisional` für ein laufendes Jahr, mit Hochrechnung (Ist + Vorjahresmonat, sonst Ø der
  letzten 12 vollständigen Monate, der laufende Monat anteilig nach Tagen); `incomplete`, wenn die
  Bankdaten erst im Jahr beginnen - dann **keine** Hochrechnung. Es bleibt eine Cashflow-Sicht
  (Zuflussprinzip), kein steuerlicher Abschluss; was fehlt (AfA, Bestand, offene Rechnungen,
  Barausgaben aus der Kasse, Kosten über das Verrechnungskonto), steht in `notes`.
- **Fehlende Daten sind offen, nicht 0:** ein Monat ohne Bankdaten (`coverage: 'missing'`) steht als
  „keine Bankdaten“ da und fehlt im Diagramm; ein Monat ohne Kassenberichte hat kein `kasse`.
- **Nur vollständige Monate zählen in Durchschnitten** (`monthCoverage` gegen `period`). Ein
  angebrochener Monat hat keine Vergleiche (`comparison.*`, `average`, `diff` sind `null`,
  `highlights_reason: 'partial'`). Dieselbe Regel gilt für das Kostenfenster des Tagesziels
  (`lastMonths` in `targets.core.js`).
- **Auffälligkeiten** messen Ausgaben am **Abfluss** (`expense`), nicht am Netto - sonst sähe eine
  Steuererstattung wie eine neue Ausgabe aus. Schwellen (1,5 × Ø und ≥ 300 €, „fehlt“ nur bei
  regelmäßigen Posten) im Kopf von `highlightsOf`; erst ab 6 Vergleichsmonaten.
- **Kassenabgleich** (Kasse bar + Karte gegen Bareinzahlungen + Kartenabrechnungen) nur über
  Monate, in denen **Bank und Kasse** vollständig sind - Jahr (`reconciliation.months/from/to`)
  wie Monat (`reconciliation: null`). Die Kasse ist vollständig, wenn an jedem Öffnungstag ein
  Bericht vorliegt (`kasseCoverage` in `finance-report.core.js`, gezählt bis gestern - heute
  nur, wenn sein Bericht schon da ist):

  - Öffnungstage aus `kalender.core` `dayKind` mit den Backzettel-Stammdaten (Wochenplan +
    `kalender.yaml`); `finance.routes.js` bekommt sie als `calendarConfig` von
    `hq-data.routes.ts` (eigene Backzettel-Quelle, wie `app.ts` sie lädt). Ein Tag **mit** Bericht
    zählt immer als Öffnungstag.
  - Jahr ohne Eintrag in `kalender.yaml`: Wochenplan; ein gesetzlicher Feiertag ohne Bericht fehlt
    nicht (ob offen war, weiß niemand) - mit Bericht zählt er. Nie ein erfundener Schließtag.
  - Der laufende Monat ist nie vollständig. Ohne gültigen Wochenplan oder Kalender ist **kein**
    Monat vollständig (`open_days: null`), und `notes` sagt es.
  - Das `kasse` eines Monats trägt `open_days`, `report_days`, `complete` und `note`
    („Kasse unvollständig: 8 von 26 Öffnungstagen“). Der Jahresabschluss zeigt `note` unter
    „Kasse-Umsatz“, die Monatsanalyse den Hinweis `kasse_incomplete` (mit Datenbeginn oder
    fehlenden Tagen) statt Differenz und Warnung.

  Bekannte Kleinigkeit: die Kasse zählt Bons „ohne Zahlung“ mit Betrag zum Umsatz, der
  Kassenabschluss nicht.

- **Diagramme** (`FinanceCharts.tsx`, Daten nur umgeordnet in `financeCharts.ts`): Jahr im Verlauf,
  Ergebnis seit Jahresbeginn, Einnahmen nach Herkunft, Ausgaben nach Posten (Monat mit Ø-Strich),
  Verlauf der letzten 13 Monate (`trend`). Hochrechnung und aufgelaufenes Ergebnis liefert der
  Server (`projection.basis[]`, `months[].cumulative_result`). Geschätzte Anteile schraffiert, offene
  Monate gestrichelt mit `*`. Klick auf einen Monat öffnet die Monatsanalyse.
- **Druckfassung ist ein eigenes Dokument** (`JahresabschlussPrint.tsx`, `MonatsanalysePrint.tsx`
  aus den Bausteinen in `FinancePrint.tsx`): Seite 1 Übersicht (Stempel „Vorläufig“/„Unvollständig“,
  Kennzahlen, Diagramme), ab Seite 2 nummerierte Tabellen, Fußzeile „Bäckerei Heusser · … · Seite X
  von Y“ über `@page`-Randboxen (Chrome; Safari druckt ohne). Nicht zurückbauen: das Druckdokument
  ist **immer im DOM** (auf dem Bildschirm versteckt - erst in `beforeprint` montiert, hängte Chrome
  eine leere Seite an); Druck-Diagramme mit fester Breite (`PRINT_CHART_WIDTH`); Breiten in `sx`
  als Pixel-String (`px()`), weil MUI Zahlen ≤ 1 als Prozent liest. Prüfen mit `page.pdf()`, echte
  Zahlen nur lokal.

## Buchungen (`/admin/finance/buchungen`, `/admin/finance/buchungen/[id]`)

Liste der einzelnen Umsätze eines Monats (Tabelle, am Handy Karten) mit Monatswahl, Suche (Name,
Verwendungszweck, Betrag - „12,50“ und „12.50“), Kategorie, Konto und Richtung (Eingänge/Ausgänge).
Die Filter stehen in der Adresse (`?monat=&kategorie=&konto=&richtung=ein|aus&suche=`). Die Detailseite zeigt
eine Buchung mit Zuordnung und den neuesten zehn weiteren Buchungen derselben Gegenseite.
Weiterer Ausbau (Rechnungen verknüpfen, Kategorien in der App setzen):
[`docs/finanzen-buchungen.md`](../finanzen-buchungen.md).

- **Bewusste Ausnahme von „nur das Aggregat“.** Einzelbuchungen tragen Klarnamen und
  Verwendungszwecke (auch Löhne). Sie gehen nur an den Inhaber mit Passwort-Sitzung (dieselbe Wache
  wie alle Finanz-Endpunkte) und nur durch die Whitelist `sanitizeTransaction` in
  `finance-transactions.core.js`: IBAN der Gegenseite **maskiert** (`DE•• •••• 1234`), BIC,
  Mandatsreferenz, Gläubiger-ID, End-to-End-Referenz, eigenes Konto und Quelldatei fallen weg. Vom
  Quellpfad bleibt nur der Ordner unter `bank/` als `account_key` (`ksk` → „Sparkasse“/SPK,
  `bank1saar` → „Bank 1 Saar“/B1S, unbekannte Ordner mit ihrem Namen); die Liste zeigt es als
  Abzeichen neben dem Datum, die Detailseite als „Eigenes Konto“. Ein
  neues Feld im Export bleibt unsichtbar, bis es dort freigegeben wird. Antworten mit
  `Cache-Control: no-store`.
- **Gerechnet wird nur im Core:** Summen (gefiltert und Monat), Kategorien der Auswahl, Sortierung
  (neueste zuerst, am selben Tag größere Beträge zuerst), Filter. Die Seite zeigt nur an.
- **Kategorie** kommt aus den Regeln in hq (`config/categories.json`, `import_bank_csv.py`); Name
  und Topf (`einnahme|ausgabe|neutral|offen`) aus `finance-summary.json`. Eine Kategorie ohne
  Bezeichnung zählt als „offen“. Ändern geht heute nur in hq.
- **Fehlende Daten:** kein `transactions/` → `status: 'no-data'`; ein Monat ohne Datei → leere
  Liste mit `available: false`; Zeilen ohne ID, Datum oder Betrag werden verworfen (`skipped`),
  eine kaputte Monatsdatei wird geloggt und fehlt. Nie Beispielwerte.
- **IDs** sind die 16-stelligen Hex-IDs aus `import_bank_csv.py` (stabil über Re-Importe desselben
  Auszugs). Wird ein Auszug neu eingelesen und eine ID ändert sich, zeigt die Detailseite „Diese
  Buchung gibt es nicht“ mit Weg zurück zur Liste.

Der [Lohnabgleich in Stunden & Lohn](personalsteuerung.md#8-abgleich-plan--abrechnung--bank-umgesetzt-mit-task-071)
verwendet dieselben Monatsdateien und Kategorien für Löhne, Sozialversicherung, Lohnsteuer
und Berufsgenossenschaft. Bestätigte Gegenseiten, Einzelzuordnungen und Barzahlungen werden
in der Box-Datenbank gespeichert. Die Finanzdateien bleiben die Lesequelle.

## Konten (`/admin/finance/konten`, TASK-089)

Je Konto stehen der zuletzt gemeldete Kontostand mit Datum, die Buchungssummen, die
Monatsübersicht und der Link zur gefilterten Buchungsliste. Das Verlaufsdiagramm zeigt eine Linie je
Konto. Die Seite ist nur für Inhaber mit Passwort-Sitzung verfügbar.

- Die Konten stammen aus dem Kontostandexport und den Einzelbuchungen. Negative Kontostände
  erscheinen als „im Minus“. Ein Stand ist nach mehr als drei Kalendertagen veraltet. Fehlt sein
  Datum, gilt er ebenfalls als veraltet. „Alle Konten“ summiert die letzten gemeldeten Kontostände
  nur, wenn für jedes Konto ein Stand vorliegt. Die Bank kann die Werte an verschiedenen Tagen
  gemeldet haben. Ohne gemeldeten Stand bleibt der Betrag offen.
- Einnahmen und Ausgaben summieren die importierten Beträge nach Vorzeichen und führen
  `umbuchung_intern` separat als Zu- und Abfluss. Der Saldo enthält beide Richtungen. In „Alle Konten“
  heben sich Umbuchungen auf, wenn beide Seiten im gewählten Zeitraum liegen. Die Summen beruhen auf
  den importierten Buchungen. Zeiträume ohne Buchungen für das Konto bleiben offen.
- Die Jahreswahl betrifft Bewegungen und Historie. Die Karten behalten den letzten gemeldeten
  Kontostand und zeigen den laufenden Monat nur beim laufenden Jahr. Die Historie zeigt je Tag und
  Monatsende den letzten vorhandenen Historienwert bis dahin. Der laufende Monat reicht bis heute.
  Vor dem ersten Historienpunkt bleibt der Wert offen.
- Bei Abweichungen zwischen Buchungen und gemeldetem Stand nennt die Karte die Anzahl betroffener
  Tage. Fehlt der Kontostandexport oder ist er ungültig, zeigt die Seite den Grund.
  Berechnung und Whitelist liegen in `finance-accounts.core.js`.

## Belege (`/admin/finance/belege`)

Der Inhaber fotografiert am Handy, lädt PDF oder reine XML hoch oder ergänzt einen Beleg direkt
an einer Bankbuchung. Bis zu zehn Dateien gehören zu einem Beleg. Originale sind mit SHA-256
registriert und schreibgeschützt. Ein Dateiduplikat verweist auf den vorhandenen Beleg. Gleicher
Lieferant und gleiche Rechnungsnummer lösen einen Hinweis „Schon erfasst?“ aus.

- UBL- und CII-XML liefern die strukturierten Zahlen. Bei einer PDF-Textschicht liest ein lokal
  vorhandenes `pdftotext` Vorschläge aus. Ein unlesbarer ausgewiesener Gesamtbetrag bleibt offen.
  Fotos und Scans werden von Hand erfasst. Die Währung muss vor der Bestätigung bekannt sein.
  Der Bankabgleich verarbeitet Euro-Belege.
- Der Inhaber prüft Felder und Original, ergänzt fehlende Angaben und bestätigt. Auch XML-Belege
  benötigen die Bestätigung. Änderungen bleiben als Alt- und Neuwert im Audit nachvollziehbar.
  Bei bestätigten Belegen bleiben Originale, Lieferant, gültiges Rechnungsdatum und Bruttobetrag erhalten.
- Der Bankabgleich bewertet Betrag, Skontofrist, Buchungszeitraum, Gegenseite und Rechnungsnummer.
  Das Fenster reicht von drei Tagen vor Rechnungsdatum bis 14 Tage nach Fälligkeit, ohne Fälligkeit
  bis 45 Tage nach dem Rechnungsdatum. Skonto wird mit Satz und Frist berücksichtigt. Ist nur die Frist bekannt, erscheinen 2 % und 3 %
  als schwächere, ausdrücklich gekennzeichnete Schätzungen. Sammellastschriften können zwei bis sechs Belege umfassen. Teilzahlungen und
  mehrere ähnlich starke Vorschläge werden angezeigt. Eine vollständige Teilzahlungsgruppe
  bleibt auch bei einem Skontotreffer sichtbar. Vormerkungen sind gekennzeichnet.
- Übernommen wird eine Verknüpfung erst beim ausdrücklichen Bestätigen oder manuellen Zuordnen.
  Wechselt eine Buchungs-ID, helfen Buchungstag (± drei Tage), Betrag und Gegenseite beim
  Wiederfinden. Der Inhaber prüft und wählt eine angebotene Ersatzbuchung. Beim Upload an einer
  Buchung zeigt die Verwaltung den Zuordnungsbetrag und den offenen Rest vor der Bestätigung.
- Monatlich stehen „Zu prüfen“, „Ohne Buchung“ und „Ausgaben ohne Beleg“ zur Verfügung.
  Bar bezahlte oder verworfene Belege fehlen in „Ohne Buchung“. In „Ausgaben ohne Beleg“ erscheinen
  Abbuchungen mit einem noch unbelegten Restbetrag. Die optionale Ausnahmeliste liegt in hq und ist zunächst
  leer. Fehlen Bankdaten, zeigt die Liste den fehlenden Monat an.
- Rechte wie bei den Buchungen. Siehe [Belege-API](../api/receipts.md) und
  [Betrieb und Sicherung](../runbook.md#belegoriginale).

## Kennzahlen (`/admin/finance/kennzahlen`, TASK-086)

Personalkostenquote, Wareneinsatzquote und „Ware + Personal“ der letzten zwölf Monate (der laufende
eingeschlossen), darüber drei Kacheln für die letzten drei **vollständigen** Monate mit Richtwert.
`GET /api/finance/kennzahlen`, Rechte wie `/api/finance/summary`. Gerechnet wird nur in
`kennzahlen.core.js`; die Seite zeigt an, auch Hinweise und Fußnote kommen vom Server.

- **Netto-Umsatz = Kasse netto + Rechnungsumsatz netto.** Kasse netto kommt aus
  `net_revenue` oder der Summe der Nettoanteile in `vat_breakdown`. Als Fallback gilt
  Bruttoumsatz abzüglich `vat_totals`. Fehlt auch die USt-Aufteilung, wird mit dem
  konfigurierten Satz (Vorgabe 7 %) herausgerechnet. Die Kennzeichnung lautet
  „USt an N Kassentagen geschätzt“. Bei Tagen mit ausschließlich alten Abschlüssen wird
  wie bisher der gesamte Tag geschätzt, sobald einem Abschluss die USt-Aufteilung fehlt.
  Rechnungsumsatz ist die Bank-Unterkategorie `umsatz/rechnung` ÷ 1,07.
- **Kosten aus der Bank, saldiert:** Personal = alle Unterkategorien von `personal` +
  `steuern/lohnsteuer` (Erstattungen wie SV-Erstattungen mindern die Kosten, keine USt);
  Wareneinsatz = `wareneinsatz/*` ÷ 1,07; Verpackung = `verpackung/*` ÷ 1,19, eigene Spalte, nicht
  in der Quote. Die USt-Sätze sind eine Annahme (die Bank kennt nur Brutto) und stehen genau einmal
  in `DEFAULTS.vat`.
- **Vollständig** ist ein Monat, wenn die Bankdaten ihn ganz abdecken (`monthCoverage`), die Kasse an
  jedem Öffnungstag einen Bericht hat (`kasseCoverage`, wie beim Jahresabschluss) und er vorbei ist.
  Fehlen höchstens zwei Kassenberichte (`KASSE_TOLERANCE_DAYS`), zählt der Monat trotzdem, mit
  Hinweis („Kasse: 25 von 26 Öffnungstagen (es fehlt So 29.11.) – zählt mit“): fast jede Lücke ist
  ein Schließtag, der nicht in `kalender.yaml` steht, und streng gezählt fiele fast jeder Monat aus
  den Mitteln. Mit vollständigem Kalender verschwinden die Hinweise.
  Unvollständige Monate stehen grau mit Grund in der Tabelle („Kasse unvollständig: 8 von 26
  Öffnungstagen“, „Monat läuft noch …“, „keine Bankdaten“) und zählen in keinem Mittel. Ohne
  Bankdaten keine Kosten, ohne Kassenbericht keine Quote - nie 0.
- **Ø 3 Mon.** = Σ Kosten ÷ Σ Netto-Umsatz über drei vollständige Monate bis zum jeweiligen Monat
  (kein Mittel der Quoten). Grund: die Lohnsteuer fließt quartalsweise ab und steht im Zahlmonat.
  Die Kacheln rechnen genauso über die letzten drei vollständigen Monate (Lücken übersprungen).
- **Richtwerte** (Prozent): Personal ≈ 45 (Innungs-Betriebsvergleich 2023: 45,3 %), Wareneinsatz
  Korridor 24–30 (BMF-Richtsatz) mit Warnung über 32, Ware + Personal ≤ 65 (Faustregel). Vorgaben in
  `DEFAULTS.benchmarks`; ein optionales `hq/data/finance/config/kennzahlen.json` mit derselben Form
  (`{ "vat": {…}, "benchmarks": {…} }`) überschreibt einzelne Werte, Unplausibles wird geloggt und
  ignoriert (`parseConfig`). Status je Kachel als Text-Chip, Farbe nur zusätzlich.
- **Zahlungssicht, keine Buchhaltung.** Die Fußnote steht sichtbar unter der Tabelle: Barlöhne,
  Barkäufe und kalkulatorischer Unternehmerlohn fehlen; genau wird es erst mit BWA/Lohnjournal.

## Tagesziel-Ampel (`/admin/finance/tagesziel`)

Die Karte **Kasse** auf **Heute** zeigt die Tagesziel-Ampel (`components/targets/TargetsTile.tsx`)
bei persönlicher Inhaber-Anmeldung. Die Detailseite steht unter **Büro › Finanzen › Tagesziel**.

- **Die gesamte Rechnung steht genau einmal**, in `targets.core.js` (dependency-freies CommonJS):
  - Kostenbasis (`computeCostBase`): Fixkosten = Netto aller `ausgabe`/`offen`-Kategorien außerhalb
    `variable_categories`, Kostenquote = variable Kosten / Einnahmen, Umsatz außer Kasse = Einnahmen −
    Unterkategorien `bar`/`karte`/`karte_elv`;
  - Wochentagsfaktoren (`computeWeekdayFactors`): rollierendes Fenster bis zum jüngsten ausgewerteten
    Tag, normiert auf Mittelwert 1 über die geöffneten Wochentage;
  - Zielstufen (`computeTargets`), Ampel (`evaluateDay`), Zeiträume (`aggregatePeriod`,
    `aggregateToDate` mit Hochrechnung).
- **Die Management-App rechnet nichts selbst** - sie zeigt, was `GET /api/finance/targets`,
  `/targets/status` und `/targets/period` liefern (Fehler mit `message` + `error`). Das gilt auch für
  die Wochentagstabelle: `deviation` (Ø Ist − Ziel) kommt je Zeile vom Server, und das Verhältnis
  Ø Ist / Ziel steht **einmal je Stufe** (`average_ratio`). Es ist per Konstruktion an allen
  Wochentagen gleich (Faktoren sind auf die Wochentagsmittel normiert) und steht deshalb als Fußnote
  unter der Tabelle - als Prozent in jeder Zeile läse es sich wie „alle Wochentage gleich gut“.
- **Die Config liegt in `hq`, nicht hier:** `hq/data/finance/config/targets.json` (`HQ_FINANCE_DIR`).
  `mode: 'derived'` leitet aus `finance-summary.json` ab, `mode: 'manual'` überschreibt die Ableitung
  vollständig. Fehlt die Datei oder ist sie unplausibel (Schwellen, Ruhetage, Kostenquote ≥ 1, keine
  Fixkosten), antwortet der Server mit `status: 'no-target'` und einem Grund - **nie** mit einem
  geschätzten Ziel.
- **Annahmen sind markiert.** `non_pos_revenue_monthly` und `private_draw_monthly` sind bewusst
  `null`; die Ableitung daraus ist eine Annahme (`assumed: true` an der Entnahme-Stufe,
  `cost_base.assumptions`), und die Oberfläche sagt das.
- **`open` heißt nicht rot.** Der laufende Tag, die Zukunft, Ruhetage (`closed_weekdays`, ISO 1 =
  Montag) und vergangene Tage ohne Bericht (Ferien, Feiertage, fehlender Export - ohne
  Öffnungskalender nicht unterscheidbar) sind `status: 'open'` mit `reason` und Label. Sie zählen
  weder als Ist noch als Ziel und fließen nicht in die Faktoren ein. Ein Tag mit Umsatz ≤ 0
  (Storno-Tag) ebenso wenig. `last_evaluated_date` ist der jüngste Tag **vor** heute mit Bericht - im
  Regelfall gestern.
- **Farbe ist nie der einzige Träger.** `TargetStatusChip` zeigt immer Label + Verhältnis, trägt
  `data-status` und eine je Modus geprüfte Palette (`useTargetStatusColors`, ≥ 4,5:1 auf `paper` in
  Light und Dark). Keine MUI-`warning.main`-Texte dafür - die fallen in Light auf ~3:1.
- Rechte wie die Finanzdaten (Passwort-Sitzung, Inhaber).

## Tests

- API, Finanzen: `npx jest -c apps/bakery-api/jest.config.js apps/bakery-api/tests/unit/finance`
  (Core und Routen, `financeCore.test.js`, `financeRoutes.test.js`)
- API, Jahr/Monat: `npx jest -c apps/bakery-api/jest.config.js apps/bakery-api/tests/unit/financeReport`
  (`financeReportCore.test.js`, `financeReportRoutes.test.js`)
- API, Buchungen: `npx jest -c apps/bakery-api/jest.config.js apps/bakery-api/tests/unit/financeTransactions`
  (Core + Routen, Fixture `tests/fixtures/finance-transactions.synthetic.js`)
- API, Konten: `npx jest -c apps/bakery-api/jest.config.js apps/bakery-api/tests/unit/financeAccounts`
  (Core + Routen, Fixture `tests/fixtures/finance-accounts.synthetic.js`)
- API, Kennzahlen: `npx jest -c apps/bakery-api/jest.config.js apps/bakery-api/tests/unit/kennzahlen`
  (`kennzahlenCore.test.js`, `kennzahlenRoutes.test.js`, Fixture `tests/fixtures/kennzahlen.synthetic.js`)
- API, Tagesziel: `npx jest -c apps/bakery-api/jest.config.js apps/bakery-api/tests/unit/targets`
  (`targetsCore.test.js`, `targetsRoutes.test.js`; synthetische Fixtures in Temp-Verzeichnissen)
- Management-App: `src/lib/finance.spec.ts`, `src/lib/financeApi.spec.ts`,
  `admin/finance/FinanceClient.spec.tsx`, `src/lib/targetsApi.spec.ts`,
  `components/targets/TargetsTile.spec.tsx`, `components/targets/TargetStatusChip.spec.tsx`,
  `admin/finance/tagesziel/TagesZielClient.spec.tsx`, `admin/finance/{jahr,monat}/**/*.spec.tsx`,
  `src/lib/financeCharts.spec.ts`, `components/finance/{FinanceCharts,FinancePrint}.spec.tsx`,
  `admin/finance/buchungen/BuchungenClient.spec.tsx` (Liste + Detail),
  `admin/finance/konten/KontenClient.spec.tsx`,
  `admin/finance/kennzahlen/KennzahlenClient.spec.tsx` (Fixture `src/lib/kennzahlenFixtures.ts`)

Fixtures sind erfunden: `apps/bakery-api/tests/fixtures/finance-summary.synthetic.js`,
`apps/bakery-management/src/lib/targetsFixtures.ts`, `apps/bakery-api/tests/fixtures/finance-report.synthetic.js`,
`apps/bakery-management/src/lib/financeReportFixtures.ts`. Nie einen echten Auszug hineinkopieren.
