# Design: Kunden-App und „Bäckerei Heusser Partner“

Design-Phase für TASK-105 (Kunden-App), TASK-106 (Partner-Portal) und die Theken-Ansicht
„Kundenkarte scannen“ (Verwaltung). Die technische Basis kommt aus TASK-104. Dieses Dokument ist die
Vorlage für die Bau-Sessions: Tokens, Bausteine, Screens.

| Datei                   | Inhalt                                                                   |
| ----------------------- | ------------------------------------------------------------------------ |
| `prototyp-kunden.html`  | Kunden-App, klickbar (ab 760 px im Handyrahmen, darunter vollflächig)    |
| `prototyp-partner.html` | Partner-Portal, klickbar, Desktop/Tablet/Handy; unten rechts Partnerwahl |
| `prototyp-theke.html`   | Theke „Kundenkarte scannen“ (Tablet quer und Handy)                      |
| `tokens.css`            | **Quelle der Tokens** (CSS-Variablen, Zackenrand, Fokus)                 |
| `tokens.json`           | dieselben Werte für Code ohne CSS (Manifest, MUI-Theme, Tests)           |
| `screenshots/`          | Handy (390 px, 2x) und Desktop                                           |

Die Prototypen sind reines HTML/CSS mit wenig JS, ohne Build. Sie laden Fotos, Wappen und
Produkt-Illustrationen relativ aus `apps/bakery-landing/public/` (im Repo-Checkout öffnen). Alle
Daten sind erfunden: Partner „Dorfladen Sonnenhof“ und „SV Lindenberg 1921 e. V.“, Karte `K7Q4-M2`,
Preise, Rechnungen, Telefon `06841 0000`.

---

## 1. Die Idee

Eine Familie, drei Gegenstände aus der Backstube:

- **Kunden-App = Brötchentüte und Stempel.** Die Stempelkarte ist ein Stück Tütenpapier mit dem
  gezackten Abrisskante der Bäckertüte. Wer an der Theke einen Stempel bekommt, sieht auf dem Handy
  einen echten Stempelabdruck: leicht schief, mit ungleichmäßiger Farbe, und er „landet“ mit einem
  kurzen Druck. Gutscheine sind Abreißcoupons mit Perforation, in der Marken-Himbeere. Oben der dunkle
  Ofen-Ton der Landing, darauf die Tüte.
- **Partner = Lieferschein.** Ruhig, weiß, Haarlinien, Tabellenziffern, Überschriften in einer
  Buchschrift. Das Besondere ist der Lieferschein selbst: ein Blatt mit Zackenkante oben, so wie
  es aus dem Block gerissen wurde, darin alles, was geliefert wurde. Die nächste Lieferung auf der
  Übersicht ist ein dunkler Ofenblock mit angehefteter Tüten-Liste.
- **Theke = Verwaltung plus Kundenkarte.** Die Theke bleibt im Look der Verwaltung (MUI, blau), weil
  das Personal dort arbeitet. Hinein kommt nur die Kundenkarte, genau so, wie der Kunde sie sieht.
  Dazu ein großer Kasten „Jetzt in die Kasse“, der sagt, was in der Vectron zu tippen ist.

Was beide Apps verbindet: der Heusser-Schriftzug (`heusser.svg`), das Wappen, die dunklen Fotos auf
Holz von der Landing, Espresso `#2a1812` mit Aprikose `#ffce83` (wie die Landing), Tütenpapier
`#e9d3ae`, der Zackenrand und dieselbe Textschrift.

**Ein mutiges Element je App, der Rest ruhig:** in der Kunden-App der Stempel, im Partner-Portal der
Lieferschein. Alles andere (Listen, Formulare, Navigation) ist bewusst unspektakulär.

---

## 2. Tokens

Alle Werte stehen in `tokens.css` (Variablen `--hb-*`) und `tokens.json`. Die Charaktere schalten
über eine Klasse am Wurzelelement: `.hb-kunde` oder `.hb-partner` (setzt `--fs-*`, `--r-*`, `--sh-*`,
`--fokus`, `--t-display`).

### Farben

