# Externer Zugang `/api/extern` (TASK-104)

Der schmale, öffentliche Teil der API für das Partnerportal ([TASK-106](../../.mc/tasks/)) und die
Kunden-App (TASK-105). Betrieb, Tunnel und Notaus: [runbook.md §7.1](../runbook.md). Entscheidung zum
Weg: [fernzugriff-fahrer.md](../fernzugriff-fahrer.md) (Weg B).

> **Umzug geplant (TASK-111):** Die öffentliche API zieht auf die eigene App der Hetzner-VM. Pfade,
> Felder und Fehlercodes bleiben gleich; die Box gleicht nur noch ausgehend ab. Bis zum Umbau
> beschreibt diese Seite die (nie eingeschaltete) Fassung in der Box-API. Design:
> [konzepte/oeffentlicher-server-vm.md](../konzepte/oeffentlicher-server-vm.md).

## Grundsätze

- **Getrennt von der Verwaltung.** Eigener Router, vor dem globalen Guard von `app.ts` eingehängt. Er
  teilt keine Sitzung, kein Cookie, keine Rolle. Ein Verwaltungs-Token gilt dort nicht (401), ein
  externes Token gilt in keiner anderen Route (401) - beides getestet
  (`tests/integration/extern.test.ts`).
  - eigene Tabellen: `extern_sessions`, `extern_refresh_tokens` (Migration 20271001); die Konten selbst
    liegen je Art in eigener Tabelle (`extern_partner_zugaenge`, später `extern_kunden`), **nicht**
    in `users`
  - eigenes Signaturgeheimnis (`EXTERN_JWT_SECRET`, sonst aus `JWT_SECRET` per HMAC abgeleitet),
    eigene Claims (`typ: extern-access`, `aud: bakery-extern`), Refresh-Tokens mit Präfix `ex_`
- **Eigener Listener:** mit `EXTERN_API=an` hört ein zweiter Express-Server auf `127.0.0.1:EXTERN_PORT` (5001), der **nur** `/api/extern` kennt; der Tunnel (Caddy-Block `extern`, Positivliste auf der rohen URI) zeigt dorthin, nie auf `:5000`. Fehlermeldungen unbekannter Pfade nennen den Pfad nicht.
- **Anmelde-Bremse (Baustein `loginGate`):** jede Kontoart hängt `extern.loginGate(kind, usernameOf)` vor ihren Login: Fehlversuche je IP + Name (5/5 min), je IP über alle Namen (30/5 min) → 429 mit `Retry-After`; je Name über alle IPs wird nur **verzögert** (250 ms je Fehlversuch im Fenster von 15 min, höchstens 3 s), nie gesperrt - sonst könnte ein Fremder ein Partnerkonto dauerhaft aussperren; jede 401 schreibt `extern_login_failed` (nur Kontoart, nie den Namen).
- **Aufräumen:** `purgeExpired()` läuft beim Start und stündlich.
- **Schalter `EXTERN_API=an`**, Standard aus: aus = jede Anfrage unter `/api/extern` antwortet 404
  (`not_found`), auch Preflight.
- **CORS** nur für `EXTERN_CORS_ORIGINS` (exakter Vergleich). Der globale CORS-Filter und der
  JSON-Parser der Verwaltung gelten hier nicht.
- **Limits:** je IP 240 Anfragen/Minute, je Konto 240/Minute (nach dem Token-Guard), `/auth/refresh`
  30/Minute je IP, Körper höchstens 32 kB. Überschreitung: 429 `too_many_requests`. Anmeldung und
  Einladung haben eigene, strengere Limits (je Kontoart).
- **Fehler** wie überall `{ success: false, error, message }` mit deutschem Text; unerwartete Fehler
  immer nur als allgemeines 500 ohne Details.
- **Keine Kundendaten in Logs:** das Zugriffsprotokoll (`[extern] METHODE PFAD - STATUS - ms`) hat
  weder Query noch Körper; Tokens, Einladungen und Passwörter reisen nie in der URL. Das `audit_log`
  hat für jede schreibende Aktion eine Zeile (ohne Personendaten, Passwörter, Tokens).

## Endpunkte

