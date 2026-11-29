# Navigation der Verwaltung aufräumen (Konzept)

Stand 29.11.2026 · Task: [`TASK-050`](../../.mc/tasks/todo/TASK-050-navigation-verwaltung-aufraeumen.md) ·
Entscheidungen des Inhabers (29.11.2026, „passt so"): [`offene-fragen.md`](../offene-fragen.md#task-050---navigation-der-verwaltung-entschieden)

Auftrag des Inhabers: „den aufräumen, quasi die Navigation". Die Seitenleiste der Verwaltung
(`apps/bakery-management`) ist mit jedem Feature um einen Eintrag gewachsen. Dieses Dokument hält den
heutigen Stand fest (aus dem Code), fasst Empfehlungen aus Forschung und Plattform-Richtlinien
zusammen und schlägt eine neue Gliederung vor, die in kleinen PRs ohne kaputte Adressen kommt.
**Es ändert keinen Code.**

## 1. Kurzfassung

- **Heute:** eine flache Liste ohne Gruppen. Der Inhaber sieht im Pilotbetrieb **25 Einträge**
  (an einer PIN-Station 17), Verkauf 10, Backstube und Backstubenleitung 7, Fahrer 5. Die Reihenfolge
  folgt der Baugeschichte, nicht dem Tag: die vier Pilot-Bildschirme werden per Code unter das
  Dashboard geschoben, die Finanzen stehen als fünf einzelne Einträge da, „Rest am Abend",
  „Rest-Auswertung" und „Abgleich" liegen an drei Stellen.
- **Vorschlag:** gleiche Seiten, gleiche Adressen, aber **fünf Gruppen nach dem Tagesablauf**
  (Backen → Laden → Auswertung → Büro → Sortiment) plus „Heute" oben und Benutzer/Einstellungen/Hilfe
  unten. Zusammengehörige Seiten rücken als **Reiter** auf die Seite selbst (Finanzen, Kasse,
  Rest & Abgleich, Vorbestellungen). Für den Inhaber **25 → 18 Einträge**, keine Gruppe mehr als vier.
- **Am Handy und am Tablet hochkant** (unter 900 px) statt nur der Schublade hinter „☰" eine
  **untere Leiste mit 3–4 Zielen je Rolle** plus „Menü".
- **Rollen bleiben ein Filter derselben Gliederung** (`ROLE_ACCESS`), keine eigenen Menüs je Rolle.
- **„Heute" ersetzt das Dashboard** als Startseite: die nächsten Aufgaben des Tages statt einer
  zweiten Kopie der Navigation (heute neun Schnellzugriff-Kacheln).
- **Reihenfolge der Umsetzung:** erst Gruppen und Reihenfolge (rein optisch), dann die Reiter, dann
  Namen, dann die untere Leiste, zuletzt „Heute". Adressen ändern sich nicht; falls doch, kommt
  die Weiterleitung in `OLD_PAGE_REDIRECTS`.

## 2. Bestand (Code, Stand `main` 33bcb5b)

### Wo die Navigation entsteht

| Datei                                                      | Was                                                                                                                                                                                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/bakery-management/src/app/admin/navigation.ts`       | `MANAGEMENT_NAVIGATION` (22 Einträge), `PILOT_UPCOMING_NAVIGATION` (4 Pilot-Bildschirme mit `ready`), `getNavigation()` schiebt die fertigen Pilot-Bildschirme direkt unter das Dashboard, `filterNavigationForPilot()`. |
| `apps/bakery-management/src/lib/roles.ts`                  | `ROLE_ACCESS` (Rolle → Routen + Startseite), `PERSONAL_ONLY_ROUTES` (an der PIN-Station gesperrt), `getNavigationForRole()` filtert und tauscht bei Nur-Lesen die Beschreibung (`readOnly`).                             |
| `apps/bakery-management/src/lib/pilotMode.ts`              | `PILOT_ALLOWED_ROUTES` - was im Pilotbetrieb überhaupt erscheint.                                                                                                                                                        |
| `apps/bakery-management/src/app/admin/layout.tsx`          | MUI-`Drawer` 280 px: ab `md` (900 px) fest, darunter Schublade hinter „☰". Symbole (`iconMap`), Pfadzeile (`getBreadcrumb`, Beschriftungen aus der Navigation + `DYNAMIC_BREADCRUMB_LABELS`).                            |
| `apps/bakery-management/src/app/admin/DashboardClient.tsx` | Dashboard mit Kasse-Kacheln, Tagesziel, Sortiment und **neun Schnellzugriffen**, die die Navigation wiederholen.                                                                                                         |
| `apps/bakery-management/next.config.js`                    | `OLD_PAGE_REDIRECTS` (B12): alte Adressen → neue Seiten, geprüft von `src/lib/oldPageRedirects.spec.ts`.                                                                                                                 |

### Alle Einträge (Pilotbetrieb, Reihenfolge wie angezeigt)

Geräte aus `docs/onboarding.md`: Verkauf am **Laden-Tablet** (PIN-Station), Backstube am
**Backstuben-Tablet** (PIN-Station, startet auf `/backstube`), Fahrer am **eigenen Handy**, Inhaber am
**Büro-PC und Handy**. „Pers." = nur mit persönlicher Anmeldung, an der Station ausgeblendet.

| #   | Beschriftung          | Route                         | Symbol (MUI)       | Rollen                                        | Gerät                 | Herkunft                     |
| --- | --------------------- | ----------------------------- | ------------------ | --------------------------------------------- | --------------------- | ---------------------------- |
| 1   | Dashboard             | `/admin`                      | Dashboard          | Inhaber, Verkauf, Backstube(-leitung)         | alle                  | Grundgerüst                  |
| 2   | Vorbestellungen       | `/admin/preorders`            | ShoppingCart       | Inhaber, Verkauf, Fahrer (lesen)              | Laden-Tablet          | M1/P1/P3                     |
| 3   | Abholliste            | `/admin/preorders/abholliste` | Checklist          | Inhaber, Verkauf, Fahrer (Start)              | Laden-Tablet, Handy   | P2                           |
| 4   | Backzettel            | `/admin/backzettel`           | ListAlt            | Inhaber, Backstube(-leitung), Verkauf (lesen) | Büro-PC, Tablets      | M2/Z5                        |
| 5   | Backstube             | `/backstube`                  | Factory            | Inhaber, Backstube(-leitung)                  | Backstuben-Tablet     | Z6 (eigene Vollbildseite)    |
| 6   | Rezepte               | `/admin/rezepte`              | MenuBook           | Inhaber, Backstubenleitung, Backstube (lesen) | Büro-PC, Tablet       | Owner-Wunsch 11.11.          |
| 7   | Sammelstelle Mörsbach | `/admin/delivery/preorders`   | Place              | Inhaber, Verkauf, Fahrer (lesen)              | Laden-Tablet, Handy   | TASK-041                     |
| 8   | Rest am Abend         | `/admin/rest`                 | RemoveShoppingCart | Inhaber, Verkauf, Backstube (lesen)           | Laden-Tablet          | M4 (+ Mikrofon TASK-048/049) |
| 9   | Verkaufspartner       | `/admin/partners`             | Handshake          | Inhaber, Verkauf                              | Laden-Tablet, Handy   | TASK-037 (Backschrank CAP)   |
| 10  | Produkte              | `/admin/products`             | Category           | Inhaber, Verkauf (lesen)                      | Büro-PC               | TASK-035                     |
| 11  | Kassenberichte        | `/admin/reports`              | Assessment         | Inhaber                                       | Büro-PC, Handy        | TASK-038                     |
| 12  | Analysen              | `/admin/analytics`            | Insights           | Inhaber                                       | Büro-PC               | TASK-016/017                 |
| 13  | Rest-Auswertung       | `/admin/rest/auswertung`      | QueryStats         | Inhaber                                       | Büro-PC               | M4                           |
| 14  | Abgleich              | `/admin/abgleich`             | CompareArrows      | Inhaber                                       | Büro-PC               | TASK-043                     |
| 15  | Finanzen              | `/admin/finance`              | AccountBalance     | Inhaber, Pers.                                | Büro-PC               | TASK-038                     |
| 16  | Belege                | `/admin/finance/belege`       | ReceiptLong        | Inhaber, Pers.                                | Handy (Foto), Büro-PC | TASK-045                     |
| 17  | Tagesziel             | `/admin/finance/tagesziel`    | Flag               | Inhaber, Pers.                                | Büro-PC               | TASK-039                     |
| 18  | Jahresabschluss       | `/admin/finance/jahr`         | Summarize          | Inhaber, Pers.                                | Büro-PC               | Finanzen                     |
| 19  | Monatsanalyse         | `/admin/finance/monat`        | CalendarMonth      | Inhaber, Pers.                                | Büro-PC               | Finanzen                     |
| 20  | Rechnungen            | `/admin/rechnungen`           | ReceiptLong        | Inhaber, Pers.                                | Büro-PC               | Rechnungen (ZUGFeRD)         |
| 21  | Dienstplan            | `/admin/dienstplan`           | CalendarMonth      | Inhaber, Pers.                                | Büro-PC               | TASK-042                     |
| 22  | Social Media          | `/admin/social-media`         | PhotoCamera        | Inhaber                                       | Büro-PC               | frühe Demo, behalten         |
| 23  | Benutzer              | `/admin/users`                | ManageAccounts     | Inhaber, Pers.                                | Büro-PC               | F1                           |
| 24  | Einstellungen         | `/admin/settings`             | Settings           | alle                                          | alle                  | Grundgerüst                  |
| 25  | Hilfe                 | `/admin/hilfe`                | HelpOutline        | alle                                          | alle                  | P6                           |
| –   | Anmeldung             | `/admin/login`                | Login              | (ausgefiltert, steht in der Kopfzeile)        | –                     | toter Eintrag im Modell      |
| –   | Shop                  | `NEXT_PUBLIC_SHOP_URL`        | Store              | nur Inhaber, nur ohne Pilotbetrieb            | –                     | externer Link                |

**Anzahl je Rolle** (nachgerechnet mit `getNavigationForRole(role, true, kind)`):

| Rolle                         | persönlich | PIN-Station |
| ----------------------------- | ---------- | ----------- |
| Inhaber                       | 25         | 17          |
| Verkauf                       | 10         | 10          |
| Backstube / Backstubenleitung | 7          | 7           |
| Fahrer                        | 5          | 5           |

### Seiten ohne eigenen Menüeintrag

Nur über Links/Knöpfe auf einer anderen Seite erreichbar:

| Seite                                                                   | Erreichbar über                                          |
| ----------------------------------------------------------------------- | -------------------------------------------------------- |
| `/admin/backzettel/[datum]`, `…/backen`, `…/grundmengen`                | Backzettel-Übersicht (Grundmengen nur Inhaber/Backstube) |
| `/admin/preorders/neu`, `/tag`, `/[id]`                                 | Vorbestellungen, Abholliste                              |
| `/admin/delivery/preorders/new`, `/backliste`, `/lieferstelle`, `/[id]` | Sammelstelle Mörsbach                                    |
| `/admin/products/new`, `/[id]`, `/preisliste`                           | Produkte (Preisliste über den Dialog „Preisliste")       |
| `/admin/rezepte/neu`, `/[kategorie]/[kennung]`, `/bearbeiten/…`         | Rezepte                                                  |
| `/admin/partners/[id]` (+ `/visit/new`, `/templates`, `/report`)        | Verkaufspartner                                          |
| `/admin/analytics/products`, `/revenue`                                 | Analysen                                                 |
| `/admin/finance/buchungen`, `/[id]`                                     | Finanzen („Buchungen"), Belege                           |
| `/admin/finance/monat/[monat]`                                          | Monatsanalyse                                            |
| `/admin/dienstplan/mitarbeiter`, `/[id]`                                | Dienstplan                                               |
| `/admin/rechnungen/[id]`, `/admin/reports/[date]`                       | Liste der jeweiligen Seite                               |
| `/station`                                                              | Anmeldeseite, Benutzer (Station einrichten)              |

Nur per Adresse bzw. intern: `/admin/nicht-verfuegbar` und `/admin/sitzung-pruefen` (Ziele des
Proxys), `/`, `/reports`, `/analytics` (alte Weiterleitungen) sowie die B12-Weiterleitungen in
`next.config.js`. **„Sprache" ist kein Menüeintrag:** die Spracheingabe (TASK-048/049) ist der
Mikrofon-Knopf in „Rest am Abend" und bleibt dort.

### Befunde

1. **Zu viele Einträge auf einer Ebene.** 25 Einträge à ~48 px ergeben gut 1.200 px Seitenleiste;
   auf einem Laptop (≈ 800 px sichtbar) muss der Inhaber scrollen, um Benutzer, Einstellungen oder
   Hilfe zu sehen. Der Kommentar in `layout.tsx` („alle Einträge passen ohne Scrollen in die
   Seitenleiste eines 900-px-Fensters") stimmt nicht mehr.
2. **Reihenfolge = Baugeschichte.** `getNavigation()` setzt die Pilot-Bildschirme hinter das
   Dashboard, danach folgt `MANAGEMENT_NAVIGATION` in der Reihenfolge, in der die Seiten dazukamen.
   `PILOT_UPCOMING_NAVIGATION` mit `ready` war ein Werkzeug für den Pilotstart; alle vier stehen
   seit Wochen auf `ready: true`.
3. **Ein Thema, mehrere Einträge.** Finanzen hat fünf Einträge (Finanzen, Belege, Tagesziel,
   Jahresabschluss, Monatsanalyse) plus Buchungen ohne Eintrag; Vorbestellungen drei
   (Vorbestellungen, Abholliste, Sammelstelle Mörsbach - seit P2 alle auf `/api/preorders`);
   Rest/Abgleich drei an verschiedenen Stellen (Nr. 8, 13, 14); Kasse zwei (Kassenberichte,
   Analysen - dieselben Kassendaten).
4. **Uneinheitliche Beschriftung.**
   - Englisch: „Dashboard", „Social Media".
   - Seitenleiste „Verkaufspartner", Dashboard-Kachel „Backschrank", Beschreibung „Backschrank &
     Lieferpartner" - es gibt genau einen Partner mit Backschrank.
   - „Produkte": Beschreibung „Produktverwaltung" in der Leiste, „Produktkatalog" auf dem Dashboard.
   - „Backstube" ist zugleich Rolle und Menüeintrag (Tablet-Ansicht) - neben „Backzettel"
     verwechselbar.
   - „Einstellungen" (Beschreibung „Darstellung, Passwort & PIN") und „Benutzer" („Konten, Rollen &
     PINs") versprechen beide PIN/Passwort.
5. **Doppelte Symbole:** `ReceiptLong` für Belege und Rechnungen, `CalendarMonth` für Monatsanalyse
   und Dienstplan.
6. **Seiten verlinken sich ungleich.** Finanzen verlinkt Buchungen, Monat und Jahr, aber nicht
   Belege oder Tagesziel; Rest verlinkt Rest-Auswertung, die verlinkt Abgleich. Es gibt keine
   lokale Navigation (Reiter) innerhalb eines Themas.
7. **Dashboard doppelt die Navigation** (neun Schnellzugriffe) und ist kein „Heute": es zeigt den
   jüngsten Kassenbericht, die Anzahl der Produkte und den API-Status, aber nicht, was jetzt zu tun
   ist (Backzettel freigeben, heutige Abholungen, Rest zählen).
8. **Mobil nur die Schublade.** Unter 900 px - also auch am Tablet hochkant (820 px) - liegt alles
   hinter „☰". Das Backstuben-Tablet ist die Ausnahme: `/backstube` hat eine eigene Vollbildansicht
   mit unterer Leiste und „Zur Verwaltung".
9. **Adressen sind gemischt Englisch/Deutsch** (`finance`, `preorders`, `partners`, `products`
   neben `rezepte`, `dienstplan`, `rechnungen`, `abgleich`). Das stört Nutzer kaum (sie sehen die
   Adressen nicht) - **kein Grund für Umbenennungen**, die nur Weiterleitungen kosten.
10. **Beschriftungen stecken an mehreren Stellen:** Pfadzeile (aus den Navigationsnamen),
    Hilfe-Texte (`src/content/hilfe/spickzettel.ts`, acht Stellen „Menü › …", geprüft von
    `spickzettel.spec.ts`), `docs/onboarding.md`, E2E (`apps/bakery-management-e2e/src/management-smoke.spec.ts`)
    und Unit-Tests (`layout.navigation.spec.tsx`, `layout.pilot.spec.tsx`, `layout.roles.spec.tsx`,
    `roles.spec.ts`, `pilotMode.spec.ts`, `DashboardClient.spec.tsx`). Wer umbenennt, zieht alle nach.

Bildschirmfotos wurden für dieses Konzept nicht gemacht; die Zahlen oben sind aus dem Code
nachgerechnet.

## 3. Recherche: was für ein kleines Back-Office auf geteilten Tablets und Handys gilt

| Thema                                   | Empfehlung                                                                                                                                                                                                                                                                                                    | Quelle                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Sichtbar statt versteckt                | Versteckte Navigation (Hamburger) halbiert in Tests fast die Auffindbarkeit, Aufgaben dauern länger; am Desktop schadet sie mehr als am Handy. Auf großen Bildschirmen Navigation zeigen, auf kleinen ist das Menü ein „notwendiges Übel".                                                                    | [NN/g 1], [NN/g 2]                 |
| Aktuellen Ort zeigen, lokale Navigation | „Den aktuellen Ort nicht anzeigen ist wohl der häufigste Fehler." Für eng verwandte Seiten eine lokale Navigation (z. B. Reiter) anbieten. Höchstens zwei Ebenen, keine kaskadierenden Menüs. Klare, vertraute Wörter, Schlüsselwort vorne, Symbole nur zusätzlich zum Text.                                  | [NN/g 2]                           |
| Aufgaben statt Zielgruppen              | Zielgruppen-Menüs („Für Verkauf", „Für Backstube") zwingen zur Selbsteinordnung, verdoppeln Inhalte und machen unsicher, ob man etwas verpasst. Besser nach Themen/Aufgaben gliedern. (Hier kennt das System die Rolle aus der Anmeldung - **filtern** ist daher unproblematisch, eigene Rollen-Menüs nicht.) | [NN/g 3], [NN/g 4]                 |
| Untere Leiste am Handy                  | Navigationsleiste für **3–5 gleichwertige Ziele** in kompakten Fenstern; ab Tablet-Breite Rail oder Seitenleiste. Mehr als 5 Optionen passen nicht in eine Leiste.                                                                                                                                            | [Android 5], [Android 6], [NN/g 7] |
| Tab-Leiste: Navigation, keine Aktionen  | „Tab-Leiste für Navigation, nicht für Aktionen." Wenige Tabs sind leichter; „More"-Tab vermeiden, weil versteckte Inhalte schlechter gefunden werden; bei komplexer Struktur eine Seitenleiste anbieten. Leiste nicht ausblenden, sonst vergisst man, wo man ist.                                             | [Apple HIG 8]                      |
| Flacher, nach Zusammenhang gruppiert    | Lightspeed (Restaurant-Kassensystem) hat sein Back-Office 2025 auf eine Seitenleiste mit Bereichen wie Reports, Menu, Operations („tägliche Aufgaben"), Payment umgestellt, „weniger Ebenen", mit Suchfeld.                                                                                                   | [Lightspeed 9]                     |
| Vorsicht beim Verschachteln             | Squares neue Dashboard-Navigation: Händler beklagen einen Klick mehr bis zu Rechnungen und Bestellungen und vermissen Favoriten/Schnellzugriffe. Lehre: Gruppieren, aber Häufiges nicht tiefer legen.                                                                                                         | [Square 10]                        |
| Ein Thema, ein Menüpunkt                | Toast hat „Employees" zu „Team" mit Übersichtsseite (Dienstplan, Zeiten, Trinkgeld) zusammengefasst.                                                                                                                                                                                                          | [Toast 11]                         |
| Befehlspalette / Suche                  | Lohnt sich für Vielnutzer mit vielen Zielen, vor allem mit Tastatur; muss sichtbar angeboten werden (versteckte Tastenkürzel nutzt niemand). Für Tablet-Personal ohne Tastatur kein Ersatz für die Navigation.                                                                                                | [VS Code 12], [Superhuman 13]      |

Abgeleitete Regeln für diese App:

1. **Seitenleiste mit Gruppenüberschriften** ab 900 px, sichtbar, nicht zuklappbar (zuklappbare
   Gruppen wären wieder versteckte Navigation).
2. **Höchstens zwei Ebenen:** Seitenleiste → Reiter auf der Seite. Keine Untermenüs in der Leiste
   (das `submenu`-Feld in `NavItem` wird heute nicht genutzt und kann bleiben oder weg).
3. **Gliederung nach Aufgaben und Tagesablauf**, Rollen filtern dieselbe Gliederung.
4. **Unter 900 px eine untere Leiste mit 3–4 Zielen je Rolle + „Menü"** (das „Menü" öffnet die
   gleiche gegliederte Liste; anders als ein „More"-Tab versteckt es nur Seltenes).
5. **Häufiges nicht tiefer legen** (Square): Abholliste und Rest am Abend bleiben eigene Einträge,
   auch wenn sie fachlich zu Vorbestellungen bzw. Rest gehören.
6. **Ein Name je Sache**, deutsch, gleich in Leiste, Kachel, Pfadzeile, Hilfe und Seitentitel.

## 4. Vorschlag

### Gliederung (Inhaber, persönliche Anmeldung)

```
Heute                         /admin
─ Backen ─────────────────────
  Backzettel                  /admin/backzettel          (Reiter: Tage · Grundmengen)
  Backstube-Tablet            /backstube
  Rezepte                     /admin/rezepte
─ Laden ──────────────────────
  Vorbestellungen             /admin/preorders           (Reiter: Liste · Tagesübersicht · Sammelstelle Mörsbach)
  Abholliste                  /admin/preorders/abholliste
  Backschrank                 /admin/partners
  Rest am Abend               /admin/rest
─ Auswertung ─────────────────
  Kasse                       /admin/reports             (Reiter: Tage · Übersicht · Umsatz · Produkte)
  Rest & Abgleich             /admin/abgleich            (Reiter: Abgleich · Rest-Auswertung)
─ Büro ───────────────────────  (nur persönliche Anmeldung)
  Finanzen                    /admin/finance             (Reiter: Übersicht · Buchungen · Belege · Monat · Jahr · Tagesziel)
  Rechnungen                  /admin/rechnungen
  Dienstplan                  /admin/dienstplan          (Reiter: Plan · Mitarbeiter)
─ Sortiment ──────────────────
  Produkte                    /admin/products            (Preisliste wie heute über den Dialog)
  Social Media                /admin/social-media
──────────────────────────────  (unten, abgesetzt)
  Benutzer & Stationen        /admin/users
  Einstellungen               /admin/settings
  Hilfe                       /admin/hilfe
```

**18 statt 25 Einträge**, fünf Gruppen mit zwei bis vier Einträgen. Die Reihenfolge folgt dem Tag:
morgens Backzettel und Backstube, tagsüber Abholungen und Backschrank, bei Ladenschluss Rest am
Abend, danach Auswertung und Büro; Stammdaten und Konto unten.

Hinweise zur Gliederung:

- **Reiter sind lokale Navigation**, keine neuen Seiten: sie verlinken die bestehenden Adressen
  (z. B. „Belege" → `/admin/finance/belege`). Der Eintrag „Finanzen" bleibt auf allen Unterseiten
  markiert. Seit Schritt 2 deckt der Präfix `/admin/finance` alle Reiter ab. Abholliste und
  Vorbestellungen behalten die Regel, dass der genauere Menüeintrag gewinnt.
- **„Rest & Abgleich“** öffnet den ersten Reiter **Abgleich**, gefolgt von **Rest-Auswertung**
  (N4). Die Zählung steht unter **Laden › Rest am Abend**.
- **Sammelstelle Mörsbach** wird Reiter von Vorbestellungen (Vorgabe, Frage N1). Ihre Seiten
  (Backliste, Lieferstelle, Erfassen) behalten die Adressen unter `/admin/delivery/preorders`.
- **Tagesziel** wandert als Reiter zu Finanzen; die Ampel steht ohnehin auf „Heute".
- **Belege** werden Reiter von Finanzen; weil Belege meist am Handy fotografiert werden, bekommt
  „Heute" für den Inhaber den Knopf „Beleg fotografieren" (Frage N5).
- **Social Media** behält den Namen, weil er geläufig ist (Frage N2).

### Je Rolle (gleiche Gliederung, gefiltert)

| Rolle                  | Seitenleiste (Gruppe: Einträge)                                                                                                                                                        | Anzahl (heute) |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Inhaber, persönlich    | wie oben                                                                                                                                                                               | 18 (25)        |
| Inhaber, PIN-Station   | Heute · Backen 3 · Laden 4 · Auswertung 2 · Sortiment 2 · Einstellungen, Hilfe; dazu eine graue Zeile „Büro sowie Benutzer & Stationen sind nur mit persönlicher Anmeldung verfügbar.“ | 14 (17)        |
| Verkauf (Laden-Tablet) | Heute · Backen: Backzettel (lesen) · Laden: Vorbestellungen, Abholliste, Backschrank, Rest am Abend · Sortiment: Produkte (lesen) · Einstellungen, Hilfe                               | 9 (10)         |
| Backstube / -leitung   | Heute · Backen: Backzettel, Backstube-Tablet, Rezepte · Laden: Rest am Abend (lesen) · Einstellungen, Hilfe                                                                            | 7 (7)          |
| Fahrer (eigenes Handy) | Laden: Abholliste, Vorbestellungen (lesen, mit Reiter Sammelstelle) · Einstellungen, Hilfe                                                                                             | 4 (5)          |

Leere Gruppen fallen weg, die Überschrift mit ihnen. Startseiten bleiben wie in `ROLE_ACCESS`
(Verkauf `/admin/preorders` → künftig „Heute", Frage N3; Backstube `/backstube`; Fahrer Abholliste).
Rechte ändern sich durch das Konzept nicht.

### Handy und Tablet hochkant (unter 900 px)

Untere Leiste mit den häufigsten Zielen der Rolle, ganz rechts „Menü" für die gegliederte Liste.
Die obere Leiste behält Titel, Name und Abmelden.

| Rolle                           | Untere Leiste nach Schritt 6                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------------------------- |
| Verkauf                         | Heute · Vorbestellungen · Rest am Abend · Menü                                                  |
| Fahrer                          | Abholliste · Vorbestellungen · Menü                                                             |
| Backstube und Backstubenleitung | Backzettel · Backstube-Tablet · Menü (das Tablet selbst öffnet `/backstube` mit eigener Leiste) |
| Inhaber                         | Heute · Vorbestellungen · Kasse · Finanzen · Menü                                               |

Festgelegt je Rolle in `BOTTOM_NAV` neben `ROLE_ACCESS`, gefiltert wie die Seitenleiste. An der
PIN-Station zeigt die Leiste für den Inhaber Heute, Vorbestellungen und Kasse sowie
„Menü“. Die Beschriftungen folgen dem Navigationsmodell. Ab 900 px steht die feste Seitenleiste
links. Druckansichten blenden die untere Leiste aus (`PRINT_HIDDEN`). Touch-Ziele sind mindestens
48 px groß. Die Beschriftung steht immer unter dem Symbol.

### „Heute" statt Dashboard

Die Startseite zeigt, was **jetzt** ansteht, und verlinkt direkt dorthin. Keine Schnellzugriff-Kacheln
mehr - dafür ist die Navigation da. Karten je Rolle, sortiert nach Tageszeit:

| Karte                 | Inhalt (aus vorhandenen APIs)                                          | Rollen               |
| --------------------- | ---------------------------------------------------------------------- | -------------------- |
| Backzettel morgen     | freigegeben ja/nein, Nachträge seit Freigabe, Knopf „Planen/Freigeben" | Inhaber, Backstube   |
| Vorbestellungen heute | Anzahl, noch abzuholen, nicht bezahlt; Knopf „Abholliste"              | Inhaber, Verkauf     |
| Backschrank           | letzter Besuch (Datum)                                                 | Inhaber, Verkauf     |
| Rest am Abend         | heute gezählt ja/nein (ab Nachmittag)                                  | Inhaber, Verkauf     |
| Kasse                 | jüngster Tagesabschluss mit Datum (wie heute), Tagesziel-Ampel         | Inhaber              |
| Rest & Abgleich       | Tage mit ungeklärten Mengen                                            | Inhaber              |
| Belege                | Ausgaben ohne Beleg im Monat, Knopf „Beleg fotografieren"              | Inhaber (persönlich) |

Produktzahl und API-Status rücken als kleine Zeile nach unten. Die Seite bleibt unter `/admin`;
der Name „Dashboard" verschwindet aus Leiste, Pfadzeile und Seitentitel.

### Befehlssuche (optional, zuletzt)

„Springen zu …" (Strg+K, sichtbares Suchfeld oben in der Seitenleiste) über alle erlaubten
Einträge und Reiter, später Vorbestellungs-Code und Produktname. Nur für den Inhaber am Büro-PC
sinnvoll; bei 18 Einträgen kein Muss (Frage N6).

### Vorher → nachher (jeder heutige Eintrag)

| Heute (Beschriftung, Route)                       | Nachher                                                        | Adresse | Art                       |
| ------------------------------------------------- | -------------------------------------------------------------- | ------- | ------------------------- |
| Dashboard `/admin`                                | **Heute** (oben)                                               | gleich  | umbenannt, neu gebaut     |
| Vorbestellungen `/admin/preorders`                | Laden › Vorbestellungen                                        | gleich  | verschoben                |
| Abholliste `/admin/preorders/abholliste`          | Laden › Abholliste                                             | gleich  | verschoben                |
| Backzettel `/admin/backzettel`                    | Backen › Backzettel (Reiter Grundmengen)                       | gleich  | verschoben                |
| Backstube `/backstube`                            | Backen › **Backstube-Tablet**                                  | gleich  | umbenannt                 |
| Rezepte `/admin/rezepte`                          | Backen › Rezepte                                               | gleich  | verschoben                |
| Sammelstelle Mörsbach `/admin/delivery/preorders` | Reiter in Vorbestellungen                                      | gleich  | aus Leiste → Reiter       |
| Rest am Abend `/admin/rest`                       | Laden › Rest am Abend                                          | gleich  | verschoben                |
| Verkaufspartner `/admin/partners`                 | Laden › **Backschrank**                                        | gleich  | umbenannt                 |
| Produkte `/admin/products`                        | Sortiment › Produkte                                           | gleich  | verschoben                |
| Kassenberichte `/admin/reports`                   | Auswertung › **Kasse** (Reiter Tage)                           | gleich  | umbenannt, zusammengelegt |
| Analysen `/admin/analytics`                       | Reiter „Übersicht" (dazu „Umsatz"/„Produkte") in Kasse         | gleich  | aus Leiste → Reiter       |
| Rest-Auswertung `/admin/rest/auswertung`          | Reiter in **Rest & Abgleich**                                  | gleich  | aus Leiste → Reiter       |
| Abgleich `/admin/abgleich`                        | Auswertung › **Rest & Abgleich**                               | gleich  | umbenannt, zusammengelegt |
| Finanzen `/admin/finance`                         | Büro › Finanzen (Reiter Übersicht)                             | gleich  | verschoben                |
| Belege `/admin/finance/belege`                    | Reiter in Finanzen + Knopf auf Heute                           | gleich  | aus Leiste → Reiter       |
| Tagesziel `/admin/finance/tagesziel`              | Reiter in Finanzen, Ampel auf Heute                            | gleich  | aus Leiste → Reiter       |
| Jahresabschluss `/admin/finance/jahr`             | Reiter „Jahr" in Finanzen                                      | gleich  | aus Leiste → Reiter       |
| Monatsanalyse `/admin/finance/monat`              | Reiter „Monat" in Finanzen                                     | gleich  | aus Leiste → Reiter       |
| (Buchungen `/admin/finance/buchungen`)            | Reiter „Buchungen" in Finanzen                                 | gleich  | neu sichtbar              |
| Rechnungen `/admin/rechnungen`                    | Büro › Rechnungen (eigenes Symbol)                             | gleich  | verschoben                |
| Dienstplan `/admin/dienstplan`                    | Büro › Dienstplan (Reiter Mitarbeiter)                         | gleich  | verschoben                |
| Social Media `/admin/social-media`                | Sortiment › Social Media                                       | gleich  | verschoben                |
| Benutzer `/admin/users`                           | unten › **Benutzer & Stationen**                               | gleich  | umbenannt                 |
| Einstellungen `/admin/settings`                   | unten › Einstellungen (Beschreibung „Darstellung, eigene PIN") | gleich  | Text                      |
| Hilfe `/admin/hilfe`                              | unten › Hilfe                                                  | gleich  | unverändert               |
| Anmeldung `/admin/login`                          | aus dem Modell entfernt (steht in der Kopfzeile)               | gleich  | aufgeräumt                |
| Shop (extern)                                     | **Onlineladen**, unten und nur ohne Pilotbetrieb               | –       | umbenannt                 |

**Keine Adresse ändert sich.** Sollte die Umsetzung doch eine verschieben, kommt sie in
`OLD_PAGE_REDIRECTS` (`next.config.js`) mit Test in `oldPageRedirects.spec.ts`; Lesezeichen und
Hilfe-Texte bleiben gültig.

## 5. Umsetzung in kleinen PRs

Jeder Schritt ist für sich lieferbar und lässt alle Adressen stehen. Vor jedem PR: Hilfe-Texte
(`src/content/hilfe/`), `docs/onboarding.md`, `docs/domains/verwaltung.md`, Pfadzeile und Tests
nachziehen (Befund 10).

| PR  | Inhalt                                                                                                                                                                                                                                                                                          | Inhaber-Einträge |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 1 ✓ | **Gruppen und Reihenfolge.** `NavItem.group`, Gruppen-Überschriften (`ListSubheader`), Reihenfolge nach Tagesablauf, `PILOT_UPCOMING_NAVIGATION`/`ready` in die Hauptliste falten (`pilotMode.spec.ts` anpassen), toter Eintrag „Anmeldung" raus, doppelte Symbole ersetzen. Keine Umbenennung. | 25               |
| 2 ✓ | **Reiter Finanzen** (Übersicht · Buchungen · Belege · Monat · Jahr · Tagesziel) als gemeinsamer Baustein im Layout-Kit (`components/layout/`), Markierung „Finanzen" auf allen Unterseiten; Belege, Tagesziel, Jahr, Monat aus der Leiste.                                                      | 21               |
| 3 ✓ | **Reiter Kasse** (Kassenberichte + Analysen) und **Rest & Abgleich**. `/admin/analytics` bleibt mit seinen Kennzahlen, Ranglisten und Zahlungsarten als Reiter **Übersicht** erreichbar. Im Pilot bleiben dem Inhaber 19 Einträge, an der PIN-Station 15.                                       | 19               |
| 4 ✓ | **Sammelstelle als Reiter in Vorbestellungen.** Liste, Tagesübersicht und Sammelstelle Mörsbach stehen nebeneinander. Die Abholliste behält ihren direkten Menüeintrag. Im Pilot bleiben 18 Einträge für den Inhaber, 14 an der PIN-Station, 9 für den Verkauf und 4 für den Fahrer.            | 18               |
| 5 ✓ | **Namen und Symbole** (Schritt 7/8): Heute, Backschrank, Kasse, Rest & Abgleich, Backstube-Tablet, Benutzer & Stationen; Beschreibungen vereinheitlichen; Hilfe/Onboarding/E2E nachziehen.                                                                                                      | 18               |
| 6 ✓ | **Untere Leiste unter 900 px** je Rolle (`BOTTOM_NAV`). „Menü“ öffnet die gegliederte Liste. Playwright prüft 360, 390, 820 und 1180 px in hell und dunkel.                                                                                                                                     | 18               |
| 7 ✓ | **„Heute"-Startseite** (Schritt 5/8) mit Karten je Rolle. Der Verkauf startet auf „Heute“.                                                                                                                                                                                                      | 18               |
| 8   | optional: **„Springen zu …"** für den Inhaber (N6).                                                                                                                                                                                                                                             | 18               |

Der Inhaber hat die Fragen am 29.11.2026 beantwortet (§6); umgesetzt wird in dieser Reihenfolge:
Gruppen, Reiter Finanzen, Reiter Kasse und Rest & Abgleich, Sammelstelle als Reiter, „Heute",
untere Leiste, Namen und Symbole, Aufräumen. „Springen zu …" (PR 8 oben) entfällt vorerst (N6).

## 6. Fragen an den Inhaber (entschieden 29.11.2026)

Der Inhaber hat das Konzept mit den Vorgaben freigegeben („passt so"). Die untere Leiste hat für
den Verkauf drei Ziele (Heute · Vorbestellungen · Rest am Abend) und für die Backstube zwei
(Backzettel · Backstube-Tablet). Der Verkauf startet auf „Heute". Ob das Laden-Tablet
hochkant oder quer steht, ist offen - beides muss gut gehen. Einzelheiten in
[`offene-fragen.md`](../offene-fragen.md#task-050---navigation-der-verwaltung-entschieden).

1. **N1 Sammelstelle Mörsbach:** als Reiter in „Vorbestellungen" aufgehen lassen (Vorgabe) oder
   eigener Eintrag im Laden bleiben?
2. **N2 Namen:** „Heute" statt „Dashboard", „Backschrank" statt „Verkaufspartner", „Kasse" für
   Kassenberichte + Analysen, „Rest & Abgleich", „Backstube-Tablet", „Social Media" bleibt - passt
   das, oder sagt ihr im Betrieb anders dazu?
3. **N3 Startseite und untere Leiste:** Welche 3–4 Ziele braucht ihr am Handy bzw. Laden-Tablet am
   häufigsten (Vorgabe in §4)? Soll der Verkauf auf „Heute" starten statt auf Vorbestellungen?
   Steht das Laden-Tablet hochkant oder quer?
4. **N4 Rest & Abgleich:** Welcher Reiter zuerst - Abgleich (Vorgabe) oder Rest-Auswertung?
5. **N5 Belege:** Reiter in Finanzen plus Knopf „Beleg fotografieren" auf „Heute" (Vorgabe) - oder
   braucht Belege einen eigenen Eintrag?
6. **N6 Suche:** Lohnt „Springen zu …" (Strg+K) am Büro-PC, oder reicht die gegliederte Leiste?
7. **N7 Backstube:** Braucht die Backstube neben `/backstube` überhaupt die Verwaltung (Heute, Rest
   am Abend lesen), oder reichen Backzettel und Rezepte?

## Quellen

1. NN/g, „Hamburger Menus and Hidden Navigation Hurt UX Metrics" - https://www.nngroup.com/articles/find-navigation-desktop-not-hamburger/ (Video: https://www.nngroup.com/videos/hamburger-menus/)
2. NN/g, „Menu-Design Checklist" - https://www.nngroup.com/articles/menu-design/
3. NN/g, „Audience-Based Navigation: 5 Reasons to Avoid It" - https://www.nngroup.com/articles/audience-based-navigation/
4. NN/g, Themenseite Navigation (Intranets: Aufgaben-Gliederung, Abkürzungen) - https://www.nngroup.com/topic/navigation/
5. Android Developers, „Navigation bar" (3–5 Ziele, kompakte Fenster) - https://developer.android.com/develop/ui/compose/components/navigation-bar
6. Android Developers, „Build adaptive navigation" (Leiste kompakt, Rail/Drawer breiter) - https://developer.android.com/develop/ui/compose/layouts/adaptive/build-adaptive-navigation
7. NN/g, „Basic Patterns for Mobile Navigation" - https://www.nngroup.com/articles/mobile-navigation-patterns/
8. Apple Human Interface Guidelines, „Tab bars" - https://developer.apple.com/design/human-interface-guidelines/tab-bars
9. Lightspeed Restaurant (K-Series), neue Back-Office-Navigation (Standard seit 1.10.2025) - https://k-series-support.lightspeedhq.com/hc/en-us/articles/36985562334363
10. Square Community, „New Dashboard Interface Navigation Pain" - https://community.squareup.com/t5/Payments-Troubleshooting/New-Dashboard-Interface-Navigation-Pain/td-p/794689
11. Toast, „New Team Navigation Coming to Toast Web" - https://support.toasttab.com/en/article/New-Team-Navigation-Coming-to-Toast-Web
12. Visual Studio Code, UX Guidelines „Command Palette" - https://code.visualstudio.com/api/ux-guidelines/command-palette
13. Superhuman, „How to build a remarkable command palette" - https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/

[NN/g 1]: https://www.nngroup.com/articles/find-navigation-desktop-not-hamburger/
[NN/g 2]: https://www.nngroup.com/articles/menu-design/
[NN/g 3]: https://www.nngroup.com/articles/audience-based-navigation/
[NN/g 4]: https://www.nngroup.com/topic/navigation/
[Android 5]: https://developer.android.com/develop/ui/compose/components/navigation-bar
[Android 6]: https://developer.android.com/develop/ui/compose/layouts/adaptive/build-adaptive-navigation
[NN/g 7]: https://www.nngroup.com/articles/mobile-navigation-patterns/
[Apple HIG 8]: https://developer.apple.com/design/human-interface-guidelines/tab-bars
[Lightspeed 9]: https://k-series-support.lightspeedhq.com/hc/en-us/articles/36985562334363
[Square 10]: https://community.squareup.com/t5/Payments-Troubleshooting/New-Dashboard-Interface-Navigation-Pain/td-p/794689
[Toast 11]: https://support.toasttab.com/en/article/New-Team-Navigation-Coming-to-Toast-Web
[VS Code 12]: https://code.visualstudio.com/api/ux-guidelines/command-palette
[Superhuman 13]: https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/