| Token                | Hex       | Rolle                                                                                                                                                                                 |
| -------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--hb-ofen`          | `#2a1812` | dunkle Flächen: Kopf Kunden-App, Seitenleiste Partner, Korbleiste                                                                                                                     |
| `--hb-ofen-2`        | `#3a241c` | angehobene Fläche auf Dunkel (aktiver Navigationspunkt)                                                                                                                               |
| `--hb-kruste`        | `#5a2e2a` | = `--dark-brown` der Webseite: Überschriften, Hauptknopf Kunde auf Hell                                                                                                               |
| `--hb-rinde`         | `#87461d` | Dachzeilen-Braun der Webseite: Hauptknopf Partner, Logo auf Weiß                                                                                                                      |
| `--hb-text`          | `#3b2b28` | = `--text`: Fließtext                                                                                                                                                                 |
| `--hb-text-2`        | `#6b5a4e` | Nebentext                                                                                                                                                                             |
| `--hb-aprikose`      | `#ffce83` | „honey“ der Webseite: Logo, Hauptknopf auf Dunkel, aktiver Marker                                                                                                                     |
| `--hb-tuete`         | `#e9d3ae` | Tütenpapier: Stempelkarte, Bestellzettel, Lieferliste                                                                                                                                 |
| `--hb-tuete-hell`    | `#f4e6cc` | Hinweisflächen, Bildhintergrund Produkt                                                                                                                                               |
| `--hb-mehl`          | `#fdf9f1` | = `--bakery-paper`: heller Grund Kunden-App                                                                                                                                           |
| `--hb-grund`         | `#f6f2ec` | heller Grund Partner                                                                                                                                                                  |
| `--hb-papier`        | `#ffffff` | Karten, Tabellen, Lieferschein                                                                                                                                                        |
| `--hb-linie`         | `#e4dbcf` | Haarlinien; `--hb-linie-stark` `#cbbda9` für Eingabefelder                                                                                                                            |
| `--hb-himbeere-tief` | `#a02e94` | **nur Gutscheine/Rabatte**: Fläche mit Weiß, Text auf Hell                                                                                                                            |
| `--hb-himbeere`      | `#d038ba` | = `--brand-highlight`, nur Rabatte, groß/dekorativ (mit Weiß 4,2:1)                                                                                                                   |
| `--hb-blatt`         | `#375336` | = `--bakery-leaf`: vegan-Hinweis, Deko                                                                                                                                                |
| Zustände             |           | ok `#2f6b3a`/`#e8f3e6`, Hinweis `#8a5a00`/`#fff4dc`, Fehler `#b3261e`/`#fdecea`                                                                                                       |
| Diagramm             |           | verkauft `#9a4a26`, zurückgenommen `#d9a15a` (geprüft mit dem dataviz-Validator, Paar besteht CVD; Hellton < 3:1 zur Fläche, deshalb stehen die Werte immer auch als Text/Tabelle da) |

Regeln:

- **Farben der Webseite.** Alle Grundfarben kommen aus `apps/bakery-landing/src/app/global.css`
  und den Modulen der Startseite (Hero, Öffnungszeiten, Produktkarten), Inhaberentscheidung
  2026-12-16. Neu sind nur Tütenpapier, Zustände und die Diagrammfarben.
- **Himbeere heißt Rabatt** (Inhaber, 2026-12-16). Sie kommt nur auf Gutscheinen, Prämien und
  Rabatt-Störern vor, nie auf normalen Knöpfen. So erkennt man einen Vorteil sofort.
- Hauptknopf Kunde: Kruste auf Hell, Aprikose auf Dunkel. Hauptknopf Partner: Rinde.
- Zustände tragen immer Icon **und** Text.

Kontraste (WCAG, gerechnet):

| Paar                                | Kontrast    | Einsatz                          |
| ----------------------------------- | ----------- | -------------------------------- |
| Text `#3b2b28` auf Mehl             | 12,8:1      | Fließtext Kunde                  |
| Nebentext `#6b5a4e` auf Mehl / Weiß | 6,2 / 6,6:1 | Nebentext                        |
| Kruste auf Tüte                     | 7,7:1       | Stempelkarte                     |
| Leere Feldnummer `#6e4a40` auf Tüte | 5,3:1       | Ziffern der leeren Stempelfelder |
| Aprikose auf Ofen                   | 11,6:1      | Logo, Knopf, Datum auf Dunkel    |
| `#e7cfae` auf Ofen                  | 11,3:1      | Nebentext auf Dunkel             |
| Weiß auf Himbeere-tief              | 6,3:1       | Gutschein-Abschnitt              |
| Weiß auf Rinde                      | 7,2:1       | Hauptknopf Partner               |
| Zustandsfarben auf ihrem Grund      | 5,4–5,7:1   | Status-Pillen, Banner            |
| Weiß auf Verwaltungsblau `#1565c0`  | 5,8:1       | Theke                            |

### Typografie

Die Schriften der **Webseite**, keine neuen (Inhaber, 2026-12-16). Beide sind Systemschriften: keine
Schriftdateien, kein Abruf bei Dritten, nichts zu laden.

| Rolle            | Schrift                                                | Quelle                                         |
| ---------------- | ------------------------------------------------------ | ---------------------------------------------- |
| Display (beide)  | `Georgia, 'Times New Roman', serif`, Gewicht 400       | `--bakery-display` (Hero-Titel, Überschriften) |
| Text, UI, Zahlen | `'Helvetica Neue', Arial, sans-serif`, 400 / 600 / 700 | `--bakery-sans` (Fließtext, Knöpfe, Kicker)    |
| Logo             | Heusser-Schriftzug als SVG                             | nie als Schrift setzen                         |

Georgia hat Mediävalziffern (`1000 g`, `4,20 €` mit Ober- und Unterlängen). Das passt zu
Überschriften und großen Preisen auf der Kundenseite wie auf der Webseite. In Tabellen, Summen,
Zählern und Codes stehen Zahlen deshalb immer in der Textschrift mit `tabular-nums`.

Größen:

