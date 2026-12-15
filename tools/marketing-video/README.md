# Video-Vorlagen (TASK-103)

Aus einer kleinen JSON-Datei wird ein gebrandetes Kurzvideo für Story/Reel (9:16) und Feed (4:5):
Vorlage + Daten rein, **MP4 + Vorschau-Standbild** raus. Gerendert wird mit
[HyperFrames](https://hyperframes.heygen.com) (HTML → Video, deterministisch). Ein Marketing-Agent
(TASK-100) füllt nur das JSON, die Verwaltung (TASK-101) legt das Ergebnis als Entwurf ab.

**Kein Text und keine Zahl im Video, die nicht im JSON steht.** Preise, Daten, Uhrzeiten sind fertige
Texte (`"3,99 €"`, `"Nur noch heute bis 13 Uhr"`); nichts wird berechnet, formatiert oder ergänzt. Ein Test
prüft das für jede Vorlage und jedes Format. Das Logo (Wappen + „Heusser“-Schriftzug, aus
`apps/bakery-landing/public/assets/images/brand/`) ist Grafik, kein Text.

## Benutzen

```bash
node tools/marketing-video/beispiele/make-testmedien.mjs      # Testmedien (ffmpeg, ~5 s), nur für die Beispiele
node tools/marketing-video/cli.mjs render \
  --vorlage morgengruss \
  --daten tools/marketing-video/beispiele/morgengruss.json \
  --aus out/
# -> out/morgengruss-9x16.mp4, out/morgengruss-9x16.png, out/morgengruss-4x5.mp4, out/morgengruss-4x5.png
```

Voraussetzungen: Node ≥ 22, `ffmpeg`/`ffprobe` im PATH. Die erste Ausführung lädt HyperFrames
(`hyperframes@0.10.46`, fest eingetragen in `lib/render.mjs`) per `npx` und dessen Chrome-Headless-Shell
(~100 MB, Cache `~/.cache/hyperframes`). Es braucht keine Änderung an `package.json`.

| Befehl                                           | Zweck                                           |
| ------------------------------------------------ | ----------------------------------------------- |
| `render --vorlage V --daten D.json --aus ORDNER` | MP4 + PNG je Format                             |
| `pruefen --vorlage V --daten D.json`             | nur das JSON prüfen (klare Fehlerliste, Exit 1) |
| `vorlagen`                                       | Vorlagen und Felder anzeigen                    |

Optionen von `render`: `--format 9x16|4x5|beide` (Standard beide), `--qualitaet draft|looks|delivery`
(Standard `looks`), `--workers <n>` (Chrome-Prozesse; Standard HyperFrames, oder Umgebungsvariable `VIDEO_WORKERS`;
auf kleinen Rechnern 2), `--medien-ordner <ordner>` (siehe Medien), `--chromium <pfad>` (siehe Pi), `--klein` (ein
Drittel der Auflösung, für den Smoke-Test), `--behalte-projekt` (das erzeugte HyperFrames-Projekt im Temp-Ordner
lassen, zum Ansehen in `npx hyperframes preview`). Exit-Codes: 0 ok, 1 Daten-/Renderfehler, 2 falsche Aufrufe.

Gerendert wird zuerst in einen Temp-Ordner neben `--aus` (`.video-tmp-…`); erst wenn alle Formate fertig sind,
werden die Dateien dorthin verschoben. Bei einem Fehler liegt nichts Halbes im Zielordner. Externe Programme haben
Zeitgrenzen (Render 10 min, ffmpeg 2 min, danach hart beendet, mit deutscher Fehlermeldung).

## JSON-Schema

Alle Felder sind Text („String“) mit Höchstlänge (gezählt in Zeichen, ein Emoji ist eins); Steuer- und unsichtbare Formatzeichen (z. B. Richtungsumschalter) sind ein Fehler, Zeilenumbrüche werden vereinheitlicht; `(optional)` darf fehlen. Unbekannte Felder sind ein
Fehler (Tippfehler fallen auf). `node cli.mjs vorlagen` zeigt dieselbe Liste. Das Schema steht in
`lib/schema.mjs`.

Gemeinsam bei jeder Vorlage:

| Feld                | Bedeutung                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dauer` (optional)  | Sekunden, 8 bis 20. Standard je Vorlage                                                                                                                                                                                                                                                                                             |
| `medien` (optional) | Liste von `{ "datei": "pfad", "von": 0 }` oder nur `"pfad"`. Pfade relativ zum Medienordner (Standard: Ordner der JSON-Datei; absolute Pfade, `..` und Links nach außen sind ein Fehler). Video (`.mp4 .mov .m4v .webm`) oder Bild (`.jpg .jpeg .png .webp`); `von` = Startsekunde im Video. Ohne Medien: ruhiger Markenhintergrund |

| Vorlage         | Standard | Medien               | Felder                                                                                                                        |
| --------------- | -------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `morgengruss`   | 10 s     | bis 1                | `titel` (60), `datum` (40), `untertitel` (80, optional)                                                                       |
| `verkaufsstart` | 14 s     | bis 3 (nacheinander) | `titel` (40), `untertitel` (60, optional), `produkte` 1 bis 5 × { `name` (36), `preis` (16, optional) }                       |
| `angebot`       | 12 s     | bis 1                | `titel` (30), `produkt` (48), `preis_alt` (16, optional), `preis_neu` (16), `zeitraum` (48), `hinweis` (80, optional)         |
| `ausverkauf`    | 12 s     | bis 1                | `titel` (30), `frist` (48), `rabatt` (12), `reste` 1 bis 5 × { `name` (36), `rest` (20, optional) }, `hinweis` (80, optional) |

Beispiel (`beispiele/angebot.json`, alles erfunden):

```json
{
  "titel": "Angebot der Woche",
  "produkt": "Beispiel-Nusszopf",
  "preis_alt": "5,50 €",
  "preis_neu": "3,99 €",
  "zeitraum": "Nur Do. bis Sa.",
  "hinweis": "Solange der Vorrat reicht.",
  "medien": [{ "datei": "medien/testclip-2.mp4" }]
}
```

Fehlt ein Pflichtfeld, ist ein Text zu lang oder die Datei nicht da, bricht `render` vor dem Rendern ab:

```
Die Daten sind nicht in Ordnung:
  - produkt: Pflichtfeld fehlt.
  - medien[1].datei: Datei nicht gefunden: medien/gibt-es-nicht.mp4
```

## Medien

Beim Rendern wird jede Datei pro Format mit `ffmpeg` vorbereitet (Originale bleiben unberührt): auf
Hochkant/4:5 zugeschnitten (Mitte), auf den Anteil der Laufzeit gekürzt (kürzere Clips laufen in Schleife),
Farbe leicht angeglichen (Sättigung +8 %, Kontrast +3 %, eine Spur wärmer), **Ton entfernt** (stumm). Bilder
bekommen einen langsamen Zoom. Musik ist nicht eingebaut: kommt sie später dazu, gehört die Quelle pro Datei
notiert (Lizenz) und sie wird als `<audio id=…>` in `lib/build.mjs` ergänzt.

Die Testmedien (`beispiele/make-testmedien.mjs`) erzeugt ffmpeg selbst: wandernde Farbverläufe, keine
Personen, nichts aus dem Netz. Sie liegen nicht im Repo (`beispiele/medien/` ist ignoriert). **Echte
Backstuben-Videos gehören nicht ins öffentliche Repo.**

## Vorschau (erfundene Beispieldaten, Testmedien)

9:16 (Verkaufsstart, Angebot, Ausverkauf, Morgengruß):

![9:16](docs/vorschau-9x16.jpg)

4:5 (Verkaufsstart, Angebot, Ausverkauf):

![4:5](docs/vorschau-4x5.jpg)

## Messwerte und Raspberry Pi 5

Gemessen auf dem Mac (Apple M5 Pro, 18 Kerne, Node 24, HyperFrames 0.10.46, Qualität `looks`, 30 fps,
1080 × 1920 bzw. 1080 × 1350, mit 1 bis 3 vorbereiteten Clips/Bildern):

| Vorlage                  | Länge | 9:16  | 4:5   |
| ------------------------ | ----- | ----- | ----- |
| Morgengruß               | 10 s  | 7,4 s | 7,3 s |
| Verkaufsstart (3 Medien) | 14 s  | 8,1 s | 6,9 s |
| Angebot                  | 12 s  | 7,9 s | 7,5 s |
| Ausverkauf               | 12 s  | 7,9 s | 8,1 s |

Das sind die Render-Zeiten (Wanduhr) auf einem sonst ruhigen Mac, etwa 0,6- bis 0,7-fache Echtzeit; dazu
kommen 1 bis 2 s für die Medienvorbereitung. Gemessen wurde auch der CPU-Verbrauch: etwa **4,5 bis 5 CPU-Sekunden
pro Videosekunde** (Chrome-Aufnahme der Einzelbilder + x264). MP4-Größe 2 bis 6 MB. Die Zeiten am Ende der
Sitzung sind höher (bis ×5), weil der Mac von anderen Arbeiten voll ausgelastet war; Verlass ist auf die CPU-Sekunden.

**Schätzung für den Pi 5 (4 GB), nicht gemessen** (nichts auf dem Pi geändert): Ein Kern des Pi 5 ist etwa
3 bis 4 mal langsamer als ein Mac-Kern. 15 s Video sind also etwa 70 CPU-s am Mac, rund 200 bis 280 CPU-s
auf dem Pi. Mit 3 Kernen für den Render ergibt das **grob 1,5 bis 3 Minuten für ein 15-s-Video in einem
Format**, beide Formate entsprechend das Doppelte. Das liegt an der Grenze der Vorgabe (< 3 min für 15 s).
Dazu kommt Speicher: jeder Chrome-Prozess braucht rund 0,3 bis 0,5 GB; auf einem Pi, der schon API,
Verwaltung und Agents trägt, sind `--workers 2` und ein Zeitfenster abseits der Spitzen
(nicht 06:45-07:45, 14:15-14:50, 17:15-17:50) nötig. Der erste echte Wert kommt vom ersten Probelauf auf dem Pi.

**Läuft HyperFrames auf dem Pi? Voraussichtlich ja, mit einer Anpassung:**

- Node ≥ 22 (Pi: 22.22.1) und `ffmpeg`/`ffprobe` (apt, arm64) sind vorhanden bzw. installierbar.
- Chrome: HyperFrames lädt von selbst eine Chrome-Headless-Shell. Google liefert dafür kein Linux-arm64-Paket,
  deshalb auf dem Pi das System-Chromium nehmen (`/usr/bin/chromium` ist wegen der Kassen-Pipeline schon
  installiert): `--chromium /usr/bin/chromium` (oder `VIDEO_CHROMIUM`, intern `HYPERFRAMES_BROWSER_PATH`). Das CLI prüft
  den Pfad beim Start und bricht auf linux-arm64 ohne Angabe mit einer klaren Meldung ab. `npx hyperframes doctor` zeigt, was erkannt wird.
- Ohne GPU rendert Chrome per Software (langsamer als am Mac); die Zeitschätzung rechnet damit.
- Die Pixelausgabe hängt an der Chrome-Version; mit System-Chromium kann sie minimal von der des Macs abweichen
  (Schrift-Glättung). Für diese Vorlagen unerheblich.
- Nichts kommt beim Rendern aus dem Netz: Schriften (Cinzel, Merriweather, Pacifico, OFL-Lizenztexte in
  `assets/fonts/`) liegen im Repo. GSAP 3.15.0 liegt **nicht** im Repo (GreenSock-Standard-Lizenz, Weitergabe unklar):
  `lib/gsap.mjs` holt es zur Laufzeit aus dem Paket `hyperframes@0.10.46` (das `npx` ohnehin lädt) und kopiert es ins
  Projekt; fehlt es dort, gibt es eine klare Fehlermeldung. Ein Test stellt sicher, dass die erzeugte `index.html` keine
  http(s)-Adresse enthält und GSAP im Projekt liegt. Nur das erste `npx` holt HyperFrames selbst aus dem Netz.
- Offene Prüfung für den ersten Pi-Lauf: `render` mit `--chromium /usr/bin/chromium`, `--workers 2`, ein 10-s-Beispiel.

Falls der Pi zu langsam oder zu voll ist: **Render-Rechner des Inhabers** als Option (derselbe Befehl,
das MP4 wandert per Entwurf in die Verwaltung). Nicht eingerichtet.

## Tests und CI

```bash
node --test "tools/marketing-video/test/*.test.mjs"                  # Schema, Daten-Treue, CLI (< 1 s)
VIDEO_SMOKE=1 node --test "tools/marketing-video/test/*.test.mjs"    # + Render-Smoke-Test
```

- **Schema:** Pflichtfelder, Typen, Höchstlängen, Listenlängen, Tippfehler, Dauer, Medienpfade und -typen.
- **Daten-Treue:** Für jede Vorlage × Format ist jeder sichtbare Text im erzeugten HTML ein String aus dem JSON
  und jeder JSON-Text kommt vor. HTML-Sonderzeichen werden maskiert.
- **Render-Smoke-Test** (CI-Job `test-marketing-video`, nur bei Änderungen an `tools/marketing-video/**`):
  Verkaufsstart, 8 s, ein Clip + ein Bild, 360 × 640, `draft`; prüft H.264, Größe, Länge und das PNG.
  Dauer lokal etwa 25 s (inklusive Chrome-Start). Das ist vertretbar; die Chrome-Headless-Shell wird gecacht.

## Aufbau

```
cli.mjs               CLI (render / pruefen / vorlagen)
lib/schema.mjs        Vorlagen-Definition + Prüfung (einzige Quelle für Felder und Grenzen)
lib/build.mjs         JSON -> HyperFrames-Projekt (index.html), je Vorlage eine Funktion
lib/medien.mjs        ffmpeg: zuschneiden, kürzen, Farbe, stumm
lib/render.mjs        Projekt bauen, `hyperframes render`, Vorschau-Standbild (bei 70 % der Laufzeit)
assets/               Schriften (OFL, aus der Landing-Page), Logo-SVGs
beispiele/            Beispiel-JSON + Testmedien-Generator
```

Markenbezug (`docs/brand-identity.md`): Dunkelbraun/Macchiato-Töne, Crème-Schrift, Highlight `#d038ba` sparsam
(Pillen, Rabatt-Kreis, Akzentlinie), Cinzel für Überschriften, Merriweather für Text, Pacifico für Signatur.
Im 9:16-Format liegt aller Text im Band 288 bis 1248 px, das TikTok/Reels/Shorts frei lassen.
Neue Vorlage: in `lib/schema.mjs` Felder ergänzen, in `lib/build.mjs` eine Funktion mit gleichem Namen, ein
Beispiel-JSON anlegen (der Daten-Treue-Test greift automatisch).
