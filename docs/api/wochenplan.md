# Wochenplan (TASK-097)

Anna schickt am Montag den Wochenplan (OpenClaw-Command-Job `mitarbeiter-wochenplan` auf dem Pi,
`agent/fleet/skills/bakery-whatsapp/wochenplan.py`). Die App liefert dafür **alle Angaben der Woche
in einer Antwort**; Texte und Zahlenformat entscheidet das Skript, nie ein Modell.

Code: Regeln in `src/services/wochenplan.core.js` (Woche über `kennzahlen-woche.core.js`,
Öffnungszeiten und Besetzung über `vacation.core.js` - keine zweite Formel), Lesen und Hinweise in
`src/services/wochenplan.service.ts`, Routen `src/routes/wochenplan.routes.ts`, Tests
`tests/unit/wochenplanCore.test.js`, `tests/integration/wochenplan.test.ts`. Verwaltung:
Karte „Hinweise der Woche“ in der Wochenansicht des Dienstplans.

## Endpunkte (`{ success, data }`, Fehler mit deutscher `message`)

| Methode und Pfad                     | Rolle                                             | Zweck                                                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/wochenplan/:kw`            | `inhaber`, `verkauf` (Annas Bot-Konto `anna-bot`) | Plan der ISO-Woche `JJJJ-Www`                                                                                                                                                         |
| `GET /api/wochenplan/:kw/kennzahlen` | `inhaber`, `anna-bot`, persönliche Sitzung        | Kacheln der Wochenkennzahlen (Umsatz, Bons, Restquote, Umsatz je Personalstunde …, mit Vorwoche und Vorjahreswoche) für den Wochenbericht; gleiche Quelle wie `/api/kennzahlen/woche` |
| `GET /api/wochenplan/:kw/hinweise`   | `inhaber`, persönliche Sitzung                    | „Hinweise der Woche“ lesen                                                                                                                                                            |
| `PUT /api/wochenplan/:kw/hinweise`   | `inhaber`, persönliche Sitzung                    | `{ text }` setzen (leer/`null` löscht, höchstens 1500 Zeichen)                                                                                                                        |

Ungültige Woche: 400 `invalid_week`. Hinweise: 400 `invalid_hinweise` / `invalid_body`.

## Zwei getrennte Teile

`data.tage[]` - **ohne Namen**, darf in die Mitarbeitergruppe: je Tag `datum`, `wochentag`,
`geschlossen`, `tagesart`/`bezeichnung`/`zusatz`/`feiertag`, `oeffnungszeiten` (`{ opens, closes }`
oder `null`), `schichten` (`anzahl`, `gruppen[]` = Bereich, `von`, `bis`, `anzahl`, und `personen[]` mit **Kürzel**, Bereich, Zeiten),
`grosseBestellungen[]` (Code, Abholzeit, Ort, Stück, Positionen - ohne Kundschaft),
`partnerlieferungen[]` (Partner, Positionen, Stück, `vorlage`).

`data.inhaber` - **mit Namen**, nur für den Inhaber und das Konto `anna-bot` aus einer persönlichen
Sitzung (jedes andere `verkauf`-Konto bekommt den Schlüssel gar nicht): `tage[]` mit `schichten`
(Name, Bereich, Zeiten), `verkaufLuecken` (unbesetzte Abschnitte der Öffnungszeit, Pause ohne
Vertretung) und `bestellungen` (Code → Kundenname); `offeneEingaenge` = neue Einträge im
WhatsApp-Eingang.

`data.kassenpflege` (oberste Ebene, **nur** für dieselben Leser wie `inhaber`) - offene Aufgaben der
Kassenpflege (TASK-098: Arten `hq_geaendert`, `preis`, `hq_fehlt`) als `[{ titel, art, key }]`; eine
leere Liste heißt „nichts zu tun“. Ist die Quelle nicht eingerichtet oder ausgefallen
(`no-config`/`no-data`, Skriptfehler), **fehlt das Feld** (nicht `[]`), die App warnt im Log und der
Plan kommt trotzdem. Punkte „zur Kenntnis“ (Tasten ohne Produkt, unklare Zuordnung) stehen nicht
darin. Das Skript zeigt sie als Abschnitt „Kassenpflege“.

Dazu `hinweise` (`text`, `aktualisiert` oder `null`), `grosseBestellungAbStueck` (20; große
Vorbestellung = Summe der Stück-Positionen, nicht storniert), `von`, `bis`, `heute`.

Der Name `anna-bot` steht einmal in `wochenplan.core.js` (`BOT_USERNAMES`). Das Konto hat die Rolle
`verkauf`; der Dienstplan selbst bleibt `inhaber`-only.

## Kürzel

Die Mitarbeitergruppe sieht Kürzel statt Namen (Entscheidung des Inhabers, 2026-12-15), berechnet
in `kuerzelFor` (`wochenplan.core.js`): Anfangsbuchstaben von Vor- und Nachname („AM“); teilen sich
zwei Personen ein Kürzel, die ersten zwei Buchstaben des Vornamens plus die Nachname-Initiale
(„AnM“); ohne Nachname die ersten zwei Buchstaben des Vornamens; bleibt eine Kollision (gleicher
Name), hängt eine Zahl an. Gesucht wird unter allen Personen mit Schicht oder Abwesenheit in der
Woche. Volle Namen stehen nur in `inhaber.tage[].schichten`.

## Offen / bewusst nicht gebaut

- Aktionen der Woche (TASK-101) fehlen noch; das Skript lässt den Abschnitt weg, solange die Quelle fehlt.
- Offene Rechnungen und Freigaben stehen noch nicht im Plan.
- Nach einer Änderung des Dienstplans kommt kein automatischer Nachtrag.
