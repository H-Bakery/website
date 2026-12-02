# Offene Fragen an den Inhaber

Stand 02.12.2026. Eine Liste für alle Entscheidungen, die die Umsetzung braucht. Wo schon gebaut
wird, steht die **gewählte Vorgabe** dabei - die gilt, bis du etwas anderes sagst. Antworten
einfach hier eintragen (oder per Nachricht), danach wird die Vorgabe angepasst und die Frage
gestrichen.

**Dieses Repo ist öffentlich.** Hier stehen nur Fragen, keine echten Zahlen, Namen oder Beträge;
die Details dazu liegen in `hq`.

## Sofort: Freigaben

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

## TASK-046 - Agentische Bäckerei-Beratung (nicht begonnen)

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

Neue Aufgaben TASK-051 bis TASK-055 in `.mc/tasks/todo/`. Bis zur Antwort gilt die Vorgabe.

1. **A1 Abnahmen (TASK-051):** Wann laufen die Abnahmen im Realbetrieb, und wer macht welche
   (Verkauf am Laden-Tablet, Fahrer am Handy, Inhaber im Büro)? Vorgabe: ein Termin je Funktion,
   der Inhaber legt ihn fest.
2. **A2 Ablage der Ergebnisse:** Vorgabe: Datum, bestanden/nicht bestanden und Befund in `hq`
   (privat), nicht im öffentlichen Repo. Wo genau - z. B. neben den Projektnotizen?
3. **A3 Laden-Tablet hochkant oder quer?** (aus N3 noch offen) Beides wird unterstützt; die Abnahme
   prüft die Lage, in der das Tablet wirklich steht.
4. **B1 CSV-Dateiname Backschrank (TASK-053):** Vorgabe `backschrank-<name>-<von>-bis-<bis>.csv`
   statt `partner-report-…`. Verlässt sich irgendwo etwas auf den alten Namen (Ordner,
   Excel-Vorlage, Steuerberater)?
5. **C1 Reiter Backzettel und Dienstplan (TASK-054/055):** Laut Konzept freigegeben, in TASK-050
   zurückgestellt. Jetzt im Freeze (bis 24.12.) oder erst im Januar? Vorgabe: Dienstplan (nur
   Inhaber) jetzt, Backzettel erst nach Weihnachten, weil die Backstube täglich damit arbeitet.
6. **TASK-046 Beratung:** weiter offen (Fragen 1-9 oben). Ohne Entscheidung wird nichts gebaut.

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
