# Wochenkennzahlen und Experiment-Log

Alle Endpunkte unter `/api/kennzahlen` brauchen eine Sitzung mit Rolle `inhaber`
(wie die Kassenberichte, auch an der PIN-Station). Antworten tragen `Cache-Control: no-store`.
Erfolg ist `{ "success": true, "data": … }`, Fehler haben `success: false`, `error` und
eine deutsche `message`.

| Methode und Pfad           | Eingabe und Antwort                                                                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /woche?week=JJJJ-Www` | ISO-Woche, standardmäßig die letzte abgeschlossene Woche in Berlin. Ungültige Kalenderwoche oder mehrfacher Parameter ergibt 400 `invalid_week`.      |
| `GET /ziele/:key`          | Zielband `{min,max}` oder `null`.                                                                                                                     |
| `PUT /ziele/:key`          | Ersetzt das Zielband und gibt es zurück. Mindestens eine Grenze ist eine endliche Zahl, die andere darf fehlen oder `null` sein. Es gilt `min ≤ max`. |
| `DELETE /ziele/:key`       | Löscht die Vorgabe. Antwort `null`, auch wenn noch kein Ziel gesetzt war.                                                                             |
| `GET /experimente`         | Experimente absteigend nach Startdatum und ID.                                                                                                        |
| `POST /experimente`        | Legt ein Experiment an. Antwort 201 mit Experiment und ID.                                                                                            |
| `PUT /experimente/:id`     | Ersetzt die Eingaben eines vorhandenen Experiments. Antwort 200 mit Experiment und ID.                                                                |

Die Wochenantwort enthält Woche und Zeitraum, Wochenlinks, `datenstand`, `kacheln`,
`treiber`, `empfehlungen` und bei leerer Liste `empfehlungen_hinweis`. Für jede Kachel
gibt es `wert`, `einheit`, `status` (`ok | no-data | unvollstaendig`), `fehlt`,
`hinweis`, `quellen`, `zeitraum`, `vorwoche`, `vorjahreswoche`, `zielband` und
`zielstatus`. Trends geben Vergleichswoche, Vergleichswert, Differenz in Prozent und bei
fehlender Differenz den Grund aus. Bei fehlender Grundlage sind Wert bzw. Differenz `null`.
Bei gesetztem Zielband und fehlendem oder unvollständigem Kennzahlenwert ist `zielstatus` null.
Die Wochenwahl akzeptiert nur Wochen, für die auch die vier Vorwochen im Kalenderbereich
des Rest-Dienstes liegen. Das früheste unterstützte Kalenderjahr ist 0100. Eine Woche außerhalb
des Bereichs liefert 400 `invalid_week`.

Der Eintrag `backzettel` im Datenstand führt unter `freigaben` je Öffnungstag `datum` und
`status` auf. Die Statuswerte sind `freigegeben`, `geplant` (Freigabe offen), `fehlt`,
`zukuenftig` und `unbekannt` (Freigabe nicht prüfbar).
Die Empfehlungen enthalten die vorgeschlagene `erfolgsschwelle` unter `testplan`.
Sie ist keine Pflichtangabe im Experiment-Log.

[Formeln und Datenquellen](../domains/kennzahlen.md)

Die Zielschlüssel sind `umsatz`, `bons`, `bon_durchschnitt`, `umsatz_oeffnungsstunde`,
`restquote` und `umsatz_personalstunde`. Experiment-Eingaben enthalten `hypothese` und
`messgroesse` (beide Pflicht), `start` und `ende` im Format `JJJJ-MM-TT` (Ende ab Start),
`status` (`geplant` als Vorgabe, `laeuft`, `ausgewertet`, `abgebrochen`),
`ergebnis` (Text oder `null`) und `bewertung` (`gewirkt`, `nicht_nachweisbar`,
`geschadet` oder `null`). Unbekannter Zielschlüssel oder nicht vorhandene ID ergibt
404 `not_found`. Andere ungültige Eingaben ergeben 400 `validation_failed`.

Die additive Migration `20270810000000-kennzahlen-experimente.js` legt
`kennzahlen_ziele` und `kennzahlen_experimente` an. Änderungen und ihre Audit-Einträge
schreiben in derselben DB-Transaktion. Antworten enthalten keine Mitarbeiter- oder Benutzerfelder.

## Optionale PLU-Datei

Die API sucht `config/plu-produkte.yaml` relativ zum hq-Stamm der Backzettel-Quelle.
Minimalformat als Map (synthetische Einträge):

```yaml
'501':
  produkt: Musterbrot
  gruppe: Brot
  sammel: false
'599':
  gruppe: Brot
  sammel: true
```

Alternativ ist eine Liste mit `plu` pro Eintrag möglich:

```yaml
- plu: '599'
  gruppe: Brot
  sammel: true
```

Die PLU besteht aus Ziffern. Für eine PLU mit führenden Nullen empfiehlt sich ein
YAML-String in Anführungszeichen. `produkt`, `gruppe` und `sammel` sind optional.
`sammel: false` kennzeichnet einen ausdrücklich geprüften Einzelartikel. Die unvollständige
oder fehlende Zuordnung ist im Datenstand erkennbar. Unbekanntes Format wird als
„PLU-Zuordnung nicht lesbar“ gemeldet. `group_name` und deterministisch erkennbare
Sammelbezeichnungen aus den vorhandenen Kassenberichten bleiben nutzbar.
