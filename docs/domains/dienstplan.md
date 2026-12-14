# Dienstplan und Urlaub (M5-Kandidat, im Pilot für den Inhaber freigegeben)

Der Inhaber plant in der Verwaltung, **wer wann arbeitet** (Schichten, alle Bereiche), **wer
abwesend ist** (Urlaub, frei, abwesend), sieht **wann der Laden offen ist und wer dann im Verkauf
steht** (Besetzung), die **geplanten Stunden** je Person neben dem Soll mit einer **geschätzten
Überstundenbezahlung** und **Lohnkosten** (Stundenlohn), der **Minijob-Grenze** und führt je
Person und Jahr ein **Urlaubskonto**.
Mitarbeitende sehen noch nichts (später: eigene Ansicht, Urlaubsantrag). Ursprünglich laut D11
nicht Teil des Pilots; jetzt im Pilot für den Inhaber freigegeben (Entscheidung 2026-11-08).

**Code:** Rechnung `apps/bakery-api/src/services/vacation.core.js`, Öffnungszeiten
`opening-hours.core.js` · DB, Prüfung, Transaktion,
Audit `dienstplan.service.ts` · Routen `src/routes/dienstplan.routes.ts` (`/api/dienstplan`) ·
Management-App `src/lib/dienstplanApi.ts`, `src/lib/dienstplanCalendar.ts`,
`src/app/admin/dienstplan/` (Kalender: `DienstplanClient.tsx`, `MonthView.tsx`, `YearView.tsx`;
Reiter: `DienstplanPageLayout.tsx`; Stunden und Lohn: `stunden/` und `HoursOverview.tsx`;
Vorlagen: `ShiftTemplatesDialog.tsx`; Liste und Profil unter `mitarbeiter/`). API-Details (Endpunkte, Fehlercodes, Tabellen):
[`docs/api/dienstplan.md`](../api/dienstplan.md). Task und Entscheidungen des Inhabers:
`.mc/tasks/done/TASK-042-dienstplan-urlaub-mitarbeiterprofile.md`.

## Zugriff und Pilot

- **Nur `inhaber` mit persönlicher Sitzung** - nicht über eine PIN an der Station
  (`PERSONAL_ONLY_ROUTES` in `src/lib/roles.ts`; die API prüft `requireRole('inhaber')` und
  `requirePersonalSession`). Andere Rollen bekommen 403.
- **Im Pilot für den Inhaber freigegeben (Entscheidung 2026-11-08):** `/admin/dienstplan` steht in
  `PILOT_ALLOWED_ROUTES` (`src/lib/pilotMode.ts`) und deckt Kalender, Stunden und Lohn,
  Mitarbeiterliste und Profil ab. Auf der Box (`NEXT_PUBLIC_PILOT_MODE=1`) sieht nur der Inhaber mit
  persönlicher Sitzung den Menüpunkt „Dienstplan“; Verkauf, Backstube und Fahrer nicht (Rolle),
  der Inhaber an der PIN-Station auch nicht (`PERSONAL_ONLY_ROUTES`).
- **Personendaten bleiben in der SQLite der Box** (D13), nie in `hq`. Keine Telefonnummer, Adresse,
  Bankdaten, Steuer-ID oder Gesundheitsangaben - es gibt kein „krank“, nur das neutrale
  „abwesend“. Repo, Tests und Seed nutzen erfundene Personen.

## Regeln

- **Die Rechnung steht genau einmal**, in `vacation.core.js`: Feiertage Saarland (aus Ostern
  gerechnet), Ruhetag, Tagesgewicht, Öffnungszeit des Tages, Urlaubstage, anteiliger Anspruch,
  Konto, „Verkauf besetzt“, Besetzung über die Öffnungszeit, Plan- und Soll-Stunden. Die
  Verwaltung rechnet nichts davon selbst - sie zeigt `days[]`, `hours[]`, `days`/`daysInYear`
  und das Konto aus der API.
- **Öffnungszeiten stehen einmal**, in `opening-hours.core.js`: Mo Ruhetag, Di-Fr 05:30-13:30,
  Sa 05:30-12:30, So 08:00-11:00 (24./31.12. mit den Zeiten ihres Wochentags). Ob ein Tag offen
  ist, entscheiden weiter Ruhetag (`closed_weekdays`, sonst Montag) und Feiertage; ein offener Tag
  bekommt die Zeiten seines Wochentags. Öffnet die Finanz-Config einen Wochentag, für den die
  Tabelle keine Zeiten hat, steht „Öffnungszeit nicht hinterlegt“ und die alte Zählung
  „Verkauf besetzt: n“. Die Landing-Page (statischer Export) hat eine eigene Tabelle
  (`apps/bakery-landing/src/config/openingHours.ts`); `openingHours.spec.ts` daneben fällt um,
  wenn die beiden nicht übereinstimmen, ein Unit-Test, wenn der Ruhetag der Tabelle nicht der
  Standard-Ruhetag ist. Zeiten ändern = beide Dateien.
- **Ob ein Tag offen ist, sagt der Kalender der Bäckerei (Z14)** - derselbe wie bei Backzettel
  und Rest am Abend (`kalender.core.js` `dayKind`, hq `config/kalender.yaml`, siehe
  [backzettel.md](backzettel.md) „Kalender“). `dayInfo` fragt ihn mit den Öffnungstagen des
  Dienstplans als Wochenplan und liefert je Tag `kind` (`normal`, `ruhetag`, `geschlossen`,
  `wie-sonntag`, `sonderoeffnung`, `teigtag`), `kindLabel`, `kindDetail` und `calendar`:
  - **Schließtag** (`geschlossen`, Betriebsferien, „nur Teig“): `closed`, keine Öffnungszeit,
    keine Besetzung; im Kalender hinterlegt und mit Notiz benannt („Geschlossen ·
    Betriebsferien“). Eine Schicht an dem Tag bleibt ein Hinweis mit dem Grund.
  - **Sonderöffnung / „wie Sonntag“**: offen - auch am Ruhetag oder Feiertag -, mit den Zeiten des
    Wochentags, nach dem geöffnet wird (`offen_bis` kürzt das Ende; ein späteres `offen_bis` als das
    reguläre Ende dieses Wochentags verlängert die Öffnungszeit nicht - im Kalender ist es „nur
    Anzeige“, **vorläufig**); die Besetzung des Verkaufs wird über diese Zeit geprüft, der Tag ist benannt („Sonderöffnung (wie Samstag) · Notiz“).
  - **Ohne Kalender** (Datei fehlt oder ungültig) gilt genau die Regel wie zuvor: Ruhetag oder
    gesetzlicher Feiertag = geschlossen. Für ein Jahr, das der Kalender nicht führt, bleibt ein
    gesetzlicher Feiertag ohne eigenen Eintrag geschlossen (der Backzettel behandelt ihn dann als
    normalen Tag - beim Dienstplan wäre das ein Rückschritt; **vorläufig**).
  - **Urlaubstage und Soll hängen nicht am Kalender (vorläufig):** das Tagesgewicht bleibt 0 am
    Ruhetag und am gesetzlichen Feiertag (auch wenn der Laden dann offen hat - ein Feiertag ist
    nie ein Urlaubstag), 0,5 an 24./31.12., sonst 1 - auch an einem Schließtag des Kalenders:
    Betriebsferien kosten Urlaub, und wer an einem Schließtag weder Urlaub noch „abwesend“ hat,
    behält sein Soll. Offene Inhaber-Frage: sollen einzelne Schließtage das Soll mindern, ohne
    Urlaub zu kosten?
- **Urlaub zählt in Öffnungstagen**, für alle gleich (6-Tage-Woche, Samstag zählt immer): jeder
  Tag, der kein Ruhetag (`closed_weekdays` aus der Finanz-Config, sonst Montag) und kein Feiertag
  ist, zählt 1. **24.12. und 31.12. zählen 0,5.** Ein Halbtag-Eintrag zählt höchstens 0,5.
- **Nur Urlaub kostet Urlaubstage**; „frei“ und „abwesend“ stehen im Kalender, aber nicht auf dem
  Konto.
- **Anspruch je Jahr** in einer eigenen Zeile (Anspruch, Übertrag). **Fehlt er, ist das Konto
  „offen“** (`status: 'no-config'`, Rest `null`) - nie 0. Genehmigt und geplant stehen trotzdem da.
  Bei Ein- oder Austritt im Jahr anteilig: 1/12 je vollem Beschäftigungsmonat, Rundung nach § 5
  Abs. 2 BUrlG (ab einem halben Tag aufrunden, nie abrunden).
- **Übertrag verfällt am 31.03.**: genehmigter Urlaub bis dahin verbraucht zuerst den Übertrag;
  was danach übrig ist, steht als „verfallen“ im Konto.
