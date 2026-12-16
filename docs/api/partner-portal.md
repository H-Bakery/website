# Partnerportal-API (TASK-106)

Für „Bäckerei Heusser Partner“ (`apps/bakery-partner`, Domain: [partnerportal.md](../domains/partnerportal.md)).
Zwei Teile: die **Partner-Endpunkte** unter `/api/extern/partner/*` (Kontoart `partner` des
öffentlichen Zugangs, [extern.md](./extern.md)) und die **Verwaltung** unter `/api/geschaeftskunden`.
Antworten `{ success, data }`, Fehler `{ success: false, error, message }` (deutsch).

Der Partner-Teil gibt es nur mit `EXTERN_API=an`; sonst 404.

## Partner-Endpunkte (`/api/extern/partner`)

Ohne Anmeldung (Limit: 10 falsche Versuche je Login und IP, 30 je IP, danach 429):

| Aufruf                                       | Zweck                                                                                                                                    |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/login` `{ login, password }`     | Anmeldung → `{ token, refreshToken, expiresIn }`; falsch/unbekannt/gesperrt antworten gleich (401 `invalid_credentials`)                 |
| `POST /auth/einladung` `{ token, password }` | Einladungslink einlösen (einmalig, 7 Tage): Passwort setzen, Zugang aktiv, angemeldet; ungültig/abgelaufen/benutzt: 410 `invite_invalid` |

Mit Partner-Token (Erneuern/Abmelden: `/auth/refresh`, `/auth/logout` aus extern.md). **Jeder** Aufruf
nimmt den Geschäftskunden aus dem Token, nie aus der Anfrage; fremde und unbekannte Nummern geben
dieselbe 404.

| Aufruf                           | Antwort                                                                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `GET /me`                        | Name der Person, Geschäftskunde (Name, Art), `hasBackschrank`                                                                 |
| `GET /start`                     | nächste Bestellung, Zahl offener Anfragen, offene/überfällige Rechnungen (Summe), `hasBackschrank`                            |
| `GET /sortiment`                 | bestellbare Produkte (Preis, `leadHours`), frühester Tag, letzter Tag, gesperrte Tage                                         |
| `GET /bestellungen`              | eigene Anfragen aus dem Portal **und** eigene (zugeordnete) Vorbestellungen, neueste Abholung zuerst                          |
| `GET /bestellungen/:ref`         | Details; `ref` = `b<Nr>` (Portal-Anfrage) oder `v<Nr>` (Vorbestellung)                                                        |
| `GET /bestellungen/:ref/vorlage` | „Nochmal bestellen“: Positionen gegen das heutige Sortiment geprüft, `unavailable[]`, frühester Tag                           |
| `POST /bestellungen`             | neue Anfrage `{ pickupDate, pickupTime?, note?, requestId?, items: [{ productId, quantity }] }`                               |
| `GET /rechnungen`                | eigene ausgestellte/stornierte Rechnungen: Nummer, Datum, fällig, Betrag, Status `offen`/`ueberfaellig`/`bezahlt`/`storniert` |
| `GET /rechnungen/:id/pdf`        | das festgeschriebene PDF (ZUGFeRD) der eigenen Rechnung                                                                       |
| `GET /backschrank?weeks=8`       | nur Art `backschrank`: Summen, je Woche, je Produkt (aus `partner-stats`), sonst 404                                          |

Statusanzeige der Bestellungen: `angefragt` (Eingang, zählt noch nirgends), `bestaetigt` (übernommen =
Vorbestellung), `bereit`, `abgeholt`, `abgelehnt` (mit Grund), `storniert`.

Prüfungen der Bestellung (`partner-portal.core.js`): Menge 1–999, höchstens 50 Positionen, gleiche
Produkte werden zusammengefasst; **Preis und Name immer aus dem Katalog**, nie aus der Anfrage;
Wunschtermin frühestens morgen und nach dem Vorlauf der Positionen (`lead-time.ts` des Shops, Torten
48 h, Kuchen 24 h), höchstens im Fenster der Vorbestellungen, nicht an Ruhetagen/Schließtagen
(`PreordersService.pickupDays()`); höchstens 20 offene Anfragen je Kunde (429); gleiche `requestId` =
dieselbe Bestellung.

## Verwaltung (`/api/geschaeftskunden`)

`inhaber` mit persönlicher Sitzung (Passwort), außer **Eingang**: `inhaber` und `verkauf`.

| Aufruf                                                                   | Zweck                                                                                                                                                                                    |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /`, `POST /`, `GET /:id`, `PUT /:id`                                | Geschäftskunden (Name, Art `backschrank/verein/gastro/sonstige`, `partnerId` nur bei Backschrank, Kontakt, Anschrift, Notiz, `active`); inaktiv beendet alle Sitzungen                   |
| `POST /:id/einladung` `{ login, displayName? }`                          | neuer Zugang oder neuer Link (setzt Passwort zurück, beendet Sitzungen). Antwort enthält `token` und `inviteUrl` (`PARTNER_APP_URL` + `/#einladung=…`) **einmalig**                      |
| `POST /zugaenge/:id/sperren` · `/entsperren`, `DELETE /zugaenge/:id`     | sperrt/entfernt, wirkt sofort                                                                                                                                                            |
| `PUT\|DELETE /:id/rechnungen/:invoiceId`                                 | Rechnung zuordnen/lösen                                                                                                                                                                  |
| `PUT\|DELETE /:id/vorbestellungen/:preorderId`                           | Vorbestellung zuordnen/lösen (Vorbestellungen aus „Übernehmen“ sind schon zugeordnet)                                                                                                    |
| `GET /eingang?status=neu\|uebernommen\|verworfen`, `GET /eingang/anzahl` | Anfragen aus dem Portal                                                                                                                                                                  |
| `POST /eingang/:id/uebernehmen` `{ pickupDate?, pickupTime? }`           | legt die Vorbestellung an (Kanal `telefon`, Name des Kunden, Notiz „Partnerportal P-…“, alle Regeln der Vorbestellung: Ruhetage, Fenster); erst jetzt zählt sie. Zweites Übernehmen: 409 |
| `POST /eingang/:id/verwerfen` `{ reason? }`                              | verwirft; der Partner sieht den Grund                                                                                                                                                    |

## Tabellen (Migration 20271010)

`geschaeftskunden`, `extern_partner_zugaenge` (Login eindeutig; `password_hash` nur im Scope
`withSecrets`; `invite_hash` = SHA-256 des Links), `partner_bestellungen` (Eingang; `items` als JSON mit
Preis-Snapshot), je eine neue optionale Spalte `business_customer_id` an `invoices` und `preorders`.

## Sicherheit

- Partner-Konten und -Tokens sind getrennt von `users`/Sitzungen der Verwaltung (Tests in beide
  Richtungen: Partner-Token an Verwaltungsrouten = 401, Verwaltungs-Token an Partnerrouten = 401).
- Anmeldung/Einladung nehmen Passwort und Link nur im Körper (nie in der URL); der Link steht im
  Fragment (`#einladung=`), das kein Server sieht. Login braucht für unbekannte Konten gleich lange
  (Dummy-scrypt).
- Audit-Zeilen ohne Namen, Logins, Passwörter oder Links (nur Nummern und Vorgang).
- Zwei-Partner-Test: Rechnungen, PDF, Bestellungen, Vorlagen und Backschrank liefern nie Daten eines
  anderen Geschäftskunden.
