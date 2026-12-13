# Plan: Bankbuchungen in der App - ansehen, zuordnen, mit Rechnungen verknüpfen

Planung mit Umsetzungsstand. Stufe 0, Stufe 2 b (automatischer Abruf) und die unten beschriebenen
Teile aus Stufe 3 sind umgesetzt.
Die weiteren Vorschläge stehen zur Entscheidung des Inhabers.
Regeln der gebauten Teile: [`domains/finanzen.md`](domains/finanzen.md) (Abschnitt Buchungen),
API: [`api/hq-data.md`](api/hq-data.md).

**Dieses Repo ist öffentlich.** Beispiele hier und in Tests sind erfunden; echte Buchungen,
Beträge, Namen und IBANs bleiben in `hq`.

## Ausgangslage

| Was                               | Wo                                                       | Wer pflegt es                                                         |
| --------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------- |
| Kontoauszug (CSV-CAMT, Sparkasse) | `hq/data/finance/bank/ksk/*.CSV`                         | Inhaber lädt im Online-Banking herunter (Rückfallweg)                 |
| Kontoumsätze per FinTS (camt.052) | `hq/data/finance/bank/ksk/fints/`                        | täglich 07:00 automatisch auf dem Pi (Stufe 2 b)                      |
| Einzelbuchungen je Monat          | `hq/data/finance/transactions/JJJJ-MM.json`              | `import_bank_csv.py` (im Abruf auf dem Pi, sonst von Hand am Mac)     |
| Zuordnungsregeln                  | `hq/data/finance/config/categories.json` (≈110 Regeln)   | von Hand in hq; erste passende Regel gewinnt                          |
| Monatssummen, Berichte            | `finance-summary.json`, `reports/`                       | `analyze_finance.py`                                                  |
| Ausgangsrechnungen                | Datenbank der App (`/admin/rechnungen`, `/api/invoices`) | Inhaber in der App ([`domains/rechnungen.md`](domains/rechnungen.md)) |
| Eingangsrechnungen (Lieferanten)  | Papier / E-Mail - **nirgends erfasst**                   | –                                                                     |

Die Buchungs-ID ist ein SHA-1 über Konto, Buchungs- und Valutadatum, Betrag, Gegenseite, IBAN,
Verwendungszweck und Buchungstext (16 Hex-Zeichen). Sie ist stabil, solange die Bank dieselbe
Zeile liefert. **Zwei Grenzen, die jede Verknüpfung beachten muss:** eine _vorgemerkte_ Buchung
kann beim endgültigen Buchen einen anderen Text bekommen (neue ID), und zwei völlig gleiche
Buchungen am selben Tag hätten dieselbe ID.

## Stufe 0 - Ansehen (gebaut, dieses PR)

- `/admin/finance/buchungen`: Monat wählen, Tabelle (am Handy Karten), Suche (Name, Zweck,
  Betrag), Filter für Kategorie, Konto (`konto=` in der URL) und Eingänge/Ausgänge, Summen gefiltert
  und je Monat. Neben dem Datum
  ein Abzeichen für das eigene Konto (SPK = Sparkasse, B1S = Bank 1 Saar).
- `/admin/finance/buchungen/[id]`: Detailseite (eigene Seite statt Modal: verlinkbar, Zurück-Taste
  funktioniert, am Handy besser lesbar) mit Zuordnung und weiteren Buchungen derselben Gegenseite.