| Stufe | Kunde (Fließtext 17) | Partner (Fließtext 16) | Einsatz                              |
| ----- | -------------------- | ---------------------- | ------------------------------------ |
| xs    | 13                   | 13                     | Tabellenköpfe, Fußnoten              |
| s     | 15                   | 14                     | Nebentext, Chips                     |
| m     | 17                   | 16                     | Fließtext, Knöpfe                    |
| l     | 20                   | 19                     | Kartenüberschrift                    |
| xl    | 24                   | 23                     | Abschnittsüberschrift (Display)      |
| 2xl   | 30                   | 28                     | Seitentitel Kunde                    |
| 3xl   | 38                   | 40                     | Begrüßung Kunde, Seitentitel Partner |

Zeilenhöhe 1,5 im Text, 1,05–1,2 bei Display. Display immer in Satzschreibung, keine Versalien,
keine gesperrten Überschriften-Etiketten. Zahlen in Tabellen und Summen mit `tabular-nums`,
rechtsbündig. Mengen und Einheiten mit geschütztem Leerzeichen (`1000 g`, `4,20 €`, `−10 %`).

### Abstände, Ecken, Schatten

- 4er-Raster: 4, 8, 12, 16, 20, 24, 32, 40, 56, 72 (`--hb-1` … `--hb-18`).
- Kunde: Seitenrand 20 px, Abstand zwischen Abschnitten 28 px. Partner: Seitenrand 44 px (Desktop),
  28 px (Tablet), 16 px (Handy); Raster 12 Spalten, Abstand 20 px.
- Ecken Kunde: 10 / 16 / 24 / Pille. Ecken Partner: 4 / 8 / 12. Die Rundung folgt der Hierarchie:
  großes Objekt (Karte, Angebot) groß, Eingabe klein. Nicht alles gleich.
- Schatten Kunde „Papier auf Holz“: warm getönt und tief, nur unter Dingen, die man anfassen soll
  (Karte, Ticket, Bestellzettel). Partner: fast keine Schatten, Haarlinie `inset 0 0 0 1px`.

### Bewegung

| Token              | Wert                     | Einsatz                                  |
| ------------------ | ------------------------ | ---------------------------------------- |
| `--hb-dauer-kurz`  | 140 ms                   | Druck auf Knopf (`scale(.97)`)           |
| `--hb-dauer`       | 240 ms                   | Reiter, Korbleiste ein/aus               |
| `--hb-dauer-lang`  | 420 ms                   | Hinweis (Toast) Partner                  |
| Stempeln           | 620 ms, `--hb-ease-teig` | **der eine große Moment** der Kunden-App |
| Karte hochschieben | 900 ms                   | einmal beim ersten Start                 |

Bewegung nur als Antwort auf etwas, das passiert ist (Stempel bekommen, Artikel in den Korb, Kopie
angelegt). Keine Einblend-Animationen beim Scrollen. `prefers-reduced-motion` schaltet alles auf
sofort (in `tokens.css`).

Der Stempel: Abdruck startet 1,9-fach und gedreht, landet mit leichtem Überschwingen in seiner
Schräglage, die Karte gibt 2 px nach. In der echten App kommt das Ereignis per Abfrage, während der
Kunde an der Theke steht (meist im QR-Vollbild): dort zuerst ein Hinweis „Stempel erhalten“, beim
Schließen die Karte mit der Animation.

### Signaturen (in `tokens.css` bzw. im Sprite)

- `.hb-zacken-unten`, `.hb-zacken-oben`, `.hb-zacken-beide`: Zackenrand per CSS-Maske, Größe
  `--z` (Standard 9 px). Kunde: Stempelkarte, Bestellzettel, Gutschein-Vollbild. Partner: nur
  Lieferschein und die angeheftete Lieferliste.
- Stempelabdruck: Symbole `s-kaffee`, `s-brot`, `s-praemie` (48er-Raster) mit SVG-Filter `#tinte`
  (Turbulenz + Verschiebung + Fleckmaske), `mix-blend-mode: multiply`, Farbe `#6b2a22`. Jede
  Position hat eine feste Schräglage (−15° … +14°), damit die Karte nicht bei jedem Laden anders
  aussieht.
- Ticket: Abschnitt 104 px, zwei Kerben (Radius 10 px) per `mask` an der Trennlinie, gestrichelte
  Perforation.

### Icons

Eigenes Linien-Set im 24er-Raster, Strich 1,8, runde Enden (Sprite in jedem Prototyp, `i-*`). Für
den Bau: als SVG-Komponenten in die gemeinsame Lib. Eigene Motive statt Standard-Set, wo es die
Bäckerei gibt: `i-tuete` (Brötchentüte mit Zacken, Reiter „Bestellen“), `i-stempel`,
`i-schrank` (Backschrank), `i-brot`, `i-kaffee`. Icons nie allein: immer mit Text oder `aria-label`.

### Bilder

- Fotos: die dunklen Holz-Aufnahmen der Landing (`bakery/brot.webp`, `croissants.webp`,
  `brezeln.webp`). Nur dort, wo sie etwas zeigen (Tagesangebot, Anmeldung). Text auf Foto nur über
  einem Verlauf nach Espresso.
- Sortiment: die flachen Produkt-Illustrationen (`products/*.svg`) auf einem Tüten-Kreisquadrat.
  Fotos echter Produkte können sie später ersetzen; der Platzhalter bleibt das Feld in `--hb-tuete-hell`.
- Keine Stock-Menschen, keine Illustrationen von Personen.

