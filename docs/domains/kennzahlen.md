# Kennzahlen & Handlungsempfehlungen

In der Verwaltung steht die Seite unter **Auswertung › Kennzahlen** (`/admin/kennzahlen`).
Sie öffnet die letzte abgeschlossene ISO-Woche (Montag bis Sonntag, Ortsdatum Berlin).
Die Wochenwahl erlaubt auch den Blick auf ältere oder laufende Wochen. Zugriff hat der Inhaber
wie bei der Kasse. Die [API](../api/kennzahlen.md) rechnet, die Oberfläche zeigt die Ergebnisse an.

## Datenstand

- Die **Kasse** zeigt den letzten lesbaren Kassentag und die Öffnungstage der gewählten Woche mit Abschluss.
  Ladenzeiten einschließlich Schließtagen, Sonderöffnungen und verkürzten Tagen kommen aus
  der Kalenderlogik des [Dienstplans](dienstplan.md). Bei fehlendem Sonderkalender gelten der
  Wochenplan und die gesetzlichen Feiertage. Ein fehlender Abschluss bleibt eine Lücke.
- **Rest und Backzettel** zeigen vollständig gezählte Öffnungstage aus
  [Rest am Abend](rest-am-abend.md) und freigegebene Öffnungstage aus dem
  [Abgleich](abgleich.md). Ein Tag ist freigegeben, wenn alle für seine Backliste nötigen
  Backzettel freigegeben sind.
- Der **Dienstplan** zeigt den letzten Tag mit geplanten Arbeitsstunden in der gewählten Woche.
  Es zählt nur die Summe aller Arbeitsminuten. Die Abdeckung sagt, ob ein Plan vorhanden ist.
