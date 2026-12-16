# Vorbestellungen

Alle Vorbestellungen - Laden, Telefon, WhatsApp, Shop, Sammelstelle Kindergarten Mörsbach - liegen in
der TypeScript-API in **einer** Tabelle (`preorders` + `preorder_items`) unter `/api/preorders`. Die
Verwaltung erfasst, bearbeitet, übergibt und druckt sie; die Backstube sieht nur Summen.

**Code:** Regeln `apps/bakery-api/src/services/delivery-preorders.core.js`; WhatsApp-Eingang
`order-message.core.js`, `eingang.service.ts`, `routes/eingang.routes.ts`; API
`src/routes/preorders.routes.ts`, `src/services/preorders.service.ts`,
`src/services/preorders-maintenance.ts` (Anonymisierung, Import), `src/services/preorder-variants.ts`;
Verwaltung `apps/bakery-management/src/lib/preordersApi.ts`, `preordersTypes.ts`, `abholliste.ts`,
`preorderDraft.ts`, `src/app/admin/preorders/**`, `src/app/admin/delivery/preorders/**`,
`src/components/preorders/`. Endpunkte, Rollen und Antwortform:
[`docs/api/preorders.md`](../api/preorders.md).

## Kanal WhatsApp

Die Website bereitet aus dem Warenkorb eine Nachricht vor. Die Kundschaft sendet sie in
WhatsApp und erhält dort die Bestätigung der Bäckerei. Das Team erfasst die Anfrage wie bisher
in der Verwaltung mit dem Kanal „WhatsApp“. `W-…` ist die Referenz für Rückfragen im Chat.

```text
Hallo, ich möchte vorbestellen:

2× Beispielbrot 1 kg
3× Beispielweck
1× Beispieltorte (ganz) – Aufschrift „Alles Gute“

Abholung: Samstag, 28.11.2026, 09:30 Uhr
Abholort: Laden
Name: Erika Beispielfrau
Anmerkung: bitte geschnitten

Summe ca. 24,80 € (bezahlt wird bei Abholung)
Bestell-Nr. W-7K3F
```

Die Positionen folgen den Sortimentsabschnitten und verwenden die hq-Produktnamen.
Artikelnotizen stehen hinter der jeweiligen Position. Die allgemeine Anmerkung erscheint
bei Bedarf. Die Summe ist eine Schätzung. Die Bestellnummer besteht aus `W-` und vier
zufälligen Zeichen und dient der Zuordnung im Chat.

### WhatsApp-Eingang (TASK-093)

Damit das Team die Nachricht nicht abtippt, liest ein kleiner Empfänger auf der Box (zweites
verknüpftes WhatsApp-Gerät, nicht in diesem Repo) die Nachrichten der Ladennummer mit und reicht
**nur** Warenkorb-Nachrichten an die API weiter (`POST /api/eingang/whatsapp`, Token
`WHATSAPP_EINGANG_TOKEN`, [Endpunkte](../api/eingang.md)). Kein Agent und kein Sprachmodell sieht
Kundennachrichten; Freitext („2 Weck für Samstag“) deutet nur, wenn ein **lokales** Sprachmodell eingerichtet ist
(TASK-095, siehe unten), sonst wird er nicht gedeutet und nicht gespeichert.

- **Eigener Eingang, kein Vorbestell-Status.** Eine Vorbestellung zählt beim Anlegen sofort im
  Backzettel. Deshalb liegt eine erkannte Nachricht in einer eigenen Tabelle (`eingang_entries`,
  Status `neu → uebernommen | verworfen`) und zählt **nirgends**, bis ein Mensch in der
  Erfassungsmaske „Vorbestellung speichern“ drückt.
- **Lesen:** `order-message.core.js` ist die Umkehrung von `buildOrderMessage` (Landing). Er
  verträgt, was WhatsApp-Clients mit dem Text machen (CRLF, geschützte Leerzeichen, `x` statt `×`,
  `-` statt `–`, `*fett*`/`_kursiv_`, Zitat-Präfix `> `, Kopfzeile mit/ohne `:`/`.`, `Bestellnr`,
  Text hinter der Bestell-Nr.). Er rät nie: Unlesbares bleibt leer (`problems`), Zeilen ohne Muster
  stehen in `unparsed`. Die Kopfzeile darf in jeder Zeile stehen (Gruß oder Zitat davor); die
  Bestell-Nr. (`W-` + 4 Zeichen) genügt, um die Nachricht anzunehmen - fehlt die Kopfzeile oder steht
  Text davor, ist der Eintrag zur Prüfung markiert.
- **Abgleich mit dem Katalog** beim Lesen (API): der Positionsname muss genau **ein** hq-Produkt
  treffen (Groß-/Kleinschreibung egal); bei Produkten mit Sorten muss die Notiz genau eine Sorte
  nennen und darf nicht verneinen (`ohne Nuss`, `nicht Schoko`, `lieber …`, `statt …` bleiben offen).
  Alles andere bleibt Text und ist markiert („n nicht zugeordnet“).
- **Verwaltung:** Reiter „WhatsApp-Eingang“ unter Vorbestellungen (Name, Abholtag, Anzahl
  Positionen, Eingang vor x Min., Markierung) mit „Übernehmen“ und „Verwerfen“; auf „Heute“ die
  Kachel „n neu“ (Verkauf, Inhaber). „Übernehmen“ öffnet `/admin/preorders/neu?eingang=<id>`: die
  Erfassungsmaske ist vorbelegt (Kanal WhatsApp, Name, Telefon des Absenders, Abholtag/-ort,
  zugeordnete Positionen mit Sorte; die Bestell-Nr. `W-…` steht am Anfang der Anmerkung). Nicht
  zugeordnete Positionen und Unlesbares stehen als Hinweis über der Maske, mit dem Originaltext.
  Gespeichert wird nur über den normalen Weg; `POST /api/preorders` bekommt dabei `inboxId` und setzt
  den Eintrag in **derselben Transaktion** auf `uebernommen` (mit `preorderId`).
- **„Aus WhatsApp einfügen“** in der Erfassungsmaske: eine kopierte Warenkorb-Nachricht einfügen,
  gleicher Leser, gleiche Vorbelegung, auch ohne Empfänger. Liegt dieselbe Bestell-Nr. offen im Eingang,
  wird sie verknüpft (Hinweis „liegt auch im WhatsApp-Eingang“) und der Eintrag beim Speichern
  übernommen - so entsteht sie nicht ein zweites Mal.
