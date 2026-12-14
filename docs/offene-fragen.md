# Offene Fragen an den Inhaber

Stand 12.12.2026. Eine Liste für alle Entscheidungen, die die Umsetzung braucht. Wo schon gebaut
wird, steht die **gewählte Vorgabe** dabei - die gilt, bis du etwas anderes sagst. Antworten
einfach hier eintragen (oder per Nachricht), danach wird die Vorgabe angepasst und die Frage
gestrichen.

**Dieses Repo ist öffentlich.** Hier stehen nur Fragen, keine echten Zahlen, Namen oder Beträge;
die Details dazu liegen in `hq`.

## Sofort: Freigaben

Die [Checkliste für die Abnahmen im Realbetrieb](abnahmen.md) bündelt die ausstehenden
Praxisprüfungen. Die Ergebnisse werden im privaten `hq` festgehalten (A2).

Erledigt am 23.11.2026: TASK-043, -045, -047 und -048 (PRs #187-#190) gemergt und auf den Pi
deployt, Migrationen gelaufen. Caddy auf dem Pi aktualisiert am 28.11.2026, `trusted_proxies`
(#197) deployt am 29.11.2026.

| #   | Was                                                                                                             | Stand |
| --- | --------------------------------------------------------------------------------------------------------------- | ----- |
| F2  | **Abnahme TASK-043 an einem echten Wochenende:** Abgleich → Umschalter „Euro“, Soll/Ist je Abschnitt plausibel? | offen |

## TASK-043 - Abgleich in Euro (gemergt)

1. Zählt eine Vorbestellung „per Überweisung/Rechnung“ schon als „nicht an der Kasse“, auch wenn
   die Zahlung noch offen ist? **Vorgabe: ja**, außer storniert oder nicht abgeholt.
2. Kuchen und Brot rechnen standardmäßig den Folgetag ein (Rest geht am nächsten Tag noch weg),
   höchstens bis zum Überschuss des Folgetags. **Vorgabe: ja, für Kuchen und Brot.** Andere
   Abschnitte?
3. Bei Kassen-Sammeltasten (Gruppenbuchungen ohne Einzelprodukt) gilt „im Zweifel offen“: der
   Betrag erscheint als eigener Posten statt geschätzt verteilt. Passt das?

## TASK-045 - Belege hochladen (#190, deployt)

Belege per Foto/PDF/XRechnung in der App, Ablage auf der Box mit Prüfsumme, Eingabe von Hand,
Vorschläge Beleg ↔ Bankbuchung (nie automatisch bestätigt), „Ausgaben ohne Beleg“ je Monat.
Texterkennung nur lokal: XRechnung exakt, PDF-Textschicht falls `pdftotext` auf der Box ist, Fotos
von Hand. Gewählte Vorgaben:

1. **Erkennung nur lokal oder mit Cloud-Rückfall (Mistral)?** Vorgabe: nur lokal.
2. **Mac-Worker (Ollama) für Fotos?** Vorgabe: erst ein Test mit echten Belegen, lokal.
3. **Eingangswege** (E-Mail-Postfach, Telegram an Anna, „Teilen“ am Handy)? Vorgabe: nur Foto/Datei
   in der App.
4. **ZUGFeRD** (XML im PDF) auslesen? Vorgabe: Folgeschritt.
5. **Papier nach dem Foto aufheben?** Vorgabe: ja. Ersetzendes Scannen erst mit
   Verfahrensdokumentation und Steuerberater.
6. **Aufbewahrung/GoBD** (8/10 Jahre, DATEV-Export): Vorgabe keine automatische Löschung,
   bestätigte Belege nicht löschbar. Bitte mit dem Steuerberater klären.
7. **Ausgaben, die keinen Beleg brauchen** (z. B. Gebühren, Lohn): Vorgabe leere Liste, pflegbar in
   hq `finance/config/receipt-exclusions.json`. Welche Kategorien?
8. **Skonto:** Vorgabe erfasster Satz + Frist ergibt einen Vorschlag; ohne Satz 2 %/3 % als
   schwächerer Vorschlag.
9. **Backup-Ziel (restic) einrichten:** Ohne Ziel und Restore-Probe keine rein digitale Ablage.
   `pdftotext` ist auf dem Pi schon installiert.
10. **Zeitraum für den Abgleich:** Vorgabe 3 Tage vor Rechnungsdatum bis Fälligkeit + 14 Tage
    (ohne Fälligkeit + 45).
11. **Abnahme nach dem Merge:** echter Monat Belege, Handytest (iPhone/Android), Restore-Probe.

## TASK-047 - Warenkorb mit WhatsApp-Vorbestellung (#188, deployt)

Warenkorb auf der Website, Abholtag/-zeit, fertige WhatsApp-Nachricht mit Bestellnummer (am
Desktop als QR-Code), Korb bleibt 7 Tage auf dem Gerät. Stufe 2 (Nachricht in die Verwaltung
einfügen) ist nicht gebaut.

1. **Vorlauf / Bestellschluss:** Vorgabe 60 Min. am selben Tag, Torten 2 Tage, Kuchen 1 Tag, kein
   Bestellschluss für den Folgetag.
2. **Sortiment:** Vorgabe alle verfügbaren Produkte. Handelsware/Getränke ausschließen?
3. **Abholort:** Vorgabe nur der Laden. Auch die Sammelstelle?
4. **Summe:** Vorgabe „ca.“-Summe, bei fehlendem Preis „Summe offen“.
5. **Höchstmenge:** Vorgabe 20 Stück je Artikel, darüber „bitte anrufen“.
6. **Welches Handy empfängt, wer bestätigt wann?** Vorgabe: die Mobilnummer aus dem Impressum,
   kein fester Bestätigungszeitpunkt.
7. **Andere Nummer?** Über die Repo-Variable `NEXT_PUBLIC_WHATSAPP_NUMBER` (leer = Impressum).
8. **Betriebsferien aus `hq/config/kalender.yaml` auf der öffentlichen Seite:** Vorgabe aus. Nach
   Freigabe gingen nur Datum und „geschlossen“/„Sonderzeiten“ in den öffentlichen Build.
9. **Aufbewahrung auf dem Gerät:** Vorgabe 7 Tage ab letzter Änderung; Name bis „Angaben
   vergessen“.
10. **Praxistest:** nach dem Merge eine Testbestellung mit drei Artikeln - lässt sich die Nachricht
    im Laden ohne Rückfrage erfassen?

## TASK-048/049 - Sprechen statt Tippen (lokale Erkennung live)

Seit 29.11.2026 in Betrieb: Erkennung lokal mit whisper.cpp auf der Box (TASK-049, #194), ohne
Schlüssel und ohne Anbietergebühren, Aufnahmen bleiben auf der Box. HTTPS kommt über
`tailscale serve` (`*.ts.net`, nur im Tailnet). Der Sprachtest des Inhabers ist bestanden. Noch
offen:

1. **Aliase** („Brezel“, „Weck“, Mundart): optionale Datei `hq/config/sprache.yaml` (Produkt-id →
   Liste). Wer pflegt sie (Anna?)
2. **„Dazu“-Sätze** („noch zwei Weck dazu“): Vorgabe nur absolute Zahlen, sonst „unsicher“.
3. **Geräte und Team:** jedes Gerät mit Rolle Verkauf/Inhaber über HTTPS, freiwillig; das Team
   wird vorher schriftlich informiert (Art. 13 DSGVO). Wer informiert, und wann?
4. **Nur falls später Cloud-Anbieter (Mistral, OpenAI, Claude) dazukommen:** Warnung bei 80 % des
   Monatsbudgets (Vorgabe Log + Anzeige) - zusätzlich Telegram? Dann auch
   Auftragsverarbeitungsverträge in hq ablegen.
5. **Phase 2** (Kundendaten im Prompt): eigene Freigabe nach dem Pilot.

## TASK-044 - Bankumsätze per FinTS (erledigt)

Läuft seit 29.11.2026 täglich auf dem Pi (hq #50/#52), Betrieb: hq `data/finance/docs/AUTOMATION.md`.

## TASK-046 - Agentische Bäckerei-Beratung (Wochenübersicht umgesetzt)

Wartet auf diese Entscheidungen (Vorstudie: `hq/projects/PROJ-002-bakery-2026/specs/kennzahlen-vorstudie.md`).
Vor dem Agenten kommt Phase 0: die Daten (Rezeptkosten, Einkaufspreise, weniger Sammeltasten).

1. Eigener Agent `berater` oder zusätzliche Skills für Anna?
2. Termin und Kanal: Montagabend per Telegram? Zusätzlich Markdown in `hq`?
3. Ablage: `hq/data/analysis/` mit Direkt-Commit oder jeder Bericht als PR?
4. Welche Daten darf die Beratung sehen: Finanzen? Dienstplan/Lohn nur aggregiert? App-Daten
   (Rest, Abgleich, CAP) per Export nach `hq`?
5. Monatsbudget für Modellkosten.
6. Wetterdaten (Bright Sky/DWD) ja/nein.
7. Branchen-Benchmarks beschaffen (DSGV-Branchenreport, Betriebsvergleich der Innung)?
8. Schwerpunkt der ersten drei Monate (Vorschlag: Rest/Überproduktion + CAP).
9. Werkzeug-Code im öffentlichen `website` (nur synthetische Tests) oder im privaten `hq`?

### Wochenkennzahlen

- **P31 Zielbänder.** Welche Unter- oder Obergrenzen gelten für die sechs Kacheln? Wer pflegt
  sie im Betrieb? Vorgabe: leer, der Inhaber kann sie auf der Seite setzen.
- **P32 PLU-Zuordnung. Erledigt.** Das Format aus hq nutzt die Liste `plus` mit
  `plu`, `kassenname`, `warengruppe`, `sammeltaste`, `produkte` und optional `unsicher`.
  Siehe [API-Vertrag](api/kennzahlen.md#optionale-plu-datei).
- **P33 Personalstunden.** Soll die Kachel auf aggregierte Ist-Stunden der Zeiterfassung
  wechseln, sobald deren Abdeckung geklärt ist? Vorgabe: geplante Dienstplanstunden.

## TASK-080 - Angabe „vegan“

1. **hq-Vorlage:** Soll `products/_template.md` die auskommentierte Zeile `# vegan: true` bekommen?
   **Vorgabe:** ja, als Hinweis zur bewussten Freigabe. Der separate hq-PR ergänzt in jedem Fall
   `vegan` in `OPTIONAL_KEYS` von `scripts/validate/validate-products.js` - am besten mit der Prüfung,
   dass der Wert `true` oder `false` ist (ein `vegan:` ohne Wert oder `vegan: ja` liest die App als
   „offen“; ein `vegan:` ohne Wert lässt ein Speichern der Datei an der Rundlauf-Prüfung scheitern).

## TASK-050 - Navigation der Verwaltung (entschieden)

Entschieden am 29.11.2026 („passt so"): das Konzept
[`docs/konzepte/navigation-verwaltung.md`](konzepte/navigation-verwaltung.md) gilt mit seinen
Vorgaben; die Umsetzung kommt in acht kleinen PRs, keine Adresse ändert sich, Rechte bleiben gleich.

1. **N1 Sammelstelle Mörsbach:** Reiter in „Vorbestellungen" (Adressen bleiben).
2. **N2 Namen:** Heute, Backschrank, Kasse, Rest & Abgleich, Backstube-Tablet, Benutzer & Stationen;
   „Social Media" bleibt.
3. **N3 Untere Leiste und Startseite:** Verkauf: Heute · Vorbestellungen · Rest am Abend · Menü;
   Backstube: Backzettel · Backstube-Tablet · Menü; Inhaber: Heute · Vorbestellungen · Kasse ·
   Finanzen · Menü; Fahrer (Vorgabe): Abholliste · Vorbestellungen · Menü. Der Verkauf startet auf
   „Heute". Ob das Laden-Tablet hochkant oder quer steht, ist offen - beides muss gut gehen
   (hochkant untere Leiste, quer feste Seitenleiste).
4. **N4 Rest & Abgleich:** erster Reiter Abgleich.
5. **N5 Belege:** Reiter in Finanzen plus Knopf „Beleg fotografieren" auf „Heute", kein eigener
   Eintrag.
6. **N6 Suche** „Springen zu …": vorerst nicht.
7. **N7 Backstube:** wie heute.

## Sprint Dezember - Vorbereitung

Fragen zu den Aufgaben TASK-051 bis TASK-055. Bis zur Antwort gilt die Vorgabe.

1. **A1 Abnahmen (TASK-051):** Wann laufen die Abnahmen im Realbetrieb, und wer macht welche
   (Verkauf am Laden-Tablet, Fahrer am Handy, Inhaber im Büro)? Vorgabe: ein Termin je Funktion,
   der Inhaber legt ihn fest.
2. **A2 Ablage der Ergebnisse:** Vorgabe: Je Prüfpunkt Datum, wer geprüft hat, Ergebnis
   (bestanden / nicht bestanden / offen) und Befund im privaten `hq` festhalten, vorläufig
   neben den Projektnotizen unter `hq/projects/…`. Der genaue Ablageort ist offen.
3. **A3 Laden-Tablet hochkant oder quer?** (aus N3 noch offen) Beides wird unterstützt; die Abnahme
   prüft die Lage, in der das Tablet wirklich steht.
4. **B1 CSV-Dateiname Backschrank (TASK-053):** Vorgabe `backschrank-<name>-<von>-bis-<bis>.csv`
   statt `partner-report-…`. Verlässt sich irgendwo etwas auf den alten Namen (Ordner,
   Excel-Vorlage, Steuerberater)?
5. **C1 Reiter Backzettel und Dienstplan (TASK-054/055):** Laut Konzept freigegeben, in TASK-050
   zurückgestellt. Die Backzettel-Reiter sind mit TASK-054 umgesetzt. Nach dem Merge entscheidet
   der Inhaber über den Deploy und damit über die Auslieferung bis oder nach dem 24.12.
   Vorgabe für den Dienstplan (nur Inhaber): Auslieferung im Freeze. Vorgabe für den Backzettel:
   Auslieferung nach Weihnachten, weil die Backstube täglich damit arbeitet.
6. **TASK-046 Beratung:** Die Seite „Kennzahlen & Handlungsempfehlungen“ ist seit 11.12.2026
   deployt (`/admin/kennzahlen`, #248). Der Agenten-Teil bleibt offen (Fragen 1-9 oben); ohne
   Entscheidung wird er nicht gebaut.

## Bankbuchungen in der App (`docs/finanzen-buchungen.md`)

1. Stufe 1: Reicht „Regel je Gegenseite + Ausnahme je Buchung“? Soll eine hq-Action automatisch
   neu rechnen?
2. Stufe 3a: Wie oft wird per Überweisung bezahlt - lohnt die Liste „Offene Posten“ jetzt?
3. Gibt es außer dem Inhaber jemanden, der Buchungen sehen soll (Steuerberater, Büro)?
4. **Kategorien für fünf Lieferantenzahlungen**, die keine Regel trifft (Namen in hq, Kontoauszug
   bis 20.11.). Kategorie nennen → Regel wird eingetragen.

## Kasse und Daten (aus der Kassenanalyse)

Erledigt: Der Fehler im Kassen-Konverter (7 % und 0 % Umsatzsteuer beide als „0 %“) ist in hq #51
behoben; 432 von 434 Tagen sind per `--vat-only` korrigiert.

1. **Stornos:** kurz den Grund notieren (Liste/Kasse)? Überweisungs-Bestellungen gar nicht erst in
   die Kasse tippen?
2. **Sammeltasten** („Brötchen, sonstige“ usw.) machen einen wachsenden Teil des Umsatzes aus und
   verhindern eine Auswertung je Produkt. Können an der Kasse mehr Einzeltasten genutzt werden?
3. **Rezepte und Einkaufspreise:** Für Deckungsbeiträge je Produkt braucht es bestätigte Rezepte
   und echte Einkaufspreise. Wer kann die liefern (Bäcker-Prüfbogen, BÄKO-Rechnungen)?
4. **Alte Tage komplett neu umrechnen?** (niedrige Priorität) Ein voller Neulauf des Konverters
   würde 413 Dateien um `group_name` ergänzen und in 74 Dateien aus 2025 die Artikellisten ändern.
   Die Umsatzsteuer ist davon unabhängig schon korrigiert.

## Personalsteuerung

Konzept vom 03.12.2026. Stand 12.12.2026: alles außer TASK-063 (PAP 2027) und TASK-072
(Lohnjournal-Import) gebaut und deployt.

Konzept [`docs/domains/personalsteuerung.md`](domains/personalsteuerung.md), Aufgaben TASK-056 bis
TASK-076. Schon entschieden (03.12.2026): nur Überprüfung und Steuerung, die offizielle Abrechnung
macht der Steuerberater; gleicher Grundlohn für alle plus Verantwortungszulage und
Nachtzuschläge; Übersicht wie ein Lohnprogramm mit Abgleich gegen die Bank; Lohnvorschau (keine
Lohnabrechnung); Brutto↔Netto-Rechner; Abrechnungen des Steuerberaters erfassen und vergleichen.
**Echte Werte (Löhne, Steuerklassen) nie hier eintragen** - nur Ja/Nein und Regeln; die Zahlen
trägst du in der App ein.

**Antworten vom 03./04.12.2026** sind bei P1-P4, P6, P10, P15, P18, P19 und P20 eingetragen
(„beantwortet“ / „teilweise beantwortet“ / „noch offen“), dazu Muster aus echten
Gehaltszetteln (ohne Zahlen); Konzept und Aufgaben sind nachgezogen.

1. **P1 Grundlohn:** Gilt ein Grundlohn für wirklich alle (auch Verkauf, Fahrer, Aushilfen)? Gibt
   es Auszubildende (Ausbildungsvergütung, Stufe 1 nicht vorgesehen) oder eine Einarbeitungsstufe?
   Vorgabe: ein Grundlohn für alle, Abweichungen als „individuell“ markiert.
   **Noch offen (03.12.2026):** weißt du noch nicht - die Vorgabe bleibt.
2. **P2 Verantwortungszulage:** Welche Stufen (z. B. Schichtleitung, Backstubenleitung), je
   Stunde oder je Monat? Vorgabe: je Stunde, Stufen legst du in der App an.
   **Noch offen (03.12.2026):** weißt du noch nicht - die Vorgabe bleibt.
3. **P3 Zuschläge:** Nachtzuschlag mit welchem Satz und welchem Zeitfenster - 22-5 Uhr
   (Nachtzeit Bäckerei, ArbZG) oder 20-6 Uhr (steuerfreies Fenster)? Für wen (alle in der
   Backstube oder einzelne)? Sonntags- und Feiertagszuschläge? Vorgabe: keine Regel, bis du sie
   anlegst; Hinweis bei Nachtarbeit ohne Zuschlag (§ 6 Abs. 5 ArbZG).
   **Teilweise beantwortet (03./04.12.2026):** Du hast „nach Arbeitszeitgesetz“ gesagt (Nachtzeit
   Bäckerei 22-5 Uhr). Der Abgleich eines echten Gehaltszettels mit den Schichtzeiten zeigt aber:
   der Steuerberater rechnet die 25-%-Nachtstunden im **steuerfreien Fenster nach § 3b EStG,
   20-6 Uhr**, und 40 % für **0-4 Uhr** (siehe P4). **Vorgabe daher 20-6 Uhr (25 %) und 0-4 Uhr
   (40 %)** - bitte mit dir/dem Steuerberater bestätigen. Das ArbZG-Fenster 22-5 Uhr bestimmt nur,
   wer **Nachtarbeitnehmer** ist (Anspruch auf Zuschlag oder freie Tage, § 6 Abs. 5 ArbZG). **Sonntag: durch die
   Gehaltszettel beantwortet** - ein Zettel zeigt „So-Zuschlag 50 % frei“ als eigene Zeile, also
   **Sonntagszuschlag 50 %** (steuer- und beitragsfrei nach § 3b EStG). Noch offen: Feiertag
   (Vorgabe die steuerfreien Sätze nach § 3b: 125 %, 150 % am 25./26.12., 1.5. und 24.12. ab
   14 Uhr) und für wen die Zuschläge gelten.
   - **Sonn- und Feiertage nach Mitternacht (TASK-059):** Sollen die vertraglichen
     Zuschläge bei Beginn vor 0 Uhr wie das Steuerfenster bis 04:00 Uhr des Folgetags
     gelten? Vorgabe ist ja, innerhalb des vertraglichen Zeitfensters.
   - **Feiertagskalender Plan und Ist (TASK-059):** Welches Bundesland gilt als
     Arbeitsort? Der Dienstplan nutzt weiterhin Saarland. Der Schnittstellenvertrag
     der Zeiterfassung nennt Rheinland-Pfalz. Vor dem Abgleich und der Stundenmeldung
     bitte die Feiertagskalender für den Arbeitsort bestätigen.
4. **P4 Beginnt jemand vor Mitternacht?** Dann braucht es Schichten über Mitternacht (TASK-075),
   erst dann gilt der 40-%-Satz für 0-4 Uhr. Vorgabe: nein, TASK-075 ruht.
   **Teilweise beantwortet (03.12.2026):** Meist beginnt die Backstube um 2:00; von Freitag auf
   Samstag Beginn um bzw. kurz vor 0 Uhr („Freitag 24 Uhr“). Ein echter Gehaltszettel enthält
   aber auch eine Zeile **„Nachtzuschlag 40 %“** (etwa die Stunden 0-4 Uhr der Freitagsschichten).
   Steuerfrei ist der 40-%-Satz nach § 3b EStG nur, wenn die Arbeit **vor 0 Uhr** begonnen hat -
   also beginnen diese Schichten wahrscheinlich kurz vor Mitternacht (sonst wäre ein Teil
   steuerpflichtig). **Bitte mit dir/dem Steuerberater bestätigen:** Beginnt die
   Freitagsschicht vor Mitternacht? Folge: TASK-075 (Schichten über Mitternacht) ist für die
   Freitagsschichten **voraussichtlich nötig**.
   **Entschieden (12/2026):** ab Januar 2027 beginnen Nachtschichten der Backstube vor 0 Uhr
   (23:00 bzw. 23:45). Der Schichtteil von TASK-075 ist gebaut (Schicht über Mitternacht,
   Minuten je Kalendertag); den 40-%-Satz mit der Bedingung „Beginn vor 0 Uhr“ rechnet TASK-059.
5. **P5 Pause:** Die Pause hat keine Uhrzeit. Vorgabe: Mitte der Schicht. Gibt es feste
   Pausenzeiten (z. B. Frühstück 8:00)?
6. **P6 Überstunden:** bezahlt oder abgefeiert, mit Zuschlag? Übertrag in den nächsten Monat?
   (auch im Dienstplan offen) Vorgabe: bezahlt wie heute, ohne Zuschlag, kein Übertrag.
   **Teilweise beantwortet (03.12.2026):** Die Beschäftigten dürfen wählen, ob sie Überstunden
   ausgezahlt bekommen oder abfeiern; meist werden sie ausgezahlt. Vorgabe daher **Auszahlung**,
   aber das Modell muss je Person und Monat auch **Freizeitausgleich** erlauben. Noch offen:
   Mehrarbeitszuschlag, Übertrag in den nächsten Monat.
7. **P7 Tankgutschein:** Für wen, ab wann, als Karte einer Tankstellenkette? Er muss
   **zusätzlich** zum bisherigen Lohn kommen (kein Tausch gegen Lohn oder Lohnerhöhung).
   Umgesetzt mit TASK-060: Betrag und Bestätigung je Vertragsstand, Warnung über 50 € und
   bei gleichzeitiger Lohnsenkung. Für wen der Gutschein gilt, ab wann und welches Modell
   der Steuerberater bestätigt, bleibt offen. Bitte auch die Zuordnung für Monate mit Wechsel
   der Beschäftigungsart bestätigen. Vorgabe: Verpflegung nach Tagen mit Minijob-Stand,
   Gutschein nach dem Stand am letzten Beschäftigungstag.
   - **Frühstück in der Stundenmeldung (TASK-076):** Reicht bei einem Vertragswechsel im
     Monat die Ja/Nein-Angabe, oder braucht der Steuerberater den Zeitraum? Vorgabe ist
     „ja“, sobald das Frühstück für mindestens einen Beschäftigungstag vereinbart ist.
8. **P8 Steuerberater:** Welches Programm (DATEV LODAS / Lohn und Gehalt o. a.)? Kann er jeden
   Monat ein Lohnjournal oder eine Zahlungsliste als CSV (sonst PDF) schicken, und auf welchem Weg?
   Vorgabe: erst Eingabe von Hand (TASK-070), Import erst mit einem Beispiel.
9. **P9 Gehaltszettel als Datei auf der Box aufheben?** Vorgabe: nein, nur die Zahlen.
10. **P10 Zahlungsfenster:** Abschlag Mitte des Monats, Rest am Monatsende - stimmt das für alle?
    Vorgabe: Überweisungen vom 6. M bis 5. M+1 gehören zum Lohn für M; der Monat im
    Verwendungszweck ist nur ein Hinweis (er wird von Hand getippt). Wer wird **bar** bezahlt
    (z. B. Minijobs, Aushilfen)? Vorgabe: Eingabe „bar ausgezahlt“ je Person und Monat.
    **Teilweise beantwortet (03.12.2026):** „eigentlich wird keiner mehr bar bezahlt, vielleicht“.
    Einige Minijobber tauchen aber nicht als Überweisung auf dem Geschäftskonto auf. Darum bleibt
    die Eingabe „bar ausgezahlt“ (bzw. andere Zahlung) je Person und Monat. **Neu zu klären:** Wie
    werden die Minijobber ausgezahlt (anderes Konto?). Noch offen: das Zahlungsfenster
    (Abschlag/Rest). **Rest nach TASK-071:** Zahlungsweg und buchungsführendes Konto bestätigen.
    Bei einem weiteren Konto erst den passenden Bankexport und seine Abdeckung klären, dann
    dessen Buchungen in den Abgleich aufnehmen und doppelte Erfassung mit manuellen Einträgen
    vermeiden. Bis dahin kann der Inhaber Zahlungen manuell als „bar oder anders ausgezahlt“
    erfassen. Fehlt jede Zuordnung, steht „Auszahlung fehlt“.
    Falls das weitere Konto das in TASK-088 geplante zweite Geschäftskonto ist, kommen dessen
    Buchungen über denselben Finanz-Core in den Abgleich, sobald TASK-088 umgesetzt ist.
11. **P11 Lohnsteuer-Anmeldung:** monatlich, vierteljährlich oder jährlich (hängt von der
    Lohnsteuer des Vorjahres ab)? Vorgabe: vierteljährlich, als Einstellung je Jahr änderbar.
12. **P12 Einmalzahlungen und Abzüge:** Weihnachts-/Urlaubsgeld, VWL, Vorschüsse,
    Betriebsrente? Vorgabe: Stufe 1 nur laufender Monatslohn; Abweichungen zeigt der Abgleich.
13. **P13 Umlagen U1/U2 und BG.** Welchen U1-Erstattungssatz hat der Betrieb gewählt?
    Kennst du die Umlagesätze eurer Krankenkassen und den BGN-Beitrag aus dem letzten Bescheid?
    Die geschätzte Vorgabe für 2026 beträgt 4,1 % U1 bei 80 % Erstattung und 0,59 % U2
    nach dem Beispiel der AOK Rheinland-Pfalz/Saarland. Die Vorgabe für 2027 bleibt bis
    zur Veröffentlichung der Sätze offen. „BG offen“ bis zum Beitragsbescheid.
    [AOK Rheinland-Pfalz/Saarland](https://www.aok.de/fk/rps/tools/weitere-inhalte/beitraege-und-rechengroessen-der-sozialversicherung/umlage-und-erstattungssaetze/)
14. **P14 Kirchensteuer und Privatversicherte:** Darf „kirchensteuerpflichtig ja/nein“ gespeichert
    werden (keine Konfession)? Gibt es privat Krankenversicherte? Vorgabe: ja, optional;
    Privatversicherte „nicht unterstützt“ (Netto offen).
15. **P15 Lohndaten auf dem Pi der Agenten:** Wie beim Bank-PIN könnten die Agenten (als
    `robot` mit sudo) die Datenbank technisch lesen. Gilt die Annahme vom 29.11.2026 auch für
    Lohndaten, oder soll die App vorher auf ein eigenes Gerät? Vorgabe: gilt, die Agenten dürfen
    die Daten nicht anfassen (Skill-Regel).
    **Beantwortet (03.12.2026):** ja, akzeptiert - dieselbe Annahme wie für die Bankdaten vom
    29.11.2026. Die App darf Lohndaten auf dem Pi halten.
16. **P16 Aufbewahrung:** Wie lange bleiben Lohnzahlen Ausgeschiedener in der App? Vorgabe: keine
    automatische Löschung, Löschen auf Wunsch; Ist-Zeiten zwei Jahre.
17. **P17 Stechuhr / Personalstamm:** **Teilweise beantwortet (04.12.2026):** gestempelt wird
    nicht in der Verwaltung, sondern in der eigenständigen Zeiterfassung (`../zeiterfassung`,
    eigener Pi mit RFID-Station und Handy-Web-App); die Verwaltung liest Ist-Zeiten über deren
    Vertrag v1 (Stand `1.0.0`, TASK-073/074). Gerät und Pausen-Bedienung klärt jetzt die Zeiterfassung.
    **Offen:** Wer führt die Mitarbeiterliste? _Vorschlag (offen):_ die Verwaltung ist führend,
    die Zeiterfassung bekommt Neues/Geändertes optional als **Vorschlag** (Abgleich über
    `externalRef`, Annahme durch dich in der Zeiterfassung); bis dahin führt die Zeiterfassung
    ihre eigene Liste. Die Zeiterfassung schlägt dazu vor (dort Frage Q-24), dass die Verwaltung
    auch Beschäftigungsart, Wochenstunden und Zuschlagsfenster mitliefert und die Zeiterfassung
    damit rechnet - das hängt an derselben Entscheidung. Weiter offen: Wer informiert das Team schriftlich (Art. 13 DSGVO)? Gibt es
    einen Betriebsrat?
18. **P18 Tarifvertrag:** Ist der Betrieb an einen Tarifvertrag des Bäckerhandwerks gebunden
    (Lohn, Nachtzuschlag)? Vorgabe: nein.
    **Teilweise beantwortet (03.12.2026):** eher nicht (kleiner Betrieb), aber nicht sicher.
    Annahme: **keine Tarifbindung**; mit dem Steuerberater bestätigen.
19. **P19 Reihenfolge:** Vorgabe A (Vertragsstände) → Rechenkern → Abrechnung von Hand erfassen →
    Lohnmodell → Übersicht → Abgleich → Import → Stechuhr (jetzt: Zeiterfassung anbinden). Lieber zuerst die Übersicht?
    **Beantwortet (03.12.2026):** die vorgeschlagene Reihenfolge gilt: A → C → TASK-070 → B →
    TASK-065 → D → TASK-071 → TASK-072 → F. **Ergänzung 04.12.2026:** die neue Stundenmeldung an den
    Steuerberater (TASK-076, fehlende Nacht-/Sonntagsstunden auf den Stundenzetteln) kommt direkt
    nach TASK-059 und vor dem Rechenkern; dafür zieht TASK-059 vor (A → 059 → 076 → C → …).
20. **P20 Wer sieht es außer dir?** Vorgabe: niemand (kein Zugang für Steuerberater oder Büro).
    **Teilweise beantwortet (04.12.2026):** evtl. eine Büro-/Personal-Rolle mit Zugriff auf
    Lohndaten (eine Büro-Mitarbeiterin hat Personalaufgaben übernommen: Verträge, Lohnfragen mit
    dem Steuerberater) - du entscheidest. Bis dahin nur Inhaber; technisch bräuchte es eine eigene
    Berechtigung (Rolle `personal` oder Merkmal je Benutzer).
21. **P21 Minijobs 2027:** Der Entwurf zur Einkommensteuerreform 2027 sieht für Minijobs eine
    höhere Pauschsteuer vor (noch nicht beschlossen). Vorgabe: die App rechnet mit dem
    beschlossenen Recht und stellt um, sobald das Gesetz steht.
22. **P22 Lohnsteuer Januar 2027.** Nach der BMF-Übergangsregelung rechnet der Steuerberater ab Januar
    2027 vorläufig nach dem PAP 2026 und korrigiert den Abzug später in der Regel nach § 41c EStG.
    Soll die App bis zum endgültigen PAP 2027 ebenfalls vorläufig mit dem PAP 2026 schätzen, damit
    die Vorschau zur Abrechnung passt, oder „offen“ zeigen? **Vorgabe „offen“.**
    [BMF-Schreiben vom 04.12.2026](https://www.bundesfinanzministerium.de/Content/DE/Downloads/Steuern/Steuerarten/Lohnsteuer/Programmablaufplan/2026-12-04-berechnung-ermittlung-LSt-ab-Januar-2027.pdf?__blob=publicationFile&v=3)

23. **P23 Sachbezug mit Freigrenze auf dem Gehaltszettel:** Steht der Gutschein im Gesamtbrutto
    und wird er vor der Auszahlung wieder abgezogen? Vorgabe für die Plausibilitätsprüfung
    nach Abschnitt 5.4: Beide ausgewiesenen Sachbezüge mindern die Auszahlung gegenüber Netto.
    Die erfassten Werte bleiben auch bei einem Prüfhinweis speicherbar.

24. **P24 Wechsel der Beschäftigungsart im Monat.** Soll die Schätzung bei einem Wechsel der
    Beschäftigungsart den Aufbau für die Sozialversicherung nach Vertragsabschnitten trennen?
    Vorgabe für TASK-065: Abzüge und Arbeitgeberkosten nach der Beschäftigungsart am letzten
    Beschäftigungstag des Monats. Die Minijob-Grenzprüfung betrachtet weiterhin die Tage mit
    Minijob-Stand. Mit dem Steuerberater abgleichen.

25. **P25 Zeitraum der Minijob-Jahresprognose (TASK-079).** Soll die Auswertung in der App
    nach Kalenderjahr laufen oder braucht der Steuerberater einen anderen Startmonat? Bis
    zur Rückmeldung gilt Januar bis Dezember. Überschreitungen bewertet der Steuerberater.
26. **P26 Zuschläge im Brutto-Netto-Rechner.** Reicht für Gehaltsgespräche ein typisches
    Nachtzeitfenster, oder brauchst du mehrere Zeitfenster und getrennte Sonn- und
    Feiertagsstunden? Vorgabe für TASK-068 ist ein eingegebenes Nachtzeitfenster mit den
    Zuschlagsregeln des ausgewählten Profils am Monatsende.
27. **P27 Stundensatz im Lohnjournal (TASK-066).** Reicht bei einem Satzwechsel der Satz am
    letzten Beschäftigungstag des angezeigten Zeitraums mit Datum, oder sollen die einzelnen
    Sätze mit ihren Gültigkeitszeiträumen direkt im Journal stehen? Vorerst zeigt das Journal
    den Satz zum Stichtag. Der geschätzte Grundlohn folgt weiterhin den Tagessätzen.
28. **P28 Zeitraum im Lohn-Detail und in der Lohnvorschau (TASK-067).** Soll für den
    laufenden Monat zusätzlich eine Fassung „Bis heute“ verfügbar sein? Vorerst verwenden
    Detail und Druck den ganzen geplanten Monat.
29. **P29 Ist-Lohn bei Satz- oder Fensterwechsel im Monat (TASK-074).** Braucht der
    Monatsabruf getrennte Minuten je Vertragsabschnitt, damit auch untermonatliche
    Änderungen direkt bewertbar sind? Die Zeiterfassung liefert bisher Monatssummen.
    Bis zur Klärung bleiben die betroffenen Grundlohn- und Zuschlagsbeträge offen,
    wenn die Monatsminuten keinem eindeutigen Satz oder Fenster zugeordnet werden können.
30. **P30 Gültigkeitsdatum bei der Übernahme eines Szenarios (TASK-069).** Soll der
    Vertragsentwurf am ersten Beschäftigungstag des berechneten Monats beginnen oder
    standardmäßig am ersten Tag eines künftigen Monats? Vorerst wird der erste
    Beschäftigungstag im berechneten Monat vorgeschlagen. Das Datum bleibt im Dialog
    änderbar und der Stand wird erst nach Bestätigung gespeichert.
31. **P34 Ab wann „Gehen vergessen?“ in „Wer ist da“ (TASK-090)?** Die Verwaltung markiert eine
    Sitzung, die länger als **12 Stunden** offen ist (Vorgabe), und jede, bei der die
    Zeiterfassung selbst `GEHEN_VERGESSEN` meldet. Die Zeiterfassung warnt in ihrer
    Grundeinstellung erst nach 14 Stunden. Sollen beide dieselbe Schwelle nutzen - 12 h, 14 h
    oder ein anderer Wert? Nur ein Hinweis, er sperrt nichts.
    **Beantwortet (14.12.2026):** **11 Stunden.** § 3 ArbZG erlaubt höchstens 10 Stunden Arbeit
    am Tag; eine Sitzung, die nach 11 Stunden noch offen ist, liegt auch mit 1 Stunde Pause
    darüber - das Gehen ist fast sicher vergessen (11 Stunden ist zugleich die Ruhezeit nach § 5
    ArbZG). Die Verwaltung markiert jetzt ab mehr als 11 Stunden; die Grundeinstellung der
    Zeiterfassung (14 Stunden) ändert dieser Schritt nicht.

## TASK-081 - Produktinfo für den Verkauf

1. **Zutaten aus dem Rezept:** Sollen die am Produkt verknüpften Rezepte die Quelle für die
   Zutatenliste in der Produktinfo und im Infoblatt sein? **Vorgabe: ja.** Die Liste zeigt
   Zutatennamen in Rezeptreihenfolge und den Dateistand. Fehlt ein lesbares Rezept, verweist sie
   an die Backstube. Die Allergenangaben bleiben separat in hq gepflegt.

## TASK-084 - Wochenmuster im Dienstplan

1. **Gespeicherter Stammplan gewünscht?** Vorgabe ist die einmalige Übernahme einer gezeigten
   Woche oder eines im Dialog erfassten Wochenmusters.
2. **Sondertage automatisch übernehmen?** Bis zur Entscheidung werden Sonderöffnung,
   „wie Sonntag“ und Teigtag übersprungen und von Hand geplant.
3. **Wie soll ein halber Abwesenheitstag beim Wiederholen zählen?** Bis zur Entscheidung
   entfällt die ganze Schicht. Die Vorschau kennzeichnet den halben Tag.

## TASK-082 - Preisschilder für die Theke

1. **Schildformat.** Passen acht Schilder je A4-Blatt (2 × 4, je 105 × 74 mm) in die Halter
   an der Theke? **Vorgabe:** dieses Format mit Schnittlinien.
2. **Grundpreis für Brot.** Soll bei nach Gewicht angebotenen Broten zusätzlich ein
   Grundpreis pro kg auf dem Schild stehen? **Vorgabe:** auf den Schildern stehen die Preise
   und Gewichte aus dem Produktkatalog.

## TASK-083 - Vorbestellungen ohne Bestellbuch

**Stichtag:** Ab welchem Tag führt der Verkauf Vorbestellungen ausschließlich in der App?
Der Inhaber bestätigt den Termin. Der
[Handy-Durchlauf](domains/vorbestellungen.md#handy-durchlauf-im-laden) steht als offene
Ladenabnahme in der [Checkliste für den Realbetrieb](abnahmen.md).

## TASK-087 - Mittagsschließung oder früherer Ladenschluss

1. **Wie soll die Pause bei Alleinbesetzung im Verkauf ermöglicht werden?** Zur Wahl stehen
   eine Vertretung, eine kurze Mittagsschließung oder ein früherer Ladenschluss, etwa um
   13:00 statt 13:30. Auch bei Schluss um 13:00 dauert eine Frühschicht ab 05:30 länger
   als sechs Stunden. Bis zur Entscheidung gelten die bisherigen Öffnungszeiten. Die
   Besetzungszeile im Dienstplan weist auf fehlende Pausenabdeckung hin.

## TASK-085 - Schulungen im Mitarbeiterprofil

1. **Für wen gelten die Schulungspflichten?** Bitte bestätige Verkauf und Backstube als
   Vorgabe. Sollen auch Tätigkeiten im Büro oder bei Fahrern die Pflichten auslösen?
2. **Soll jemand aus dem Büro die Schulungsseite sehen?** Bis zur Entscheidung hat nur der
   Inhaber mit persönlicher Sitzung Zugriff.

## TASK-091 - Beschäftigungsart „Inhaber (unbezahlt)“

1. **Wer genau bekommt die Art?** Bitte die Gesellschafter in der Verwaltung auf „Inhaber
   (unbezahlt)“ setzen (Profil › Neuer Stand, mit dem richtigen „gültig ab“). Ob jemand
   Gesellschafter ist, entscheidet nicht die App.
2. **Sollen Gesellschafter ein Soll haben?** Wochenstunden sind optional; ohne Angabe steht
   nur der Plan da, mit Angabe auch Soll und Differenz - ohne Geld.
3. **„Umsatz je Personalstunde“** zählt die Stunden der Gesellschafter heute mit. Sollen sie
   dort herausfallen oder getrennt gezeigt werden?
4. **Wechsel mitten im Monat:** Die Schätzung rechnet bis zum Vortag nur mit dem Plan; Ist-Minuten
   der Zeiterfassung bleiben in diesem einen Monat außen vor. Reicht das?
5. **Steuer- und SV-Merkmale** für Gesellschafter lassen sich weiter speichern (die Oberfläche
   sagt, dass sie nicht nötig sind). Soll die API sie sperren?
6. **Resturlaub beim Wechsel zu „Inhaber (unbezahlt)“:** Wird er abgegolten oder verfällt er? Ist
   jemand das ganze Jahr Gesellschafter, zeigt das Konto keinen Rest und keinen Verfall mehr
   (der erfasste Übertrag steht noch da).
7. **Stundenmeldung im Wechselmonat:** Die Meldung enthält nur die bezahlten Tage und sagt nichts
   zum Wechsel. Für den Steuerberater ist das faktisch eine Ab- bzw. Anmeldung - soll die Zeile
   einen Hinweis tragen (z. B. „ab 16.02. Inhaber (unbezahlt)“)?
8. **Mehrere Wechsel in einem Monat** (z. B. bezahlt → Inhaber → bezahlt): Das Soll für die
   Überstunden reicht dann vom ersten bis zum letzten bezahlten Tag (Näherung). Kommt das vor?
9. **Rechner und Szenario** bieten Personen nach ihrer heutigen Beschäftigungsart an. Wer heute
   Gesellschafter ist, lässt sich dort nicht für einen früheren bezahlten Monat wählen. Reicht das?