---

## 3. Barrierefreiheit (Grundboden, gilt für alles)

- Kontrast AA (Tabelle oben). Text nie unter 13 px.
- Touch-Ziele: mindestens 48 × 48 px, Hauptaktionen Kunde/Theke 56 px. Stepper-Knöpfe 48 px.
- Sichtbarer Fokus: Kunde Himbeer-Ring mit Mehl-Abstand, Partner Rinde-Ring, Theke Verwaltungsblau.
- Nichts nur über Farbe: Status mit Icon und Wort, Ruhetage schraffiert und beschriftet,
  vorläufige Woche schraffiert und im Text erklärt.
- Diagramm: Tooltip per Maus **und** Tastatur (Balken sind fokussierbar mit `aria-label`),
  Umschalter Diagramm/Tabelle, Legende.
- Stempelkarte: `aria-label="7 von 10 Stempeln"` an der Liste; jedes Feld mit Label.
- Live-Regionen: Mengenänderung (`output aria-live`), Toast `role="status"`, Theke-Erfolg `role="status"`.
- `lang="de"`, Formularfelder mit `<label>`, `autocomplete` (name, tel, username, new-password).
- QR-Code immer mit Klartext-Nummer darunter (zum Eintippen an der Theke).

---

## 4. Texte

- **Kunde: „Sie“** (Inhaber, 2026-12-16; wie die WhatsApp-Antworten). Kurz, warm, ohne
  Ausrufezeichen-Kaskaden.
- **Partner: „Sie“**, sachlich. **Theke:** Anweisungen im Imperativ („Brot buchen, dann …“).
- Fehler sagen, was passiert ist und was jetzt zu tun ist, ohne Entschuldigung. Leere Zustände laden
  zu einer Handlung ein.
- Feste Wörter (dieselbe Aktion heißt überall gleich):

| Wort                    | Bedeutung                                                                      |
| ----------------------- | ------------------------------------------------------------------------------ |
| Stempel geben           | Theke bucht Stempel; der Kunde „erhält“ einen Stempel                          |
| Tagesbrot               | das Brot des Tages; die eine Stempelkarte zum Start heißt „Tagesbrot-Karte“    |
| In die Kasse            | Kassenhinweis je Gutschein/Prämie, Freitext des Inhabers, Theke zeigt ihn      |
| Prüfcode                | 6 Ziffern unter dem QR, wechselt jede Minute; zum Eintippen an der Theke       |
| Prämie                  | Belohnung der vollen Karte (zum Start: Gratis-Tagesbrot)                       |
| Gutschein / einlösen    | Rabatt-Coupon (kein Wertgutschein); einlösen = an der Theke                    |
| Vorbestellen            | Kunde; Ergebnis heißt „Bestellung“, Status Eingegangen → Bestätigt / Rückfrage |
| Bestellung senden       | Knopf und Bestätigung („Bestellung gesendet“)                                  |
| Nochmal bestellen       | Partner; kopiert in eine neue Bestellung (Entwurf)                             |
| Im Eingang              | Partner-Status, solange die Verwaltung nicht „Übernehmen“ gedrückt hat         |
| Lieferschein / Rechnung | Partner                                                                        |
| Zurückgenommen          | Backschrank: was beim Abholen übrig war (Retoure)                              |
| Abverkaufsquote         | verkauft / geliefert (`partner-stats.core.js`)                                 |

---

## 5. Bausteine

### Gemeinsam (Lib aus TASK-104)

| Baustein          | Zustände / Varianten                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| `Logo`            | Schriftzug, Farbe per `currentColor` (Aprikose/Rinde), Zusatz „Partner“                              |
| `Icon`            | Sprite-Name, 24 px, `aria-hidden` oder Label                                                         |
| `Knopf`           | primär, zweit (Umriss), still (Text), groß/breit; Kunde Pille, Partner 8 px; `disabled`, `aria-busy` |
| `Status`          | eingang, ok, frage, neutral, fehler; immer Icon + Text                                               |
| `Banner`          | info, ok, fehler, offline; optional Aktion rechts                                                    |
| `Leerzustand`     | Icon im Kreis/Quadrat, Titel (Display), Satz, eine Aktion                                            |
| `Skelett`         | Kunde: Tüten-Ton mit Mehlstaub-Schimmer; Partner: graue Zeilen                                       |
| `Zackenrand`      | Utility-Klassen aus `tokens.css`                                                                     |
| `Offline-Hinweis` | über jeder Seite, Service Worker meldet Status                                                       |

### Kunden-App

