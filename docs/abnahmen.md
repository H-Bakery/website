# Abnahme-Protokoll für den Realbetrieb

Der Inhaber legt je Funktion einen Termin und die Beteiligten fest
([A1](offene-fragen.md#sprint-dezember---vorbereitung), offen). Die Rollen und Geräte unten
geben den Ablauf vor. Ist eine Voraussetzung noch nicht erfüllt, bleibt der betroffene
Prüfpunkt **offen**.

Die Ergebnisse je Prüfpunkt gehören ins private `hq`, vorläufig unter `hq/projects/…` neben die
Projektnotizen. Der genaue Ablageort bleibt nach
[A2](offene-fragen.md#sprint-dezember---vorbereitung) offen. Je Prüfpunkt festhalten: Funktion
und Prüfschritt, Datum, wer geprüft hat, Ergebnis (**bestanden / nicht bestanden / offen**)
und Befund. Echte Belege, Werte und personenbezogene Angaben bleiben im Betrieb.

## TASK-043 – Abgleich in Euro

**Wer und Gerät** · Inhaber am Büro-PC.\
**Voraussetzung** · Ein echtes Wochenende mit Backzetteln und Kassenberichten.\
**Quelle** · [TASK-043](../.mc/tasks/done/TASK-043-abgleich-soll-umsatz-euro.md#abnahme),
[F2](offene-fragen.md#sofort-freigaben), [Euro-Abgleich](domains/abgleich.md#euro-abgleich).

- [ ] „Rest & Abgleich“ öffnen, das Wochenende auswählen und bei „Stück | Euro“ auf „Euro“
      umschalten. Soll und Ist je Abschnitt mit Backzetteln und Kassenberichten abgleichen.\
       **Bestanden, wenn** Soll und Ist je Abschnitt plausibel sind.

## TASK-045 – Belege

**Wer und Gerät** · Inhaber mit persönlicher Anmeldung am Büro-PC sowie am iPhone (Safari)
und Android-Handy (Chrome). Für die Restore-Probe einen separaten Rechner verwenden.\
**Voraussetzungen** · Belege und Bankbuchungen aus einem echten Monat. Für die Restore-Probe
braucht es zusätzlich ein eingerichtetes Restic-Ziel und einen Snapshot mit Datenbank und
Belegoriginalen. Ohne Backup-Ziel bleibt die Restore-Probe **offen**.\
**Quelle** · [TASK-045](../.mc/tasks/done/TASK-045-belege-hochladen-ocr-abgleich.md#abnahme),
[Fragen 9 und 11](offene-fragen.md#task-045---belege-hochladen-190-deployt),
[Q4](roadmap.md#7-owner-to-dos-and-open-questions).

- [ ] **Monatsprüfung.** Unter „Finanzen › Belege“ die Belege des Monats erfassen und prüfen.
      Vorgeschlagene Zuordnungen mit den Buchungen vergleichen und passende ausdrücklich
      bestätigen. „Ausgaben ohne Beleg“ mit den verbliebenen Ausgaben vergleichen.\
       **Bestanden, wenn** „Ausgaben ohne Beleg“ für den Monat plausibel ist und eine
      vorgeschlagene Zuordnung erst nach Bestätigung übernommen wird.
- [ ] **Handytest.** Auf beiden Geräten „Beleg fotografieren“ öffnen, ein Foto aufnehmen und den
      Beleg danach prüfen und bestätigen.\
       **Bestanden, wenn** auf beiden Geräten das Foto in unter zehn Sekunden gespeichert ist
      und Prüfen und Bestätigen ohne Zoomen bedienbar sind.
- [ ] **Restore-Probe.** Datenbank und Belegoriginale aus demselben Snapshot auf dem separaten
      Rechner wiederherstellen und nach der
      [Restore-Übung im Runbook](runbook.md#53-restore-übung-vor-m0-dann-monatlich) prüfen.\
       **Bestanden, wenn** die Datenbankprüfung erfolgreich ist und die Prüfsummen aller
      registrierten Belegoriginale übereinstimmen. Das Abnahme-Ergebnis mit Befund gehört
      ins private `hq`; im Log der Roadmap (Runbook Schritt 4) stehen nur Snapshot-ID, Datum
      und Ergebnis, nie Belege oder Beträge.

## TASK-047 – Warenkorb mit WhatsApp-Vorbestellung

**Wer und Gerät** · Inhaber am Handy für die Testbestellung, Verkauf am WhatsApp-Empfangshandy
und am üblichen Erfassungsgerät im Laden.\
**Voraussetzung** · Der Warenkorb ist erreichbar und das Empfangshandy ist im Laden verfügbar.\
**Quelle** · [TASK-047](../.mc/tasks/done/TASK-047-warenkorb-whatsapp-vorbestellung.md#abnahme),
[Frage 10](offene-fragen.md#task-047---warenkorb-mit-whatsapp-vorbestellung-188-deployt).

- [ ] Auf der Website drei Artikel in den Korb legen, einen Abholtermin wählen und die
      vorbereitete Nachricht als Testbestellung an den Laden senden. Im Verkauf die Bestellung
      anhand der eingegangenen Nachricht erfassen.\
       **Bestanden, wenn** der Verkauf Name, alle Positionen und den Abholtermin ohne
      Rückfrage erfassen kann.

## TASK-050 – Navigation der Verwaltung

**Wer und Gerät** · Verkauf am Laden-Tablet, Fahrer am Handy, Backstube am Backstube-Tablet
in der Verwaltung und Inhaber am Büro-PC.\
**Voraussetzung** · Die Navigation ist auf den Betriebsgeräten verfügbar. Am Laden-Tablet in
der tatsächlich genutzten Ausrichtung prüfen und die Lage im Befund festhalten
([A3](offene-fragen.md#sprint-dezember---vorbereitung), offen).\
**Quelle** · [TASK-050](../.mc/tasks/done/TASK-050-navigation-verwaltung-aufraeumen.md#abnahme),
[N3](offene-fragen.md#task-050---navigation-der-verwaltung-entschieden),
[Navigation je Rolle](domains/verwaltung.md#navigation-der-verwaltung-task-050).

- [ ] Der **Verkauf** meldet sich an und wechselt von „Heute“ zu „Vorbestellungen“ und „Rest am Abend“.\
       **Bestanden, wenn** „Heute“ die Startseite ist und hochkant die untere Leiste genau
      „Heute · Vorbestellungen · Rest am Abend · Menü“ zeigt bzw. quer die feste Seitenleiste
      die Ziele direkt anbietet.
- [ ] Der **Fahrer** öffnet am Handy „Abholliste“, „Vorbestellungen“ und „Menü“.\
       **Bestanden, wenn** die untere Leiste diese Ziele zeigt und sie ohne waagrechtes
      Scrollen bedienbar sind.
- [ ] Die **Backstube** öffnet auf dem Tablet in der Verwaltung „Backzettel“ und „Backstube-Tablet“.\
       **Bestanden, wenn** je nach Breite die untere Leiste genau „Backzettel ·
      Backstube-Tablet · Menü“ zeigt oder die feste Seitenleiste beide Ziele direkt anbietet.
- [ ] Der **Inhaber** meldet sich persönlich an und wechselt am Büro-PC über die Seitenleiste von
      „Heute“ zu „Vorbestellungen“, „Kasse“ und „Finanzen“.\
       **Bestanden, wenn** die feste Seitenleiste die Ziele in ihren Gruppen zeigt und den
      aktuellen Bereich markiert.

[TASK-052](../.mc/tasks/done/TASK-052-untere-leiste-e2e-backstube-fahrer.md) ergänzt die
automatisierte E2E-Abdeckung derselben Navigation.

## TASK-054 – Backzettel-Reiter „Tage · Grundmengen“

**Wer und Gerät** · Backstube oder Backstubenleitung am Backstube-Tablet, Inhaber am Büro-PC
mit Drucker.\
**Voraussetzung** · Erst nach dem Deploy prüfen. Nach
[Vorgabe C1](offene-fragen.md#sprint-dezember---vorbereitung) wird der Backzettel nach
Weihnachten ausgeliefert. Bis zum Deploy bleibt die Prüfung **offen**.\
**Quelle** · [TASK-054](../.mc/tasks/done/TASK-054-backzettel-reiter-tage-grundmengen.md#abnahme).

- [ ] Auf beiden Geräten in der Verwaltung „Backzettel“ öffnen, von der Übersicht auf eine
      Tagesseite gehen und zwischen „Tage“ und „Grundmengen“ wechseln.\
       **Bestanden, wenn** der passende Reiter sowie der Menüeintrag „Backzettel“ markiert sind.
- [ ] Am Büro-PC Tageszettel, Backliste und Grundmengen drucken.\
       **Bestanden, wenn** das bisherige Druckbild erhalten bleibt und die Reiter ausgeblendet
      sind.

## TASK-073 – Anbindung der Zeiterfassung

**Wer und Gerät** · Inhaber mit persönlicher Anmeldung am Büro-PC.\
**Voraussetzung** · Die eigenständige Zeiterfassung ist erreichbar. URL, Zugangsschlüssel und
Netzfreigabe sind nach dem Runbook eingerichtet. Die Einrichtung durch den Inhaber steht
laut Task noch aus.\
**Quelle** · [TASK-073](../.mc/tasks/done/TASK-073-zeiterfassung-anbinden.md#umsetzung-09122026),
[Runbook zur Einrichtung und Prüfung](runbook.md#36-konfiguration-ausfüllen).

- [ ] Nach der Einrichtung „Dienstplan › Stunden & Lohn“ öffnen. Meldet die Statuszeile
      Personen ohne Zuordnung, die Zuordnung in der Zeiterfassung nach Runbook ergänzen und
      den nächsten Abruf abwarten.\
       **Bestanden, wenn** die Statuszeile „Zeiterfassung: verbunden“ mit dem Stand des Abrufs
      zeigt und die ergänzten Zuordnungen übernommen sind.

## TASK-082 – Preisschilder für die Theke

**Wer und Gerät** · Verkauf oder Inhaber am Rechner mit Ladendrucker und den Haltern an der
Theke.\
**Voraussetzung** · Die Ausgabe „Schilder“ für die Ladenpreisliste ist verfügbar.\
**Quelle** · [TASK-082](../.mc/tasks/done/TASK-082-preisschilder-drucken.md#umfang),
[Frage 1](offene-fragen.md#task-082---preisschilder-für-die-theke).

- [ ] „Produkte › Preisliste“ öffnen, „Laden“ und die Ausgabe „Schilder“ wählen. Einen
      A4-Bogen im vorgesehenen Format mit acht Schildern drucken, ein Schild an den
      Schnittlinien ausschneiden und in einen Halter
      an der Theke stecken.\
       **Bestanden, wenn** das ausgeschnittene Schild in den Halter passt.

## TASK-083 – Vorbestellungen am Handy ohne Bestellbuch

**Wer und Gerät** · Verkauf am echten Handy im Laden-WLAN, mit Drucker für die Abholliste.\
**Voraussetzungen** · Ein eigenes Konto oder eine persönliche PIN an einem eingerichteten
Gerät. Für die Probe erfundene Kundendaten verwenden. Der Stichtag für den Wechsel zur
App als einzige Quelle bleibt offen.\
**Quelle** · [TASK-083](../.mc/tasks/done/TASK-083-vorbestellungen-am-handy-ohne-bestellbuch.md#ausstehende-abnahme),
[Handy-Durchlauf im Laden](domains/vorbestellungen.md#handy-durchlauf-im-laden),
[Stichtag](offene-fragen.md#task-083---vorbestellungen-ohne-bestellbuch).

- [ ] Anmelden und von „Heute“ unten zu „Vorbestellungen“ wechseln. „Neue Vorbestellung“
      wählen, Name und Telefon eintragen, einen Artikel suchen und seine Menge am Ziffernblock
      eingeben. Einen zweiten Artikel mit Sorte hinzufügen, den Abholtag in der Schnellwahl
      und „Telefon“ als Bestellweg wählen. Speichern.\
       **Bestanden, wenn** der Abholcode erscheint.
- [ ] Die Bestellung nach Namen suchen und die Menge einer Position ändern. In der
      Tagesübersicht den Abholtag wählen, die Abholliste öffnen und ausdrucken. Die
      Testbestellung mit „Bezahlt und übergeben“ abschließen.\
       **Bestanden, wenn** Menge, Sorte und Summe dem geänderten Stand entsprechen, der
      Ausdruck die Bestellung aufführt und die App die Übergabe als bezahlt und übergeben anzeigt.
- [ ] Bei einer weiteren Testbestellung die Verbindung beim Speichern unterbrechen. Nach
      Wiederverbindung erneut speichern und den Namen suchen.\
       **Bestanden, wenn** die Eingaben erhalten bleiben und genau eine passende Bestellung in
      der Liste steht.
- [ ] Bei allen Schritten auf die Bedienbarkeit achten.\
       **Bestanden, wenn** die benötigten Knöpfe gut zu treffen sind, die untere Leiste keinen
      verdeckt und die Seite ohne waagrechtes Scrollen bedienbar ist.

## TASK-085 – Schulungen im Mitarbeiterprofil

**Wer und Gerät** · Inhaber mit persönlicher Anmeldung am Büro-PC mit Drucker.\
**Voraussetzung** · Die Funktion ist ausgeliefert und erfasste Schulungen lassen sich mit
den Nachweisen im betrieblichen Ordner vergleichen. Bis zur Entscheidung des Inhabers
gelten die Pflichten in der App für Verkauf und Backstube.\
**Quelle** · [TASK-085](../.mc/tasks/done/TASK-085-schulungen-im-profil.md#umfang),
[Schulungen im Mitarbeiterprofil](domains/dienstplan.md#schulungen-im-mitarbeiterprofil-task-085),
[offene Fragen](offene-fragen.md#task-085---schulungen-im-mitarbeiterprofil).

- [ ] Im Profil unter „Schulungen“ die angezeigten Fälligkeiten mit den abgelegten
      Nachweisen vergleichen.\
       **Bestanden, wenn** die Fälligkeiten nach der letzten Belehrung bzw. Schulung plausibel
      sind und fehlende Pflichtnachweise als „offen“ erscheinen.
- [ ] Im Reiter „Mitarbeiter“ den „Schulungsnachweis“ auf A4 drucken und im betrieblichen
      Ordner ablegen.\
       **Bestanden, wenn** der Ausdruck den Stand, die Einträge und die Fälligkeiten aller
      aktiven Personen für den Ordner lesbar ausweist.