- **Nichts wird still ersetzt:** Öffnet man einen Eintrag oder fügt Text ein, während ein Entwurf oder
  eine angefangene Maske da ist, fragt die Maske („Der angefangene Entwurf wird ersetzt. Fortfahren?“).
  Ist ein verknüpfter Eintrag inzwischen anderswo erledigt (409 `inbox_already_handled`), sagt die Maske
  es und bietet „Ohne Verknüpfung speichern“ an; ein wiederhergestellter Entwurf mit erledigtem
  Eintrag löst die Verknüpfung selbst.
- **Antworten an die Kundschaft (TASK-094, Schalter `WHATSAPP_ANTWORTEN`, Standard aus).** Jede
  Bestellung wird **immer von einem Menschen** bearbeitet; die App unterstützt nur das Quittieren:
  - _Reaktionen_ an der Kundennachricht (eine neue ersetzt die alte): 💤 eingegangen **außerhalb** der
    Öffnungszeiten, 👀 eingegangen während der Öffnungszeiten (oder 💤 → 👀, sobald geöffnet wird),
    ✅ eine Verkäuferin hat die Bestellung gespeichert. Automatisch nur für Warenkorb-Bestellungen mit
    Chat-Kennung (alte Einträge ohne sie bekommen nichts); ✅ gilt auch für spätere KI-Einträge.
  - _Öffnungszeiten_ (nur der Inhaber stellt sie ein, `app_settings`): Wochentag → Zeitfenster; Ruhetage
    und Feiertage aus dem Bäckereikalender sind immer zu. **Ohne Einstellung immer 👀.**
  - _Bestätigung:_ nach „Vorbestellung speichern“ aus dem Eingang fragt die Maske „Bestätigung an den
    Kunden senden?“ mit vorbereitetem Text (Sie-Form, Bestell-Nr., Abholtag mit Wochentag, Uhrzeit falls
    angegeben, Positionen, Name des Ladens aus `LEGAL`), bearbeitbar, „Senden“ / „Nicht senden“.
  - _Rückfrage:_ am Eintrag „Rückfrage stellen“ (Textfeld, Schnellvorlagen); der Eintrag steht dann als
    „Rückfrage offen“. Antwortet die Kundschaft (`POST /api/eingang/whatsapp/nachricht`, nur an einen
    Eintrag desselben Chats, höchstens 7 Tage alt), erscheint „Antwort da“ am Eintrag, auf der Kachel
    „Heute“ und - bei schon übernommenen Bestellungen - als Karte „Antworten der Kundschaft“. Der
    **Verlauf** am Eintrag zeigt Ursprungsnachricht, Antworten, gesendete Texte und Reaktionen mit
    Zustand (wartet / gesendet / Fehler); Aufmachen des Verlaufs gilt als „gesehen“.
  - _Schutzregeln_ (API und Empfänger unabhängig voneinander): nur Chats, die selbst geschrieben haben
    (in den letzten 7 Tagen); je Chat 5 Texte/Tag, 20/Stunde, 60/Tag insgesamt, 100 Reaktionen/Tag; Text
    höchstens 1000 Zeichen, **keine Links** („Bitte keine Links oder Web-Adressen; nach einem Punkt bitte
    ein Leerzeichen.“), keine Anhänge; nie Online-Status, Lesebestätigung, Gruppen.
  - Ist der Versand aus oder hat der Eintrag keine Chat-Kennung (kam vor dieser Funktion an), blendet die
    Verwaltung die Knöpfe aus und erklärt den Grund. Ein Auftrag, den der Empfänger mit `chat_unbekannt`
    zurückgibt (der Chat schrieb, bevor das Senden eingeschaltet war), steht im Verlauf als „Nicht
    gesendet: Chat dem Empfänger noch unbekannt“.
  - Folgenachrichten, Rückfragen und Ausgangstexte gehören zum Eintrag und werden mit ihm anonymisiert;
    nicht zugeordnete Nachrichten (204) hinterlassen keine Spur außer einem Zähler.
    [Endpunkte und Vertrag](../api/eingang.md#antworten-an-die-kundschaft-task-094)
- **Datenschutz:** Rohtext, Nummer, WhatsApp-Name und gelesene Bestellung werden 14 Tage nach
  „übernommen/verworfen“ gelöscht, offene Einträge nach 30 Tagen (dann gelten sie als verworfen) -
  im nächtlichen `anonymize-preorders`. Bestell-Nr. und `messageId` bleiben, damit eine erneut
  zugestellte Nachricht keinen neuen Eintrag anlegt. Auch Chat-Kennung, Nachrichtenschlüssel,
  Folgenachrichten und Ausgangstexte (TASK-094) werden dann gelöscht. Keine Kundendaten in Logs und im Audit.
  [Warenkorb auf der Landing-Page](../apps/landing.md#warenkorb-und-whatsapp-vorbestellung)

### KI-Vorschläge für Freitext (TASK-095)

Mit eingerichtetem lokalem Sprachmodell (`LLM_BASE_URL`, Standard aus) wird eine Freitext-Nachricht ohne offenen
Eintrag im Chat dem Modell vorgelegt. Ist sie eine Bestellung, entsteht ein Eintrag **„KI-Vorschlag“**
(`source = whatsapp-ki`): immer „bitte prüfen“, Originaltext und Verlauf stehen neben der vorbelegten Maske,
Zweifel (Datum, Ruhetag, nicht genannte Uhrzeit, unbekannte Ware) stehen als Hinweise darüber. **Jede Bestellung
bearbeitet eine Verkäuferin**; „Kein Bestellwunsch“ verwirft mit Grund (zählt als Fehlalarm). Es gibt **keine
automatische Reaktion** auf KI-Einträge - ✅ und der Bestätigungsdialog gelten erst nach „Übernehmen“ +
Speichern. Spitznamen („Wecke“) pflegt der Inhaber im hq-Produkt als `auch_genannt: [..]`. Der Inhaber sieht im
Eingang Zähler (vorgeschlagen / übernommen / verworfen / Modellfehler / zu lang). Details und Vertrag:
[api/eingang.md](../api/eingang.md#ki-vorschläge-für-freitext-task-095).

## Kanal Kunden-App (TASK-105)

Bestellungen aus der Kunden-App landen wie WhatsApp-Bestellungen im Eingang (`source = app`,
Badge „Kunden-App“) und zählen erst nach „Übernehmen“ + Speichern; der Kanal ist dann
„Online-Shop“. Rückfragen gehen in die App statt per WhatsApp. Details: `docs/api/eingang.md`,
`docs/domains/kundenkarte.md`.

## Regeln (API)

- **Die Regeln stehen genau einmal** in `delivery-preorders.core.js` (bis B12 benutzte auch der
  Mock-Server dieselbe Datei). Keine zweite Implementierung anlegen.
- **Endpunkte:** Liste mit Filtern (`date`, `from`/`to`, `status`, `channel`, `pickupPointId`, `q`),
  Einzelabruf, Anlegen, Ändern, `/:id/status`, `/:id/cancel`, `/bulk-status`, `/sums?date=[&pickupPointId=]`
  (Backstube, Backliste), `/day?date=[&pickupPointId=<id>|laden]` (Abholliste), `/variants`,
  `/pickup-points[/:id]`. Der Alias `/api/deliveries/preorders*` mit dem Vertrag des früheren
  Mock-Servers bleibt für die Fahrer-App und alte Clients stehen (eine Vertrags-Suite vergleicht mit
  den aufgezeichneten Mock-Antworten); die Verwaltung spricht nur `/api/preorders`.
- **Status** `offen → bereit → abgeholt | storniert`, `abgeholt ↔ storniert` gesperrt, storniert wird
  statt gelöscht. Eine abgeholte Bestellung behält Positionen, Abholtag und -ort (409
  `already_picked_up`, erst auf „Offen" zurücksetzen). „Nicht abgeholt" ist **kein eigener Status**,
  sondern `bereit` + `notCollectedAt` (so übersetzt der Alias das `not_collected` des Mocks verlustfrei)
  und erst ab dem Abholtag erlaubt (409 `not_collected_too_early`).
- **Eingaben:** Mengen sind ganze Zahlen; `"abc"` oder `2.7` sind 400 `invalid_quantity`, nur eine
  ausdrückliche `0` streicht eine Zeile. Ein neuer Abholtag muss zwischen 30 Tagen zurück und 366 Tagen
  voraus liegen und im Laden kein Montag sein (400 `date_out_of_range` / `ruhetag`). Mit gültigem
  Kalender (`hq/config/kalender.yaml`, `docs/domains/backzettel.md` „Kalender") ist ein Schließtag -
  `geschlossen`, gesetzlicher Feiertag, reiner `teigtag` - auch für Sammelstellen gesperrt (400
  `geschlossen`, Meldung nennt Notiz bzw. Feiertag); eine Sonderöffnung oder „wie Sonntag" gibt den
  Montag frei. Ohne Kalender oder für ein Jahr ohne Feiertagsliste gilt nur der Montag
  (`pickupDayClosed()` in `delivery-preorders.core.js`). Vorläufig, bis der Inhaber entscheidet;
  Sonderproduktion an Schließtagen (R2-23) gibt es noch nicht. Dieselbe Regel liefert die Liste für
  die Maske: `GET /api/preorders/pickup-points` trägt neben `data` das Feld `pickupDays`
  (`closedPickupDays()`: `from`/`to` = das Fenster oben, `calendar`, `closed[]` mit `date`, `code`,
  `reason`, `message`, `shopOnly` - `shopOnly` heißt „nur im Laden gesperrt", also Ruhetag). Steuerzeichen im
  Namen und eine Telefonnummer mit weniger als 5 Ziffern sind 400, statt still gespeichert oder
  verworfen zu werden.
- **Doppeltes Anlegen:** `POST` nimmt eine optionale `requestId`; eine Wiederholung mit derselben
  Kennung liefert die schon angelegte Bestellung (200 statt 201), mit anderem Inhalt 409
  `request_id_changed` samt Verweis auf die Bestellung.
- **Sorten:** `variant` ist `''` für „keine Sorte", nie `null`. Gibt es `hq/config/backzettel.yaml`,
  muss bei Produkten mit Sorten eine davon gewählt werden; ohne Config wird jede Sorte angenommen. Über
  den Mörsbach-Alias ist das Speichern der Positionen einer Bestellung mit Sorten 409 `has_variants` -
  der alte Mock-Vertrag kennt keine Sorten.
- **Preis-Snapshot:** Name und Preis kommen beim Anlegen aus dem freigegebenen hq-Katalog
  (`hq-catalogue.ts`); beim Bearbeiten behalten vorhandene Positionen ihren damaligen Preis.
- **Kurzcode** für die Abholliste: `MO-2027-01-09-01` (Sammelstelle) bzw. `LA-…` (Laden). Jeder Code
  wird **nur einmal** vergeben - auch nicht nach Storno oder wenn die Bestellung auf einen anderen
  Tag/Ort umzieht (Register `preorder_codes`); ein alter Abholzettel zeigt nie auf eine fremde
  Bestellung.
- **Rollen:** `verkauf` (und `inhaber`) alles, `fahrer` lesen und nur übergeben bzw. „nicht abgeholt",
  `backstube` nur `/sums` (und dort ohne `summary`, also ohne Beträge und Bezahlstand). Der Fahrer darf
  „bezahlt" setzen, aber nie zurücknehmen (403 `paid_undo_forbidden`, auch über `bulk-status`), und
  eine **Übergabe nicht zurücknehmen**: eine `abgeholt`e Bestellung auf `offen`/`bereit`/„nicht
  abgeholt" setzen ist für ihn 403 `handover_undo_forbidden` (Status-Endpunkt, `bulk-status` und
  Mörsbach-Alias). Das kann nur der Verkauf.
- **Veraltete Schreibzugriffe:** Schreibaktionen nehmen `expectedUpdatedAt`; hat inzwischen jemand
  anderes geändert, 409 `stale_preorder` (Sammelstelle: `stale_pickup_point`).
- **Suche `?q=`** über Name und Code ist ein `GLOB` mit Groß/klein-Klassen je Buchstabe
  (`caseInsensitiveGlob()` in `preorders.service.ts`) - SQLites `LIKE` faltet nur ASCII, „öztürk"
  fand „Öztürk" nicht. `%`, `_`, `*`, `?`, `[` sind wörtliche Zeichen.
- **Bezahlter Betrag** (`paid_amount`): wird beim Erfassen der Zahlung auf die Summe gesetzt (Anlegen
  mit `paid`, `paid` false → true, ein ausdrückliches `paid: true` am Status-Endpunkt = „Rest
  kassiert"), bleibt beim Bearbeiten stehen und fällt mit `paid: false` weg. DTO: `paidAmount`,
  `paymentBalance` (> 0 noch kassieren, < 0 erstatten; storniert + bezahlt = −bezahlt).
  `/day`-Summary: `unpaidTotal` enthält Nachzahlungen (`topUpTotal`), dazu `refundCount`/`refundTotal`
  - auch über stornierte. `NULL` bei `paid` heißt „voll bezahlt" (Altbestand, Importe).
- **Zahlung per Überweisung oder Rechnung** ist ein eigener Schalter beim Erfassen und Bearbeiten.
  Er setzt den vorgesehenen Zahlungsweg außerhalb der Kasse und kann unabhängig von „Bezahlt“
  erfasst werden. Bei bestehenden Bestellungen ist der Schalter aus, bis der Verkauf oder Inhaber
  den Zahlungsweg erfasst. Er wirkt auf den [Euro-Abgleich](abgleich.md#euro-abgleich).
- In der Abholliste zeigt der Übergabedialog den vorgesehenen Zahlungsweg und den offenen
  Betrag. Verkauf und Inhaber können eine tatsächlich an der Ladenkasse erhaltene
  Zahlung ausdrücklich erfassen. Bei vollständiger Kassenzahlung setzt die API den
  Zahlungsweg auf Kasse. War ein Teil schon extern bezahlt, bleibt der Zahlungsweg
  erhalten und die Kassennachzahlung markiert die Bestellung als Mischzahlung. Das Audit
  protokolliert die Änderung.
  Der Euro-Abgleich weist das Soll im betroffenen Abschnitt als offen aus.
  Eine anschließende Rücknahme der Übergabe stellt den vorherigen Zahlungsstand
  wieder her, sofern er seither gleich geblieben ist.
- **Backzettel-Nachträge** schreibt der Schreibweg der Vorbestellung (Anlegen, Ändern, Status, Storno,
  Sammelaktion) in derselben Transaktion, nicht das Lesen des Backzettels - siehe
  [`backzettel.md`](backzettel.md).
- **Shop:** `POST /api/orders` legt eine Vorbestellung mit Kanal `shop` an (`shop-orders.core.js`),
  **bleibt aber hinter der Anmeldung** - ein öffentlicher Bestellweg ist noch nicht entschieden. Die
  E-Mail wird nicht gespeichert.
- **Mörsbach-Alias:** übergeben heißt bezahlt (wie beim Import) - seit der Abschluss-Verifikation
  `next` nur bei einer **unbezahlten** Bestellung; eine vorab bezahlte behält ihren Betrag, ein offener
  Rest bleibt „noch zu kassieren", eine offene Erstattung „zu erstatten". Der Fahrer bestätigt sie mit
  `{ status: 'handed_over', paid: true }` (Fahrer-App: „Rest kassiert und übergeben" / „Erstattet und
  übergeben"). Reines Abhaken (`{ status[, paid] }`) prüft den Liefertag nicht erneut. Die Antworten
  tragen zusätzlich `paidAmount` und `paymentBalance`.

## Datenschutz und Betrieb

- **DSGVO (P4):** 90 Tage nach dem Abholtag werden Name, Telefon **und Anmerkung** jeder Vorbestellung
  gelöscht, **egal in welchem Status** (Name `anonymisiert`) - nachts um 23:45 über
  `deploy/systemd/bakery-anonymize.timer` (`cli.js anonymize-preorders`). Der Lauf migriert nie; stehen
  Migrationen aus, bricht er ab. Das Audit-Log enthält nie Namen oder Telefonnummern. Im selben Lauf
  verlieren seit B8 Lieferstopps, deren Tourtag mehr als 90 Tage zurückliegt, Name, Telefon,
  Hinweis, Straße und Koordinaten ([liefertouren.md](liefertouren.md)).
- **Summen-Snapshot nach hq (Z9):** `cli.js snapshot-preorders` schreibt nachts um 22:15
  (`bakery-snapshot-preorders.timer`) `data/production/vorbestellungen/YYYY-MM-DD.json` - nur Summen,
  keine Personendaten (`hq-snapshots.core.js`).
- **Umzug der früheren Mock-Daten:** `cli.js import-preorders --file apps/bakery-api/data/delivery-store.json --dry-run`,
  idempotent (`docs/runbook.md` §3.9); die Touren derselben Datei übernimmt `import-deliveries`
  ([liefertouren.md](liefertouren.md)).

## Verwaltung: Liste, Erfassung, Ansicht, Tag (P1/P3)

`/admin/preorders` (Liste mit Suche `q`, Zeitraum, Status, Bestellweg, Abholort - alles in der URL),
`/admin/preorders/neu` (Erfassung), `/admin/preorders/[id]` (Ansicht, Bearbeiten, Status, Stornieren)
und `/admin/preorders/tag?date=` (Summen je Produkt **und Sorte**, Abholliste, A4-Druck).

- **Ein Client für alle:** `src/lib/preordersApi.ts` (jeder `/api/preorders`-Endpunkt) und
  `src/lib/preordersTypes.ts` (Typen, Labels, Produktionstage, `isEditable`/`isCancellable`,
  `canWritePreorders`, `paymentState`). Keinen zweiten Client anlegen. Gerechnet wird auf dem Server
  (`/day`, `/sums`, Preise); die App zeigt nur an.
- **Sorten** kommen aus `GET /api/preorders/variants` → `{ data: { [productId]: string[] }, configured }`
  (aus `backzettel.core.js#variantsByProduct`). Hat ein Produkt Sorten, ist die Wahl Pflicht; das
  Label ist der großgeschriebene Slug (`nuss` → „Nuss"). Fokus der Sorten-Chips ist ein abgesetzter
  Ring, keine Flächenfarbe (sonst sieht die erste Sorte im Dunkelmodus gewählt aus); solange die Sorte
  fehlt, heißt der Knopf „Erst Sorte wählen".
- **Abholtag:** Vorschlag ist der nächste Produktionstag ab morgen; Montag ist Ruhetag und wird
  abgelehnt. Eine Sammelstelle erzwingt ihren Wochentag (`weekday` wie `Date.getDay()`, 6 = Sa) und hat
  keine Uhrzeit; der Kanal springt dann auf „Sammelstelle".
- **Schließtage werden nicht angeboten (Z14):** die Maske (Erfassen, Bearbeiten, Sammelstelle) lädt
  mit den Sammelstellen `pickupDays` (`fetchPickupPointInfo()`) und fragt nur `closedPickupDay()` in
  `preordersTypes.ts` - gerechnet wird auf dem Server. Vorgabe und Schnellwahl überspringen Ruhe-
  und Schließtage (eine Sonderöffnung am Montag steht dabei), an der Sammelstelle fällt ein
  geschlossener Liefertag weg. Darunter steht, was fehlt: „Geschlossen, deshalb nicht wählbar: Fr
  25.12. (1. Weihnachtstag)" - nur Schließtage bis zum letzten Vorschlag, nicht der wöchentliche
  Ruhetag. Das Datumsfeld ist das des Browsers: es kennt das Fenster (`min`/`max`), kann aber
  einzelne Tage nicht ausgrauen - ein von Hand gewählter Schließtag zeigt sofort die Meldung des
  Servers und lässt sich nicht speichern. Ohne `pickupDays` (kein Feld in der Antwort) oder außerhalb
  des Fensters gilt nur der Montag im Laden. **Bearbeiten:** der schon gespeicherte Abholtag ist am
  gespeicherten Ort nie gesperrt (die API prüft nur einen neuen Tag); wechselt die Bestellung
  zwischen Sammelstelle und Laden, ist der Tag dort neu und wird geprüft - in Maske und API (der
  Montag einer Sammelstelle ist im Laden Ruhetag: die Maske weicht auf den nächsten offenen Tag aus,
  die API antwortet `ruhetag`). Ist der Tag inzwischen geschlossen, bleibt er stehen mit
  dem Hinweis „An diesem Tag ist die Bäckerei geschlossen (…) - der Abholtag bleibt stehen, bis er
  geändert wird." Vorläufig: ob eine solche Bestellung umgelegt werden muss, entscheidet der
  Inhaber (der Backzettel meldet sie mit `preorders_on_closed_day`). Der Shop-Checkout fragt keinen
  Abholtag ab und ist unverändert. **Wege in die Maske:** die Tagesübersicht startet ohne Datum am
  nächsten offenen Tag (`nextProductionDate(today, pickupDays)`; ohne Antwort des Servers gilt nur
  der Montag), nennt an einem Schließtag den Grund und bietet dort „Vorbestellung erfassen" nicht
  an; „Nächster Backtag" in der Liste überspringt Schließtage. Ein Tag aus dem Link (`?date=`, auch
  von der Abholliste) ist für die Maske nur ein Vorschlag: ist er gesperrt, steht der nächste offene
  Tag danach da (Sammelstelle: ihr nächster Liefertag), nicht vor morgen. Blättern in
  Tagesübersicht und Abholliste zeigt Schließtage weiter - dort können alte Bestellungen liegen.
- **Tastatur:** Die Maske ist kein `<form>` - Enter springt weiter (Name → Telefon → Suche → Menge →
  Hinzufügen → Suche), **Strg/Cmd+Enter speichert**. Die Ziffernblock-Tasten haben `tabIndex -1` und
  nehmen dem Mengenfeld den Fokus nicht.
- **Speichern mit Lücken nennt den Grund:** fehlt etwas, springt der Fokus auf das erste Feld in der
  Reihenfolge Name → Abholtag → Produktsuche (beim offenen Ziffernblock: Sorte bzw. Menge), das Feld
  rollt in die Mitte, und die Meldung steht in der Speicherleiste unten (`role="alert"`, statt „0
  Artikel · 0,00 €“) - am Handy lag der Hinweis bei „Bestellung“ außer Sicht. Ist die Lücke
  gefüllt, nennt die Leiste die nächste, danach wieder die Summe. Abholtag und Uhrzeit stehen
  nebeneinander nur, wo die Spalte breit genug ist (sm, ab xl); die Uhrzeit heißt „Uhrzeit“ mit
  „optional“ darunter.
- **Entwurf übersteht das Sitzungsende** (`src/lib/preorderDraft.ts`): eine halb erfasste
  Telefonbestellung liegt in `sessionStorage`, **einer je Benutzer** (`draftKey`, an der gemeinsamen
  Station überschreibt ein Kollege ihn nicht), verfällt nach 12 h und trägt die `requestId` des
  Speicherns mit - ein Wiederholen nach verlorener Antwort legt keine zweite Bestellung an. Meldet die
  API `request_id_changed`, entscheidet die Verkäuferin: in die schon angelegte Bestellung übernehmen
  oder neu. Der Entwurf merkt sich auch den **Ausgang** (`outcome`, aus `requestFailureKind`): hat die
  API jeden Versuch mit dieser Kennung abgelehnt (401, 4xx → `refused`), sagt er nach dem
  Wiederherstellen „Noch nicht gespeichert – bitte prüfen und speichern.“; blieb einer ohne Antwort
  oder kam 5xx (auch erst WLAN weg, dann die Sitzung abgelaufen), bleibt es bei „vielleicht schon
  angekommen“. Ein Entwurf ohne das Feld (von vor dem Update, Versuch lief noch) gilt als unklar.
- **Preis-Snapshot:** Die Summe in der Maske ist eine Vorschau. Ändert sich Tag oder Ort, vergibt der
  Server einen neuen Code - die Oberfläche sagt das an.
- **„Als PDF drucken“ (Bestellschein):** Die Ansicht einer Vorbestellung lädt die Bestellung als
  A4-PDF mit dem Briefkopf der Bäckerei: Code, Kunde, Telefon, Abholtag, -ort und -zeit, Bestellweg,
  Status, Bezahlstand, Positionen mit Einzelpreis und Summe, Gesamtbetrag, Anmerkung. Darauf steht
  „Dieser Bestellschein ist keine Rechnung.“ - eine Rechnung stellt nur der Inhaber unter
  `/admin/rechnungen` aus. Stornierte tragen „STORNIERT“; eine anonymisierte Bestellung zeigt auch
  im PDF weder Name noch Telefon noch Anmerkung. Den Knopf sieht jeder, der die Bestellung sehen
  darf (auch der Fahrer). `GET /api/preorders/:id/pdf`, Details in
  [`docs/api/preorders.md`](../api/preorders.md).
- **Nie löschen:** Stornieren nur über die Rückfrage, `offen`/`bereit` sind bearbeitbar, abgeholt nur
  zurück auf „Offen". Auch „Storno aufheben" fragt nach - die Bestellung zählt danach wieder für die
  Backstube.
- **Keine verlorenen Änderungen (zweites Gerät).** Bearbeiten schickt nur die geänderten Felder
  (`preorderPatch()` in `preordersTypes.ts`), und jede Schreibaktion der Ansicht (Bearbeiten, Status,
  bezahlt, Stornieren, Storno aufheben) schickt den geladenen `updatedAt` als `expectedUpdatedAt`. Bei
  409 `stale_preorder` schließt die Seite die Maske, lädt neu und sagt, dass nichts überschrieben wurde
  (`isPreorderConflict()` zählt auch `already_picked_up` und `cancelled` dazu). Sonst setzte eine offene
  Maske, in der nur eine Notiz ergänzt wird, `paid` einer schon bezahlt übergebenen Bestellung wieder
  auf `false`. Neue Schreibaktionen: genauso.
- **„Alle Tage" steht als `range=alle` in der URL** (`preorderPageQuery()`); eine URL ganz ohne
  Zeitraum heißt „Vorgabe ab heute". Die API kennt den Parameter nicht.
- **Rollen:** `verkauf` und `inhaber` schreiben; `fahrer` sieht Liste, Ansicht und Tag nur lesend
  (`/admin/preorders/neu` ist für ihn gesperrt - `RouteRule` mit `except` in `src/lib/roles.ts`).
  Verkauf startet nach der Anmeldung auf „Heute“ (`/admin`) und öffnet „Vorbestellungen“ am Handy
  über die Schnellnavigation unten.
- **Tagesübersicht:** „Abholliste“ öffnet die Übergaben im Laden für den ausgewählten Abholtag.
- **Gerätespeicher** (nur Bequemlichkeit): `bakery-management-preorder-channel` (zuletzt gewählter
  Kanal), `bakery-management-preorder-recent` (zuletzt erfasste Produkte); „Häufig" rechnet zusätzlich
  über die Vorbestellungen der letzten 28 Tage.

## Ohne Bestellbuch

Ab dem Stichtag ist die App die einzige Quelle für Vorbestellungen. Der Inhaber bestätigt den
Stichtag noch. Für die Erfassung braucht der Verkauf ein Handy im Laden-WLAN und ein eigenes Konto
oder eine persönliche PIN an einem eingerichteten Laden-Gerät. Der Inhaber legt die Konten an.

Fällt die App aus, die Bestellung auf einem Zettel festhalten. Sobald die App wieder erreichbar ist,
den Entwurf bzw. die Suche prüfen und die Bestellung mit dem ursprünglichen Bestellweg („Telefon“,
„Laden“ oder „WhatsApp“) nachtragen, falls sie noch fehlt. Vor jedem Backtag die Abholliste für den
kommenden Backtag drucken, damit die Übergabe auch bei einem Ausfall am Morgen möglich ist.
Auf dem Ausdruck erfasste Übergaben und Zahlungen danach in der App nachtragen.

### Handy-Durchlauf im Laden

Ausstehende Abnahme in der [Checkliste für den Realbetrieb](../abnahmen.md).
Eine Verkäuferin geht die Schritte mit der Rolle Verkauf am echten Handy im Laden-WLAN durch.
Für die Probe nur erfundene Kundendaten verwenden.

1. Anmelden, auf „Heute“ starten und unten „Vorbestellungen“ öffnen.
2. „Neue Vorbestellung“ wählen. Name und Telefon eintragen, einen Artikel suchen und seine Menge
   am Ziffernblock tippen. Einen zweiten Artikel mit Sorte hinzufügen. Den Abholtag in der
   Schnellwahl und den Bestellweg „Telefon“ wählen und speichern. Der Abholcode erscheint.
3. In der Liste nach dem Namen suchen, die Bestellung öffnen und unter „Bearbeiten“ die Menge
   einer Position ändern. Speichern und den neuen Stand prüfen.
4. In der Tagesübersicht den Abholtag wählen und die geänderte Produktmenge, Sorte und Summe
   prüfen. „Abholliste“ öffnen, den Ausdruck prüfen und die Testbestellung mit „Bezahlt und
   übergeben“ abschließen.
5. Eine weitere Testbestellung erfassen und beim Speichern die Verbindung unterbrechen. Die
   Eingaben bleiben erhalten. Nach Wiederverbindung erneut speichern und den Namen suchen.
   Die Liste enthält genau eine passende Bestellung.

Bei jedem Schritt prüfen, ob alle benötigten Knöpfe gut zu treffen sind und die untere Leiste
keinen davon verdeckt. Die Seite soll ohne waagrechtes Scrollen bedienbar sein.

## Abholliste (P2, `/admin/preorders/abholliste?date=&point=&q=`)

Die Übergabeliste je Tag und Abholort (`point` = `laden` oder die id einer Sammelstelle) - am Tablet
an der Theke, am Handy des Fahrers an der Sammelstelle, auf Papier, wenn beides ausfällt. Logik ohne
React in `src/lib/abholliste.ts`.

- **Eine Anfrage je Liste:** `GET /api/preorders/day?date=&pickupPointId=` (`laden` = ohne
  Sammelstelle). Kacheln und Summen rechnet der Server für genau diesen Ort;
  `pickupPoints[].preorderCount` zählt den ganzen Tag.
- **Gruppiert** nach Uhrzeit (Laden-Vorgabe; ohne Uhrzeit ans Ende, an der Sammelstelle als „Übergabe
  {Fenster} Uhr") oder nach Name (Sammelstelle-Vorgabe; Anfangsbuchstabe, Umlaute auf den
  Grundbuchstaben). Stornierte stehen immer zuletzt, durchgestrichen, und fehlen im Druck.
- **Suche** im Client: ein- bis zweistellige Zahl = laufende Nummer am Ende des Codes (sonst träfe „4"
  jedes Datum), sonst Name oder Code (ein ganzer Code auch ohne führende Null, `la-2026-11-17-3`), ab
  drei Ziffern auch die Telefonnummer. Sie steht als `q` in der Adresse (Tippen ersetzt sie per
  `replaceState`, ohne Serveranfrage; Tag/Ort per `router.replace`). Beim Öffnen gilt das `q` der
  Adresse vor den Props der Seite - Browser-Zurück zeigt die Seite aus Nexts Cache ohne `q`.
- **Nichts auf dieser Liste** (Kundin kommt einen Tag zu spät, Code vom Zettel eines anderen Tages):
  (a) ein ganzer Code (`LA-2026-11-17-03`, auch klein getippt) zeigt ohne Anfrage auf seinen Tag und
  Ort - `LA` = Laden, sonst die Sammelstelle mit dem Kürzel aus `codePrefixFor` der API (bei gleichem
  Kürzel die an dem Tag belieferte); (b) sonst nach 300 ms Pause `GET /api/preorders?q=&from=&to=`
  (14 Tage zurück, 30 voraus, nicht für eine laufende Nummer), Treffer als „Di 17.11. · Laden · Name
  (nicht abgeholt)"; eine ältere Antwort zählt nicht mehr, lehnt die API ab (403), fehlt der Teil
  still; (c) immer „In allen Vorbestellungen suchen" (`/admin/preorders?q=…&range=alle`). „Zur
  Abholliste dieses Tages" wechselt Tag und Ort in der Seite und behält die Suche - dort steht dann
  die Bestellung.
- **„Bestellung öffnen"** (⋮) hängt die Herkunft an (`/admin/preorders/{id}?von=abholliste&date=&point=&q=`).
  `[id]/page.tsx` prüft sie (`abhollisteBackFromQuery`) und gibt `PreorderDetailClient` einen festen
  `backTo` mit „Zurück zur Abholliste" - auch nach dem Speichern, wenn die Bestellung den Tag wechselt.
  Ungültige Herkunft → „Alle Vorbestellungen". Die App läuft am iPad ohne Browserleiste.
- **Übergeben** setzt `abgeholt` über `POST /:id/status` mit `expectedUpdatedAt` (409 → Liste neu laden,
  Hinweis, nichts überschrieben). Bezahlt + Verkauf/Inhaber: ein Tipp mit „Rückgängig" (stellt Status,
  `paid` und `notCollected` von vorher wieder her). Sonst ein Dialog: „Bezahlt und übergeben" / „Ohne
  Zahlung übergeben". Fahrer bekommen immer den Dialog und kein Rückgängig. Welche Aktion wer sieht,
  steht einmal in `abholActions(preorder, role, today)` und spiegelt die Rollenregeln der API - auch
  „Nicht abgeholt" je Zeile erst ab dem Abholtag.
- **Tagesabschluss** („Rest nicht abgeholt") erst ab dem Abholtag (`isDayEndAllowed`), „Alle offenen
  als bereit" nur für Verkauf/Inhaber; beide mit Rückfrage und als **ein Aufruf**
  (`POST /api/preorders/bulk-status`, eine Transaktion, Ergebnis je Bestellung). Meldungen je Art
  getrennt (`describeBulkResults`): inzwischen geändert, anonymisiert, nicht mehr da, abgelehnt (mit
  API-Text). Scheitert der Aufruf als Ganzes, ist nichts gespeichert - „Keine Verbindung …" bzw. „Der
  Server hat einen Fehler gemeldet …" im offenen Dialog (`requestFailureKind`: keine Antwort / 5xx / 4xx).
- **Einzelne Tipps melden Fehler auch unten** als Snackbar, die stehen bleibt (die Meldung über der
  Liste lag am Handy außer Sicht). Bleibt die Antwort aus oder kommt 5xx, ist **unklar**, ob gespeichert
  wurde - die Seite lädt sofort neu und vergleicht (`changeAlreadyApplied`): schon so am Server → „Die
  Antwort ging verloren, gespeichert ist es trotzdem."; frisch geladen und nicht so → „nichts
  gespeichert"; Neuladen scheitert → „ob das gespeichert wurde, ist unklar"
  (`singleRequestFailedMessage`), und das Ereignis `online` lädt nach. Ein 409 auf einen zweiten
  Versuch, der schon so gespeichert ist, heißt „Das ist bereits gespeichert - nichts zu tun."
  **Mehrere unklare Tipps** (Funkloch) werden je Bestellung gemerkt und nach dem Neuladen einzeln
  aufgelöst (`data-testid="open-actions"`); ein späterer erfolgreicher Tipp auf dieselbe Bestellung
  streicht ihren Eintrag. Die Snackbar bekommt einen Platzhalter unter der Liste, damit sie die letzten
  Knöpfe nicht verdeckt.
- **Rest und Erstattung** (`paymentState()` aus `paymentBalance`: `unpaid`, `paid`, `rest`, `refund`):
  Chip „Rest X offen" bzw. „Erstattung X offen" - auch an stornierten, schon bezahlten Bestellungen. Ein
  Tipp-Übergeben gibt es nur bei `paid`; sonst nennt der Dialog den Rest bzw. „X an die Kundschaft
  zurückgeben" und bietet „Erstattet und übergeben" / „Ohne Erstattung übergeben". „Erstattet" je Zeile
  schickt `paid: true` (offen, abgeholt: Betrag = Summe) bzw. an einer stornierten `paid: false`; der
  Fahrer darf das an stornierten nicht (`paid_undo_forbidden`) und sieht stattdessen „Erfassen kann das
  der Verkauf.". Kachel „Zu erstatten"; der Druck hat eine Gruppe „Storniert - Geld zurückgeben" und
  schreibt „☐ Rest X" / „☐ X zurück". Listen, Tagesansicht und Sammelstelle zeigen dasselbe über
  `components/preorders/PaymentNote.tsx`; Sammelstelle und Backliste nennen `handedOverUnpaidTotal`
  neben der Summe.
- **Stilles Nachladen** alle 60 s und beim Zurückkehren ins Fenster (`focus`, `visibilitychange`) -
  aber nie, solange ein Dialog, ein Menü oder eine Aktion offen ist. Dabei wird auch **„heute" neu
  bestimmt** (ein Tablet, das über Nacht offen bleibt). Scheitert es, bleibt die letzte Liste mit
  Hinweis „… Angezeigt wird der Stand von HH:MM." stehen; „Die Liste ist neu geladen" steht nur da, wenn
  das Neuladen wirklich geklappt hat.
- **Telefonnummern** sind `tel:`-Links mit mindestens 44 × 44 px (`TOUCH_LINK_STYLE`).
- **Druck (A4 hoch):** gedruckt wird eine eigene Tabelle `.abholliste-print`, nicht die Karten - immer
  der ganze Tag ohne Stornierte, unabhängig von Suche und Filter, mit ☐/☑, Code, Name (+ Telefon),
  Artikel mit Sorte, Summe, Bezahlt ja/nein, Unterschrift; Kopf mit „Stand … Uhr". `border-collapse` +
  `width: 100%` schnitt rechts die Außenlinie ab - deshalb `calc(100% - 1pt)`.
- **Navigation:** „Abholliste" steht direkt unter „Vorbestellungen"; `isNavItemActive()` bekommt die
  Geschwister-Pfade und lässt den spezifischeren Eintrag gewinnen, sonst wären beide markiert.

## Sammelstelle Mörsbach (`/admin/delivery/preorders*`)

Unter **Menü › Vorbestellungen** stehen die Reiter **Liste**, **Tagesübersicht** und
**Sammelstelle Mörsbach**. Die Tagesübersicht übernimmt aus der Liste den einzelnen gefilterten
Abholtag, sonst den nächsten Backtag. Die Sammelstelle hat ihre eigene Liste mit Bestellschluss,
Backliste und Lieferstelle. Ihre Seiten bleiben unter `/admin/delivery/preorders` erreichbar.
Auf ihnen bleibt „Vorbestellungen“ in der Seitenleiste und „Sammelstelle Mörsbach“ in der Pfadzeile
sichtbar. Die Abholliste steht direkt im Menü.

- Liste, Backliste und Lieferstelle lesen und schreiben über `src/lib/preordersApi.ts`
  (`fetchPreorderDay(date, pointId)`, `cancelPreorder`, `savePickupPoint`). Erfassen und Bearbeiten
  sind die P1-Maske bzw. die P3-Ansicht mit vorbelegter Sammelstelle und Rückweg auf den Liefertag
  (`MoersbachPreorderClients.tsx`).
- Die Liste zeigt Sorten, Code und bezahlt, verlinkt auf die Abholliste und storniert mit
  `expectedUpdatedAt`. Solange die Tabelle nicht neben die Seitenleiste passt (`useContentWide()`:
  Handy, Tablet hochkant und quer bis knapp 1250 px), steht je Bestellung eine Karte statt der
  Tabelle - Summe, Status und Stornieren lagen sonst seitlich außer Sicht.
- Liste und Backliste werten beim Wechsel von Tag oder Sammelstelle nur die letzte Anfrage aus und
  zeigen bis zur Antwort „wird geladen“ (kein „Drucken“): eine späte Antwort des alten Tags überschrieb
  sonst den neuen, und die Backliste druckte ihn unter dem neuen Datum.
- `PUT /api/preorders/pickup-points/:id` (nur `inhaber`) ändert die Sammelstelle; die Seite zeigt allen
  anderen die Felder **schreibgeschützt** (`readOnly`, Schalter gesperrt, kein „Speichern"), schickt
  `expectedUpdatedAt` mit (409 `stale_pickup_point` → Hinweis mit „Neu laden") und begrenzt die Texte
  wie der Core (Notizen 2000 Zeichen).
- Die **Backliste** liest `GET /api/preorders/sums?date=&pickupPointId=` (Summen + Kopfzahlen, ohne
  Namen und Telefon), nicht `/day`.
- Fahrer: Liste, Bestellung und Backliste lesen, ohne `/new` und `/lieferstelle`.
- Eine geänderte Sammelstelle (Adresse) zieht seit B8 an jedem Tourstopp dieser Stelle mit; die
  Koordinaten werden dort geleert und beim nächsten Lesen neu gesucht. Die Übergabeliste des Stopps
  in der Fahrer-App kommt aus `/api/preorders` (siehe [liefertouren.md](liefertouren.md)).

## Tests

- API: `tests/integration/preordersPickupDays.test.ts` (`pickupDays` gegen das, was Speichern
  ablehnt), `tests/integration/preorders.test.ts` (u. a. `GET /variants`, veraltete Schreibzugriffe,
  Storno-Sperre, „narrows the day to one place", `PUT /api/preorders/pickup-points/:id`),
  `tests/integration/preordersMaintenance.test.ts` (Anonymisierung, Import),
  `tests/unit/preordersModel.test.js` (`lockCancelled`), `tests/unit/deliveryPreorders.test.js`,
  `tests/unit/preorderVariants.test.ts`, `tests/contract/preorders.contract.test.ts` (Alias gegen den
  aufgezeichneten Mock).
- Verwaltung: `src/lib/preorders.spec.ts` (Formatierung, Produktionstage, Suche, Ziffernblock),
  `src/lib/preordersApi.spec.ts`, `src/lib/abholliste.spec.ts`, RTL-Specs neben den Seiten
  (`admin/preorders/**/*.spec.tsx`, `admin/delivery/preorders/**/*.spec.tsx`,
  `components/preorders/PaymentNote.spec.tsx`), `src/app/layout.navigation.spec.tsx`. Fixtures
  erfunden: `src/lib/testing/preorderFixtures.ts`.
- E2E: `apps/bakery-management-e2e/src/management-preorders.spec.ts` (Sammelstelle) und
  `management-preorders-handy.spec.ts` (Verkauf mit echter API und synthetischem Katalog in
  `mobile` und `chromium`, einschließlich Netzabbruch und Prüfung der Touch-Ziele unter 900 px).