- Der Anteil der **Sammeltasten** teilt den Umsatz der Sammelpositionen durch den positiven
  Positionsumsatz der Woche. Die optionale PLU-Datei und die bekannten Kassenbezeichnungen wie
  „Brot, sonstige“ bestimmen die Zuordnung. Ohne verwertbare Zuordnung oder erkennbare
  Sammelposition bleibt der Wert offen. Bei Lücken in den Positionsdaten bleibt der Anteil offen.
  Das [PLU-Format](../api/kennzahlen.md#optionale-plu-datei) kann ergänzt werden.
- **BWA und Einkaufspreise** fehlen für die Wochenanalyse in der App.

## Kacheln und Treiber

| Kachel                   | Rechnung und Quelle                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Umsatz pro Woche         | Bruttosumme der vorhandenen Kassenabschlüsse, Stornos saldiert, abgebrochene Bons ausgeschlossen. Netto wird nach der USt-Korrektur im Kassenkonverter belastbar.                                                                                                                                                                                                                                                                                 |
| Bons pro Woche           | `receiptCount` aus den Tagesabschlüssen ohne Storno-Gegenbuchungen und abgebrochene Bons.                                                                                                                                                                                                                                                                                                                                                         |
| Bon-Durchschnitt         | Bruttoumsatz geteilt durch die Anzahl der zählbaren Bons.                                                                                                                                                                                                                                                                                                                                                                                         |
| Umsatz je Öffnungsstunde | Bruttoumsatz geteilt durch die Öffnungsstunden der Tage mit Kassenbericht, entsprechend dem Öffnungskalender.                                                                                                                                                                                                                                                                                                                                     |
| Restquote (Stück)        | Summe gezählter Stückreste geteilt durch Stückmengen für den Laden (gebacken abzüglich CAP), nach `RATE_BASIS` aus Rest am Abend. Freigegebene Backzettel und vollständige Zählzeilen sind die Grundlage. Bei teilweiser Zählung ist die Quote als unvollständig markiert. Geprüft werden müssen Tage mit mehr Rest als Backmenge für den Laden. Solche Tage entfallen aus der Rechnung. Andere Mengeneinheiten stehen getrennt in Rest am Abend. |
| Umsatz je Personalstunde | Bruttoumsatz geteilt durch geplante Arbeitsstunden aller Bereiche. Pausen werden abgezogen. Nachtschichten zählen minutengenau am jeweiligen Kalendertag.                                                                                                                                                                                                                                                                                         |

Ist eine Woche noch offen oder fehlen Abschlüsse an Öffnungstagen, sind Kassenwerte mit vorhandenen
Teilwerten als unvollständig markiert. Ein Bericht an einem kalendarischen Schließtag wird beim
Wochenumsatz mitgezählt und kennzeichnet die Woche zur Prüfung. Fehlen Wert oder Nenner, liefert
die API `null` samt Grund. Für Trends müssen beide Wochen je Kennzahl vollständig sein und der
Vergleichswert muss positiv sein. Die Differenz ist `(Wert − Vergleichswert) ÷ Vergleichswert` in
Prozent. Verglichen werden die Vorwoche und dieselbe ISO-Wochennummer im Vorjahr, sofern sie dort
existiert.

Treiber sind Umsatz und Bons je Wochentag mit dem Mittel der vergleichbaren Tage aus den vier
Vorwochen, der Bruttoumsatz je Kassenstunde und je fünf umsatzstarke und umsatzschwache Warengruppen
bzw. Kassenpositionen. Für den Wochentagsvergleich zählen normale Öffnungstage mit denselben
Öffnungszeiten und Kassenbericht. Das Stundenprofil zeigt die Stunden mit erfassten Zeitstempeln.
Warengruppen kommen aus der PLU-Zuordnung oder `group_name`. Für nicht gruppierte Positionen
steht die Kassenbezeichnung. Bei einem bekannten Sammelanteil über 10 % erscheint der Hinweis
zur Warengruppe, deren Umsatz als Gruppensumme sichtbar bleibt.

Zielbänder beginnen leer. Der Inhaber setzt oder löscht je Kachel eine Untergrenze, eine
Obergrenze oder beide. Die Grenzen zählen zum Zielband. Restquoten-Ziele werden in Prozent
eingegeben. Die Statusbewertung erscheint bei vollständigem Kennzahlenwert.

## Empfehlungen und Experimente

Die Regeln stehen in `kennzahlen-woche.core.js`. Die Schwellen sind Prüfauslöser für Experimente.
Die Reihenfolge entscheidet, welche höchstens drei Hinweise erscheinen.

| Regel                        | Datenbasis und Auslöser                                                                                                                                                                                                                                              | Testplan                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Zählroutine                  | Abgeschlossene Woche, mindestens zwei Öffnungstage, alle Backzettel freigegeben und weniger als 80 % dieser Tage vollständig gezählt.                                                                                                                                | Zwei Wochen Ausgangslage und vier Wochen feste Routine, gemessen an vollständigen Zähltagen.   |
| Backmenge an einem Wochentag | Vier vollständige Vorwochen mit vergleichbaren Tagen und prüffreien Stückzählungen. Die Restquote dieses Wochentags lag in jeder Woche mindestens 5 Prozentpunkte über der jeweiligen Wochenquote. Bei mehreren Tagen zählt der höchste Mindestabstand.              | Acht Wochen im Wechsel mit üblicher und verringerter Menge, gemessen an der Stück-Restquote.   |
| Warenkorb                    | Fünf abgeschlossene, vollständige Kassenwochen mit gleich vielen Öffnungstagen und positiven Bonzahlen. Der Bon-Durchschnitt fällt vier Wochen hintereinander, während höchste und niedrigste Bonzahl höchstens 10 % auseinanderliegen (bezogen auf die niedrigste). | Acht Wochen im Wechsel mit und ohne sichtbare Produktempfehlung, gemessen am Bon-Durchschnitt. |
| Hinweis vor dem Laden        | Aktueller Wochentag mit Bericht sowie vier vergleichbare Vorwochentage mit positivem Bonmittel. Die aktuelle Bonzahl liegt mindestens 20 % unter dem Mittel. Bei mehreren Tagen zählt der größte relative Rückgang.                                                  | Acht Wochen im Wechsel mit und ohne Hinweis, gemessen an Bons am Testtag.                      |

Jeder Vorschlag nennt die Beobachtung und die Datenquelle, trägt „Hinweis, kein Beweis“ und
enthält eine Messgröße, Leitplanken und eine Abbruchregel. Das Experiment-Log hält Hypothese,
Messgröße, Zeitraum, Status, optionalen Ergebnistext und die Bewertung fest. Der Inhaber
entscheidet, welches Experiment er erfasst und auswertet.

## Datenschutz

In Wochenantworten stehen keine Beschäftigten, Bediener, Kunden oder Personen-IDs. Kassenwerte
werden auf Tages-, Stunden- und Positionsebene ausgewertet. Für Arbeitszeit wird nur die Summe
aller Schichten verarbeitet, ohne Mitarbeiterdaten zu laden. Zielbänder und Experimente bleiben
in der Box-DB. Ersteller und Bearbeiter werden intern gespeichert. Die API gibt diese Zuordnung
nicht aus. Das Audit protokolliert Aktion und Objekt ohne Zielwerte oder Experimenttexte.