| Baustein            | Beschreibung                                                                                                                                                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OfenKopf`          | Espresso-Kopf mit Logo, Öffnungsstatus-Pille (geöffnet bis / öffnet um), Gruß nach Tageszeit, Datum                                                                                                                                                                             |
| `Stempelkarte`      | Tütenpapier, Zackenrand unten, Titel, Zähler-Pille, 2 × 5 Felder (9 Stempel + Prämienfeld), Satz „Noch N Stempel bis …“, Knopf „Zeigen“. Felder: leer (Ziffer), gestempelt (Abdruck, feste Schräglage), neu (Animation), Prämie (gestrichelt), Prämie bereit (Himbeere gefüllt) |
| `TagesbrotHinweis`  | „Heute ist Tagesbrot: …“ über der Karte (aus dem Sortiment); zum Start gibt es nur eine Karte. Das Datenmodell kann mehrere Karten, die Oberfläche zeigt dann einen Umschalter                                                                                                  |
| `QRTafel`           | weißes Feld, QR 180 px, Nummer, „Funktioniert auch ohne Internet“                                                                                                                                                                                                               |
| `QRVollbild`        | Weiß, QR 264 px mit Ruhezone, Nummer groß, Prüfcode (wechselt jede Minute), Schließen 48 px; Bildschirm-Helligkeit nicht steuerbar → Hinweis nur wenn Scan scheitert                                                                                                            |
| `Ticket`            | Gutschein: Abschnitt in Himbeere (Wert in Georgia), Rumpf (Titel, Bedingung, gültig bis); Zustände aktiv, eingelöst (grau + grüner Stempel „Eingelöst 12.12.“), abgelaufen (wie eingelöst, Stempel „Abgelaufen“)                                                                |
| `GutscheinVollbild` | Himbeere oben, Zackenkante, QR + Code, Bedingungen als Liste                                                                                                                                                                                                                    |
| `Angebot`           | Foto, Störer „Angebot der Woche“ (Aprikose, −4°), Name, Preis neu/alt, Knopf                                                                                                                                                                                                    |
| `Öffnungszeiten`    | Tabelle, heute markiert, Ruhetag in Nebentext                                                                                                                                                                                                                                   |
| `KategorieChips`    | klebende Leiste, 44 px hoch, aktiv = Kruste                                                                                                                                                                                                                                     |
| `ProduktZeile`      | Illustration 72 px, Name, Beschreibung, Preis (Angebot: neu + durchgestrichen), `Mengenstepper`; ausverkauft: grau + Hinweis „Für Mittwoch ausverkauft. Donnerstag geht.“                                                                                                       |
| `Mengenstepper`     | 0 = runder Plus-Knopf (Kruste), > 0 = − Zahl +                                                                                                                                                                                                                                  |
| `Korbleiste`        | schwebt über den Reitern: Anzahl (Aprikose-Kreis), Summe, „Bezahlt wird bei Abholung“, Weiter                                                                                                                                                                                   |
| `TagWahl`           | waagrecht scrollend, 64 × 76 px, Ruhetag schraffiert + „Ruhetag“, Tage vor dem Vorlauf fehlen                                                                                                                                                                                   |
| `ZeitWahl`          | 4er-Raster aus Öffnungszeiten (30 min), Uhrzeit mit Tabellenziffern                                                                                                                                                                                                             |
| `Bestellzettel`     | Tütenpapier, Zacken oben und unten, Nummer, Abholung groß, Posten, Summe                                                                                                                                                                                                        |
| `StatusVerlauf`     | senkrechte Punkte: erledigt (grün + Haken), wartend (Uhr), Rückfrage (Hinweisfarbe + Text der Bäckerei + „Bäckerei anrufen“)                                                                                                                                                    |
| `InstallHinweis`    | App-Icon, Satz zum Nutzen, Umschalter iPhone/Android, nummerierte Schritte (echte Abfolge) bzw. Knopf `beforeinstallprompt`                                                                                                                                                     |
| `Reiterleiste`      | 4 Reiter mit Icon + Wort, aktiv: Pille in Tüte, 76 px hoch inkl. Sicherheitsabstand                                                                                                                                                                                             |

### Partner

| Baustein           | Beschreibung                                                                                                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Seitenleiste`     | Espresso, Logo + „Partner“, Knopf „Neue Bestellung“ (Aprikose), Navigation mit Aprikose-Marker links, Konto unten. Tablet (≤ 1100 px): 84 px Icon-Leiste. Handy (≤ 760 px): Kopfzeile + untere Navigation |
| `Seitenkopf`       | Titel (Georgia 40), Satz darunter, Aktion rechts; optional Krümelpfad                                                                                                                                     |
| `NächsteLieferung` | Ofenblock links (Datum groß, Fenster in Aprikose, Satz, Aktion), Tüten-Liste rechts mit Zackenkante, Status; Handy: untereinander                                                                         |
| `Fläche`           | weiße Karte, Radius 12, Haarlinie; Kopf mit Titel (Georgia 19) + stiller Link                                                                                                                             |
| `Tabelle`          | Kopf 13 px, Zeilen 15 px, Zahlen rechts; Zeile klickbar; Handy: wird zu Karten (Grid-Areas, je Seite festgelegt)                                                                                          |
| `Filterreiter`     | grauer Trog, aktiver Reiter weiß                                                                                                                                                                          |
| `Lieferschein`     | Blatt mit Zackenkante oben, Kopf (Logo, Absender, „Lieferschein“ + Nummer), Meta (Empfänger, geliefert, bestellt), Posten, Summen (netto, USt., gesamt), Notiz                                            |
| `Verlauf`          | Gesendet → Bestätigt → Geliefert, mit Zeit                                                                                                                                                                |
| `Dokument`         | PDF-Zeile mit Icon, Nummer, Beschreibung, Download                                                                                                                                                        |
| `Kalender`         | Monat, Mo–So, heute umrandet, Ruhetage schraffiert, Tage im Vorlauf durchgestrichen und deaktiviert, Legende; jedes Datum mit vollem `aria-label`                                                         |
| `Mengenfeld`       | − Eingabe +, Schritt 10 bei Brötchen/Brezeln, 1 sonst (je Artikel konfigurierbar)                                                                                                                         |
| `Zusammenfassung`  | klebend rechts: Termin-Chip, Anzahl, netto, USt., gesamt, Senden, Erklärsatz                                                                                                                              |
| `Summenleiste`     | 3 Werte (Offen, fällig, bezahlt); Handy 2 Werte                                                                                                                                                           |
| `Kennzahlen`       | 4 Werte mit Farbmarke als Legende; Tablet 2 × 2                                                                                                                                                           |
| `WochenDiagramm`   | gestapelte Balken je KW (verkauft unten, zurückgenommen oben), 2 px Lücke, 4 px Rundung oben, nur letzte volle Woche beschriftet, vorläufige Woche schraffiert, Tooltip, Tabellenansicht                  |
| `Quote`            | Prozent + 90-px-Balken                                                                                                                                                                                    |
| `Toast`            | oben mittig, Espresso, Haken, 3,2 s                                                                                                                                                                       |