| Methode + Pfad                          | Anmeldung | Antwort                                                                                               |
| --------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------- |
| `GET /oeffentlich/sortiment`            | nein      | `{ success, data: [Produkt], count }` - nur Positivliste (`extern-public.core.js`)                    |
| `GET /oeffentlich/oeffnungszeiten`      | nein      | `{ success, data: { zeiten: { "1": null \| {opens, closes}, … }, quelle } }`                          |
| `POST /auth/refresh` `{ refreshToken }` | -         | `{ success, data: { token, refreshToken, expiresIn } }`; 409 `refresh_superseded` / 401 = Sitzung weg |
| `POST /auth/logout` `{ refreshToken }`  | -         | `{ success, message }` - beendet die Sitzung                                                          |
| `/<art>/…`                              | je Art    | Router der Kontoart (`partner`: [partner-portal.md](./partner-portal.md), `kunde`: TASK-105)          |

Produktfelder: `id, name, category, price (Euro, Zahl), short_description, description, allergens,
vegan, seasonal, image`. Nur Produkte mit `available !== false` aus dem freigegebenen hq-Stand (wie
die Landingpage). Öffnungszeiten: die in der Verwaltung gespeicherten (`quelle: eingestellt`), sonst
die Standardzeiten (`quelle: standard`); Ruhetag = `null`.

## Kontoart `kunde` (TASK-105)

| Methode + Pfad                                       | Anmeldung | Antwort                                                                                    |
| ---------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------ |
| `POST /kunde/karte`                                  | nein      | 201 `{ kartennummer, geheimnis, qrSchluessel, sitzung }` - neue Karte, 10 je Stunde und IP |
| `POST /kunde/anmelden` `{ kartennummer, geheimnis }` | nein      | `{ kartennummer, qrSchluessel, sitzung }`; 401 `invalid_credentials`; 20 je 15 Min. und IP |
| `GET /kunde/karte`                                   | ja        | Stempelkarten, Gutscheine (mit `eingeloestAm`), letzte Buchungen, `qrSchluessel`           |
| `GET /kunde/bestellungen`                            | ja        | eigene Bestellungen: `status` eingegangen/rueckfrage/bestaetigt/abgelehnt, `rueckfrage`    |
| `POST /kunde/bestellungen`                           | ja        | 201 `{ id, reference }` (200 bei gleicher `bestellId`); 400 mit `field`; 10 je Stunde      |

Bestellung: `{ bestellId, positionen: [{ produktId, menge }], abholtag, abholzeit, name, telefon,
anmerkung }` (Regeln in `kundenkarte.core.js` `validateAppOrder`). Grenzen: 10 je Stunde und Karte,
20 je Stunde und IP, höchstens 3 offene je Karte (409 `zu_viele_offen`) und 30 offene insgesamt (429
`eingang_voll`). Buchen (Stempel, Einlösen) gibt es
hier nicht - nur an der Theke der Verwaltung (`/api/kundenkarten`, siehe
[domains/kundenkarte.md](../domains/kundenkarte.md)).

## Tokens

- Access-Token: JWT HS256, 15 Minuten, bei jeder Anfrage gegen Sitzung **und Konto** geprüft (Sperren
  wirkt sofort).
- Refresh-Token: 32 Zufallsbytes, in der Datenbank nur der SHA-256, 14 Tage gleitend, Rotation bei
  jeder Erneuerung. Ein bereits rotiertes Token beendet die ganze Sitzung (`extern_refresh_reuse`),
  außer innerhalb von 10 s mit unbenutztem Nachfolger (zwei Tabs): 409.
- Eine Kontoart registriert sich mit `kinds: { <art>: (auth) => { hooks: { isActive }, public?, private? } }`
  in `createExternModule()`: `public` = ohne Token (Anmeldung, Einladung), `private` = hinter dem Guard
  der Art; `req.extern = { kind, accountId, sessionId }`.

## Client und Apps

Gemeinsame Bausteine in `libs/shared/extern-client` (API-Client mit Token-Erneuerung, Design-Tokens,
PWA-Gerüst, Lade-/Fehler-/Leer-Zustände); Doku: [apps/extern.md](../apps/extern.md).