- **Urlaub über den Jahreswechsel** zählt in jedem Jahr nur seinen Teil. Das Profil zeigt in der
  Spalte „Urlaubstage“ den Anteil im gezeigten Jahr (`daysInYear`, so wie das Konto ihn zählt) und
  darunter „von insgesamt n“, wenn die Abwesenheit ins Nachbarjahr reicht.
- **Schichten in allen Bereichen** (Verkauf, Backstube, Fahrer, Büro - Entscheidung des Inhabers
  2026-11-08, vorher nur Verkauf), nur für aktive Personen, innerhalb der Beschäftigung, keine
  Überschneidung derselben Person (auch über die Tagesgrenze).
- **Schichten über Mitternacht** (TASK-075, 12/2026): **Ende vor Beginn = Ende am Folgetag**
  (Nachtschicht 23:00-05:00). Ende 00:00 ist Mitternacht am Ende des Starttags (18:00-00:00 =
  6 h am Starttag); Ende gleich Beginn ist keine Schicht. Die Schicht steht **am Datum ihres
  Beginns** („23:00–05:00 (+1)“ in Woche, Monat, Profil und Dialogen); der Schichtdialog sagt
  unter „Ende“ „Endet am Folgetag (Sa, 09.01.2027).“. **Gezählt wird jede Minute an ihrem
  Kalendertag** - Plan-Stunden, Monat, Lohnkosten, Vertragsstand, Minijob-Grenze, auch über
  Monats- und Jahreswechsel (31.12. 22:00 - 01.01. 06:00 = 2 h Dezember, 6 h Januar). Die Pause
  liegt dafür in der Mitte der Schicht (Personalsteuerung 5.2). Die Besetzung des Verkaufs zählt
  am Starttag bis Mitternacht und am Folgetag ab 0 Uhr. Jeder Tag mit Arbeitsminuten muss in der
  Beschäftigung liegen. Hinweis „geschlossen“: Tag mit den meisten Minuten (So 23:00-05:00 →
  Montag, Ruhetag; Mo 23:00-05:00 → Dienstag, kein Hinweis); Hinweis „abwesend“: beide Tage.
  Gerechnet wird nach der **Wanduhr** (zeitzonenfrei wie bisher): 23:00-05:00 sind auch in der
  Nacht der Zeitumstellung 6 h (Ende März real 5 h, Ende Oktober 7 h) - die echte Zeit kommt mit
  der Zeiterfassung (TASK-073). Seit TASK-059 nutzt die Zuschlagsprognose
  die Ortszeit-Abschnitte je Tag aus `shiftWorkIntervals` mitsamt `startedPreviousDay`
  (Beginn vor 0 Uhr). Ein Bereichswechsel lässt die Schichten stehen. **„Verkauf besetzt“ und die Besetzung zählen nur
  den Verkauf**; in die Stunden der Person gehen alle ihre Schichten ein. Schichtvorlagen (z. B.
  „Früh 6-12“) füllen die Zeiten vor; sie bleiben je Schicht änderbar. Gepflegt werden die
  Vorlagen über „Schichtvorlagen“ im Kopf des Kalenders (anlegen, ändern, löschen); ändern oder
  löschen ändert keine bestehenden Schichten. Die Migration legt keine Vorlagen an.
