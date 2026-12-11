# Kennzahlen & Handlungsempfehlungen

In der Verwaltung steht die Seite unter **Auswertung › Kennzahlen** (`/admin/kennzahlen`).
Sie öffnet die letzte abgeschlossene ISO-Woche (Montag bis Sonntag, Ortsdatum Berlin).
Die Wochenwahl erlaubt auch den Blick auf ältere oder laufende Wochen. Zugriff hat der Inhaber
wie bei der Kasse. Die [API](../api/kennzahlen.md) rechnet, die Oberfläche zeigt die Ergebnisse an.

## Datenstand

- Die **Kasse** zeigt den letzten auswertbaren Kassentag und die Öffnungstage der gewählten Woche mit Abschluss.
  Ladenzeiten einschließlich Schließtagen, Sonderöffnungen und verkürzten Tagen kommen aus
  der Kalenderlogik des [Dienstplans](dienstplan.md). Bei fehlendem Sonderkalender gelten der
  Wochenplan und die gesetzlichen Feiertage. Fehlt bei einem Abschluss des Tages die gültige
  Bonliste, bleibt der Tag eine Lücke. Eine ausdrücklich leere Bonliste zählt mit null Bons.
- **Rest und Backzettel** zeigen vollständig gezählte Öffnungstage aus
  [Rest am Abend](rest-am-abend.md) und freigegebene Öffnungstage aus dem
  [Abgleich](abgleich.md). Ein Tag ist freigegeben, wenn alle für seine Backliste nötigen
  Backzettel freigegeben sind. Der Datenstand nennt den Status für jeden Öffnungstag.
- Der **Dienstplan** zeigt den letzten Tag mit geplanten Arbeitsstunden in der gewählten Woche.
  Die Abdeckung zählt Öffnungstage mit positiven Planstunden. Bei fehlender Abdeckung
  bleibt ein vorhandener Wert als Teilwert sichtbar. Trend und Zielbewertung entfallen.