### Theke (Verwaltung, MUI)

| Baustein             | Beschreibung                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Scanner`            | Kamerabild, weißer Sucher mit Ecken, Scanlinie, Satz unten; daneben „Scannt nicht?“ mit Kartennummer + Prüfcode (Großbuchstaben, gesperrt)                                     |
| `ThekenLog`          | „Heute an dieser Theke“: Zeit + Karte + Buchung (Audit sichtbar machen)                                                                                                        |
| `KundenkarteAnsicht` | dieselbe `Stempelkarte` wie in der App; geplante neue Stempel blau umrandet mit Plus                                                                                           |
| `StempelStufen`      | 1/2/3 als große Umschalter (72 px), über dem Tageslimit (Stempelregel, Beispiel 2) deaktiviert + „Limit“, Satz „Heute schon N …“                                               |
| `GutscheinZeile`     | Himbeer-Wert, Titel, gültig bis, „Einlösen“                                                                                                                                    |
| `Erfolg`             | grüner Kreis, Was ist passiert, Stand der Karte                                                                                                                                |
| `KassenKasten`       | **Pflicht nach jeder Buchung**: Bernstein-Rahmen, „Jetzt in die Kasse“, Anweisung groß (30 px), darunter der Kassenhinweis des Inhabers wörtlich; Variante „Nichts extra“ grau |
| `Rückgängig`         | 60 Sekunden nach jeder Buchung                                                                                                                                                 |

---

## 6. Screens

### Kunden-App (`/app/`, PWA)

| Screen             | Inhalt                                                                                                                                                                    | Aktionen                             | Daten                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Erster Start       | Wappen, Schriftzug, „Ihre Stempelkarte ist fertig.“, leere Karte schiebt sich hoch                                                                                        | Los geht’s                           | Karte wird lokal angelegt (ID + Geheimnis) und angemeldet                                            |
| Start              | Ofenkopf mit Öffnungsstatus und Gruß, Stempelkarte (überlappt Kopf), Angebot der Woche, ein Gutschein, Öffnungszeiten, Installationskarte (nur solange nicht installiert) | Zeigen → QR, Vorbestellen, Gutschein | `oeffentlich/oeffnungszeiten`, `oeffentlich/sortiment` (Angebot), `kunde/karten`, `kunde/gutscheine` |
| Karte              | Tagesbrot-Hinweis, große Stempelkarte, QR-Tafel, So funktioniert’s (aus der Regel: Anzahl, Tageslimit, Prämie), Zuletzt (Verlauf)                                         | Groß zeigen                          | `kunde/karten`, `kunde/karten/:id/verlauf`                                                           |
| QR-Vollbild        | Weißer Grund, QR, Nummer, Prüfcode, offline-Hinweis                                                                                                                       | Schließen                            | lokal (offline!)                                                                                     |
| Gutscheine         | Liste aktiver Tickets, darunter „Schon eingelöst“                                                                                                                         | Ticket → Einlösen                    | `kunde/gutscheine`                                                                                   |
| Gutschein einlösen | Himbeer-Kopf mit Wert, QR (Karte + Gutschein), Code, Bedingungen                                                                                                          | Schließen                            | lokal + Server prüft beim Scan                                                                       |
| Vorbestellen       | Kategorie-Chips, Hinweis zum Vorlauf, Produktzeilen mit Stepper, Korbleiste                                                                                               | + / −, Weiter                        | `oeffentlich/sortiment`                                                                              |
| Abholung           | Tagwahl (Ruhetag, Vorlauf), Zeitwahl, Bestellung (Posten, Summe, „Bezahlt wird bei Abholung“), Name + Telefon („Nur für diese Bestellung“)                                | Bestellung senden                    | `kunde/bestellungen` POST → Eingang (Quelle `app`)                                                   |
| Bestellstatus      | Verlauf (Eingegangen → Bestätigt oder Rückfrage mit Text der Bäckerei und Anruf-Knopf), Bestellzettel                                                                     | Anrufen                              | `kunde/bestellungen/:id` (Abfrage)                                                                   |
| Installieren       | App-Icon, Nutzen, iPhone-Schritte / Android-Knopf                                                                                                                         | Installieren, Später                 | `beforeinstallprompt`, `display-mode`                                                                |
| Zustände           | Offline-Banner, Skelett, kein Gutschein, ausverkauft, Senden fehlgeschlagen, Stempel erhalten                                                                             |                                      |                                                                                                      |

Reiter: Start, Karte, Gutscheine, Bestellen. Vollbilder (QR, Gutschein, Installieren, Erster
Start) ohne Reiter.

### Partner (`/partner/`)

| Screen          | Inhalt                                                                                                                                                                                                        | Aktionen                                 | Daten                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------- |
| Anmelden        | Foto (Croissants) mit Schriftzug und Satz, Formular                                                                                                                                                           | Anmelden                                 | `partner/anmelden`                                         |
| Einladung       | „Willkommen, {Name}.“, Passwort festlegen, Regeln mit Haken live, Gültigkeit des Links                                                                                                                        | Passwort speichern und anmelden          | `partner/einladung/:token`                                 |
| Übersicht       | Gruß + Name, nächste Lieferung (Backschrank) bzw. Abholung (Verein), offene Rechnungen, Backschrank-Kurzform (nur Art `backschrank`), zuletzt bestellt mit „Nochmal“                                          | Lieferschein, Neue Bestellung, Nochmal   | `partner/uebersicht`                                       |
| Bestellungen    | Reiter Kommende/Frühere, Suche, Tabelle (Nr + Anlass, Datum, Inhalt, Betrag, Status, Nochmal bestellen)                                                                                                       | Zeile → Lieferschein                     | `partner/bestellungen`                                     |
| Lieferschein    | Blatt mit Posten und Summen, Verlauf, Rechnung (PDF), Nochmal bestellen                                                                                                                                       | Nochmal bestellen                        | `partner/bestellungen/:id`                                 |
| Neue Bestellung | Bei Kopie: Banner „Kopie von B-1042“ + Leeren; Wann (Kalender, Lieferfenster des Partners/Abholung, Anlass, Notiz), Was (Suche, Artikel nach Gruppen mit Partnerpreis, Menge, Summe), Zusammenfassung klebend | Bestellung senden → Toast + Bestellungen | `partner/sortiment`, `partner/bestellungen` POST → Eingang |
| Rechnungen      | Summenleiste, Filter Alle/Offen/Bezahlt, Jahr, Tabelle mit Status und PDF (ZUGFeRD)                                                                                                                           | PDF                                      | `partner/rechnungen`, `…/:id/pdf`                          |
| Backschrank     | Zeitraum, 4 Kennzahlen, Wochen-Diagramm mit Tabelle, je Artikel (Quote-Balken, Umsatz), letzte Besuche                                                                                                        | Diagramm/Tabelle                         | `partner/backschrank` (Zahlen aus `partner-stats.core.js`) |
| Zustände        | Leer, lädt, Anmeldung fehlgeschlagen, Tag voll, keine Verbindung, gesendet                                                                                                                                    |                                          |                                                            |

**Lieferfenster** (Inhaber, 2026-12-16; Beispiel Backschrank-Partner): Lieferung jeden Tag außer
montags (Ruhetag), morgens zur Ladenöffnung des Partners, meist mittags eine Nachlieferung. Je
Partner einstellbar in der Verwaltung: ein Morgenfenster (Pflicht) und ein optionales Mittagsfenster
(von–bis). Das Portal zeigt nur die Fenster dieses Partners, dazu „Abholung an der Theke“. Auf der
Übersicht stehen beide Fenster der nächsten Lieferung; in „Letzte Besuche“ heißen sie „Lieferung“
(morgens) und „Nachlieferung“ (mittags).

Verein und Backschrank teilen alle Screens; der Backschrank-Punkt fehlt bei anderen Arten
(`body[data-art]` im Prototyp; im Bau: Rolle aus dem Token).

### Theke (`/admin/theke` o. ä., Rollen `verkauf` und `inhaber`)

| Screen              | Inhalt                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------- |
| Scannen             | Kamera mit Sucher, Nummer + Prüfcode eintippen, Log der Theke heute                                        |
| Karte erkannt       | Karte wie beim Kunden + Vorschau der neuen Stempel, Stempel-Stufen mit Tageslimit, Gutscheine dieser Karte |
| Stempel gebucht     | Erfolg, Kassenkasten „Nichts extra“, Nächste Karte, Rückgängig                                             |
| Gutschein eingelöst | Erfolg, Kassenkasten mit Rabatt und Kassenhinweis, daneben Beispiel Prämie                                 |
| Fehler              | Schon eingelöst (wann), Tageslimit, abgelaufen, unbekannt, keine Verbindung                                |

Kassenhinweis (Inhaber, 2026-12-16): Die Tasten der Vectron sind nicht bekannt. Der Inhaber trägt
je Gutschein und je Prämie einen Freitext ein (Feld „In die Kasse“, z. B. „Brot buchen, dann
Rabatt 10 % auf den Artikel.“), die Theke zeigt ihn wörtlich mit dem Zusatz, woher er kommt. Fehlt
er, zeigt die Theke nur die Überschrift (z. B. „10 % Rabatt auf ein Brot“).

**QR und Prüfcode.** Der QR enthält Kartennummer + einen kurzlebigen, signierten Code, den das
Handy ohne Netz aus dem Karten-Geheimnis berechnet (wechselt jede Minute). Die Kartennummer allein
reicht für keine Buchung; Stempel und Einlösen gehen nur über die Theke mit Verwaltungs-Sitzung.

---

## 7. Hinweise für den Bau

- **Tokens zuerst:** `tokens.css` in die gemeinsame Lib aus TASK-104 übernehmen (dort die
  Design-Tokens ersetzen oder darauf abbilden). Schriften: nur die Systemschriften der Webseite,
  keine `@font-face`, kein Preload.
- Kunden-App und Partner brauchen kein MUI. Wenn doch MUI: Theme aus `tokens.json` erzeugen
  (Radius, Farben, `fontFamily`), Zacken/Stempel/Ticket bleiben eigene CSS-Bausteine.
- Die Theke lebt in der Verwaltung (MUI-Theme dort). Aus der Familie kommt nur `Stempelkarte`
  (gleiche Komponente wie in der App, Lib) mit Georgia für den Kartentitel.
- **Offline:** Karte, QR und Kartennummer im Service-Worker-Cache bzw. `localStorage`/IndexedDB;
  QR wird lokal erzeugt (kein Netz). Sortiment zeigt im Offline-Fall den letzten Stand mit Hinweis
  und sperrt „Bestellung senden“.
- **Stempel-Filter:** `#tinte` ist teuer auf alten Handys. Bei mehr als 2 Karten oder wenn
  `prefers-reduced-motion` gesetzt ist, reicht eine vorberechnete SVG-Variante ohne Filter.