- Nur lesen. Inhaber mit Passwort-Sitzung, IBAN maskiert, Referenzen weg, `no-store`.
- `/admin/finance/konten` (TASK-089): letzte gemeldete Kontostände, Verlauf und importierte Bewegungen
  je Konto. „Buchungen ansehen“ öffnet die Liste mit dem passenden Kontofilter. Interne Umbuchungen
  erscheinen in der Kontenübersicht als eigener Zu- oder Abfluss. [Fachregeln](domains/finanzen.md#konten-adminfinancekonten-task-089)

## Stufe 1 - Zuordnen in der App

Ziel: Die „Nicht zugeordnet“-Buchungen (heute rund ein Dutzend, vor allem neue Lieferanten) ohne
Texteditor wegarbeiten.

**Zwei Werkzeuge auf der Detailseite:**

1. **„Für alle Buchungen dieser Gegenseite“** → neue Regel in `categories.json`
   (`match_on: counterparty`, `contains: <Name>`, Richtung aus dem Vorzeichen, Kategorie +
   Unterkategorie aus einer Auswahl). Vorschau: „trifft 7 Buchungen in 4 Monaten, davon 2 bisher
   anders zugeordnet“. Der Normalfall.
2. **„Nur diese Buchung“** → Ausnahme in einer neuen Datei `config/overrides.json`
   (`{ "<id>": { "category": …, "subcategory": …, "note": … } }`), die `import_bank_csv.py` **vor**
   den Regeln anwendet. Für Einzelfälle (Erstattung, Privatentnahme).

**Schreibweg wie bei Produkten und Backzettel:** Commit im hq-Schreib-Klon `HQ_WRITE_DIR` auf
`app/edits`, rollender PR nach hq ([`api/hq-products.md`](api/hq-products.md), B5b). Kein direkter
Push auf `main`.

**Neu einordnen:** Die Python-Skripte bleiben die einzige Stelle, die zuordnet (keine zweite
Implementierung in JS). Vorschlag: eine GitHub Action in hq führt bei jedem PR, der
`config/categories.json` oder `config/overrides.json` ändert, `import_bank_csv.py &&
analyze_finance.py` aus und committet das Ergebnis in denselben PR. Bis der PR gemergt und
synchronisiert ist (≤ 10 Min.), zeigt die App an der Buchung „Neue Zuordnung vorgemerkt – wirkt
nach dem Übernehmen“ (aus dem Schreib-Klon gelesen).

**Grenzen:** Neue Kategorien (nicht nur Regeln) bleiben vorerst Handarbeit in hq - sie ändern die
Ergebnisrechnung und den Jahresabschluss.

## Stufe 2 - Kontoauszug ohne Mac einlesen

- **b) Automatisch abholen - gebaut** (TASK-044, hq #50/#52, seit 29.11.2026 in Betrieb). Ein
  systemd-Timer auf `robot0` holt jeden Morgen um 07:00 die neuen Buchungen per FinTS mit
  AqBanking (`aqbanking-cli`, nur Abfragen) als eigener Systembenutzer, legt das camt.052 roh in
  hq ab, `import_bank_csv.py` bildet daraus dieselben Felder und IDs wie aus der CSV, danach
  `analyze_finance.py` und ein reiner Daten-Commit auf hq `main`. Um 07:30 geht eine Statuszeile
  ohne Beträge oder Namen per Telegram an den Inhaber. Alle 90-180 Tage ist eine pushTAN-Freigabe
  nötig. Betrieb: hq `data/finance/docs/AUTOMATION.md`, Pi-Seite `agent/CLAUDE.md` §10.
- **a) Hochladen in der App / CSV von Hand - bleibt Rückfallweg.** Die CSV aus dem Online-Banking
  wird weiterhin unter `bank/ksk/` eingelesen (heute von Hand am Mac). Ein Upload in der App
  (`/admin/finance/buchungen` → „Kontoauszug einlesen“, Ablage im Schreib-Klon, die Action aus
  Stufe 1 rechnet) ist nicht gebaut und nur nötig, wenn FinTS dauerhaft hakt.

## Stufe 3 - Mit Rechnungen verknüpfen

### 3a Ausgangsrechnungen

Eine Rechnung „per Überweisung“ wartet auf Geld. Ein Zahlungseingang trägt meist die
Rechnungsnummer im Verwendungszweck.

- **Umgesetzt:** Vorschläge und manuelle Bestätigung an der Bankbuchung. Treffer, wenn ein Eingang die normalisierte
  Rechnungsnummer (`numberKey()` aus `invoice.core.js`) im Zweck enthält und der Betrag passt;
  schwächer: nur Betrag + Name. Der Inhaber bestätigt mit einem Tipp.
- **Speicherort: Datenbank der App**, nicht hq (Rechnungen leben dort): Tabelle
  `transaction_links (transaction_id, kind, target_id, amount, matched_by auto|manual,
confirmed_by, confirmed_at)`. Teilzahlungen = mehrere Zeilen.
- **Ausgestellte Rechnungen bleiben unveränderlich** - der Zahlungseingang ist ein eigener
  Datensatz, der Rechnungsinhalt und das festgeschriebene PDF ändern sich nicht.
- **Noch offen:** an der Buchung „gehört zu Rechnung RE-…“, an der Rechnung
  „bezahlt am … (Bankeingang)“. Neue Liste **„Offene Posten“**: per Überweisung, fällig, kein
  Eingang.
