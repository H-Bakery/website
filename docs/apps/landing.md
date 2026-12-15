# Landing page (`apps/bakery-landing`)

Bei jedem Push auf `main` veröffentlicht `deploy-to-github-pages.yml` die Website als
statischen Export auf GitHub Pages (xn--bckerei-heusser-0kb.de). Sie gehört nicht zur
Pilotbox. Derselbe Workflow baut die [Digitale Bäckerei](./digitale-baeckerei.md#deploy)
und kopiert sie nach `out/digitale-baeckerei/`. Die Landingpage darf deshalb keine eigene
Route mit diesem Namen anlegen.

Unter „Über uns“ führt der Abschnitt „Ein Blick in unsere Bäckerei“
(`components/home/DigitaleBaeckereiTeaser.tsx`) über einen normalen Link zur separaten
App unter `/digitale-baeckerei/`. Die Sitemap führt die App weiterhin auf.

- **Build:** `build-static-standalone` → `apps/bakery-landing/out/` (not `dist/`); delete
  `apps/bakery-landing/.next` first - a stale dev cache breaks the export. Details in
  [development.md](../development.md#landing-page-static-export--github-pages).
- **Products** come from `hq/products` (`src/lib/products.ts`, `HQ_PRODUCTS_DIR`) at build time.
  The deploy builds from `hq/products` since 2026-11-13 (DB14, see the Deploy section of
  digitale-baeckerei.md). Without `hq` (CI, other machines) it falls back to the bundled JSON in
  `src/mocks/products/` and logs
  `HQ products directory not found` - check for that log before suspecting a cache when a product
  edit doesn't show up.
  Reading and parsing the files lives once in the lib `@bakery/shared/hq-products`
  (`libs/shared/hq-products`, CommonJS, also used by the Digitale Bäckerei's `sync-products`);
  `products.ts` keeps only the landing mapping (fallback images, category labels, mock fallback).
  A product with `available: false` in hq is not on offer: it is left out of the listing, the
  search, the start page, the related products and the sitemap (`isListedHqProduct`, one rule
  in the lib), but keeps its page for old links - with a notice, no price or order button,
  alternatives from its category, and `noindex`.
- **Product images rendered from the 3D models (DB13):** see [below](#product-images-from-the-3d-models).
- **Navigation and accessibility:** see [below](#navigation-and-accessibility).
- **Öffnungszeiten:** Landing und Shop verwenden das Wochenraster aus
  `libs/bakery-shop/feature-cart/src/lib/pickup.ts`. `openingHours.spec.ts` prüft die Übereinstimmung
  mit der CommonJS-Fassung der API für den Dienstplan. Der Öffnungsstatus der Startseite
  (`src/utils/openingHours.ts`) rechnet in der Zeitzone Europe/Berlin.
  `src/config/holidays.ts` liefert die gesetzlichen Feiertage im Saarland.
  `holidays.spec.ts` prüft sie gegen die Kalenderformel der API. Der Öffnungsstatus bittet
  an Feiertagen um telefonische Rückfrage.
- Shared brand claims (`REVIEW_SUMMARY` etc.) live in `libs/shared/utils/src/lib/brand.ts`; the
  shop's rules for them (nothing invented, snapshot values) are in [shop.md](./shop.md).

## Startseite und vegane Backwaren

Das Siegel „Bäckerhandwerk seit 1933“ (`components/BakerySeal.tsx`) rahmt das
unveränderte Ofenwappen (`public/assets/images/brand/wappen.svg`) mit Ähren ein.
Es führt im Titelbild zu „Über uns“ und in der Fußzeile zur Startseite. Auf dem
historischen Foto ist es ein Schmuckelement. Jede Instanz erhält eigene SVG-IDs.
Die Statusanzeige
nennt unter dem aktuellen Öffnungsstatus die heutigen Zeiten oder die nächste bekannte
Öffnung. Sie aktualisiert sich jede Minute und verlinkt den Wochenplan der Öffnungszeiten.
Im Schnellzugriff führen Links zum aufklappbaren Brotplan,
zur Anfahrt, zum Telefon und zu WhatsApp. Die Titelbilder wechseln per Tastendruck,
Klick oder seitlichem Wischen. Beim vertikalen Scrollen, Zoomen und auf Links oder
Knöpfen wird keine Wischgeste ausgewertet. Bei reduzierter Bewegung entfallen die Animation des Siegels
sowie die Scroll- und Zoomeffekte.
Die fünf Titelbilder zeigen drei KI-generierte Symbolbilder (Brotlaib, Croissants und
Brezeln) und zwei Originalfotos (Ladentheke und Brotregal). Das historische Foto
der Backstube von 1933 steht auf „Über uns“.
Der Brotlaib eröffnet die Bildfolge. Im DOM stehen nur das aktuelle Bild und seine
beiden Nachbarn. Für die Ladentheke und das Brotregal nutzt `<picture>` auf kleinen
Bildschirmen die vorhandenen kleineren WebP-Dateien. Die Bildausschnitte steuert CSS.
Auch das Zutatenmotiv im veganen Bereich ist ein KI-generiertes Symbolbild.
Für die Produktkarten gelten weiterhin die Bildregeln des Katalogs.

Ein grünes Blatt kennzeichnet vegane Backwaren. Die [Vorgaben zur Prüfung der Zutaten](../domains/produkte.md#angabe-vegan-task-080)
gelten auch für die Website. Der gemeinsame Leser übernimmt nur boolesche Werte.
`loadVeganProducts()` wählt aus dem angebotenen Sortiment ausschließlich Artikel mit
`vegan: true`. Die Startseite verlinkt bis zu drei Beispiele aus dieser Liste. Die Seite
`/vegan` zeigt die ganze Liste mit Produktlinks und Vorbestellung. Fehlen
bestätigte Artikel, bieten beide Seiten eine Rückfrage an. Auch die gebündelte Liste
erhält keine Vegan-Kennzeichnung. Änderungen werden mit dem nächsten Build sichtbar.

- Die Suche im Sortiment erkennt „vegan“ und gebeugte Formen wie „vegane Brötchen“.
- Die Startseite verweist in der Beschreibung auf vegane Backwaren. `/vegan` hat einen
  eigenen Eintrag in der Sitemap, eine kanonische URL und eigene Metadaten für die Suche
  und geteilte Links. Bei vorhandenen Produkten enthält das HTML eine JSON-LD-`ItemList`
  mit denselben Produkten und in derselben Reihenfolge wie die sichtbare Liste.
- Auf der Produktseite erscheint „vegan“ auch im Seitentitel. Die statisch erzeugten
  Produktseiten verzichten auf `products/loading.tsx`, damit beim Aufruf ohne JavaScript
  die Produktdaten sichtbar bleiben.
- `landing-smoke.spec.ts` prüft Bildwechsel, Brotplan sowie den Weg von der Startseite
  über die vegane Auswahl zum Produkt mit deaktiviertem JavaScript.

## Brotplan

Der Wochenplan auf der Startseite und im Beitrag „Wann gibt’s Holzluken?“ kommt
aus `src/components/home/wochenanfebote/offers.ts`. Dort stehen das Gültigkeitsdatum
und die Brote je Backtag in der Reihenfolge des Aushangs. Bei einem neuen Plan
auch den Kurztext und die Beispiele in `content/news/brotplan-kirrberg.md` abgleichen.
Die Sorten sind direkt sichtbar. Die Beschreibungen lassen sich über den jeweiligen
Backtag auch ohne JavaScript öffnen. Auf kleinen Bildschirmen stehen die Brote
untereinander, die Wochentage sind für Screenreader ausgeschrieben.

Mit `brotplan: true` im Kopf einer Meldung erscheint der aktuelle Wochenplan
mit Link zur Vorbestellung unter dem Text. Archivierte Meldungen zeigen ihn nicht.

## Unterseiten und Navigation

Die öffentlichen Unterseiten verwenden `components/subpage.module.css` für Schrift,
Farben, Seitenbreite, Links und Sprungziele. `components/Hero.tsx` liefert den
Seitenkopf mit Bild oder Ofenwappen und den Seitenpfad. Auf einer Produkt- oder
Beitragsseite bleibt der zugehörige Bereich im Menü hervorgehoben. Der Seitenpfad
führt zurück zur Übersicht und kennzeichnet die aktuelle Seite.

- Auf `/about` steht das historische Foto direkt am Anfang. Der Link zur Geschichte
  führt zur Zeitleiste unterhalb des Rundgangs.
- Auf `/contact` nutzt der Öffnungsstatus dieselbe Komponente wie auf der Startseite
  (`components/home/hero/OpeningStatus.tsx`). Er führt zur Wochentabelle, die
  Adresszeile zur Anfahrt. Das Laden der Karte erfordert weiterhin die Einwilligung.
- Die Bestellseite erklärt die Schritte bis zum Absenden der Nachricht. Der Korb
  und die telefonische Vorbestellung sind von dort direkt erreichbar.
- Auf `/news` steht die jüngste aktuelle Meldung mit Bild und Kurztext vor den
  weiteren Beiträgen. Pro Beitrag gibt es eine Datei `content/news/<slug>.md`.
  Der Dateiname entspricht dem Feld `slug`. Bei gleichem Veröffentlichungsdatum
  (`published` im Format `TT.MM.JJJJ`) steht die höhere `id` zuerst.
  `archived: true` kennzeichnet ältere Meldungen. Diese stehen in der Übersicht
  im Archiv unterhalb des Instagram-Bereichs. Sind alle Beiträge archiviert,
  beginnt die Seite mit Instagram. Fehlen Beiträge ganz, erscheint ein Hinweis. Übersicht und Artikel zeigen dasselbe Datum mit
  ausgeschriebenem Monat und maschinenlesbarem Datum. Auf `/news/[slug]`
  kennzeichnen Seitentitel und Hinweis vor dem Originaltext archivierte Meldungen.
  Unter dem Text stehen Links zur Übersicht, zum Kontakt und zu bis zu zwei
  weiteren Beiträgen.
- `components/home/InstagramSection.tsx` zeigt auf `/news#instagram` und in
  kompakter Form auf `/#instagram` drei lokale WebP-Aufnahmen von Brotregal,
  Theke und Torte. Bei reduzierter Bewegung bleiben die Bilder ruhig.
  Die Fotos sind eine feste Auswahl. Die Website ruft keine Instagram-Beiträge
  ab. Erst der Klick auf die verlinkte Fläche öffnet das Profil. Die Adresse
  stammt wie in der Fußzeile und in den strukturierten Daten aus
  `LEGAL.social.instagram` in `libs/shared/utils/src/lib/legal.ts`.
- Auf `/imprint` und `/datenschutz` führt „Auf dieser Seite“ zu wichtigen Abschnitten.
  Die Schlüssel der Links in `LegalPage` müssen den IDs der jeweiligen
  `LegalSection` entsprechen. `landing-smoke.spec.ts` prüft die Ziele im Export.
- Die eigenständige `public/offline.html` verwendet nur eingebettetes CSS und
  Systemschriften. Sie lädt beim Wechsel zurück in den Onlinebetrieb die Seite neu.
  Ihre statischen Kontaktangaben und Zeiten sind bei Änderungen mitzuprüfen.

## Sortiment (`/products`)

Die Komponente `components/home/products/index.tsx` fasst Kategorie, Suche,
Vegan-Filter, Sortierung und Seitenauswahl zusammen.

- Die acht Kategorien in `components/products/Filter.tsx` sind Schaltflächen
  mit `aria-pressed`. Alle sind mit der Tabulatortaste erreichbar. Die Auswahl
  funktioniert mit Eingabe- und Leertaste. Die Aquarelle stammen aus einer
  KI-generierten Bildtafel mit vier Spalten und zwei Reihen
  (`public/assets/images/bakery/sortiment.webp`). Ihre Position folgt der
  Reihenfolge in `components/products/CategoryArt.tsx`.
- Die Suche grenzt die Auswahl beim Tippen ein. Die Eingabetaste führt zu
  den Treffern, Escape löscht die Suche. Auf schmalen Geräten öffnet das
  Sortiersymbol die Auswahlliste des Geräts. Der Vegan-Filter ist bei
  bestätigten Produkten sichtbar. Ein alter Link mit `vegan=1` zeigt auch bei
  fehlender Bestätigung nur den Hinweis und die Möglichkeit, den Filter zu entfernen.
- Sortiment, vegane Auswahl und verwandte Produkte nutzen dasselbe Raster. Es zeigt
  unter 360 Pixeln eine Spalte, ab 360 zwei, ab 900 drei und ab 1200 vier.
  Bei einer Kartenbreite bis 244 Pixeln bleibt der Produktname vollständig sichtbar.
  Der Bildrahmen ist dann 144 statt 200 Pixel hoch, die Beschreibung steht auf der
  Detailseite. Die Mengenknöpfe behalten mindestens 44 × 44 Pixel.
- Die Karten nutzen, falls vorhanden, den Kurztext aus `short_description`.
  Die Detailseite zeigt die vollständige Beschreibung, die Bestellmöglichkeit neben
  dem Preis sowie Links zu Telefon, Anfahrt und Wochenplan. Die Kategorie führt
  ins gefilterte Sortiment, das Vegan-Kennzeichen zur veganen Auswahl.
- `ProductVisual` zeigt für die allgemeinen Kategorie-SVGs die entsprechenden
  Aquarelle. Andere Illustrationen behalten ihr eigenes Motiv. Auf der Detailseite
  sind sie als „Symbolbild“ beschriftet. Fehlt selbst eine Kategorieillustration,
  erscheint ein neutrales Symbol. Fotos und gerenderte Bilder lassen sich hier
  per Klick oder Tastatur vergrößern. Die Großansicht zeigt bei gerenderten
  Bildern ebenfalls den Hinweis „Digitale Darstellung – kein Foto“.
  Escape oder die Schließen-Taste führen zur Abbildung zurück.
- **Search** (`searchProducts`, `normalizeSearch`): every word must appear in the name or the
  category; case, umlauts and ß don't matter (`broetchen` = `Brötchen`, `weissbrot` = `Weißbrot`),
  hyphens in names don't count (`kirschtorte`). Only if that finds nothing does the bare vowel
  count for the umlaut (`brotchen`, `kase`) - otherwise „Brot“ would bring all Brötchen.
  No hit in the chosen category but hits elsewhere → „In „Brot“ nichts zu „…“ gefunden“ with
  „In allen Kategorien suchen“.
- **Adresse** – Kategorie, Suche, Vegan-Filter, Sortierung und Seite werden nach
  dem Laden aus der URL übernommen und per `history.replaceState` aktualisiert.
  Beispiel für eine Auswahl ist
  `?kategorie=Brot&search=…&vegan=1&sortierung=price-asc&seite=2`.
  Standardwerte fallen weg, fremde Parameter bleiben bestehen. Die Zurück-Taste
  stellt die vorherige Auswahl wieder her. Beim statischen Export stehen die
  Karten von Seite 1 der Kategorie „Alle“ direkt im HTML. Die Adresse wird erst
  nach der Hydrierung ausgewertet, damit eine Suspense-Grenze für
  `useSearchParams` die Karten nicht aus dem HTML entfernt.
- **Seitenwechsel** – Die Überschrift der Produktliste erhält sofort den Fokus.
  Erst nach dem Austausch der Karten scrollt die Seite dorthin, damit WebKit
  das Scrollen nicht vorzeitig abbricht. Die Überschrift steht unter der festen
  Kopfzeile. Bei reduzierter Bewegung entfällt die Animation. Die deutschen
  Seitenknöpfe („Seite 2“, „Nächste Seite“ …) haben mindestens 44 Pixel große
  Tippflächen. Die kompakte Variante passt ab 360 Pixeln in eine Zeile.
  Eine für Screenreader zugängliche Statuszeile meldet die Trefferzahl.
- **E2E:** `apps/bakery-landing-e2e/src/sortiment.spec.ts` (keyboard, page 2 on the phone,
  `?search=`, Back); data-driven, so it runs against the bundled fallback in CI and the fixture
  locally.

## Navigation and accessibility

- **Header** (`components/header/`): a `<header>` (banner); the links sit in a
  `<nav aria-label="Hauptnavigation">` (one on desktop, one inside the mobile dialog).
  - Auf dem Desktop stehen Sortiment, Vegan, Neuigkeiten, Über uns und Kontakt in der Mitte. Bestellen bleibt auch auf dem Handy sichtbar. Logo and CTA
    sit in equally wide side slots (`SIDE_SLOT`), so the menu is centred in normal flow and cannot
    overlap them (checked at 900 and 1440 px). The current page gets `aria-current="page"`.
  - Auf dem Handy öffnet „Menü öffnen“ einen modalen Dialog über der Kopfzeile und dem
    Warenkorb. Er enthält die Hauptnavigation, Telefon, Anfahrt und den Öffnungsstatus
    mit Link zum Wochenplan. Im Querformat mit geringer Höhe stehen die Links in zwei
    Spalten. Die Schaltfläche „Menü schließen“, Escape, ein Tipp außerhalb oder die
    Auswahl eines Ziels schließen ihn. Beim Wechsel auf Desktopbreite gibt er den
    Tastaturfokus wieder frei.
- **Skip link** „Zum Inhalt springen“ (`app/layout.tsx`): the first focusable element, visible only
  on focus, targets `<main id="inhalt" tabIndex={-1}>`.
- **Featured products carousel** (`components/home/FeaturedProducts.tsx`, WCAG 2.2.2): advances
  every 5 s, but not with `prefers-reduced-motion: reduce`, pauses while hovered or focused, and
  stops for good on pointerdown/touch, sideways scrolling (trackpad, shift + wheel) or any key
  inside it; a vertical wheel that scrolls the page past it does not stop it. A pause/play button next
  to the dots stops or (deliberately) restarts it. The dots are buttons „Produkt N von M“ with
  `aria-current`, 44 px hit area (narrowing to 28 px wide on very small screens).
- **404** (`app/not-found.tsx`): Next 16 reads `metadata` from `not-found.tsx` as the last level
  after the layout, also for the export's `404.html`. It sets its own title and `robots: null`,
  which drops the layout's `index, follow`; Next writes `<meta name="robots" content="noindex">`
  for every 404 itself, so the page carries exactly one `noindex` (asserted by
  `landing-smoke.spec.ts` against the export).

## Product images from the 3D models

The data repo `../produkte-3d` renders one image per product model (`npm run render` there →
`bilder/<id>/haupt-800.webp`, `haupt-400.webp`, `bilder/index.json`; square, transparent, `<id>` =
hq id without the number). The landing page can show them instead of the category illustration.
They are digital illustrations, not photos - the product page says so under the image
(„Digitale Darstellung – kein Foto“).

**Flow.** `scripts/sync-produktbilder.js` runs before every build (`build`,
`build-static-standalone`; `serve` depends on the Nx target `sync-produktbilder`). It reads exactly
the commit named in `apps/bakery-landing/produkte-3d-bilder.lock.json` with `git show` from
`PRODUKTE_3D_DIR` (default `../produkte-3d` next to the repo), checks every file (WebP, the size the
index states, alpha channel, and that `modellSha256` is the model's `sha256` in `manifest.json` of
that commit - a stale render aborts), copies the images to `public/produkte-3d/bilder/` and writes
`apps/bakery-landing/produkte-3d-bilder.json` (both git-ignored). `src/lib/products.ts` reads that
index at build time through `@bakery/shared/produkte-3d` (`libs/shared/produkte-3d`: the contract
of `bilder/index.json`, the checks, the one reader; also home of what the Digitale Bäckerei's
model sync shares - model id, commit pin, `git show`).

- **No data repo, or `"commit": null` in the lock** (CI, other machines): empty index,
  no `public/produkte-3d/`, one info line, exit 0. The export is then the one from before - same
  files, same HTML and RSC payload apart from build hashes. The deploy has the images through the
  export in hq (see "Published" below).
- **Adopt a new state:** commit the renders in `produkte-3d`, put that commit hash into the lock,
  PR. The real images never go into this repo.
- **Fixture:** `LANDING_PRODUKTBILDER_FIXTURE=1` uses the synthetic images in
  `src/test/fixtures/produktbilder/` (two invented shapes for products of `tools/e2e/hq-products`;
  rebuild with `build-fixture.mjs`). CI builds a second export this way and runs
  `apps/bakery-landing-e2e/src/produktbilder.spec.ts` against it (390 px and desktop).

**Which image a product shows** is decided once, in `resolveProductImage()` (`src/lib/products.ts`):

1. a real photo set in hq (`image:` with a raster file) always wins,
2. else the rendered image,
3. else the vector illustration set in hq (`image:` with an `.svg` - most products name their
   category SVG explicitly, so an `.svg` does not count as "explicit photo"),
4. else the category illustration.

The bundled fallback products (`src/mocks/products`, used without `hq`) have no hq id and never get
a rendered image. Where it is shown: product cards (`/products`), the product page (main image,
loaded eagerly, and "related products") and the featured products on the start page - through
`components/products/RenderedImage.tsx` (`<img>` with `srcset` 400w/800w, intrinsic
`width`/`height`, lazy below the fold, `alt` = product name; the frames have fixed heights, so
nothing shifts). `og:image` stays the generic `og-image.jpg`: link previews show a transparent
WebP on black or not at all. The landing page has no dark mode in use (`ThemeContext` is not
mounted), the frames are always the light cream surfaces.

**Published since 2026-11-13** (owner decision DB14): the deploy checks out `hq/products` and the
export `hq/produkte-3d/` before the landing build, so the public landing page is built from the
real hq products (names, texts, prices) and shows the rendered images. `sync-produktbilder` reads
the export with the same checks as the data repo, but only if its `STAND.json` names the commit
pinned in the lock. That commit is a label there, not a content hash: the images carry no checksum,
so whoever can write to `hq/produkte-3d` can change them - the same trust as `hq/products`. How to publish a new state:
[digitale-baeckerei.md](./digitale-baeckerei.md#veröffentlichen-der-produktmodelle-db14).

## Warenkorb und WhatsApp-Vorbestellung

Unter `/bestellen` geht es zum Sortiment und zum Korb. Im Sortiment, in den Suchergebnissen
und auf der Produktseite können Kundinnen und Kunden verfügbare Artikel aus dem hq-Katalog
hinzufügen. Die gebündelte Liste dient als Ansicht, wenn beim Build kein Katalog vorliegt.
Im Korb folgen auf Mengen und optionale Artikelnotizen die Abholung und die Nachrichtenvorschau.
Die Kundschaft schickt den vorbereiteten Text selbst ab. Erst die Bestätigung der Bäckerei
per WhatsApp macht die Vorbestellung fest. [Nachrichtenformat](../domains/vorbestellungen.md#kanal-whatsapp)

- **Katalog und Preis.** Der Korb speichert hq-IDs und Mengen. Name, Preis und Bild kommen aus
  dem aktuellen Build. Ist ein Artikel weggefallen oder aus dem Angebot, muss er vor dem Senden
  entfernt werden. Die Schätzung verwendet `orderTotal` aus dem Vorbestellungskern, der
  zuerst die Zeilensumme rundet. Bei fehlenden Preisen bleibt die Summe offen. Abholort, Kategorien, Höchstmenge
  und Preisanzeige stehen in `src/lib/order/order-config.ts`. Dort lässt sich auch ein
  Bestellschluss für den Folgetag setzen.
- **Abholung.** 14 Tage ab dem heutigen Datum am Laden. Das 30-Minuten-Raster, der Vorlauf am
  selben Tag und die vorgeschlagenen Fristen für ganze Kuchen und Torten kommen aus
  `feature-cart`. Montags, an Feiertagen und an Schließtagen bleibt die Auswahl gesperrt.
  Bei Sonderöffnungszeiten verweist der Korb ans Telefon. Heute zeigt der Korb den frühesten
  verfügbaren Termin, wenn der Vorlauf frühere Uhrzeiten ausschließt. Wird die gewählte
  Abholzeit ungültig, bittet der Korb um eine neue Auswahl.
- **Kalender.** Der Next-Build kann lokal `HQ_KALENDER_FILE` oder
  `config/kalender.yaml` neben dem hq-Produktordner mit dem API-Kalenderloader einlesen.
  Der GitHub-Pages-Build läuft derzeit ohne diese Datei. Er sperrt Ruhetag und Feiertage
  und zeigt „Keine Betriebsferien bekannt“. Das gilt auch lokal bei fehlender oder ungültiger
  Datei. Nach Freigabe durch den Inhaber den Sparse-Checkout um `/config/kalender.yaml`
  erweitern und den Checkout-Prüfschritt für genau diese Datei anpassen. Im Export stehen für Abweichungen nur Datum und Typ
  (geschlossen oder Sonderzeiten). Der Stand der Schließtage ändert sich mit dem nächsten Build.
- **Nachricht.** `buildOrderMessage()` erzeugt die exakte Vorschau und den Text für WhatsApp.
  Das Ziel kommt aus `src/config/contact.ts`. Für GitHub Pages kann die Repository-Variable
  `NEXT_PUBLIC_WHATSAPP_NUMBER` gesetzt werden. Wenn sie leer ist, gilt die Mobilnummer
  aus dem Impressum. Die kodierte URL muss kürzer als 2.000 Zeichen bleiben.
  Der Desktop-QR-Code entsteht lokal mit `qrcode.react`. Textkopie und Telefon stehen als
  Ausweichwege bereit.
- **Speicher.** `heusser-korb-v1` speichert die Artikel sieben Tage ab ihrer letzten Änderung
  und verwirft abgelaufene Artikel auch auf einer offen gebliebenen Seite. Der Abholort
  bleibt gespeichert. Der Name wird mit dem vorausgewählten Häkchen gespeichert.
  Termin, Notizen und Bestellnummer bleiben im laufenden Entwurf. „Angaben vergessen“ löscht
  Korb und gespeicherte Angaben. Ändert ein anderer Tab den gespeicherten Korb, übernimmt
  der offene Tab den neuen Stand und setzt seinen Entwurf zurück. Vor jedem Schreiben wird
  der gespeicherte Stand verglichen. Die Ablaufprüfung
  bereinigt nur einen erneut gelesenen, selbst abgelaufenen Speicherstand. Bei gesperrtem
  Speicher läuft die Sitzung im Browser weiter.
- **Prüfung.** Jest prüft Nachricht, URL-Limit, Abholzeiten, Kalender und Speicherung.
  `whatsapp-vorbestellung.spec.ts` prüft den Ablauf mit dem synthetischen Katalog und Axe.

## Readability and tap targets

- **Secondary text** is `text.secondary` of the light theme, `#6B5D50` - at least 4.5:1 (WCAG AA)
  on white, cream `#FFF3E6` and soft beige `#F5EDE4`. Use the token, never a hex value; macchiato
  `#928168` is only for decorative backgrounds (3.45:1 on cream is too weak for text). The theme
  also carries MUI's German locale `deDE` (Pagination, Rating, Breadcrumbs labels).
- **Fußzeile** (`components/LocalFooter.tsx`, Serverkomponente): Auf dem Handy stehen
  die gruppierten Zeiten aus `getFooterHours()` direkt unter dem Siegel. Darunter
  folgen die Kontaktwege, die Fußnavigation und der Seitenanfang. Die Adresse führt
  zu `/contact#anfahrt`. Die Links sind mindestens 44 Pixel hoch und breit.
  Die Spaltentitel sind Absätze. Das Ofenwappen wird als dekoratives Bild nachgeladen,
  damit die SVG-Pfade nicht in jedem HTML-Dokument stehen. `theme.spec.ts` prüft
  die Kontraste der Farben aus `FOOTER_COLORS`.
- **Map consent** (`components/home/map/MapConsent.tsx`, two-click solution for OpenStreetMap): its
  `height` is the height of the loaded map (Leaflet needs a fixed one); before consent the notice
  is only _at least_ that high and grows with its content, so on a phone nothing is cut off. The
  frames around it (start page, `/contact`) set no fixed height of their own.
- **Contact rows** on `/contact`: phone, WhatsApp and e-mail are full-row links (`LEGAL` targets).
- e2e `apps/bakery-landing-e2e/src/lesbarkeit.spec.ts` (mobile profile) checks the consent notice
  and the 44 px tap targets.