- **Manifest:** Name „Bäckerei Heusser“, Kurzname „Heusser“, `theme_color #2a1812`,
  `background_color #fdf9f1`, Icon = Wappen auf Ofen mit warmem Lichtschein (wie `.app-icon`),
  maskierbar mit 20 % Rand.
- Handy-Breiten: Kunde für 360–430 px gebaut, darüber mittig mit max. 480 px. Partner: ≥ 1100
  Seitenleiste, 761–1100 Icon-Leiste, ≤ 760 Kopf + untere Navigation, Tabellen als Karten.
- Prototyp-Steuerung (gestrichelte Knöpfe, schwarze Leiste unten rechts, „Prototyp: …“) nicht
  übernehmen.

---

## 8. Entscheidungen des Inhabers (2026-12-16)

1. **Schriften und Farben** wie die aktuelle Webseite (Landing nach dem Redesign): Georgia +
   Helvetica Neue, Farben aus `global.css`. Keine neuen Schriften. Die Leitbilder Tütenpapier-
   Stempelkarte und Lieferschein bleiben.
2. **Anrede: Sie.**
3. **Himbeere** nur für Rabatte: ja.
4. **Stempelkarte:** zum Start **eine** Karte, für das **Tagesbrot**. Keine Kaffeekarte zum Start.
   Das Modell kann mehrere Karten, die Oberfläche zeigt eine. Felder, Tageslimit und Prämie stellt
   der Inhaber ein (Prototyp: 10 Felder, höchstens 2 am Tag, Prämie Gratis-Tagesbrot).