- Wenn sich eine Buchungs-ID ändert (vorgemerkt → gebucht), wird die Verknüpfung über Betrag +
  Datum ± 3 Tage + Gegenseite neu gesucht und als „bitte prüfen“ markiert, nie still umgehängt.

### 3b Eingangsrechnungen und Belege

TASK-045 setzt die Ablage von Fotos, PDF und reiner UBL-/CII-XML um. Eine vorhandene
PDF-Textschicht kann lokal mit `pdftotext` gelesen werden. Der Inhaber prüft den Vorschlag
oder erfasst die Felder von Hand und bestätigt den Beleg ausdrücklich.

- **Ablage:** konfigurierbarer Ordner auf der Box, Original mit SHA-256, Prüfservice und
  Korrekturhistorie. Das Off-site-Skript nimmt den Ordner in die Sicherung auf.
- **Abgleich:** Vorschläge, Teilzahlungen, Sammellastschriften und ausdrücklich bestätigte
  Verknüpfungen. Die Monatslisten zeigen „Ausgaben ohne Beleg“ und „Belege ohne Buchung“.
- **Offen:** eingebettete XML in ZUGFeRD/Factur-X-PDF, Bilderkennung, zusätzliche Eingangswege,
  Backup-Ziel und Restore-Probe sowie Prüfung mit echten Belegen und Geräten.
  [Fachregeln und Betrieb](domains/finanzen.md#belege-adminfinancebelege).

## Stufe 4 - Auswertungen auf dieser Grundlage

- **Lieferanten:** Ausgaben je Gegenseite und Monat, Preisentwicklung je Lieferant.
- **Wiederkehrende Abbuchungen** (Miete, Versicherungen, Leasing) erkennen → Fixkosten-Kalender,
  speist das Tagesziel ([`domains/finanzen.md`](domains/finanzen.md), Tagesziel-Ampel).
- **Kasse ↔ Bank:** Bareinzahlungen gegen die Tageslosungen der Kassenberichte - der
  Kassenabgleich der Monatsanalyse auf Tagesebene.
- **Export für den Steuerberater** (CSV, später DATEV-Format), mit Beleg-Verweisen.

## Datenschutz (gilt für alle Stufen)

- Nur Inhaber mit Passwort-Sitzung; nie an der PIN-Station, nie in einer Kachel für andere Rollen.
- Server-Whitelist wie in Stufe 0; volle IBAN nie im Browser. Lohnbuchungen sind Personaldaten -
  bei einer späteren Rolle „Buchhaltung“ prüfen, ob die Kategorie `personal` ausgeblendet wird.
- Bankdaten nicht über Telegram verschicken (Anna bekommt keine Buchungen).
- Tests und Screenshots nur mit erfundenen Daten.

## Offene Fragen an den Inhaber

1. Stufe 1: Reicht „Regel je Gegenseite + Ausnahme je Buchung“? Soll die hq-Action automatisch neu
   rechnen, oder lieber jeder PR von Hand?
2. Stufe 3a: Wie oft wird per Überweisung bezahlt - lohnt die Liste „Offene Posten“ jetzt?
3. Stufe 3b: Sollen Lieferantenbelege digital werden? Wenn ja: Foto am Handy, E-Mail-Weiterleitung
   oder Telegram an Anna? Was sagt der Steuerberater zur Aufbewahrung?
4. Gibt es außer dem Inhaber jemanden, der Buchungen sehen soll (z. B. Steuerberater, Büro)?

## Reihenfolge (Vorschlag)

| Schritt | Inhalt                                               | Aufwand  | hängt ab von           |
| ------- | ---------------------------------------------------- | -------- | ---------------------- |
| 0       | Liste + Detail (gebaut)                              | –        | –                      |
| 1       | Zuordnen (Regel/Ausnahme), hq-Action                 | mittel   | Frage 1                |
| 2b      | Automatischer Abruf per FinTS (gebaut)               | –        | –                      |
| 2a      | CSV-Upload in der App (nur als Rückfall)             | klein    | Stufe 1                |
| 3a      | Zahlungseingänge ↔ Ausgangsrechnungen, Offene Posten | mittel   | Frage 2                |
| 3b      | Belege erfassen und verknüpfen                       | groß     | Frage 3, Steuerberater |
| 4       | Auswertungen                                         | je klein | 1, 3                   |