- Der Anteil der **Sammeltasten** teilt den Umsatz der mit `sammeltaste: true` zugeordneten
  Positionen durch den Positionsumsatz der Woche. Beide Summen schließen `netted`-Positionen
  aus. Bei einem positiven Positionsumsatz gilt dieselbe Rechnung je Warengruppe.
  Ohne die neue PLU-Liste bleiben die bisherigen Zuordnungen und bekannte Kassenbezeichnungen
  wie „Brot, sonstige“ nutzbar. Null Prozent erfordern eine belegte Klassifikation aller
  Positionen mit Umsatz. Bei lückenhafter Kassenabdeckung oder unbekannter Klassifikation ist
  ein berechenbarer Anteil als Teilwert gekennzeichnet. Bei Lücken in den Positionsdaten bleibt
  der Anteil offen. Der Datenstand nennt die Anzahl verschiedener PLUs der Woche ohne Eintrag
  und die Anzahl der Einzel-PLUs der Woche, deren Eintrag in der neuen Liste keine Produkt-ID
  enthält. Für diese zweite Zahl zählen als Einzelartikel markierte PLUs (`sammeltaste: false`).
  Die Anzahl unsicherer Einträge bezieht sich auf die gesamte Datei.
  Siehe [PLU-Format](../api/kennzahlen.md#optionale-plu-datei).
- **BWA und Einkaufspreise** fehlen für die Wochenanalyse in der App.

## Kacheln und Treiber

| Kachel                   | Rechnung und Quelle                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Umsatz pro Woche         | Bruttosumme der vorhandenen Kassenabschlüsse, Stornos saldiert, abgebrochene Bons ausgeschlossen. Zusätzlich steht Netto aus `net_revenue` oder der Summe `vat_breakdown[*].net` für dieselben Abschlüsse. Fehlt bei mindestens einem Abschluss des Tages beides, nennt die Kachel die betroffenen Kassentage und zeigt nur brutto.                                                                                                               |
| Bons pro Woche           | `receiptCount` aus den Tagesabschlüssen ohne Storno-Gegenbuchungen und abgebrochene Bons.                                                                                                                                                                                                                                                                                                                                                         |
| Bon-Durchschnitt         | Centgerundeter Bon-Durchschnitt aus dem Kassenaggregat bei positiver Bonzahl.                                                                                                                                                                                                                                                                                                                                                                     |
| Umsatz je Öffnungsstunde | Bruttoumsatz geteilt durch die Öffnungsstunden derselben Kalendertage. In beide Summen gehen nur Öffnungstage mit auswertbarem Kassenbericht ein.                                                                                                                                                                                                                                                                                                 |
| Restquote (Stück)        | Summe gezählter Stückreste geteilt durch Stückmengen für den Laden (gebacken abzüglich CAP), nach `RATE_BASIS` aus Rest am Abend. Freigegebene Backzettel und vollständige Zählzeilen sind die Grundlage. Bei teilweiser Zählung ist die Quote als unvollständig markiert. Geprüft werden müssen Tage mit mehr Rest als Backmenge für den Laden. Solche Tage entfallen aus der Rechnung. Andere Mengeneinheiten stehen getrennt in Rest am Abend. |
| Umsatz je Personalstunde | Bruttoumsatz geteilt durch geplante Arbeitsstunden aller Bereiche. Pausen werden abgezogen. Nachtschichten zählen minutengenau am jeweiligen Kalendertag.                                                                                                                                                                                                                                                                                         |

Die Wochenkachel verlangt die neuen Nettofelder, weil `vat_totals` vor der Konverterkorrektur
7 % und 0 % vermischen konnte. Die Finanzkennzahlen verwenden den Fallback in ihrer als
„Zahlungssicht“ gekennzeichneten Auswertung.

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
Warengruppen kommen aus `warengruppe` in der PLU-Zuordnung oder aus `group_name` im Bericht.
Für nicht gruppierte Positionen steht die Kassenbezeichnung. Die Positionsranglisten
schließen markierte Korrekturpaare aus. Bei einem bekannten Sammelanteil über 10 % erscheint
der Hinweis zur Warengruppe, deren Umsatz als Gruppensumme sichtbar bleibt.

Zielbänder beginnen leer. Der Inhaber setzt oder löscht je Kachel eine Untergrenze, eine
Obergrenze oder beide. Die Grenzen zählen zum Zielband. Restquoten-Ziele werden in Prozent
eingegeben. Restquote und Zielgrenzen werden für Bewertung und Anzeige auf zwei
Prozent-Nachkommastellen gerundet. Die Statusbewertung erscheint bei vollständigem Kennzahlenwert.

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
enthält eine Messgröße, eine Erfolgsschwelle, Leitplanken und eine Abbruchregel. Die Prüfschwellen
für die Auswertung sind mindestens 80 % vollständige Zähltage bei einer Verbesserung gegenüber
der Ausgangslage, mindestens 2 Prozentpunkte weniger Stück-Rest, mindestens 5 % mehr im
Bon-Durchschnitt oder mindestens 10 % mehr Bons je Testtag im Mittel. Die letzten drei
Schwellen beziehen sich auf die jeweiligen Vergleichszeiträume.

Das Experiment-Log hält Hypothese, Messgröße, Zeitraum, Status, optionalen Ergebnistext und die
Bewertung fest. Der Inhaber kann ein Experiment auch ohne hinterlegte Erfolgsschwelle anlegen.

## Datenschutz

In Wochenantworten stehen keine Beschäftigten, Bediener, Kunden oder Personen-IDs. Kassenwerte
werden auf Tages-, Stunden- und Positionsebene ausgewertet. Für Arbeitszeit wird nur die Summe
aller Schichten verarbeitet, ohne Mitarbeiterdaten zu laden. Zielbänder und Experimente bleiben
in der Box-DB. Ersteller und Bearbeiter werden intern gespeichert. Die API gibt diese Zuordnung
nicht aus. Das Audit protokolliert Aktion und Objekt ohne Zielwerte oder Experimenttexte.