- **Pausenregel (TASK-077):** Bei mehr als 6 bis einschließlich 9 Stunden Arbeitszeit sind
  mindestens 30 Minuten Pause nötig, bei mehr als 9 Stunden mindestens 45 Minuten. Genau
  6 Stunden sind ohne Pause zulässig. `breakCheck` in `vacation.core.js` prüft die Arbeitszeit
  nach Abzug der Pause, bei Nachtschichten über die gesamte Schicht. Eine zu kurze Pause erzeugt
  einen Hinweis und lässt sich speichern. Die Prüfung gilt für geplante Schichten. Ohne
  Pausenuhrzeit lassen sich die Grenze von 6 Stunden am Stück und die Mindestlänge von 15 Minuten
  je Pausenabschnitt nicht prüfen. [§ 4 ArbZG](https://www.gesetze-im-internet.de/arbzg/__4.html)
- **Abwesenheitsarten** `urlaub`, `frei`, `abwesend`; Status `geplant` oder `genehmigt` (später:
  Urlaubsantrag der Mitarbeitenden). Ganze Tage, ein einzelner Tag auch als halber Tag.
- **Abwesenheiten** liegen ganz in der Beschäftigung und überschneiden sich nicht. Schicht an einem
  Abwesenheitstag oder an einem geschlossenen Tag ist **ein Hinweis, kein Fehler**.
- **Besetzung des Verkaufs:** je Tag mit Öffnungszeit zeigt die API die Schichtabschnitte im
  Verkauf und die Lücken ohne geplante Anwesenheit. Wer ganztägig abwesend ist, zählt nicht,
  ein halber Tag lässt die Schicht stehen.
- **Pausenabdeckung im Verkauf (TASK-078):** Die API prüft je Schicht die geplante
  Pausenlänge oder, falls keine Pause eingetragen ist, die nötige Pausenlänge laut
  `breakCheck`. Das Fenster für den Beginn reicht von Schichtende minus sechs Stunden
  minus Pausenlänge bis Schichtbeginn plus sechs Stunden, begrenzt auf Beginnzeiten,
  zu denen die ganze Pause in die Schicht passt. Bei mehr als zwölf Stunden Arbeit
  bleibt das Fenster leer und die Pause gilt als nicht abgedeckt.
  Eine andere Person im Verkauf muss die gesamte Pause am Stück übernehmen können.
  Direkt aneinanderstoßende Schichten derselben Vertretung zählen zusammen, auch über
  Mitternacht. Hat die Vertretung selbst nur einen möglichen Pausenbeginn, wird ihre
  feste Pause aus ihrer Anwesenheitszeit ausgeschnitten.
  Die Pause kann auch vollständig in eine zusammenhängende Zeit fallen, in der der Laden
  geschlossen ist. Eine Nachtschicht erscheint einmal, bevorzugt am Öffnungstag, dessen
  Öffnungszeit sich mit dem Fenster für den Pausenbeginn überschneidet. Bei einem
  Fenster ganz außerhalb der Öffnungszeiten zählt vorrangig der Tag, an dem die
  Schicht während der Öffnungszeit läuft. Tage ohne hinterlegte Öffnungszeit haben
  keine Besetzungsanzeige. Liegt die Pause wegen einer außergewöhnlich langen Pausendauer
  am Folgetag, zählt ihr Ergebnis für die Besetzung ausschließlich am Anzeigetag.
  Eine nicht abgedeckte Pause verhindert „durchgehend besetzt“ und hat einen eigenen
  Hinweis ohne eingezeichnete Lücke.
- **Stunden (Plan neben Soll)** je Person für den Zeitraum der Ansicht (Woche, Monat):
  - **Plan** = Σ (Ende − Beginn − Pause) ihrer Schichten im Zeitraum, jede Minute an ihrem
    Kalendertag (Schicht über Mitternacht: Teil vor und nach 0 Uhr getrennt).
  - **Soll** = Wochenstunden ÷ Zahl der offenen Wochentage (6 beim Ruhetag Montag) je
    Öffnungstag im Zeitraum, an dem die Person beschäftigt ist. 24./31.12. zählen halb, Ruhetag
    und Feiertage gar nicht. Eine volle Woche ohne Feiertag ergibt genau die Wochenstunden, ein
    Monat im Mittel **Wochenstunden × 13/3** (26 Öffnungstage ÷ 6); der tatsächliche Monat hängt
    von seinen Öffnungstagen ab (November 2026: 24 Tage).
  - **Abwesenheiten:** ein Tag mit **Urlaub** oder **abwesend** (geplant oder genehmigt) mindert
    das Soll um diesen Tag, ein halber Tag um die Hälfte - wer im Urlaub ist, soll keine Stunden
    haben. **„frei“ mindert das Soll nicht**: ein freier Tag ist Ausgleich, die Stunden fehlen
    dann wirklich in der Woche.
  - **Ohne Wochenstunden ist das Soll „offen“**, nie 0, und es gibt keine Differenz.
  - **Differenz** = Plan − Soll, als Text mit Vorzeichen („+2:30 h“, „−4:00 h“, „±0:00 h“).
  - **Plan ↔ Ist (TASK-074):** „Stunden & Lohn“ zeigt je Person Arbeitszeit, Nacht, Sonntag,
    Feiertag und geschätztes Brutto nebeneinander. Ein bestätigter Abschluss mit fertigen
    Ist-Minuten trägt die Lohnschätzung, wenn die Abdeckung den gesamten Beschäftigungszeitraum
    der Person im Monat umfasst. Bei Teilabdeckung gilt der Plan, und die Ist-Summe ist als
    „vorläufig · Teilzeitraum“ gekennzeichnet. Bei vollständiger Abdeckung zeigt das Detail
    Abweichungen zwischen dem Vertrags-Soll und dem Soll der Zeiterfassung auch im offenen
    Monat. Dasselbe gilt für den Saldo, wenn die Monatszuordnung übereinstimmt.
    Ein gültiger gespeicherter Abschluss hilft bei einem vorübergehenden Ausfall.
    Im Tagesvergleich stehen Plan-Schichten und Ist-Nettozeit mit Warnsymbol am Starttag.
    Ohne Monatssumme für die Person liefert das Detail „Keine Daten“ für ihre Ist-Zeiten.
  - **Monatswechsel:** In der Monatsrechnung teilt der Plan die Schicht am Kalendertag auf.
    Die Zeiterfassung ordnet die ganze Sitzung dem Startmonat zu. Der Vergleich prüft
    geplante Schichten und erfasste Sitzungen aus der Lesekopie auf beiden Seiten der
    Monatsgrenze. Reicht eine geplante Schicht mit Arbeitsminuten oder eine erfasste Sitzung
    in den anderen Monat, weist die Ansicht darauf hin. Die Lohnschätzung folgt dem Plan. Ist-Brutto und
    Bruttodifferenz bleiben offen.
- **Stundenlohn und geschätzte Überstundenbezahlung** (11/2026, `overtimePay`/`monthHours`/
  `hoursOverview` in `vacation.core.js`):
  - **Stundenlohn** (brutto, €/h) ist Personendaten wie die übrigen Stammdaten: SQLite der Box,
    nur Inhaber, nie in `hq`; gepflegt im Profil („Bearbeiten“). Nicht erfasst = **„offen“**, nie 0.
    Das Audit-Log sagt nur, dass er sich geändert hat (`hourlyWageChanged`), nie den Betrag.
  - **Überstunden** = Plan − Soll eines Zeitraums, nur wenn positiv; **Bezahlung geschätzt** =
    Überstunden × Stundenlohn, auf den Cent gerundet. Kein Freizeitausgleich - eine Schätzung nach
    Plan, keine Lohnabrechnung, überall „geschätzt“ beschriftet.
  - Ohne Soll: „Soll offen“; Plan ≤ Soll: „keine Überstunden“ (0 €); Überstunden ohne Lohn:
    **„Stundenlohn offen“**, nie 0 €. Die Summe zählt nur Personen mit Lohn und heißt dann
    „mind. … €“ mit „n × Stundenlohn offen“; ohne jeden Betrag „offen“.
  - **Bezahlt wird der Monat, bis heute** (vorläufig, Entscheidung 2026-11-14, der Inhaber kann sie
    ändern): im **laufenden Monat** stehen als Hauptzahl Plan bis heute gegen Soll bis heute
    (Erster bis heute, einschließlich) - daraus Überstunden und Bezahlung; der ganze Monat steht
    daneben („ganzer Monat geplant 150:00 h / Soll 120:00 h“). **Vergangener Monat:** der ganze
    Monat. **Künftiger Monat:** nur geplant gegen Soll, **noch keine Überstunden** („Monat noch
    nicht begonnen“). „Heute“ ist das Datum der Box (API, `today` an den Core), nie die Uhr des
    Browsers.
  - **Verrechnung im Monat** (vorläufig): Minusstunden einer Woche gleichen Überstunden einer
    anderen Woche **im selben Monat** aus - Überstunden des Monats = max(0, Plan − Soll des
    Monats bis heute), Bezahlung = das × Stundenlohn. Die **Woche** zeigt ihre eigene Differenz und
    eine Bezahlung nur als **Richtwert**; die Summe, auf die man schaut, ist der Monat (so
    beschriftet). **Kein Übertrag zwischen Monaten** (offen).
  - **Zuschläge (geschätzt)** zeigt die Planprognose für den ganzen Monat. Die Monatsdetails
    nennen den vertraglichen, steuerfreien, beitragsfreien, steuerpflichtigen und beitragspflichtigen
    Betrag. Stundenlohn und Monatszulage gelten am Kalendertag der Minute. Bei fehlenden
    Wochenstunden weist die Ansicht auf die Berechnung allein mit dem Stundensatz hin.
  - **Lohnkosten (geschätzt)** = Plan-Stunden × Stundensatz plus anteilige Monatszulage
    (brutto, ohne Arbeitgeberanteile und Zuschläge) je Person für den Monat: bis heute und ganzer Monat geplant, dazu die
    Summe. Ohne Lohn bei geplanten Stunden „Stundenlohn offen“ (nie 0 €), die Summe dann
    „mind. … €“ mit „n × Stundenlohn offen“. Ohne geplante Stunden können anteilige
    Monatszulagen anfallen.
  - **Minijob-Grenze** (vorläufig): bei Beschäftigung **Minijob** warnt die Seite, wenn
    der geplante Verdienst des **ganzen Monats** über der Grenze liegt. Er umfasst die
    Lohnkosten und beitragspflichtigen Zuschläge der Tage mit Minijob-Vertrag sowie
    beitragspflichtige Sachbezüge und einen erfassten anderen Minijob. Genau
    die Grenze ist noch in Ordnung. Die Monatsgrenze kommt aus den Jahresparametern in
    `lohn-parameter.core.js`. Ein Jahr ohne Wert prüft nichts („Minijob-Grenze … nicht
    hinterlegt“). Bei fehlendem Stundenlohn oder offenen beitragspflichtigen Zuschlägen
    steht „Minijob-Grenze offen“. Die Beschäftigung (Vollzeit, Teilzeit,
    Minijob, Aushilfe; leer = „offen“) gab es schon im Profil (`employment_type`) - keine Migration.
  - **Woche und Monat:** die Woche (Mo-So) und **der Monat ihres Donnerstags** (wie die
    Kalenderwoche; KW 49/2026 = 30.11.-06.12. gehört zum Dezember, die Seite sagt das). Jeder Tag
    zählt in dem Monat, in dem er liegt. Das Profil zeigt die laufende Woche und den laufenden
    Kalendermonat (bis heute und ganz).
  - **Offene Inhaber-Fragen** (bewusst nicht erfunden): Zuschläge - Stand 03./04.12.2026 in
    [Personalsteuerung › 4.3](personalsteuerung.md) (Nacht 25 % im § 3b-Fenster 20-6 und 40 %
    0-4 Uhr, Sonntag 50 %; Feiertag offen). Überstunden (P6, 03.12.2026): die Beschäftigten
    wählen, meist ausgezahlt - Vorgabe Auszahlung, Freizeitausgleich je Person und Monat kommt
    mit TASK-065 (Personalsteuerung 4.9). Übertrag von Plus-/Minusstunden in den nächsten Monat? Die vorläufigen Entscheidungen oben (bis heute, Verrechnung im Monat, Lohnkosten,
    Minijob) bestätigen. Minijob-Grenze ab 2028 eintragen. Ab wann zählen Ist-Stunden statt Plan?
- **Feiertage Saarland sind geschlossen** (Neujahr, Karfreitag, Ostermontag, 1. Mai, Christi
  Himmelfahrt, Pfingstmontag, Fronleichnam, Mariä Himmelfahrt, 3. Oktober, Allerheiligen, beide
  Weihnachtsfeiertage): sie zählen nie als Urlaubstag und stehen im Kalender wie der Ruhetag als
  geschlossen - außer der Kalender der Bäckerei öffnet den Tag (Sonderöffnung, „wie Sonntag“).
  24.12./31.12. zählen nur dann 0,5, wenn sie weder Ruhetag noch Feiertag sind.
- **Mitarbeiter werden deaktiviert, nie gelöscht.** Der Anzeigename ist maßgeblich; der Login ist
  nur ein optionaler Verweis. Konnten die Logins nicht geladen werden, ist das Feld gesperrt und
  sagt es - die Verknüpfung bleibt dann unverändert.
- **Audit:** jede Änderung steht im `AuditLog`, aber **ohne Notizen und Anzeigenamen** (nur
  „geändert“).
- **Datenbank:** Migration `20270301000000-dienstplan.js` (sortiert nach den Backzettel-v2-
  Migrationen von `main`, daher nicht das im Task genannte `20270107…`), Tabellen `employees`,
  `vacation_entitlements`, `shift_templates`, `shifts`, `absences` in der SQLite der Box. Der
  Stundenlohn kam mit `20270401000000-dienstplan-hourly-wage.js` (Spalte
  `employees.hourly_wage_cents`, additiv, bestehende Personen „offen“).

### Vertragsstände mit „gültig ab“

Seit TASK-056 nutzt das Backend den jeweils gültigen Vertragsstand. Das Soll folgt den
Wochenstunden des Tages und die Lohnkosten dem Stundenlohn am Schichtdatum. Fehlt für einen
Soll-Tag der Stand oder die Wochenstundenzahl, ist das Soll offen. Eine Schicht ohne
gültigen Stand lässt Soll, Differenz und Überstunden auch an Ruhetagen oder vollständig
angerechneten Abwesenheitstagen offen. Fehlt für eine geplante Schicht der Lohn, sind
die Lohnkosten der Person für den Zeitraum offen. Bei Lohnwechseln
bewertet die API die Monatsüberstunden mit dem Lohn am Monatsletzten und kennzeichnet das
Ergebnis mit `pay.wageChangedInMonth`. Ein beschäftigter Tag mit Minijob-Stand löst die
Minijob-Prüfung für den Monat aus. Sie verwendet den Schichtlohn, die anteilige
Monatszulage sowie die beitragspflichtigen Zuschläge und Sachbezüge mit Minijob-Stand.

Die Stammdaten in der API zeigen den heute auf der Box gültigen Stand. Vertragsänderungen
brauchen ein Gültigkeitsdatum oder eine ausdrücklich als Korrektur gesendete Änderung.
Bei einer geänderten Beschäftigungsart ohne mitgesendete Bestätigung wird die Bestätigung
zurückgesetzt. Eine offene Beschäftigungsart kann nicht bestätigt werden.

Die Migration wählt das früheste gültige Datum aus Eintritt, erster Schicht und erster
Abwesenheit. Ohne Eintritt tritt der Berliner Kalendertag der Erstellung an seine Stelle.
Ohne Datumsanker gilt der Berliner Migrationstag. Der Stand beginnt spätestens am Austritt,
damit Bestandschichten ihren Lohnsatz behalten. Beim Rückbau bleibt nur der heute in Berlin
gültige Stand erhalten. Fehlt er, bleiben die alten Vertragswerte offen.

Im Mitarbeiterprofil zeigt **Vertragsstände** die neuesten Stände zuerst und markiert
den heute gültigen Stand. Mit **Neuer Stand** übernimmst du die Werte, die am gewählten
Datum gelten. Als Datum ist der Monatserste oder ein späterer Eintritt vorbelegt. Du
kannst Stände bearbeiten, verschieben und löschen, solange mindestens ein Stand bleibt.
Über **Stammdaten › Bearbeiten** kannst du Vertragswerte ab einem Datum ändern oder
einen Tippfehler im heutigen Stand korrigieren. Die Korrektur wirkt ab dessen Beginn.

In **Stunden & Lohn** führt der Hinweis auf eine Vertragsänderung im gezeigten Monat zum
Profil. Bei einem Lohnwechsel steht **Stundenlohn am Monatsletzten** an der
Überstunden-Schätzung. In der Mitarbeiterliste weist **Eintritt fehlt** auf ein offenes
Eintrittsdatum hin. Die Endpunkte sind in der
[Dienstplan-API](../api/dienstplan.md#vertragsstände-task-056) beschrieben.

### Steuer- und SV-Merkmale (TASK-064)

Im Mitarbeiterprofil findest du mit persönlicher Inhabersitzung den Block **Steuer- und
SV-Merkmale**. Der Verlauf zeigt aktuelle und künftige Stände mit **Gültig ab**. Für einen neuen
Stand stehen dieselben Datumsschnellwahlen wie beim Vertrag bereit. Angaben können offen bleiben,
und das (i) neben jedem Feld erklärt, wo du den Wert findest. Korrigiere einen Stand unter
**Bearbeiten** oder lösche ihn nach Rückfrage. Ein- oder Austritt lassen sich nur so ändern, dass
die vorhandenen Stände in der Beschäftigungszeit bleiben.

Die Minijob-Prüfung in **Stunden & Lohn** und im Profil nimmt den erwarteten Monatsverdienst
eines anderen Minijobs aus dem Stand am Monatsende oder am früheren Austritt. Sie weist den
anderen Verdienst und den verbleibenden **Spielraum bei uns** aus. Leer bedeutet unbekannt und
führt zum Hinweis „weitere Beschäftigung nicht angegeben“. Wenn es keinen weiteren Minijob gibt,
trage 0 € ein.

### Minijob-Jahresprognose (TASK-079)

Über der Stundenübersicht steht die Prognose für das Kalenderjahr des gewählten Monats, im
Mitarbeiterprofil unter **Stunden (Plan)** diejenige des laufenden Kalenderjahrs. Die Jahressumme
steht neben der zwölffachen Monatsgrenze. Die Monatstabelle zeigt Verdienst, Quelle und den darin
enthaltenen Verdienst aus einem anderen Minijob. Für saisonale Änderungen dieses Verdienstes legst
du unter **Steuer- und SV-Merkmale** einen Stand mit dem passenden Datum „Gültig ab“ an.

Die Prognose zählt Beschäftigungstage mit Minijob-Vertrag. Bei Schichten an solchen Tagen
übernimmt sie den Minijob-Verdienst aus der [Lohnschätzung](../api/dienstplan.md#lohnschätzung-je-person-und-monat-task-065).
Darin zählen auch bezahlte Abwesenheiten, Feiertagslohn und die Monatswahl für Überstunden. Ein
vergangener Monat mit Schichten ist als **Plan (vergangen)** gekennzeichnet. Ohne Minijob-Schichten
bleibt er **offen** mit dem Hinweis „keine Schichten geplant“. Ab dem laufenden Monat schätzt die
App den Verdienst ohne Minijob-Schichten **nach Vertrag** mit Wochenstunden × 13 ÷ 3 × Stundensatz. Sie gewichtet
Vertrags- und Lohnwechsel sowie Ein- und Austritt nach Kalendertagen. Monatszulagen und
beitragspflichtige Sachbezüge zählen wie in der Monatsprüfung. Fehlt an einem Beschäftigungstag
der Vertragsstand oder für die Rechnung eine nötige Lohnangabe, bleiben Monats- und Jahressumme
offen. Bei einer deaktivierten Person ohne Austrittsdatum bleibt der Vertragswert ab dem
Monat der Deaktivierung offen. Bei einem unbekannten Nebenverdienst sind die bekannten Beträge
als Prognose sichtbar.

Ein Monat über der Grenze erhält bei einer bekannten, darunterliegenden Jahresprognose den
Hinweis „Monat über der Grenze - im Jahresschnitt noch darunter“. Fehlt in einem Monat der
Nebenverdienst, ergänzt die App „nach den bekannten Angaben“. Mehr als zwei Monate über der
Monatsgrenze lösen den Hinweis „mit dem Steuerberater klären“ aus. Die Einordnung der
Beschäftigung bleibt beim Steuerberater.

### Grundlohn & Stufen (TASK-058)

Unter **Mitarbeiter › Grundlohn & Stufen** pflegst du den Grundlohn und die Zulagen
jeweils mit „gültig ab“. Für einen neuen Satz trägst du eine neue Zeile ein. Beim
Bearbeiten oder Löschen eines alten Eintrags können sich frühere Lohnkosten ändern.
Im Vertragsstand wählst du **Grundlohn** oder **Eigener Lohn** und bei Bedarf eine
Verantwortungsstufe. Vor dem ersten gültigen Grundlohn bleibt der Lohn eines
Grundlohn-Vertrags offen.

Die **Fairness-Liste** zeigt für die ausgewählten Personen den heutigen Stundensatz
einschließlich Stundenzulage, den Abstand zum heutigen Grundlohn und die Stufe.
Bei eigenem Lohn ist der Stand markiert. Grundlohn und eigener Lohn werden vor der
Zulage mit dem Mindestlohn des Tages verglichen. Ein zu niedriger Satz löst beim
Speichern und in den Übersichten einen Prüfhinweis aus. In Jahren ohne Jahreswert
steht „Mindestlohn nicht hinterlegt“.

Lohnkosten verwenden je Arbeitsabschnitt den Satz seines Kalendertages. Eine
Monatszulage steht als eigener Posten in den Lohnkosten und zählt je Kalendertag in
Beschäftigung mit gültiger Stufe. Die Prüfung der Minijob-Grenze erfasst den Anteil
der Monatszulage an Tagen mit Minijob-Stand. Monatsüberstunden werden weiter mit
dem Stundensatz des Monatsletzten bewertet. Die Formeln für den tagesgültigen Lohn
und die Zulagen stehen in `lohn.core.js`.

In der Stundenübersicht zählt die anteilige Monatszulage ausgeschiedener Personen
auch in Monaten ohne Schichten oder Abwesenheiten. Beim Ausscheiden mit Monatszulage
erfasst du das Austrittsdatum in den Stammdaten. Bei älteren Deaktivierungen ohne
Austrittsdatum bleibt die Zulage ab dem Folgemonat offen und die Übersicht zeigt
„Austritt fehlt“. Fehlt auch der Audit-Zeitpunkt, gilt der Hinweis für alle Monate,
in denen eine Monatszulage anfallen würde.

## Schulungen im Mitarbeiterprofil (TASK-085)

- **Für wen:** Bis zur Bestätigung durch den Inhaber gelten die beiden Pflichten in der App
  für Verkauf und Backstube. Für Büro und Fahrer können Nachweise erfasst werden; eine
  erfasste Schulung zeigt ihre Fälligkeit, eine fehlende gilt dort aber nie als „offen“. Maßgeblich sind der aktuelle Bereich und
  der tatsächliche Eintritt aus den Stammdaten. „Gültig ab“ eines Vertragsstands belegt keinen
  Eintritt. Der Zugriff bleibt der persönlichen Sitzung des Inhabers vorbehalten.
- **IfSG-Belehrung:** Die App berechnet die Fälligkeit zwei Kalenderjahre nach der jüngsten
  Erst- oder Folgebelehrung. Für die Drei-Monats-Prüfung zählt die jüngste Erstbescheinigung
  bis zum Eintritt. Liegt der Eintritt nach dem Ende dieser Frist, erscheint „Bescheinigung bei
  Arbeitsbeginn älter als 3 Monate“. Bei unbekanntem Eintritt unterbleibt die Prüfung.
  Der Arbeitgeber belehrt nach Tätigkeitsaufnahme und danach alle zwei Jahre. Die Bescheinigung
  und die letzte Dokumentation sind im Betrieb verfügbar zu halten.
  [§ 43 IfSG, Abs. 1, 4 und 5](https://www.gesetze-im-internet.de/ifsg/__43.html)
- **Hygieneschulung:** Das betriebliche HACCP-Konzept sieht eine Wiederholung nach zwölf
  Kalendermonaten und drei Jahre Aufbewahrung des Nachweises vor.
  [VO (EG) 852/2004, Anhang II Kapitel XII](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A32004R0852)
  · [§ 4 LMHV](https://www.gesetze-im-internet.de/lmhv_2007/__4.html)
- **Zustand:** Ohne Nachweis ist eine Pflicht offen. Ab 60 Kalendertagen vor dem Termin bis
  einschließlich Fälligkeitstag zeigt die App „Fällig“, danach „Überfällig“, davor „Aktuell“.
  Fehlt der gleiche Monatstag im Zielmonat, zählt dessen letzter Tag. Die API rechnet mit
  dem Berliner Kalendertag in `trainings.core.js`. Der Chip der Mitarbeiterliste zeigt in
  dieser Reihenfolge „Schulung überfällig“, „Schulung fällig“ oder „Schulung offen“.
- Im Profil unter **Schulungen** stehen die Pflichten und die erfassten Einträge. Neue
  Einträge brauchen Art und Datum, „Sonstige“ zusätzlich einen Titel. Einträge lassen sich
  nach Rückfrage löschen. **Mitarbeiter › Schulungsnachweis** druckt auf A4 eine helle
  Übersicht mit Stand, Fälligkeiten und Einträgen aller aktiven Personen.
- Die Einträge liegen in der SQLite der Box. Das Audit hält Art und Datum der Änderung fest.
  Bescheinigungen und unterschriebene Nachweise bleiben im betrieblichen Ordner.

## Wochenmuster wiederholen (TASK-084)

**Wiederholen** im Kalenderkopf öffnet zwei Wege für den Inhaber mit persönlicher Sitzung:

- **Woche übernehmen** verwendet in der Wochenansicht die gezeigte Woche (Mo–So). In Monat
  und Jahr lässt sich die Quellwoche über ein Datum auswählen. Jede Schicht der Quellwoche
  liefert Person, Wochentag des Beginns, Uhrzeiten und Pause. Die Auswahl lässt sich nach
  Personen und Bereich eingrenzen. Persönliche Notizen bleiben bei der Quellschicht, weil
  sie sich auf deren konkreten Einsatz beziehen können. Der Zielzeitraum beginnt
  standardmäßig am Montag nach der Quellwoche.
- **Wochenmuster je Person** erlaubt mehrere Zeilen pro Person mit Wochentagen, Beginn, Ende
  und Pause. Eine Schichtvorlage füllt die Zeiten zum Bearbeiten vor. Der Zielzeitraum beginnt
  standardmäßig am heutigen Datum der Box. Das eingegebene Muster wird nach dem Lauf verworfen.

Der Zielzeitraum umfasst einschließlich Anfang und Ende höchstens 26 Wochen. Maßgeblich ist
das **Startdatum**. Eine Schicht ab `00:00` beginnt am gewählten Wochentag. Anders als in der
ursprünglichen TASK-084-Beschreibung unterstützt die Wiederholung seit TASK-075 auch Schichten
über Mitternacht. Dienstag `22:00–06:00 (+1)` beginnt am Dienstag und endet am Mittwoch,
auch wenn der Dienstag der letzte Tag des Zielzeitraums ist. Der Dialog zeigt das Ende am
Folgetag an. Gleicher Beginn und gleiches Ende sind unzulässig.

Inaktive Personen und Schichten außerhalb der Beschäftigung werden übersprungen. Jeder Tag
mit Arbeitsminuten muss in der Beschäftigungszeit liegen. Schließtage, Ruhetage und Feiertage
zählen nach dem Tag mit den meisten Arbeitsminuten (`shiftMainDate`, bei Gleichstand der
Starttag). So wird Sonntag `23:00–05:00` bei Ruhetag Montag übersprungen, Montag
`23:00–05:00` kann für Dienstag angelegt werden. Sonderöffnung, „wie Sonntag“ und Teigtag
bleiben Handarbeit. Eine geplante oder genehmigte Abwesenheit an einem der Arbeitstage
überspringt die Schicht, auch ein halber Tag. Der Dialog zeigt die Gründe und bei halber
Abwesenheit den Zusatz „halber Tag“.

Bestehende Schichten bleiben erhalten. Überschneidungen derselben Person erscheinen als
Konflikte, auch über Mitternacht. Überschneiden sich bereits zwei Zeilen des Musters, lehnt
die API das ganze Muster mit Angabe der Zeilen ab, damit keine Zeile zufällig Vorrang bekommt.
Ein Häkchen kennzeichnet die gewählte Quelle. Die Vorschau listet geplante Schichten,
übersprungene Schichten und Konflikte zum Aufklappen und zeigt Pausenhinweise wie bei
Einzelschichten. Während Vorschau und Übernahme sind die Eingaben gesperrt. „Zurück zur
Eingabe“ verwirft die Vorschau. Beim Anlegen prüft die API die Daten erneut und speichert
alle erzeugten Schichten zusammen. Der Kalender meldet das tatsächliche Ergebnis.

**Rückgängig** ist direkt in der Erfolgsmeldung und über **Letzte Wiederholungen** im
Kalenderkopf verfügbar. Dort stehen die letzten fünf Läufe mit Zeitraum, ursprünglicher
Anzahl und Anzahl noch vorhandener Schichten. Rückgängig löscht die unveränderten Schichten
des Laufs. Eine tatsächliche Änderung, auch nur der Notiz oder des Datums, markiert die
Schicht dauerhaft und schützt sie bei der Rücknahme. Das gilt auch, wenn die ursprünglichen
Werte später wiederhergestellt werden. Die Rückmeldung nennt die erhaltenen Schichten.
Bis diese Rückmeldung vorliegt, sind alle Rücknahme-Schaltflächen gesperrt.
Bereits einzeln gelöschte Schichten werden bei der Rücknahme übergangen.

### Zuschlagsprofile (umgesetzt mit TASK-059)

Unter **Mitarbeiter › Zuschlagsprofile** legst du ein Profil an. Der Vorschlag umfasst Nacht
20–6 Uhr, erhöhte Nacht 0–4 Uhr bei Beginn vor Mitternacht, Sonntag und beide Feiertagsarten.
Prüfe die Regeln und bestätige das Speichern. Im **Vertragsstand** wählst du das Profil je
Person und ab welchem Datum es gilt. Neuere Regelstände wirken ab ihrem Datum. Alte
Regelstände bleiben im Profil sichtbar. Ein Profil mit einem Vertragsverweis lässt sich
erst löschen, wenn alle Verweise gelöst sind.

Arbeitet jemand ohne wirksames Zuschlagsprofil in einer Schicht mehr als zwei Stunden
zwischen 22 und 5 Uhr, erscheint der Prüfhinweis zum Ausgleich für Nachtarbeit. Bei einer
vertraglich gezahlten 40-%-Regel für 0–4 Uhr und Schichtbeginn nach oder um 0 Uhr weist die
Ansicht auf die teilweise Steuerfreiheit hin. Für Urlaub oder Feiertage ohne geplante
Arbeit entstehen keine Zuschläge.

### Sachbezüge (umgesetzt mit TASK-060)

Im Vertragsstand wählst du Frühstück, Mittag- und Abendessen und erfasst bei Bedarf den
monatlichen Gutschein oder sonstigen Sachbezug. Setz die Bestätigung, sobald der Steuerberater
die Bedingungen geprüft hat. Die App weist beim Speichern darauf hin, wenn zur gleichen Zeit
der Stundensatz sinkt und der Sachbezug eingeführt oder erhöht wird.

**Stunden & Lohn** zeigt Verpflegung und Gutschein für den ganzen Monat in der Spalte
**Sachbezug**. Öffne die Stunden einer Person, um eine **Monatsabweichung** einzutragen,
zu bearbeiten oder zu löschen. So bleiben Person, Monat und berechneter Wert beim Bearbeiten
sichtbar. Ein leeres Feld verwendet den berechneten Wert. Trag `0` ein, wenn im Monat nichts
gewährt wurde. Die Minijob-Prüfung berücksichtigt beitragspflichtige Sachbezüge. Bei offener
Steuerfreiheit zeigt sie beide Varianten. Die Rechenregeln stehen in der
[Personalsteuerung](personalsteuerung.md#54-sachbezug-verpflegung-amtlicher-wert-und-gutschein-50--freigrenze).

### Stundenmeldung für den Steuerberater (umgesetzt mit TASK-076)

Im Reiter „Stunden & Lohn“ öffnet „Stundenmeldung“ die Monatsvorschau über alle Bereiche.
Sie zeigt Arbeitsstunden nach Pause und Zuschlagsfenster, Frühstück im Vertragsstand und
Urlaubs- bzw. Abwesenheitstage. Beschäftigte ohne geplante Schichten sind entsprechend
gekennzeichnet. Bei Nachtschichten zählen die Minuten in dem Monat, in dem sie liegen.
An Tagen mit Arbeitsminuten zählt die Schicht. Die Vorschau weist auf gleichzeitig
eingetragenen Urlaub oder „abwesend“ hin.

Der Inhaber bestätigt die geprüfte Fassung. Bei geänderten Schichten oder Meldungswerten
erscheint „geändert seit Bestätigung“. Die Vorschau bietet Druck/PDF und CSV und prüft
beim CSV-Download die gezeigte Fassung. Datenquelle und Regeln
stehen unter [Personalsteuerung › 8.5](personalsteuerung.md#85-monatliche-stundenmeldung-an-den-steuerberater-umgesetzt-mit-task-076).

### Lohnschätzung je Person und Monat (TASK-065)

Die Lohn-API verwendet dieselbe Personenauswahl wie **Stunden & Lohn**. Sie bewertet
geplante Normalstunden und bezahlte Abwesenheit mit dem jeweiligen Tagessatz. Überstunden
erscheinen gesondert. Pro Person und Monat gilt Auszahlung als Vorgabe. Bei gewähltem
Freizeitausgleich weist die Schätzung die zusätzlichen Minuten als Zeitguthaben aus.

Für den laufenden Monat liefert die API den Stand bis heute und die Planung für den ganzen
Monat. Brutto, Netto, Auszahlung und Arbeitgeberkosten werden separat ausgewiesen. Offene
Beträge bleiben sichtbar, auch in den Summen. Die Werte kommen aus
`lohn-monat.core.js`. Die [Rechenregeln](personalsteuerung.md#5-lohnmodell) und die
[API](../api/dienstplan.md#lohnschätzung-je-person-und-monat-task-065) beschreiben den
Aufbau. Die Lohnansicht im Reiter „Stunden & Lohn“ zeigt diese API-Werte (TASK-066).

### Abgleich Plan, Abrechnung und Ist (TASK-071)

Unter **Stunden & Lohn → Abgleich** (`?sicht=abgleich`) stehen die drei Auszahlungsbeträge je
Person und Lohnmonat. Bestätige eine Gegenseite für künftige Zuordnungen oder ordne eine einzelne
Buchung einer Person und einem Lohnmonat zu. Nachzahlungen lassen sich einem früheren Monat
zuordnen. Über **Bar oder anders ausgezahlt** erfasst du Betrag, Datum und optional einen Vermerk.
Fehlt jede zugeordnete Auszahlung, zeigt die Zeile **Auszahlung fehlt**. Der Vergleich
Abrechnung ↔ Ist bleibt offen. Plan ↔ Abrechnung wird geprüft, sobald beide Beträge vorliegen.
Bei unvollständiger Bankabdeckung bleiben bereits bekannte Auszahlungen sichtbar.

Darunter stehen die Sozialversicherung mit Erstattungen und die Lohnsteuer mit dem je Jahr
einstellbaren Anmeldungszeitraum. Abweichungen lassen sich mit einem Vermerk als geklärt markieren.
Die Jahresübersicht zeigt die Auszahlungen und die Buchungen der Berufsgenossenschaft. Alle
Lohndaten sind nur in der persönlichen Inhabersitzung verfügbar. Die Zeitfenster und Schwellen
stehen im [Konzept Personalsteuerung](personalsteuerung.md#8-abgleich-plan--abrechnung--bank-umgesetzt-mit-task-071).

### Lohn-Detail und Lohnvorschau (TASK-067)

Der Personenname in der Lohnansicht öffnet das Detail für den gewählten Monat.
Das Detail zeigt die Schätzung für den ganzen Monat, ihre Rechenposten und Prüfungen sowie die
Vertragsstände, die im Monat galten. Die vier Hauptbeträge der erfassten Abrechnung stehen zum
Vergleich daneben. „Lohnvorschau drucken“ öffnet den Druckdialog mit einem eigenen A4-Dokument
für die Schätzung. Auch der Druck weist offene Beträge mit Grund und den verwendeten Stand der
Lohnparameter aus. Bei offener Aufteilung zeigen Detail und Druck bekannte gemeinsame
Bruttoposten. Bezahlte Abwesenheit mit gebrochenen Minuten erscheint in Dezimalminuten.
Direkt bei der Auszahlung steht, dass sonstige Abzüge unberücksichtigt bleiben.
Beides steht dem Inhaber mit persönlicher Anmeldung zur Verfügung.
[Konzept und Druckregeln](personalsteuerung.md#72-person-im-detail)

### Brutto-Netto-Rechner für Gehaltsgespräche (TASK-068)

**Stunden & Lohn › Brutto-Netto-Rechner** öffnet `/admin/dienstplan/stunden/rechner` für
den ausgewählten Monat. Der Reiter bleibt markiert. Der Rechner steht Inhabern mit
persönlicher Anmeldung zur Verfügung. Er zeigt beim Vergleich die bestätigte Beschäftigungsart
der gewählten Person und kennzeichnet eigene Steuerannahmen. Grundbrutto, Netto,
Auszahlung und Arbeitgeberkosten werden separat gezeigt. Der Rechner erzeugt keine
gespeicherten Daten und keinen Audit-Eintrag. Rechenregeln und offene Parameter stehen
in [Personalsteuerung › 6.4](personalsteuerung.md#64-brutto--netto-umgesetzt-mit-task-068),
die Felder in der [API](../api/dienstplan.md#brutto-netto-rechner-task-068).

### Lohnszenarien (TASK-069)

Im Brutto-Netto-Rechner öffnet der Reiter **Szenario** den Vergleich für eine Person oder
für alle Personen mit Grundlohn. Änderungen werden als Chips hinzugefügt und entfernt.
Die Basis folgt der Lohnschätzung für den ganzen Monat. Bei verwertbarem Abschluss
gilt Ist, andernfalls Plan. Geänderte Wochenstunden rechnen nach dem Soll und
gewichten die Zuschlagsminuten aus dem Plan.
Der Vergleich zeigt Brutto, Netto, Auszahlung sowie Arbeitgeberkosten je Monat und
hochgerechnet auf zwölf gleiche Monate. Hinweise zu Mindestlohn, Beschäftigungsgrenzen
und Sachbezug stehen beim Ergebnis.

Die Berechnung setzt eine persönliche Inhabersitzung voraus und bleibt ohne
Speichervorgang und Audit. „Als Vertragsstand übernehmen“ öffnet bei einem
Personenszenario mit Vertragsänderungen den Dialog **Neuer Stand** mit diesen Feldern.
Datum und Werte sind vor dem Speichern änderbar. Bei einem belegten Datum zeigt der
Dialog den vorhandenen Stand an und bietet die Korrektur zur ausdrücklichen Auswahl
an. Globale Grundlohnsätze und Steuer- und SV-Merkmale haben eigene Eingabemasken. Die Modellregeln stehen im
[Konzept zur Personalsteuerung](personalsteuerung.md#74-bruttonetto-rechner-und-szenarien).

## Oberfläche

Unter **Büro › Dienstplan** stehen die Reiter **Plan · Stunden & Lohn · Mitarbeiter**.

- **Plan** (`/admin/dienstplan`): Ansicht, Zeitraum und Bereich stehen in der URL
  (`?woche=JJJJ-MM-TT`, `?ansicht=monat&monat=JJJJ-MM`, `?ansicht=jahr&jahr=JJJJ`, `&bereich=`).
  Beim Ansichtswechsel bleibt man im Zeitraum (mit heute, sonst nach dem Donnerstag der Woche wie
  bei der Kalenderwoche). Über dem Kalender steht **eine Leiste** (TASK-092): Pfeile mit dem
  Zeitraum als Titel dazwischen („KW 51“, darunter „14.12. – 20.12.2026“; „Dezember 2026“;
  „2026“), in der Woche ein Kalender-Symbol mit Datumsfeld („Anzeigen“ springt in die Woche des Tags),
  „Heute“, die Ansicht (Woche · Monat · Jahr) und der Bereich. Selten Gebrauchtes steht hinter
  **„Mehr“**: Schichtvorlagen, Schichten wiederholen, Letzte Wiederholungen. Der Bedienhinweis
  („Leere Zelle antippen …“) steht hinter dem (i) daneben, nicht dauerhaft. Zu „Stunden & Lohn“
  führt nur der Reiter (mit Monat und Bereich). Breit steht die Leiste in einer Zeile, schmal
  bricht der Bereich in eine zweite.
- **Wer ist da** (TASK-090, Darstellung TASK-092): eine Kopfzeile mit Zusammenfassung („2 da,
  davon 1 in Pause“), Stand und Aktualisieren; darunter wer da ist (Punkt gefüllt = da, Ring =
  Pause; „seit 05:02 · 3:41 h“ bzw. „Pause seit 09:30“). Sitzungen, die ungewöhnlich lange offen
  sind („Gehen vergessen?“ der API), stehen getrennt in einer gelben Gruppe **„Ausstempeln
  fehlt“** mit „eingestempelt seit Fr 11.12., 05:13“ statt einer langen Dauer - sie zählen nicht
  als „da“. Ohne Anwesende bleibt die Karte eine Zeile.
  - **Pausenhinweise:** Gibt es im angezeigten Zeitraum und Bereich Schichten mit zu kurzer
    Pause, steht über Woche und Monat ihre Zahl („2 Schichten mit zu kurzer Pause“), daneben
    erklärt (i) die Regel. Die Meldung lautet z. B. „Mehr als 6 h Arbeit: mindestens 30 min
    Pause (§ 4 ArbZG). Geplant: 0 min.“ Die betroffenen
    Schichten tragen ein Warnzeichen und „Pause zu kurz“. Schicht- und Vorlagendialog zeigen
    den Hinweis schon beim Ändern der Eingaben und lassen das Speichern zu.
  - **Woche (Standard):** Zeilen = Mitarbeitende nach Bereich (Verkauf zuerst), Spalten Mo-So.
    Schichten mit Uhrzeit, Abwesenheiten als Balken (genehmigt gefüllt, geplant gestrichelt).
    Ruhetag, Feiertag und Schließtage des Kalenders sind hinterlegt und benannt, eine
    Sonderöffnung steht mit Namen im Kopf; offene Tage zeigen im Kopf ihre
    **Öffnungszeit** („05:30–13:30“). Darunter steht die Zeile **„Besetzung Verkauf“** (nur bei
    „Alle“ oder „Verkauf“): je Tag ein schmaler Zeitstrahl (besetzt gefüllt, Lücke schraffiert),
    darunter ein kurzer Status (TASK-092): „besetzt“ mit Häkchen, rot mit Warnzeichen „Lücke“ /
    „2 Lücken“ und „Pause offen“, sonst „nichts geplant“. Der volle Text („unbesetzt
    05:30–06:00“, bis Ladenschluss „ab 12:00 unbesetzt“, „Pause von Vera nicht abgedeckt“, bei
    einem leeren Fenster „Pause von Vera: mehr als 12 h Arbeit, so nicht planbar“) steht beim
    Zeigen als Hinweis, für Screenreader und im Druck. Antippen eines Tags oder „Details“ (per
    Tastatur nur „Details“) blendet für alle Tage den vollen Text, die Namen und ihre Zeiten ein (Kurzname, bei gleichem Vornamen der volle Name),
    dazu „Pause außerhalb der Öffnungszeit möglich“, wenn eine Schließzeit für die Pause reicht,
    und mögliche Vertretungen („Pause von Vera: Bernd 10:00-12:00“).
    Das (i) neben der Zeilenüberschrift erklärt die Prüfung des Pausenfensters.
    Im Druck stehen die Details auch bei eingeklappter Anzeige. Eine Woche ganz ohne Schichten
    im Verkauf zeigt „nichts geplant“.
    Ganz rechts stehen die **Stunden** knapp als Zahlen (TASK-092): „32:30 / 38:00“ (Plan / Soll)
    und darunter die **Differenz mit Vorzeichen** farbig („−5:30“ zu wenig geplant, „+4:30“ zu
    viel). Ohne Wochenstunden steht „–“ als Soll, bei „Inhaber (unbezahlt)“ ohne Wochenstunden nur
    der Plan; Screenreader hören den vollen Satz („Plan 32:30 h · Soll 38:00 h · −5:30 h“). Passt
    die Woche mit der Stundenspalte nicht in die Breite (Tablet hochkant), stehen die Stunden
    unter dem Namen. Ein Ruhetag ohne Einträge bekommt nur eine schmale Spalte. Personen ohne
    Schicht und ohne Abwesenheit in der Woche stehen je Bereich in einer Zeile („6 Personen ohne
    Eintrag diese Woche: …“, auch im Druck); „Einblenden“ zeigt ihre Zeilen. Leere Zelle
    antippen → Schicht oder Abwesenheit
    anlegen (alle Bereiche); Eintrag antippen → bearbeiten oder löschen. Das „+“ in einer Zelle mit
    Einträgen bietet dasselbe an wie der Monat (an einem Abwesenheitstag keine zweite Abwesenheit;
    bleibt nichts anzulegen, fehlt das „+“).
  - **Monat:** dieselbe Zeilenlogik, Tage als schmale Spalten (Gantt-artig). Abwesenheit als
    durchgehender Balken mit Kürzel (U/F/A, geplant gestrichelt), Schicht als Punkt in der Farbe
    der Person, geschlossene Tage hinterlegt und im Kopf mit „×“, halbe Tage (24./31.12.) mit „½“
    markiert; eine Sonderöffnung bekommt im Kopf kein Zeichen (Name im Tooltip und darunter). Die Namen der Feiertage, Schließtage („Geschlossen · Notiz (×)“), Sonderöffnungen
    („… (offen)“) und halben Tage stehen zusätzlich unter der Tabelle - Touch kennt keinen Tooltip. Ein Tag einer Person öffnet
    **dieselben Dialoge wie die Woche**: leerer Tag → Schicht oder Abwesenheit anlegen; Tag mit
    Einträgen → Menü mit jedem Eintrag zum Bearbeiten, dazu „Schicht anlegen“ (aktive Personen,
    alle Bereiche) und „Abwesenheit eintragen“ (nur ohne Abwesenheit an dem Tag). Gibt es nur eine Möglichkeit, öffnet gleich der Dialog. Das Datum im Kopf öffnet
    die Woche dieses Tages. Ganz rechts die **Stunden des Monats** wie in der Woche (Plan, Soll,
    Differenz).
  - **Jahr:** je Person zwölf Monate mit den Abwesenheiten als Balken an ihrer Stelle im Monat,
    daneben das Urlaubskonto des Jahres aus `GET /api/dienstplan/balance?year` (Rest, genehmigt -
    auch noch Kommendes, daher nicht „genommen“ -, geplant, „verfallen“ wenn am 31.03. Übertrag
    übrig blieb; ohne Anspruch Rest „offen“ und „Anspruch offen“). Monat im Kopf antippen →
    Monatsansicht; Monat einer Person mit Abwesenheiten antippen → bearbeiten (eine: gleich der
    Dialog, mehrere: Menü); leerer Monat → Abwesenheit ab dem Ersten eintragen. Konnte das Konto
    nicht geladen werden, steht „nicht geladen“ in der Spalte und ein Hinweis in ihrem Kopf - keine
    eigene Meldung über der Seite. Am Handy steht der Rest zusätzlich unter dem Namen, weil die
    Kontospalte ganz rechts liegt. Das Jahr reicht von 2000 bis 2100 (so weit rechnet die API das
    Konto); ein anderes `?jahr=` zeigt das laufende Jahr.
  - **Wochenrichtwert:** Unter dem Wochenraster lädt „KW … in Zahlen (Richtwert)“ beim
    Aufklappen Plan, Soll, Differenz und geschätzte Überstundenbezahlung für die Woche. Die
    Kennzahlen und die Liste folgen dem Bereichsfilter der API. Die Liste enthält auch Personen,
    die nur wegen Einträgen in einer anderen Woche desselben Monats in der Antwort stehen.
  - **Woche am Handy** (unter 600 px, TASK-092): statt der Tabelle Tag für Tag. Oben die sieben
    Tage zum Antippen (rot markiert, wo der Verkauf eine Lücke hat; vorgewählt heute, an einem
    geschlossenen Tag der nächste offene), darunter Öffnungszeit, die Besetzung im vollen Text und
    je Bereich, wer an dem Tag eingeteilt oder abwesend ist (mit den Stunden der Woche und „+“).
    Wer an dem Tag nichts hat, steht als Name zum Antippen darunter - ein Tipp legt Schicht oder
    Abwesenheit an; an einem geschlossenen Tag ohne Einträge erst nach „Trotzdem eintragen“.
  - **Stundendetails:** Der Reiter „Stunden & Lohn“ übernimmt den Monat und den ausgewählten Bereich. Für die Woche zählt der Monat ihres Donnerstags.
    Ein Tipp auf die Stundenzelle lädt die Details der Person in einer Schublade. Sie zeigt den
    Monat mit Abzügen vom Soll, Lohnkosten und Minijob-Grenze, in der Woche zusätzlich den
    Wochenrichtwert für die Person und die Summe im Bereich. Der Kalender bleibt bei einem
    Ladefehler nutzbar.
  - **Meldungen** („Schicht angelegt.“, Fehler beim Löschen) gehören zum Zeitraum und verschwinden
    beim Blättern oder Ansichtswechsel. Höchstens zwei stehen über dem Kalender: ein Fehler ersetzt
    die Erfolgsmeldung, und ein Ladefehler beim Nachladen zeigt sich nur, solange kein Fehler einer
    Aktion dasteht.
  - Farbe ist nie der einzige Träger: Kürzel, Text und eine Legende stehen dabei.
- **Stunden & Lohn** (`/admin/dienstplan/stunden?monat=JJJJ-MM&bereich=…&sicht=stunden|lohn`): Monatswechsel mit
  Pfeilen und „Heute“, Bereich wie im Plan. Bei fehlendem oder ungültigem Monat gilt das Datum
  der Box. Der Reiter „Plan“ führt mit demselben Monat und Bereich in die Monatsansicht.
  Die Ansicht **Stunden** ist vorausgewählt. Oben stehen dort bis zu vier Kennzahlen für den Monat („bis heute (…) · wird bezahlt“,
  Überstunden netto, geschätzte Lohnkosten, ganzer Monat geplant) und Hinweise zur Minijob-Grenze.
  Je Person stehen Stundenlohn, Plan, Soll, Differenz, geschätzte Überstundenbezahlung und
  Lohnkosten in eigenen Spalten. Die Spaltenköpfe nennen den Zeitraum („bis heute (…)“,
  „ganzer Monat“ oder „geplant“). Im laufenden Monat stehen Plan, Soll und Lohnkosten des
  ganzen Monats zusätzlich beschriftet in der letzten Spalte neben Hinweisen für Minijobs.
  Bei schmalem Inhalt stehen die Werte beschriftet auf Karten. Fehlende Werte stehen als „offen“.
  Über **„Abrechnung erfassen“** trägt der Inhaber die Zahlen vom Gehaltszettel des
  Steuerberaters je Person und Monat ein (TASK-070). Der Reiter zeigt den Erfassungsstand
  und die erfassten Monate des Jahres. Der Dialog zeigt Prüfhinweise und ein Audit-Protokoll
  und führt am Handy schrittweise durch die Personen. Die Eingabe erfolgt von Hand.
  Der Name öffnet die Schublade mit Rechenwegen und dem Link zum Profil.
  Werte und Summen kommen aus `GET /api/dienstplan/hours`. (i)-Knöpfe und „So rechnet die App“
  erklären die Regeln aus `src/lib/dienstplanInfo.ts`. Die Minijob-Grenze kommt aus der Antwort.
  In der Ansicht **Lohn** kommen Zeilen, Summen, Untergrenzen und Prüfungen aus
  `GET /api/dienstplan/lohn`. Der Bereichsfilter gilt für die gesamte Schätzung. Der laufende
  Monat beginnt mit „Bis heute“ und lässt sich auf „Ganzer Monat geplant“ umschalten.
  Das Journal zeigt offene Werte mit Erklärung und bekannte Untergrenzen als „mind.“.
  Auf breiten Bildschirmen bleibt der Name beim horizontalen Scrollen stehen. Auf dem Handy
  lassen sich zu Brutto, Netto und Arbeitgeberkosten die weiteren Werte je Person aufklappen.
- **Mitarbeiter** (`/admin/dienstplan/mitarbeiter`): Liste (aktiv / ausgeschieden / alle),
  Mitarbeiter anlegen, Grundlohn und Stufen mit Verlauf pflegen, Fairness-Liste prüfen.
- **`/admin/dienstplan/mitarbeiter/[id]` - Profil:** Stammdaten (mit **Beschäftigung** und
  **Stundenlohn**, ohne: „offen“), Urlaubskonto des Jahres (Anspruch, Übertrag, genehmigt, geplant,
  verfallen, Rest), Anspruch je Jahr, Abwesenheiten des Jahres, **Stunden** des laufenden Monats
  (bis heute und ganzer Monat: Plan, Soll, Differenz; Überstunden-Bezahlung netto im Monat;
  Lohnkosten; bei Minijob die Grenze) und der laufenden Woche (Richtwert), kommende Schichten.
  Beschäftigung und eigenen Lohn änderst du unter „Bearbeiten“. Im Vertragsstand stehen
  zusätzlich das Lohnmodell und die Stufe zur Wahl. Der Reiter
  „Mitarbeiter“ bleibt markiert. „Alle Mitarbeiter“ führt zurück zur Liste.
- **Handy und Tablet:** Monat und Jahr (und die Woche ab 600 px, wenn sie nicht hineinpasst)
  scrollen waagrecht, die Namensspalte bleibt stehen.
  Namen dürfen in Woche und Monat umbrechen. Alle eigenen klickbaren Flächen (Name als Link aufs
  Profil, Einträge und Stunden im Raster, Tageszellen im Monat, Monatsköpfe und Monate im Jahr, Farbfelder, Vorlagen-Chips im Schichtdialog) sind auf
  Touch-Geräten mindestens 44 px groß (`TOUCH_MEDIA`).
  Leere Zellen der Woche und leere Monate im Jahr zeigen dort das „+“ immer (gedämpft) - Touch
  kennt kein Hover.
- **Daten nur aus der API:** Woche, Monat und Jahr laden `GET /api/dienstplan?from&to`
  (Mitarbeiter, Schichten, Abwesenheiten, `days[]` mit Feiertagsname, Ruhetag, Gewicht,
  Öffnungszeit, „Verkauf besetzt“ und Besetzung, `hours[]` mit Plan und Soll je Person), das Jahr
  zusätzlich das Konto, Woche und Monat zusätzlich `GET /api/dienstplan/hours` (Stunden und
  Überstunden). Kein FullCalendar (`resource-timegrid` ist
  ein kostenpflichtiges Plugin) und kein `date-fns`: eigene MUI-Tabellen auf dem Layout-Kit.

## Tests

API: `tests/unit/vacationCore.test.js` (auch Öffnungszeiten, Besetzung, Stunden, Überstunden,
Monat bis heute, Verrechnung, Lohnkosten, Minijob-Grenze),
`tests/integration/dienstplan.test.ts`. Landing: `src/config/openingHours.spec.ts`. Verwaltung:
`src/lib/dienstplanCalendar.spec.ts`, `src/lib/dienstplanApi.spec.ts`,
`src/app/admin/dienstplan/**/*.spec.tsx`. Lokaler Seed mit erfundenen Personen:
`seedDienstplan` in `.claude/skills/setup-dev/scripts/lib/seed-next.mjs`.