5. **Kasse:** Vectron-Tasten unbekannt → Freitext „In die Kasse“ je Gutschein/Prämie, vom Inhaber
   gepflegt.
6. **Lieferfenster Partner:** täglich außer montags, morgens zur Ladenöffnung, meist mittags eine
   Nachlieferung. Je Partner einstellbar (Morgenfenster + optionales Mittagsfenster).

Noch offen: Zahl der Felder, Tageslimit und genaue Prämie der Tagesbrot-Karte (stellt der Inhaber
in der Verwaltung ein; die Werte oben sind Vorschläge).

---

## 9. Screenshots

In `screenshots/` (WebP) und als PNG im Scratchpad der Design-Session. Handy = 390 × 844 bei 2x,
Desktop = 1440 × 960, Tablet/Theke = 1180 × 820.

| Kunden-App                                                                                                                                                                                                                                                                      | Partner                                                                                                                                                                                                                                               | Theke                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `kunde-start.webp`, `kunde-karte.webp`, `kunde-qr.webp`, `kunde-gutscheine.webp`, `kunde-gutschein.webp`, `kunde-sortiment.webp`, `kunde-warenkorb.webp`, `kunde-status.webp`, `kunde-installieren.webp`, `kunde-willkommen.webp`, `kunde-zustaende.webp`, `kunde-desktop.webp` | `partner-anmelden.webp`, `partner-uebersicht.webp`, `partner-uebersicht-verein.webp`, `partner-bestellungen.webp`, `partner-lieferschein.webp`, `partner-nochmal.webp`, `partner-rechnungen.webp`, `partner-backschrank.webp`, `partner-handy-*.webp` | `theke-scan.webp`, `theke-handy-scan.webp`, `theke-karte.webp`, `theke-gutschein.webp`, `theke-fehler.webp`, `theke-handy-karte.webp` |
