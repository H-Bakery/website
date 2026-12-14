# Dienstplan und Urlaub (TASK-042)

Roadmap §6 M5 candidate, originally out of the pilot (D11); now im Pilot für den Inhaber
freigegeben (Entscheidung 2026-11-08). The owner plans who works when (shifts, every area since
the owner's decision of 2026-11-08 - before: Verkauf only), who is away (urlaub / frei /
abwesend), sees the opening hours with the Verkauf coverage per day and the planned hours per
person next to the contractual target, and keeps a vacation account per person and year. Task and decisions:
`.mc/tasks/done/TASK-042-dienstplan-urlaub-mitarbeiterprofile.md` (section "Entscheidungen").

Code in `apps/bakery-api/`: rules and formulas **once** in `src/services/vacation.core.js`
(dependency-free, `tests/unit/vacationCore.test.js`), the weekly opening hours **once** in
`src/services/opening-hours.core.js` (the landing page keeps a copy, checked by
`apps/bakery-landing/src/config/openingHours.spec.ts`); DB, validation, transaction and audit in
`src/services/dienstplan.service.ts`; routes in `src/routes/dienstplan.routes.ts`
(`createDienstplanRouter(options)`, mounted by `app.ts` below the session guard); integration
tests `tests/integration/dienstplan.test.ts`.

**Access:** `inhaber` from a **personal session** only (`requireRole('inhaber')` +
`requirePersonalSession` on the whole router) - staff data is not opened by a PIN at a station.
Other roles 403 `forbidden`, a PIN session 403 `personal_session_required`, no session 401.

**Personal data stays in the box's SQLite** (D13) - never in hq. No phone, address, IBAN, tax id
or health data (there is no "krank"); this repo, its tests and the setup-dev seed use invented
people only.

| Endpoint                                                         | Answer (`{ success, data }`, writes may add `warnings`)                                                                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/dienstplan?from=&to=`                                  | Kalender mit `{ from, to, today, closedWeekdays, employees[], substitutes[], shifts[], absences[], days[], hours[] }`                                  |
| `GET /api/dienstplan/employees`                                  | all employees (incl. deactivated), Verkauf first, then Backstube, Fahrer, Büro; by name                                                                |
| `POST /api/dienstplan/employees`                                 | `{ displayName, area, color?, employmentType?, weeklyHours?, hourlyWageCents?, entryDate?, exitDate?, userId?, note? }` → 201 mit erstem Vertragsstand |
| `GET /api/dienstplan/employees/:id?year=`                        | profile: `{ employee, year, entitlements[], balance, absences[] (of the year), upcomingShifts[] (≤ 20), hours, closedWeekdays }`                       |
| `PATCH /api/dienstplan/employees/:id`                            | Felder wie beim Anlegen sowie `active`, `validFrom` und `correction`. `active: false` deaktiviert die Person.                                          |
| `GET /api/dienstplan/employees/:id/tax-profiles`                 | Steuer- und SV-Merkmale aufsteigend nach `validFrom`                                                                                                   |
| `PUT /api/dienstplan/employees/:id/tax-profiles/:validFrom`      | Stand anlegen (201) oder vollständig ersetzen (200)                                                                                                    |
| `DELETE /api/dienstplan/employees/:id/tax-profiles/:validFrom`   | Stand löschen (200)                                                                                                                                    |
| `GET /api/dienstplan/employees/:id/contracts`                    | Vertragsstände aufsteigend nach `validFrom`                                                                                                            |
| `POST /api/dienstplan/employees/:id/contracts`                   | Vertragsstand anlegen → 201                                                                                                                            |
| `PATCH /api/dienstplan/employees/:id/contracts/:contractId`      | Vertragsstand ändern → 200                                                                                                                             |
| `DELETE /api/dienstplan/employees/:id/contracts/:contractId`     | Vertragsstand löschen → 200 mit `{ id, deleted: true }`                                                                                                |
| `GET /api/dienstplan/employees/:id/entitlements`                 | `[{ employeeId, year, entitlementDays, carryoverDays }]`, newest year first                                                                            |
| `PUT /api/dienstplan/employees/:id/entitlements/:year`           | `{ entitlementDays?, carryoverDays? }` (number 0-365 or `null` = offen); upsert of that year's row                                                     |
| `GET/POST /api/dienstplan/shift-templates`, `PATCH/DELETE …/:id` | `{ id, name, startTime, endTime, breakMinutes }`                                                                                                       |
| `GET /api/dienstplan/shifts?from=&to=[&employeeId=]`             | `[{ id, employeeId, date, startTime, endTime, breakMinutes, minutes, breakWarning, endsNextDay, endDate, note }]` (nach Startdatum)                    |
| `POST /api/dienstplan/shifts`, `PATCH/DELETE …/:id`              | `{ employeeId, date, startTime?, endTime?, breakMinutes?, templateId?, note? }` - times from the template unless given                                 |
| `GET /api/dienstplan/absences?from=&to=[&employeeId=]`           | overlapping the range: `[{ id, employeeId, type, status, startDate, endDate, halfDay, days, note }]`                                                   |
| `POST /api/dienstplan/absences`, `PATCH/DELETE …/:id`            | `{ employeeId, type, status?, startDate, endDate?, halfDay?, note? }` - `status` default `geplant`, `endDate` default `startDate`                      |
| `GET /api/dienstplan/balance?year=[&employeeId=]`                | one balance, or a list of all employees employed in that year (`+ displayName, area, active`)                                                          |
| `GET /api/dienstplan/hours?week=\|month=[&area=]`                | `{ today, area, periods: { week \| null, month }, closedWeekdays, employees[], rows[], totals }` - hours and estimated overtime pay                    |
| `GET /api/dienstplan/zeiterfassung/status`                       | TASK-073: `{ status, error, message, lastAttemptAt, lastSuccessAt, failingSince, coverage, unmatchedPersons }` - see below                             |
| `GET /api/dienstplan/zeiterfassung/anwesend`                     | TASK-090: „Wer ist da“ - open sessions right now, `stand`, `stale` - see below                                                                         |
| `GET /api/dienstplan/ist?monat=JJJJ-MM`                          | TASK-073: actual work sessions per employee and day from the Zeiterfassung, `no-data` without config/data - see below                                  |

The profile's `hours` is `{ week, month, minijobYearForecast }`: the current week (Mon-Sun) as `plannedHours` (below)
plus `pay` (`overtimePay`), and the current month (Berlin today) as `monthHours` (through today,
whole month in `full`, wage costs, Minijob check), independent of `year`.

`/hours`: `week=JJJJ-MM-TT` (any day) → that week and the month of its Thursday (`weekMonth`, ISO
week rule); `month=JJJJ-MM` → only the month (`periods.week: null`). Exactly one of them, years
2000-2100 (else 400 `invalid_period`); `area` one of the areas or `alle` (else 400 `invalid_area`)
filters rows and totals. Employees as in the calendar (active + inactive with entries in the
range). Each row `{ employeeId, hourlyWageCents, week?, month, minijobYearForecast }`: `week` = `plannedHours` + `pay`
(indicative only), `month` = `monthHours` (below); `totals.week|month` from `hoursOverview`. The
service passes `today` (`this.today()`, the box's date) into the core.

In the profile each absence also carries `daysInYear`: its vacation days inside the shown year
(the part the balance counts), next to `days` for the whole range - they differ for an absence
across New Year.

Ranges (`from`/`to`) are required, `from ≤ to`, at most 366 days (400 `invalid_range`). `year`
defaults to the current year (Berlin), 2000-2100 (400 `invalid_year`).

## Pausenhinweise (TASK-077)

Jede Schicht in `GET /api/dienstplan` (`data.shifts[]`) und in den Antworten auf
`POST /api/dienstplan/shifts` und `PATCH /api/dienstplan/shifts/:id` (`data`) enthält
`breakWarning`. Dasselbe Feld erscheint in der Schichtliste und im Mitarbeiterprofil.
`null` bedeutet, dass die Pausendauer ausreicht. Bei zu kurzer Pause lautet der Hinweis
`{ code: 'break_too_short', message, workMinutes, breakMinutes, requiredMinutes }` mit
deutscher Meldung. Beim Anlegen und Ändern steht der Hinweis zusätzlich im bestehenden
`warnings[]` neben `data`. Speichern bleibt möglich.

`breakCheck` in `vacation.core.js` verwendet die Arbeitsminuten nach Abzug der Pause für die
gesamte Schicht, auch über Mitternacht. Bei mehr als 6 bis einschließlich 9 Stunden sind
30 Minuten Pause nötig, bei mehr als 9 Stunden 45 Minuten. Der Schicht- und der Vorlagendialog
nutzen denselben Kern für die Live-Vorschau gültiger Zeiten. [§ 4 ArbZG](https://www.gesetze-im-internet.de/arbzg/__4.html)

## Wochenmuster und Wiederholungsläufe (TASK-084)

Die drei Endpunkte unter `/api/dienstplan` erfordern eine persönliche Sitzung mit
der Rolle `inhaber`. Andere Rollen und PIN-Sitzungen erhalten HTTP 403.

**`POST /shifts/repeat`** akzeptiert `from` und `to` als inklusive Startdaten
(`JJJJ-MM-TT`, höchstens 26 Wochen) und genau eine der beiden Quellen:

- `pattern: [{ employeeId, weekdays, startTime, endTime, breakMinutes? }]`.
  `weekdays` enthält ISO-Wochentage von 1 (Montag) bis 7 (Sonntag).
  Die Pause ist standardmäßig 0 Minuten. Zeiten aus einer Schichtvorlage werden
  vom Dialog als Uhrzeiten und Pause gesendet.
- `sourceWeek` ist ein Datum in der Quellwoche (Mo–So). Die API liest die Schichten
  nach deren Startdatum. `employeeIds` filtert optional nach Personen, `area` nach
  einem Bereich. Bei beiden Angaben müssen beide Bedingungen passen. Schichtnotizen
  werden beim Ableiten des Musters ausgelassen.

Mit `dryRun: true` liefert die API HTTP 200 und das Ergebnis eines Lese-Snapshots.
Ohne `dryRun` oder mit `false` berechnet sie das Ergebnis auf dem aktuellen Stand in
einer Schreibtransaktion neu. Lauf, Schichten und Audit werden gemeinsam gespeichert
(HTTP 201). Ergibt die neue Prüfung keine anzulegenden Schichten, antwortet der
Endpunkt mit HTTP 200 ohne Lauf oder Audit. Die Antwort enthält in `data` folgende Felder.

- `batchId`, die ID des gespeicherten Laufs oder `null`.
- `create[]` mit `employeeId`, `date`, `startTime`, `endTime`, `breakMinutes`,
  `minutes`, `endsNextDay`, `endDate` und `breakWarning` wie bei einer Einzelschicht.
  Gespeicherte Einträge enthalten zusätzlich `id` und `note: null`.
- `skipped[]` mit Startdatum, Person, Uhrzeiten, Pause und `reasonDate` für das
  maßgebliche Datum. `reason` ist `nicht_beschaeftigt` (inaktiv oder außerhalb der
  Beschäftigung), `geschlossen` oder `sondertag` (beide mit `detail` aus `dayInfo`)
  oder `abwesend` (mit `halfDay`). Geprüft werden in dieser Reihenfolge
  Beschäftigung, Tagestyp und Abwesenheit. Ein Teigtag gilt als Sondertag.
- `conflicts[]` mit Startdatum, Person, Uhrzeiten und Pause der zu wiederholenden
  Schicht sowie `existingShiftId`, `existingShiftDate` und `existingShiftTimes`
  für die kollidierende Bestandsschicht. Die Bestandsschicht bleibt erhalten.

**Abweichung von der ursprünglichen TASK-084-Beschreibung.** Ende vor Beginn
bedeutet Ende am Folgetag (TASK-075). Die API prüft Schließ- und Sondertage nach
`shiftMainDate` und Abwesenheit sowie Beschäftigung an jedem Tag mit Arbeitsminuten.
Überschneidungen werden mit `shiftsOverlap` auch jenseits der Tagesgrenze geprüft.
Überschneidungen innerhalb des Wochenmusters, einschließlich Sonntag auf Montag,
liefern HTTP 400 `repeat_pattern_overlap` mit den betroffenen Zeilen. So hat keine
Musterzeile vom Platz in der Liste abhängig Vorrang. Ungültige Uhrzeiten, gleicher
Beginn und gleiches Ende oder eine ungültige Pause liefern die Fehler von
`checkShiftTimes` (`invalid_time`, `same_start_end`, `invalid_break`).
Ein ungültiger oder zu langer Zeitraum liefert HTTP 400 `invalid_range`.

**`GET /shift-batches`** liefert die letzten fünf Läufe, neueste zuerst, mit
`{ id, from, to, count, remainingCount, undone }`. `remainingCount` zählt alle
noch verknüpften Schichten, einschließlich der erhaltenen Änderungen.

**`DELETE /shift-batches/:id`** antwortet mit `{ id, deletedCount, kept[] }`.
`kept[]` nennt die erhaltenen geänderten Schichten mit ID, Person und Anzeigename,
Startdatum, Zeiten und Pausenhinweis. Eine unbekannte ID liefert
HTTP 404 `shift_batch_not_found`. Bereits einzeln gelöschte Schichten zählen nicht
mit. Weitere Rücknahmen desselben Laufs löschen nichts und erzeugen keinen neuen
Audit-Eintrag.

Die additive Migration `20270620000000-dienstplan-shift-batches.js` legt
`shift_batches` mit Erstellungszeit, Ersteller, angefragtem Zeitraum, ursprünglicher
Anzahl und Rücknahmezeit an. `shifts.batch_id` ist nullable und indiziert. Bei jeder
tatsächlichen Änderung einer verknüpften Schicht setzt die API in derselben
Transaktion `shifts.batch_edited`. Das Merkmal bleibt beim Zurückändern bestehen
und schützt auch eine auf ein anderes Datum oder eine andere Person verschobene
Schicht. Ein PATCH ohne Änderung setzt es nicht. Rücknahme, Markierung des Laufs
und Audit erfolgen in einer Transaktion. Das Audit für `shift_batch` enthält
„Wochenmuster übernommen: …“ mit Anzahl und Zeitraum bzw. „Wiederholung rückgängig:
…“ mit Anzahl. Anzeigenamen und Notizen erscheinen darin nicht.

## Steuer- und SV-Merkmale (TASK-064)

Die Merkmalsrouten erfordern eine persönliche Inhabersitzung und liefern
`Cache-Control: no-store`. Ohne Sitzung antwortet die API mit 401, an der PIN-Station und für
andere Rollen mit 403. Die Request-Logging-Middleware überspringt diese Routen. Auch
Datenbankfehler werden ohne Merkmalswerte protokolliert. Die Stände liegen ausschließlich in der
SQLite der Box. Mitarbeiterliste, Kalender und Profilstammdaten enthalten keine Stände. Das
Profil lädt seinen Verlauf separat.

Die Minijob-Prüfung in `GET /api/dienstplan/hours` und in
`GET /api/dienstplan/employees/:id` enthält `otherMinijobCents` sowie die daraus berechneten
Monatsbeträge und den Spielraum. Beide Antworten erfordern eine persönliche Inhabersitzung
und liefern `Cache-Control: no-store`. Alle übrigen Steuer- und SV-Merkmale sind nur über die
Merkmals-API abrufbar.

`PUT` legt für das Datum `validFrom` im Format JJJJ-MM-TT einen Stand an oder ersetzt ihn. Das
Datum muss in der Beschäftigung liegen. Mit `?neu=1` legt `PUT` den Stand nur an. Ist das Datum
bereits belegt, bleibt der vorhandene Stand erhalten und die API liefert 409 `tax_profile_exists`.
Der Body ist ein JSON-Objekt mit optionalen Feldern.
Fehlende Felder und `null` lassen die Angabe offen. `GET` und `PUT` geben pro Stand
`employeeId`, `validFrom` und die folgenden Felder zurück.

| Feld                                                            | Zulässige Werte                                                          |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `taxClass`                                                      | ganze Zahl von 1 bis 6                                                   |
| `factor`                                                        | 0,001 bis 0,999, höchstens drei Nachkommastellen, nur bei Steuerklasse 4 |
| `childAllowances`                                               | 0 bis 10 in 0,5-Schritten                                                |
| `healthInsurance`                                               | `gesetzlich` oder `privat`                                               |
| `kvAdditionalRate`                                              | 0 bis 5 Prozent, höchstens zwei Nachkommastellen                         |
| `pvChildrenUnder25`                                             | ganze Zahl von 0 bis 10                                                  |
| `churchTax`, `pvChildless`, `rvExemptMinijob`, `minijobFlatTax` | `true` oder `false`                                                      |
| `monthlyAllowanceCents`, `otherMinijobCents`                    | ganze Cent von 0 bis 10.000.000                                          |

Ungültige Eingaben liefern 400 `validation_failed`, ein Datum außerhalb der Beschäftigung 400
`valid_from_outside_employment`. Liegt nach Änderung der Beschäftigungsdaten ein Stand
außerhalb, liefert der Personen-PATCH 409 `tax_profiles_outside_employment`.
`DELETE` gibt `{ validFrom, deleted: true }` zurück. Eine fehlende Person oder ein fehlender
Stand beim Löschen ergibt 404 (`employee_not_found` bzw. `tax_profile_not_found`).

Migration `20270713000000-steuer-sv-merkmale.js` legt `employee_tax_profiles` ohne Startdaten an.
Der Primärschlüssel besteht aus `employee_id` und `valid_from`. Beim Löschen einer Person durch
die Datenbank greift `ON DELETE CASCADE`.

## Minijob-Jahresprognose (TASK-079)

`GET /api/dienstplan/hours` liefert `rows[].minijobYearForecast` für das Kalenderjahr des
abgefragten Monats. Bei einer Wochenabfrage gilt das Jahr des Donnerstags. Im Profil
(`GET /api/dienstplan/employees/:id`) steht die Prognose des laufenden Kalenderjahrs (Berlin)
in `hours.minijobYearForecast`. Beide Routen sind nur mit persönlicher Inhabersitzung zugänglich
und antworten mit `Cache-Control: no-store`.

Die Prognose ist `null`, wenn an keinem beschäftigten Tag des Jahres ein Minijob-Stand gilt.
Andernfalls enthält sie folgende Felder.

| Feld                     | Inhalt                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `year`                   | Kalenderjahr                                                                                                             |
| `months[]`               | Gewertete Monate in Reihenfolge, je `{ month, source, earningsCents, otherMinijobCents, status }`                        |
| `totalCents`             | Summe der Monatsverdienste einschließlich des bekannten anderen Verdiensts. `null`, wenn ein gewerteter Monat offen ist. |
| `limitCents`             | Zwölffache Monatsgrenze aus den Lohnparametern. `null`, wenn die Grenze fehlt.                                           |
| `overLimit`              | Ob der Jahresverdienst die Jahresgrenze überschreitet. `null`, wenn Verdienst oder Grenze offen ist.                     |
| `monthsOver`             | Anzahl der Monate mit bekannter Überschreitung der Monatsgrenze                                                          |
| `otherMinijobTotalCents` | Summe der angegebenen anderen Monatsverdienste. `null`, wenn jede Angabe fehlt.                                          |

`month` ist `JJJJ-MM`. Die Quelle `ist-plan` steht für Schichten an Minijob-Tagen eines
vergangenen Monats, `plan` für die übrige Schichtplanung, `vertrag` für die tageweise
Vertragsprognose ohne Minijob-Schichten ab dem laufenden Monat. Fehlen in einem vergangenen
Monat Minijob-Schichten, lautet die Quelle `plan` mit `openReason: 'no-shifts'`. Fehlt an
einem Beschäftigungstag der Vertragsstand, liefert die API für den Monat
`openReason: 'no-contract'`. In beiden Fällen sind Monats- und Jahressumme offen.
`earningsCents` entspricht bei Minijob-Schichten dem Wert `full.checks.minijob.totalCents`
der Lohnschätzung, einschließlich bezahlter Abwesenheiten, Feiertagslohn und Überstundenwahl.
`earningsCents` enthält den bekannten anderen Minijob bereits. Dessen Betrag bleibt bei
fehlender Angabe als `otherMinijobCents: null` sichtbar. Der Monatsstatus lautet `ok` oder `over`, bei
offenem Verdienst `offen` und bei bekanntem Verdienst ohne Grenzwert `no-config`.

## Vertragsstände (TASK-056)

Mitarbeiterliste, Profil, Kalender und Stundenübersicht liefern `weeklyHours`,
`employmentType`, `hourlyWageCents` und `contractValidFrom` aus dem heute gültigen Stand
(Box-Datum in Europa/Berlin). Ohne gültigen Stand sind die vier Felder `null`. Das Urlaubskonto
verwendet Ein- und Austrittsdaten.

Ein Stand enthält `id`, `employeeId`, `validFrom`, `validTo`, `current`, `employmentType`,
`weeklyHours`, `hourlyWageCents`, `wageMode`, `responsibilityLevelId`, `employmentConfirmed`
und `minimumWage` (Prüfung am Datum `validFrom`). `validTo` ist der
Tag vor dem nächsten Stand oder `null`, `current` kennzeichnet den am Box-Datum gültigen Stand.
Die Vertragsrouten brauchen eine persönliche Inhabersitzung und liefern
`Cache-Control: no-store`.

In `GET /api/dienstplan/hours` enthält jede Zeile unter `month.contractChange`
entweder `{ hours: boolean, wage: boolean, type: boolean, dates: string[] }` oder
`null`. Die Flags stehen für Änderungen der Wochenstunden, des Stundenlohns und
der Beschäftigungsart. `dates` enthält die Änderungsdaten (JJJJ-MM-TT, aufsteigend)
im ganzen angefragten Monat. Die API vergleicht jeden beginnenden Stand mit dem
Stand des Vortags, auch am Monatsersten. Der erste Stand und Änderungen allein
an der Bestätigung zählen dabei nicht.

- **Person anlegen.** Person und erster Stand entstehen in einer Transaktion. Der erste Stand
  gilt ab Eintritt oder, ohne Eintrittsdatum, ab heute.
- **Person bearbeiten.** Geänderte Vertragswerte brauchen `validFrom` oder `correction: true`.
  Ohne Datum und bei einer Korrektur werden die Felder mit dem heute gültigen Stand
  verglichen. `correction: true` bearbeitet diesen Stand direkt. Bei einer datierten Änderung
  gilt der Stand am angegebenen Datum als Vergleich und Vorlage. Fehlt er, zählen alle
  mitgesendeten Felder als Änderungen. Ausgelassene Felder bleiben offen oder erhalten den
  Standardwert. Ein vorhandener Stand genau an diesem Datum wird aktualisiert.
- **Ein- und Austritt ändern.** Ein späterer Eintritt verschiebt den ersten Stand bei Bedarf
  auf das Eintrittsdatum; ein früherer Eintritt nimmt den ersten Stand mit, wenn er am alten
  Eintritt begann. Der nächste Stand muss danach liegen. Ein neuer Austritt muss
  mindestens bis zum Datum des letzten Standes nach der Verschiebung reichen. Bestehende Schichten und
  Abwesenheiten müssen weiterhin vollständig in der Beschäftigungszeit liegen.
- **Vertragsstand anlegen oder bearbeiten.** `validFrom` (JJJJ-MM-TT) ist beim Anlegen
  erforderlich. `employmentType` ist `vollzeit`, `teilzeit`, `midijob`, `minijob`, `aushilfe`,
  `mitinhaber` oder `null`. `mitinhaber` heißt „Inhaber (unbezahlt)“ (Gesellschafter, nicht die
  Benutzerrolle `inhaber`): Die API speichert dann `hourlyWageCents: null`,
  `wageMode: individuell`, keine Stufe, kein Zuschlagsprofil, keine Mahlzeiten, keinen Sachbezug
  und `employmentConfirmed: false` - mitgesendete Werte dafür werden ignoriert. Das gilt auch beim
  Anlegen einer Person und im Personen-PATCH. `weeklyHours` liegt zwischen 0 und 60, mit zwei
  Dezimalstellen gespeichert.
  `hourlyWageCents` ist eine ganze Zahl zwischen 1 und 99999. Die beiden Zahlenfelder
  akzeptieren auch Zahlen als Text mit Dezimalpunkt. `null` bedeutet jeweils „offen“.
  `employmentConfirmed` ist ein Boolean und beim Anlegen standardmäßig `false`.
  Ändert sich die Beschäftigungsart ohne mitgesendete Bestätigung, wird sie auf `false`
  gesetzt. `true` bei offener Beschäftigungsart ergibt HTTP 400 (`validation_failed`). Das gilt
  auch für datierte Änderungen und Korrekturen im Personen-PATCH.
  Vorgabe für `wageMode` ist `individuell`. Für `grundlohn` speichert die API
  `hourlyWageCents: null` und ignoriert den mitgesendeten eigenen Betrag.
  `responsibilityLevelId` ist eine vorhandene Stufen-ID oder `null`. Eine unbekannte Stufe
  ergibt HTTP 400 `unknown_responsibility_level`. Beim Bearbeiten sind alle Eingabefelder
  optional. Die API akzeptiert auch `wage_mode`, `hourly_wage_cents` und `responsibility_level_id`
  als alternative Feldnamen für Schreibzugriffe auf Verträge und Personen.
- **Warnungen.** Rückt beim Verschieben oder Löschen eines Standes der erste Stand nach hinten
  und liegen davor Schichten, gelingt die Änderung mit
  `warnings: [{ code: 'shifts_before_first_contract', message }]`.

| HTTP | Fehlercode                      | Bedeutung                                                    |
| ---- | ------------------------------- | ------------------------------------------------------------ |
| 400  | `validation_failed`             | Ungültige Eingabefelder                                      |
| 400  | `valid_from_required`           | Vertragsänderung im Personen-PATCH braucht ein Datum         |
| 400  | `valid_from_outside_employment` | Gültigkeitsdatum liegt außerhalb der Beschäftigungszeit      |
| 404  | `employee_not_found`            | Person fehlt                                                 |
| 404  | `contract_not_found`            | Vertragsstand fehlt oder gehört einer anderen Person         |
| 409  | `contract_exists`               | Für Person und Datum gibt es schon einen Stand               |
| 409  | `last_contract`                 | Der einzige Stand kann nicht gelöscht werden                 |
| 409  | `contract_conflict`             | Späterer Eintritt erreicht oder überschreitet den Folgestand |
| 409  | `contracts_after_exit`          | Ein Stand beginnt nach dem neuen Austritt                    |
| 409  | `no_current_contract`           | Für eine Korrektur fehlt ein heute gültiger Stand            |

Der Rechenkern erhält `employee.contracts` als Liste. Eine leere Liste ist eine offene
Historie. Ohne diese Eingabe gelten die bisherigen Einzelfelder für Aufrufer des Kerns.
Das Soll nimmt je gewichtetem Tag mit verbleibendem Soll die Wochenstunden des Tages.
Fehlen dafür Stand oder Wochenstunden, gilt `targetMinutes: null` mit `status: 'no-target'`.
Eine Schicht ohne Vertrag am Schichtdatum lässt Soll, Differenz und Überstunden ebenfalls
offen, auch an einem Ruhetag oder vollständig angerechneten Abwesenheitstag.
Lohnkosten verwenden je Schicht den Lohn des Schichtdatums und runden die Summe auf Cent.
Fehlt ein Satz, bleibt der Betrag für die Person offen (`no-wage`). Bei gemischten Sätzen
steht bei den Lohnkosten `hourlyWageCents: null` neben dem berechneten Gesamtbetrag.
Die geschätzte Überstundenbezahlung verwendet den Lohn am Monatsletzten (als Wochenrichtwert
den Lohn am Sonntag). `pay.wageChangedInMonth: true` kennzeichnet einen Wechsel im Monat.
Die Minijob-Prüfung läuft, sobald an einem beschäftigten Tag des Monats ein Minijob-Stand
gilt. Für die Monatsgrenze zählen Schichtlohn, anteilige Monatszulage und
beitragspflichtige Zuschläge und Sachbezüge mit Minijob-Stand.

Die additive Migration `20270420000000-employee-contracts.js` legt `employee_contracts`
mit eindeutigem Index je Person und `valid_from` an. Sie übernimmt die drei bisherigen
Vertragswerte einschließlich `NULL` für Personen ohne Stand. Mit Eintritt zählt das früheste
Datum aus Eintritt, erster Schicht und erster Abwesenheit. Ohne Eintritt zählt das früheste
Datum aus erster Schicht, erster Abwesenheit und dem Berliner Kalendertag der Erstellung.
Datumsanker müssen dem Format JJJJ-MM-TT entsprechen. Fehlen alle, gilt der Berliner
Migrationstag. Der Beginn liegt spätestens am Austritt. So behält jede vorhandene Schicht
ihren Lohnsatz. Beim Schreiben eines Vertragsstands oder beim Anlegen einer Person werden die
alten Spalten als Spiegel des heutigen Stands aktualisiert. Beim Datumswechsel kann der
Spiegel bis zum nächsten Schreibvorgang veraltet sein. Beim Rückbau bleibt nur der heute
in Berlin gültige Stand erhalten. Fehlt er, werden die alten Vertragswerte auf `NULL` gesetzt.

## Grundlohn und Verantwortungsstufen (TASK-058)

Alle Routen unter `/api/dienstplan` erfordern eine persönliche Inhabersitzung
und antworten mit `Cache-Control: no-store`. Ohne Sitzung folgt 401, für andere
Rollen und an der PIN-Station 403.

| Methode und Pfad relativ zu `/api/dienstplan`                                             | Eingabe oder Antwort                                                                                                         |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /wage-rates`                                                                         | Liste `{ id, validFrom, hourlyCents, minimumWage }`, aufsteigend nach Datum                                                  |
| `POST /wage-rates`, `PATCH /wage-rates/:id`                                               | `{ validFrom, hourlyCents }`                                                                                                 |
| `DELETE /wage-rates/:id`                                                                  | `{ id, deleted: true }`                                                                                                      |
| `GET /responsibility-levels`                                                              | Liste `{ id, name, versions }`. Jede Version enthält `{ id, responsibilityLevelId, validFrom, centsPerHour, centsPerMonth }` |
| `POST /responsibility-levels`, `PATCH /responsibility-levels/:id`                         | `{ name }` (bis 80 Zeichen)                                                                                                  |
| `DELETE /responsibility-levels/:id`                                                       | `{ id, deleted: true }` (einschließlich Zulagenverlauf)                                                                      |
| `POST /responsibility-levels/:id/rates`, `PATCH /responsibility-levels/:id/rates/:rateId` | `{ validFrom, centsPerHour, centsPerMonth }`. Genau ein Betrag, das andere Feld ist leer (`null`)                            |
| `DELETE /responsibility-levels/:id/rates/:rateId`                                         | `{ id, deleted: true }`                                                                                                      |

Beim Anlegen gilt HTTP 201, beim Lesen, Ändern und Löschen 200. PATCH für einen Satz übernimmt
ausgelassene Felder. Beim Wechsel der Zulagenart setzt der Aufrufer den vorherigen Betrag
ausdrücklich auf `null`. `validFrom` ist ein Kalendertag im Format JJJJ-MM-TT, beim Grundlohn
global eindeutig und bei Zulagen je Stufe eindeutig. Beträge sind positive ganze Cent,
je Stunde bis 99999 und je Monat bis 9999999. Ungültige oder doppelte Eingaben ergeben
400 `validation_failed`. Fehlende Ressourcen ergeben 404. Ein Vertragsstand mit Bezug
zur Stufe verhindert deren Löschung mit 409 `responsibility_level_in_use`.

Die Stammdaten liefern `wageComparison` für das Box-Datum mit `hourlyRateCents`,
`differenceCents`, `wageMode`, `responsibilityLevelId` und `minimumWage`. Der Abstand ist
der effektive Stundensatz abzüglich des allgemeinen Grundlohns. Ein fehlender Satz oder
Vergleich bleibt `null`. `hourlyWageCents` in den Stammdaten und Vertragsständen ist der
gespeicherte eigene Lohn.

`minimumWage` enthält `{ status, limitCents, warning }`. Mögliche Status sind `ok`, `below`,
`no-wage` und `no-config` (kein Wert für das Jahr). `warning` ist bei einem Lohn unter der
Grenze `{ code: 'below_minimum_wage', message }`, sonst `null`. Die Prüfung verwendet den
Basislohn vor Zulagen. Der Schreibzugriff gelingt mit dem Prüfhinweis in `warnings`.
Die Stundenübersicht liefert zusätzlich in `week` und `month` jeweils
`minimumWageWarnings` mit dem ersten betroffenen Datum je Jahr. Für den gewählten Monat
kennzeichnet `minimumWageConfigured`, ob ein gesetzlicher Jahreswert hinterlegt ist.

Die Stundenberechnungen erhalten Grundlohntabelle und Stufenverlauf vom Dienstplan-Service.
`lohn.core.js` bestimmt den tagesgültigen Satz und die Monatszulage. `wageCost.full` und
`wageCost.toDate` führen eine anteilige Monatszulage bei positivem Betrag als
`monthlyAllowanceCents`. Sie ist in den Lohnkosten enthalten. Pro Kalendertag zählt der
Anteil der Monatszulage, der durch Beschäftigung, Vertragsstand und Zulagenverlauf gedeckt
ist. Die Summe wird auf Cent gerundet. Bei einem geplanten Arbeitsabschnitt ohne gültigen
Stundensatz bleiben die Gesamtkosten offen.

`GET /hours` berücksichtigt ausgeschiedene Personen mit Monatszulage auch ohne
Schicht oder Abwesenheit. Beim Deaktivieren mit einer seit Monatsbeginn anfallenden
oder künftigen Monatszulage ist das Austrittsdatum erforderlich (400
`exit_date_required`). Das gilt auch beim Anlegen einer bereits ausgeschiedenen Person. Bei ausgeschiedenen Altfällen ohne Austritt ist
`monthlyAllowanceCents: null` ab dem Monat nach der protokollierten Deaktivierung
das Signal für einen offenen Betrag. Ohne Audit-Zeitpunkt gilt es für alle
betroffenen Monate. Die Gesamtkosten der Person sind dann ebenfalls offen, die
Minijob-Prüfung meldet bei hinterlegter Grenze `no-exit`.

Die additive Migration `20270710000000-grundlohn-stufen.js` legt `wage_rates`,
`responsibility_levels`, `responsibility_level_rates` und den optionalen Fremdschlüssel
`employee_contracts.responsibility_level_id` an. Ihr Rückbau entfernt diese Daten und
setzt Grundlohn-Verträge auf `individuell` mit offenem Stundenlohn. Bestehende eigene Löhne
bleiben beim Rückbau erhalten.

## Zuschlagsprofile und Planprognose (TASK-059)

Die Routen erfordern eine persönliche Inhabersitzung und antworten mit
`Cache-Control: no-store`. Ohne Sitzung folgt 401, für andere Rollen und PIN-Sitzungen 403.

| Methode und Pfad relativ zu `/api/dienstplan`           | Eingabe oder Antwort                                                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `GET /surcharge-profiles`                               | Liste der Profile `{ id, name, rules }` mit vollständigem Regelverlauf                                              |
| `GET /surcharge-profiles/:id`                           | Ein Profil mit Regelverlauf                                                                                         |
| `GET /surcharge-profiles/proposal?validFrom=JJJJ-MM-TT` | `{ validFrom, status, rules }`. Datum standardmäßig Box-Datum, `rules: null` bei `status: 'no-config'`              |
| `POST /surcharge-profiles`                              | `{ name, rules }` mit mindestens einer Regel, HTTP 201                                                              |
| `PATCH /surcharge-profiles/:id`                         | Optional `name` und neue `rules`. Jede neue Regel gilt ab einem Datum nach dem letzten vorhandenen Regelstand.      |
| `DELETE /surcharge-profiles/:id`                        | Profil samt Regelverlauf löschen, `{ id, deleted: true }`. Mit Vertragsverweis HTTP 409 `surcharge_profile_in_use`. |

Eine Regel enthält `{ kind, fromTime, toTime, percent, validFrom, requiresStartBeforeMidnight }`.
Ausgaben enthalten zusätzlich `id` und `profileId`. `kind` ist `nacht`, `nacht_0_4`,
`sonntag`, `feiertag` oder `feiertag_hoch`. Die Zeitgrenzen sind `HH:MM` oder leer. Sobald
eine Grenze leer ist oder beide Grenzen gleich sind, gilt ein ganztägiges Fenster.
`percent` ist eine Zahl von 0 bis 999,99 mit höchstens zwei Nachkommastellen.
`validFrom` ist ein Kalendertag (`JJJJ-MM-TT`). Je Profil, Art und Datum ist eine Regel
möglich. `requiresStartBeforeMidnight` ist standardmäßig `false`.
Ungültige Eingaben ergeben HTTP 400 mit `error` und deutscher `message`. Fehlende Profile
ergeben HTTP 404. Der Audit-Eintrag für ein Profil enthält Aktion und ID ohne Regelwerte.

Die Vertragsendpunkte akzeptieren `surchargeProfileId` bzw. `surcharge_profile_id`. Mit
`null` löst der Inhaber die Zuordnung. Ohne Feld behält ein bearbeiteter Vertragsstand seinen
bisherigen Wert. Ein unbekanntes Profil ergibt HTTP 400 `unknown_surcharge_profile`.

`GET /hours` ergänzt je Beschäftigtem `rows[].month.surcharges` für den ganzen Monat.
Die Prognose (`projected: true`) zählt ausschließlich Plan-Schichten nach Kalendertag und
zieht die mittige Pause ab. `minutes` enthält dieselben Bucket-Schlüssel wie § 4 des
Zeiterfassungsvertrags:

- `estg_night_25`, `estg_night_40`
- `estg_sunday_50`, `estg_holiday_125`, `estg_holiday_150`
- `arbzg_night` als Prüfhinweis, unabhängig von Profil und Jahresparametern

`ruleMinutes` zählt separat die Minuten mit bezahltem Satz je vertraglicher Regelart.
Die Geldposten in Cent heißen `contractualCents`, `taxFreeCents`, `svFreeCents`,
`taxableCents` und `svLiableCents`. Jeder Posten wird separat gerundet. Bei
`contractStatus: 'no-profile'` oder `'no-wage'` sind betroffene Werte `null`. Fehlen
die Jahresparameter, bleiben die steuerlichen Minuten und die Steuer- und SV-Posten
`null` mit `taxStatus: 'no-config'`. `hourlyOnly: true` kennzeichnet Zuschläge, für
die bei fehlenden Wochenstunden der Stundensatz allein verwendet wurde. `warnings`
liefert Prüfhinweise mit `code`, `date`, `shiftId` und deutscher `message`.

Die Minijob-Prüfung rechnet nur den beitragspflichtigen Zuschlag der Minuten mit
Minijob-Vertrag zum geplanten Monatsverdienst. Tage ohne Zuschlagsprofil tragen keinen Zuschlag
bei (0, nicht offen). Sind die Zuschläge offen (Stundensatz oder § 3b-Parameter fehlen), gilt bei
hinterlegter Jahresgrenze und bekanntem Grundverdienst `minijob.status: 'no-surcharges'`
mit `plannedCostCents: null`. Das zählt zu `totals.month.minijob.openCount`.
Die geschätzten Lohnkosten (`wageCost`) enthalten weiterhin Stundenlohn und Monatszulage.

Die Berechnung und die eigenständig nutzbaren Plan-Buckets stehen in `lohn.core.js`.
Die additive Migration `20270711000000-zuschlagsregeln.js` ergänzt die beiden Profiltabellen
und `employee_contracts.surcharge_profile_id`. Bestehende Vertragsstände starten mit `null`.

## Sachbezüge (TASK-060)

Die Vertragsstand-Routen lesen und schreiben `meals: { breakfast, lunch, dinner }`
(Booleans), `benefitCents`, `benefitKind` (`gutschein` oder `sonstiges`) und
`benefitConfirmed` (Boolean). Die Betrags-, Art- und Bestätigungsfelder akzeptieren auch
`benefit_cents`, `benefit_kind` und `benefit_confirmed` als Eingabe. PATCH übernimmt
fehlende Felder und erlaubt einzelne Mahlzeiten zu ändern. `meals: null` löscht die Auswahl.
`benefitCents: null` entfernt den Gutschein mit Art und Bestätigung. Andernfalls braucht
jeder Betrag eine Art. Eine Änderung an Betrag oder Art setzt die ausgelassene Bestätigung
zurück. Beträge sind nicht negative ganze Cent. Ungültige Eingaben ergeben HTTP 400 mit
`error` und deutscher `message`. Eine mögliche Gehaltsumwandlung erscheint nach dem
Speichern in `warnings` und am Vertragsstand in `benefitWarnings` (`salary_conversion`).

| Methode und Pfad relativ zu `/api/dienstplan`    | Eingabe oder Antwort                                                                                                                                                                                |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUT /employees/:id/benefit-overrides/:month`    | Ersetzt die Monatsabweichung durch `{ mealCents, benefitCents }` und gibt sie zurück. Mindestens ein Betrag, auch `0`, ist erforderlich. `null` und ausgelassene Felder verwenden den Vertragswert. |
| `DELETE /employees/:id/benefit-overrides/:month` | Löscht die Abweichung und antwortet mit `data: null`. Wiederholtes Löschen führt zur gleichen Antwort.                                                                                              |

Der Monat folgt dem Format `JJJJ-MM` (2000–2100). Fehlende Personen ergeben HTTP 404.
Die Routen erfordern eine persönliche Inhabersitzung und antworten mit `Cache-Control: no-store`.
Das Audit für `employee_benefit_override` speichert die Mitarbeiter-ID als `entityId` und
nur `{ month }` in `data`. Wiederholte Anfragen mit denselben Werten erzeugen keinen Eintrag.

`GET /hours` liefert je Person `rows[].month.benefits` und `benefitOverride` (`null` ohne
Abweichung). Das Profil liefert dieselben Felder für den aktuellen Monat in `hours.month`.

- `benefits.meal` und `benefits.benefit` enthalten `amountCents` und die Beiträge zu
  Gesamtbrutto (`grossCents`), steuerpflichtigem Brutto (`taxableCents`), SV-Brutto
  (`svLiableCents`), Minijob-Verdienst (`minijobCents`) und Auszahlungskürzung
  (`payoutDeductionCents`). Offene Beiträge sind `null`.
- Status der Verpflegung sind `ok`, `no-config` bei fehlendem amtlichem Wert und `no-exit`
  bei offenem Austrittsdatum. Der Rechenkern meldet Zuzahlungen und Pauschalversteuerung
  als `unsupported`.
- Der Gutschein enthält zusätzlich `kind`, `limitCents` und `warnings`. Status sind
  `none`, `free`, `taxable`, `open`, `no-config` und `no-exit`. Bei `open` liefern
  `variants.ifFree` und `variants.ifTaxable` jeweils alle fünf Beiträge.
- `benefits.minijobVoucher` kennzeichnet einen Minijob-Stand am letzten Beschäftigungstag
  oder ist `null`, wenn diese Zuordnung wegen des offenen Austrittsdatums unklar ist.
  `minijob.status: 'open-benefit'` kennzeichnet eine offene Prüfung durch Sachbezug.
  Soweit berechenbar, liefert `minijob.variants` beide Prüfungen mit `plannedCostCents`,
  `limitCents` und `overCents`. Dieser Status zählt zu `totals.month.minijob.openCount`.

Die Migration `20270712000000-sachbezug.js` ergänzt die Vertragsfelder und die Tabelle
`employee_benefit_overrides` mit einem Datensatz je Person und Monat. Bestehende Stände
starten ohne Sachbezug. Der Rückbau entfernt die neuen Felder und die Monatsabweichungen.

## Monatliche Stundenmeldung (TASK-076)

Alle drei Routen setzen eine persönliche Sitzung des Inhabers voraus. Ohne Anmeldung
gibt es 401, an der PIN-Station und für andere Rollen 403. Antworten tragen
`Cache-Control: no-store`. Ein ungültiger Monat ergibt 400 mit `error: 'invalid_month'`
und deutscher `message`. Gültig ist `JJJJ-MM` von 2000 bis 2100.

| Methode und Pfad unter `/api/dienstplan`  | Antwort                                        |
| ----------------------------------------- | ---------------------------------------------- |
| `GET /stundenmeldung?monat=JJJJ-MM`       | Neu berechnete Meldung mit Status als JSON     |
| `GET /stundenmeldung.csv?monat=JJJJ-MM`   | Download `stundenmeldung-JJJJ-MM.csv`          |
| `PUT /stundenmeldung/:month/bestaetigung` | Neu gerechnete und bestätigte Meldung als JSON |

Die JSON-Antwort enthält in `data` den Monat, `source: 'plan'`, die Quell- und Pausenhinweise,
`rows`, `columns`, `checksum`, den `status` (`open`, `confirmed`, `changed`) und die letzte
`confirmation` mit `confirmedAt`, `confirmedBy` und dem Anzeigenamen. Je Person enthalten
`minutes` und `hours` die Grundzeit (`base`) und die fünf Zuschlags-Buckets. Ohne geplante
Schichten sind beide `null`. `nightWindows` gibt die verwendeten 25-%-Fenster in Minuten
seit Mitternacht an. Ein dritter Wert `true` kennzeichnet die Bedingung „Nur bei Beginn
vor 0 Uhr“. Gleicher Beginn und Ende kennzeichnen ein ganztägiges Fenster, `null` ein
fehlendes Fenster im zugewiesenen Profil. Die Zeile enthält außerdem `breakfast`,
`vacationDays`, `absentDays`, `absenceConflicts` (Datum und Art der eingetragenen
Abwesenheit an einem Arbeitstag), `nightWorkWarning` und die formatierten `cells` in
Spaltenreihenfolge.

Der PUT kann `{ checksum }` aus der Vorschau mitsenden. Ist sie inzwischen veraltet,
antwortet die API mit 409 und `hours_report_changed`. Die Bestätigung und das Audit
werden gemeinsam gespeichert. Ein erneuter PUT mit derselben Fassung ist idempotent.
Die Migration `20270714000000-stundenmeldung.js` legt `hours_reports` mit
`month`, `confirmed_at`, `confirmed_by` und `checksum` an. Die Prüfsumme basiert auf
den ungerundeten Monatswerten, den Angaben der Vorschau und den Schichtrevisionen
in stabiler Reihenfolge. Schichten mit Arbeitsminuten in zwei Monaten fließen in
beide Prüfsummen ein. Ältere Bestätigungen können durch die Umstellung der
Prüfsumme einmalig als geändert erscheinen. In `audit_log.data` steht
beispielsweise „Stundenmeldung 01/2027 bestätigt“ ohne Meldungswerte. Die Anfrage-
und Antwort-Bodies werden nicht protokolliert.

Die CSV enthält einen Kopf und eine Zeile je Person, UTF-8 mit BOM und Semikolon als
Trennzeichen. Stunden und Tage haben zwei Dezimalstellen mit Dezimalkomma. Die
Spaltenreihenfolge ist Name, Grundstunden, Nacht 25 %, Nacht 40 %, Sonntag 50 %,
Feiertag 125 %, Feiertag 150 %, Sachbezug Frühstück, Urlaubstage, „Abwesend“-Tage.
Formelartige Namen werden als Text ausgegeben.

Der CSV-Aufruf kann mit `pruefsumme` die Fassung der Vorschau angeben. Bei abweichender
Prüfsumme liefert die API 409 mit `stundenmeldung_changed`. Eine ungültige Prüfsumme
ergibt 400 mit `invalid_checksum`. Ein direkter Aufruf ohne Parameter liefert die
aktuell berechnete CSV.

## Lohnschätzung je Person und Monat (TASK-065)

Für alle Routen sind eine persönliche Inhabersitzung und `Cache-Control: no-store` vorgesehen.
Erfolgsantworten stehen unter `{ success: true, data }`. Fehler enthalten `error` und eine
deutsche `message`. `monat` bzw. der Monat im Schreibpfad hat das Format `JJJJ-MM`
(Jahre 2000–2100). Fehlende oder ungültige Monate ergeben `400 invalid_period`.

| Methode und Pfad relativ zu `/api/dienstplan` | Antwort oder Wirkung                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /lohn?monat=JJJJ-MM[&area=]`             | `{ month, period: { from, to }, today, area, phase, rows, totals, istMonth, unmatchedPersons }`. Gleiche Personenauswahl wie `/hours?month=` plus ausgeschiedene Personen mit Ist-Minuten. `area` filtert Zeilen und Summen. Unbekannter Bereich ergibt `400 invalid_area`.                                                  |
| `GET /lohn/:employeeId?monat=JJJJ-MM`         | `{ month, period, today, istMonth, unmatchedPersons, ...row, days }`. Auch eine bekannte Person ohne Beschäftigung im gewählten Monat kann abgefragt werden. Unbekannte numerische ID ergibt `404 employee_not_found`.                                                                                                       |
| `PUT /lohn/:employeeId/:month/ueberstunden`   | JSON `{ mode: 'auszahlung' \| 'freizeit' }`. Antwort `{ employeeId, month, mode }`. Auszahlung ist die Vorgabe und entfernt die Monatsabweichung. Wiederholung desselben Werts erzeugt keinen weiteren Audit-Eintrag. Ein anderer Modus ergibt `400 invalid_overtime_mode`, eine unbekannte Person `404 employee_not_found`. |

Ohne Anmeldung antwortet die API mit `401`, anderen Rollen oder einem Inhaber an der
PIN-Station mit `403`. Steuer- und SV-Merkmale und interne PAP-Eingaben stehen weder in
der Übersicht noch in der Detailantwort.

### Zeile und Zeitraum

Eine Zeile hat `employeeId`, `displayName`, `area`, `estimated: true`, `phase`
(`past`, `current`, `future`), `asOf` (heute im laufenden Monat, sonst `null`),
`full` und `toDate`. `full` umfasst den ganzen Monat. `toDate` enthält im laufenden
Monat denselben Aufbau bis einschließlich heute und ist sonst `null`. Künftige Monate
zeigen die Planung einschließlich prognostizierter Mehrarbeit in `full`.

| Feld im Zeitraum                                                         | Inhalt                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `estimated`, `status`, ggf. `message`, `missing`, `assumptions`, `notes` | Schätzstatus, Schlüssel offener Angaben und Hinweise.                                                                                                                                                                       |
| `employment`                                                             | Beschäftigungsart für die Abzüge aus dem Stand am Monatsende bzw. früheren Austrittstag.                                                                                                                                    |
| `hours`                                                                  | Arbeitssoll, Plan, Differenz, Normalarbeitsminuten, geschätzte bezahlte Abwesenheit und Mehrarbeit.                                                                                                                         |
| `overtimeMode`, `overtimeCreditMinutes`, `wageChangedInMonth`            | Auszahlungswahl, Zeitguthaben bei Freizeitausgleich und Hinweis auf geänderten Satz.                                                                                                                                        |
| `hourlyRateCents`, `hourlyRateDate`                                      | Für das Lohnjournal gilt der Stundensatz am letzten bekannten Beschäftigungstag des angezeigten Zeitraums. Ist der Satz oder der Stichtag offen, sind beide Felder `null`. Der Grundlohn folgt den Tagessätzen wie bisher.  |
| `components`                                                             | `base`, `allowance`, `overtime`, `surchargeTaxFree`, `surchargeTaxable`, `mealBenefit`, `benefit` (Cent). `benefitsTotal` vereint Verpflegung und weiteren Sachbezug. Fehlt einer der beiden Werte, bleibt das Feld offen.  |
| `grossCents`, `taxGrossCents`, `svGrossCents`, `surcharges`              | Gesamtbrutto und Bemessung für Steuer und SV. Zuschläge weisen die Steuer- und SV-Anteile getrennt aus. Ein möglicher Rundungscent bei der Aufteilung des gerundeten Gesamtzuschlags steht in der steuerfreien Bruttozeile. |
| `grossMinimumCents`                                                      | Bei offenem Austritt die belegte Brutto-Untergrenze in Cent, sonst `null`. Ohne belegten Betrag bleibt auch die Untergrenze offen.                                                                                          |
| `tax`, `sv`                                                              | `tax: { status, lohnsteuer, soli, kirchensteuer }`. `sv: { status, an, ag, levies, flatTaxCents }` mit SV-Anteilen je Zweig und Seite sowie U1, U2 und Insolvenzgeldumlage.                                                 |
| `netCents`, `payoutCents`, `deductionsCents`                             | Netto nach Lohnsteuer und AN-SV. Für die Auszahlung gehen Verpflegung, Gutschein und sonstige Abzüge ab. Sonstige Abzüge werden in dieser Stufe mit 0 Cent angesetzt und als Annahme genannt.                               |
| `employerTotalCents`, `minimum`                                          | Brutto zuzüglich bekannter AG-SV, Umlagen und ggf. Minijob-Pauschsteuer. `minimum: true` kennzeichnet die Untergrenze bei offenen Arbeitgeberanteilen. Der BG-Beitrag ist nicht enthalten.                                  |
| `employerContributionsCents`                                             | Bekannte AG-SV, Umlagen und ggf. Minijob-Pauschsteuer zusammen. Bei `minimum: true` ist ein vorhandener Wert eine Untergrenze. Fehlt die Schätzung der AG-Anteile, bleibt der Wert offen.                                   |
| `checks`                                                                 | `minimumWage`, `minijob` (inklusive eines angegebenen weiteren Minijobs in der Summe), `benefitLimit`, `nightWithoutSurcharge`.                                                                                             |
| `variants`                                                               | Bei offener Steuerfreiheit des Gutscheins zwei Berechnungen unter `ifFree` und `ifTaxable`, jeweils mit Bemessungsbrutto, Abzügen, Netto, Auszahlung und Arbeitgeberkosten. Die davon abhängigen Hauptwerte sind offen.     |

In `toDate` zählen Schichten, Soll, bezahlte Abwesenheit, Zuschläge und anteilige
Monatszulage bis einschließlich heute. Verpflegung zählt mit Tageswerten bis zum
Stichtag. Ein erfasster Verpflegungswert ersetzt den berechneten Wert. Der Gutschein
ist in beiden Ansichten der Monatswert. Sobald die vertragliche Beschäftigung im
Zeitraum beginnt, gilt für die Steuerschätzung bis heute der Tages-PAP, für die SV
die anteilige Bemessungsgrenze. Maßgeblich für die Merkmale bleibt der Stichtag
am Monatsende bzw. am früheren Austritt.

Fehlt im Beschäftigungszeitraum ein Vertragsstand, bleibt die betroffene
Verpflegung oder der weitere Sachbezug offen (`missing: ['benefit-contract']`,
gegebenenfalls mit weiteren Schlüsseln). Ein erfasster Monatswert bleibt bekannt.
Ein gültiger Stand ohne Sachbezug ergibt 0 Cent.

Bei fehlendem Soll bleibt für reguläre Beschäftigungen die Aufteilung in Normalstunden und
Überstunden offen (`missing: ['target-hours']`, ggf. mit weiteren Schlüsseln).
Bei Auszahlung und durchgehend gleichem Satz kann das Brutto den Schichtlohn trotzdem
enthalten. Bei Freizeitausgleich, Satzwechsel oder ungeklärtem Tagessoll für bezahlte
Abwesenheit bleibt das Brutto offen. Kurzfristige Aushilfen ohne Soll erhalten den
Tagessatz für alle geplanten Schichtminuten.

Für `checks.nightWithoutSurcharge` zählt pro Schicht die gearbeitete Nachtzeit von 22 bis
5 Uhr einschließlich der Teile nach Mitternacht. Bei mehr als 120 Minuten meldet die
Schätzung betroffene Schichten mit `minutes` (Nachtminuten der Schicht) und
`uncoveredMinutes` (Nachtminuten im Abfragezeitraum ohne greifende Nachtregel).

`totals.full` und im laufenden Monat `totals.toDate` summieren die Felder der jeweiligen
gefilterten Zeilen. Jedes Summenfeld hat `{ value, minimum, openCount }`. `value` summiert
die bekannten Werte und ist `null`, wenn für die vorhandenen Zeilen kein Betrag belegt ist.
Die Bruttosumme übernimmt bei offenem Austritt die belegte Untergrenze. Die Sachbezugssumme
übernimmt belegte Teilbeträge aus `benefitsMinimum`.
`openCount` zählt offene Werte und Zeilen mit einer Untergrenze. `minimum: true` steht für
„mind.“.

Die Lohnansicht (TASK-066) liest nur den Übersichts-Endpunkt. Sie zeigt die gefilterten
Kennzahlen und Journalbeträge aus `totals` und `rows`. `totals` enthält auch
`components.benefitsTotal` und `employerContributionsCents`. Für den Stundensatz gibt es
keine Summe über Personen. Im laufenden Monat wechselt die Ansicht zwischen `toDate` und
`full` aus derselben Antwort.

### Detail und Druck (TASK-067)

`GET /lohn/:employeeId?monat=JJJJ-MM` ergänzt `full` für das Personen-Detail und die
Lohnvorschau. `contracts` nennt die Zeiträume im Monat mit `from`, `to`, `validFrom`,
`employmentType` und `weeklyHours`. Bei einer Vertragslücke sind die Vertragsfelder
`null`. `baseWork.rates` und `paidAbsence` zeigen Minuten je verwendetem Stundensatz.
Bezahlte Abwesenheiten können gebrochene Minuten enthalten. Detail und Druck zeigen dann
Dezimalminuten. Der Grundlohn folgt der exakten Berechnung im Kern.
Mit `baseWork.allPlanned: true` bleibt die Trennung von Normalstunden und Überstunden offen.
`overtimeRateCents` nennt den zur Auszahlung verwendeten Satz.

`components.baseAndOvertimeCents` enthält den bekannten gemeinsamen Betrag, wenn die
Aufteilung in Grundlohn und Überstunden offen bleibt. `components.surchargeUnsplitCents`
enthält den bekannten vertraglichen Zuschlag bei offener steuerlicher Aufteilung.
Die gemeinsamen Posten stehen jeweils anstelle der offenen Teilposten. Fehlt der gemeinsame
Betrag oder ist die Aufteilung bekannt, ist das jeweilige Feld `null`.

`surcharges.paidWindows` enthält die Minuten je Vertragsfenster, Prozentsatz und verwendeter
Stundenbasis. Der Stundenbasiswert in Cent kann Nachkommastellen enthalten. Die
Berechnung rundet weiterhin erst die Beträge. Die steuerlichen Zeitfenster stehen in
`surcharges.minutes`. Nacht- und Tageszuschläge können dieselben Minuten betreffen.

`parameters` liefert Kalenderjahr, Stand des hinterlegten Jahressatzes und den Text zur
Lohnsteuermethode bzw. den Grund für offene Lohnsteuer. Fehlen etwa PV-Merkmale für den PAP,
bleibt die Lohnsteuer offen. `payoutDeductions` enthält die berücksichtigten Abzüge für
Verpflegung und weiteren Sachbezug. `payoutDeductions.otherOmission` nennt direkt bei der
Auszahlung die Annahme zu den sonstigen Abzügen. `minimumWageOpen` nennt offene Teile der
Mindestlohnprüfung. Das Detail zeigt den ganzen geplanten Monat.

`statement` ist `null`, wenn für Person und Monat keine Abrechnung erfasst ist. Sonst stehen
in `statement` die vier Beträge `grossCents`, `netCents`, `payoutCents` und
`employerTotalCents`. Für die Arbeitgeberkosten zählt das Brutto zuzüglich der
ausgewiesenen Summe der Arbeitgeberanteile bzw. der vollständig erfassten Einzelposten.
Fehlende Beträge bleiben `null`. Die Antwort enthält keine Abweichungsbewertung.
Zugriff und `Cache-Control: no-store` gelten wie für die übrige Lohn-API.

### Plan und Ist (TASK-074)

Bei `source: 'ist'` stammen im Detail `surcharges.paidWindows` aus den übernommenen
Monatsminuten je Vertragsfenster (ohne Aufteilung nach Tagen); die Plan-Rechnung bleibt
unverändert.

`istMonth` enthält `status: 'abgeschlossen' | 'offen' | 'no-data'`, `coverage`,
`closedAt`, `origin: 'live' | 'snapshot' | null`, `changedAt`, `error`, `message` und
`excessiveScope`. `unmatchedPersons: { count, personIds }` nennt die Personen des Monats
ohne eindeutige Zuordnung über `personRef`. Der Hinweis gilt für alle Bereiche.

- `source: 'ist' | 'plan'` bezeichnet die Grundlage von `full`. Ein Abschluss mit fertigen
  Minuten liefert Ist, sobald die Abdeckung alle Beschäftigungstage der Person im Monat
  umfasst und keine geplante Schicht oder erfasste Sitzung die Monatsgrenze überschreitet.
  Bei `source: 'ist'` enthält `full.hours.workedMinutes` die Ist-Nettozeit. `plannedMinutes` bleibt die Planzeit und `diffMinutes` bezieht sich auf
  das Arbeitssoll der gewählten Quelle. `toDate` verwendet im laufenden Monat die Planbasis.
- `ist` liefert den Personenstand `abgeschlossen`, `vorläufig`, `offen` oder `no-data`,
  dazu `minutes`, `openSessions`, `daysWithWarnings` und `partialPeriod`. Bei Teilabdeckung
  sind auch abgeschlossene Ist-Minuten vorläufig. Eine Person ohne Vertrag in der
  Zeiterfassung hat `minutes: null`. Abwesenheit enthält ausschließlich `urlaub`, `feiertag`
  und `sonstiges_bezahlt`. Ein offener Monatsstand mit fertigen Minuten zeigt sie vorläufig.
  Ist `worked` offen, nennt `openDays` die offenen Tage, sofern geliefert.
  Gelieferte Zuschlagsminuten bleiben als vorläufige Minuten sichtbar. Im offenen Monat
  kann ein Zuschlagsfenster bereits Sitzungen von heute enthalten, während `worked` nur
  bis gestern zählt. Im Abschluss dürfen die Minuten je Fenster `worked` nicht überschreiten.
- `comparison.plan` und `comparison.ist` liefern `workedMinutes`, `nightMinutes`,
  `sundayMinutes`, `holidayMinutes` und `grossCents`. `deltaGrossCents` ist Ist minus Plan,
  sofern beide Bruttowerte vorliegen. Vorläufige Ist-Minuten erhalten noch keinen Lohnbetrag.
  Ein fehlender Bucket oder ein Fenster ohne eindeutige Entsprechung im Vertrag hält den
  betroffenen Zuschlag offen. `arbzg_night` dient als Hinweis. Bei einem abweichenden Soll
  oder Saldo zeigt `full.zeiterfassungControl` die Vergleichswerte auch im offenen Monat,
  sofern der Beschäftigungszeitraum im Monat vollständig abgedeckt ist. Im laufenden Monat
  vergleicht die Kontrolle das Soll bis gestern. Ein Saldovergleich setzt außerdem eine
  übereinstimmende Monatszuordnung voraus. Das Vertrags-Soll summiert Tageswerte einschließlich
  Feiertagen als Brüche und rundet erst die Summe. `comparison.monthBoundaryShift` markiert
  eine geplante Schicht oder erfasste Sitzung über die Monatsgrenze. Dabei bleiben Ist-Brutto
  und Bruttodifferenz offen.
- Im Detail enthält `days[]` pro Datum `planShifts: [{ time, minutes }]`,
  `status: 'ok' | 'offen' | 'no-data'`, `istMinutes` und `hasWarnings`. Die Plan-Schicht
  und die Sitzungen der Lesekopie zählen jeweils zu ihrem Starttag. Liegt der Tag außerhalb
  der gemeinsamen Abdeckung, fehlt die Sitzung oder hat die Person keine Monatssumme,
  gilt `no-data`. Bei einer unfertigen
  Sitzung gilt `offen`. In beiden Fällen sind die Netto-Minuten `null`.

Die Routen lesen Monatsstatus und -summe parallel mit dem bestehenden Client über `months:read`
und höchstens 2,5 Sekunden Zeitbudget je Abruf. Beide Antworten müssen zu Monat, Status und
Prüfsumme passen. Unbekannte Hauptversionen oder ungültige Daten führen zu HTTP 200 mit Plan
und einem Hinweis in `istMonth`. Bei einem vorübergehenden Ausfall kann ein gespeicherter
Abschluss verwendet werden. Jede gültige Antwort von Monatsstatus oder Monatssumme kann
den bisherigen Schnappschuss bei einer Wiederöffnung oder geänderter Prüfsumme sperren,
auch wenn der andere Abruf ausfällt. Die lokale Löschfrist greift beim Start, beim Lesen
und täglich in jeder Zeiterfassungskonfiguration. Die additive Migration `20270805000000-ze-month-snapshots.js`
legt `ze_month_snapshots` mit `month`, `close_hash`, `payload` und `fetched_at` an. Ein neuer
`closeHash` nach dem ersten Abschluss legt einen neuen Stand an. `changedAt` stammt vom
erneuten Abschluss in der Zeiterfassung. In `audit_log` steht der Monat und der Text
„Ist-Stand MM/JJJJ neu übernommen“. Der Schnappschuss enthält nur geprüfte Vertragsfelder
und die Abdeckung. Bei zu breitem Token werden separate Krankheitsminuten sowie der
rückrechenbare Quellsaldo entfernt. Die Markierung `excessiveScope` erhält den Hinweis zur
Token-Erneuerung auch beim Rückfall auf den Schnappschuss.

### Schätzstatus

- `ok` – Netto berechenbar. Offene Arbeitgeberanteile können die Arbeitgeberkosten
  weiterhin auf eine Untergrenze beschränken.
- `open` – einzelne Abzüge, Angaben oder die Steuerfreiheit eines Gutscheins offen. Bei
  RV-Pflicht und einem angegebenen weiteren Minijob bleiben AN-RV, Netto und Auszahlung
  offen (`missing: ['minijob-rv-mindestbemessung']`, ggf. neben weiteren Angaben).
- `no-config` – Jahresparameter oder ein erforderlicher PAP fehlen. Pauschal versteuerte Minijobs brauchen keinen PAP.
- `no-wage` – der zur Berechnung benötigte Stundenlohn fehlt.
- `no-tax-profile` – Steuer-/SV-Merkmale fehlen ganz oder die nötige Steuerklasse fehlt.
  Ohne Profil enthält `missing` den Schlüssel `tax-profile`. Das Netto bleibt
  `null`. Bei der AG-Schätzung kann der durchschnittliche KV-Zusatzbeitrag gelten.
- `no-exit` – das für die Schätzung benötigte Austrittsdatum fehlt. Ab dem Monat der
  Deaktivierung bleiben beschäftigungsabhängige Ansprüche offen. Belegte Beträge können
  als Brutto-Untergrenze in die Bruttosumme und in die Arbeitgeberkosten eingehen.
- `no-employment` – keine Beschäftigung im betrachteten Zeitraum.
- `unsupported` – etwa bei kurzfristiger Beschäftigung oder privater Krankenversicherung
  in versicherungspflichtiger Beschäftigung. Bekannte Teile wie das Brutto werden geliefert.

Der Änderungs-Audit für die Überstundenwahl speichert unter `overtime_choice` zur
Person nur einen Text wie „Überstunden 01/2027: Freizeitausgleich“. Er enthält
keine Stunden, Beiträge oder Lohnbeträge.

## Brutto-Netto-Rechner (TASK-068)

`POST /api/dienstplan/lohn/rechner` schätzt einen vollen Monat für eine persönliche
Inhabersitzung. Antworten tragen `Cache-Control: no-store`. Die API liest bei Bedarf Person,
Vertragsstand, Steuermerkmale und Zuschlagsprofil. Sie speichert nichts, erstellt keinen
Audit-Eintrag und protokolliert den Request-Body nicht.

| JSON-Feld                                          | Bedeutung                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `month`                                            | `JJJJ-MM` (2000–2100).                                                                                                                                                                                                                                                                                                                             |
| `direction` mit `grossCents` oder `targetNetCents` | `gross-to-net` erhält den Grundlohn vor Sachbezug und Nachtzuschlägen. `net-to-gross` erhält das Nettoziel einschließlich Bezügen. Beträge in ganzen Cent, zwischen 0 und 100.000 €.                                                                                                                                                               |
| `employeeId` oder `assumption`                     | Wahlweise eine ganze positive Personen-ID oder ein Objekt mit den optionalen [Steuer- und SV-Merkmalen](#steuer--und-sv-merkmale-task-064). Ohne beide bleibt Netto offen. Für bekannte Personen gilt der Stand am Monatsende bzw. am früheren Austritt.                                                                                           |
| `weeklyHours`                                      | Optional, größer als 0 bis 60, höchstens zwei Nachkommastellen. Fehlende Wochenstunden lassen den Stundensatz offen.                                                                                                                                                                                                                               |
| `benefitCents`                                     | Optionaler monatlicher Gutschein, ganze Cent bis 100.000 €. Der Rechner setzt zusätzliche, begünstigte Sachbezüge bis zur Freigrenze als steuerfrei an. Oberhalb ist der ganze Sachbezug steuer- und SV-pflichtig.                                                                                                                                 |
| `surcharges`                                       | Optional mit `profileId`, typischen Nachtstunden je Woche (`weeklyHours`) und `startTime`/`endTime` im Format `HH:MM`. Die Nachtstunden dürfen die Wochenstunden des Szenarios nicht übersteigen. Endzeit vor der Startzeit bezeichnet den Folgetag. Das Zeitfenster verteilt die Nachtstunden auf die hinterlegten Zuschlagsregeln am Monatsende. |

Ungültige Eingaben ergeben `400` mit `error` und deutscher `message`. Eine unbekannte
Person ergibt `404 employee_not_found`. Ohne Sitzung gilt `401`, mit falscher Rolle oder
an einer PIN-Station `403`. Erfolg liefert `{ success: true, data }`.
`data` enthält `estimated: true`, `month`, die gewählte `person` (mit
`confirmedEmploymentType` und `profileDate`, beide ggf. `null`), `assumptions` mit
`source` (`employee`, `assumption`, `open`) und dem ausdrücklich eingegebenen
`profile` sowie `rows`. Gespeicherte Merkmalswerte werden in der Antwort nicht mitgeliefert.
Bei einer deaktivierten Person ohne Austrittsdatum bleiben Art und Merkmale ab dem Monat
der Deaktivierung offen. Fehlt auch der Audit-Zeitpunkt, gilt das für jeden angefragten
Beschäftigungsmonat. `person.message` nennt den Grund.

`rows` enthält je eine Zeile für `minijob`, `midijob` und `versicherungspflichtig`.
Die Grenzen gelten für das beitragspflichtige Brutto. Die Minijob-Zeile verwendet
Pauschalsteuer zu Lasten des Arbeitgebers. Das gesuchte Grundbrutto ist auf 100.000 €
monatlich begrenzt. Liegt der Betrag außerhalb der Art oder lässt sich ihr Nettoziel
innerhalb ihrer eigenen Entgeltgrenzen nicht erreichen, gilt `unreachable`. Begrenzt
das technische Rechnerlimit die Suche, gilt `calculator-limit`. Bei berechenbaren
Zeilen stehen die Beträge und Hinweise wie in der Monatsschätzung, zusätzlich

- `baseGrossCents` für den Grundlohn und `hourlyCents` für den daraus ermittelten
  Stundensatz auf Basis von 13 Wochen je drei Monaten.
- `netBaseCents`, `taxFreeSurchargeCents`, `taxFreeBenefitCents` und
  `netTaxableExtrasCents` für Grundlohn-Netto, steuerfreie Teile und den übrigen
  Nettoeffekt. `netCents` enthält den Sachbezug, `payoutCents` zieht ihn ab.
- `overshootCents` ist bei Netto → Brutto das erreichte Netto minus Wunsch-Netto,
  bei offenen oder unerreichbaren Ergebnissen `null`. Liegt das Ziel unter der
  Untergrenze der Art oder führt ein Rundungssprung zu mehr als einem Cent Überschuss,
  enthält `message` den Grund.
- `marginalEmployerCents` vergleicht die Arbeitgeberkosten der angezeigten Zeile mit
  den Kosten für das kleinste Brutto, das ihr erreichtes Netto plus 100 Cent erreicht.
  Bei unerreichbarem Folge-Ziel oder offenen Arbeitgeberkosten ist die Differenz `null`.

Ohne PAP liefern die davon abhängigen Zeilen `no-config` mit deutschem Hinweis.
Für 2027 liefert der pauschal besteuerte Minijob bei vorliegenden Merkmalen Netto
und Auszahlung. Die in den Jahresparametern noch offenen Umlagen U1 und U2 machen die
Arbeitgeberkosten zur Untergrenze (`minimum: true`). Bei einem fehlenden Steuerprofil
und ohne eigene Annahmen bleiben Netto und Auszahlung `null`.

## Lohnszenario (TASK-069)

`POST /api/dienstplan/lohn/szenario` verwendet dieselben Eingaben wie die
[Monatsschätzung](#lohnschätzung-je-person-und-monat-task-065). Der Zugriff erfordert
eine persönliche Inhabersitzung. Antworten tragen `Cache-Control: no-store`. Die
Anfrage rechnet ohne Schreibzugriff oder Audit. Die Stundenquelle entspricht dem
Personendetail. Ein verwertbarer Monatsabschluss liefert Ist, andernfalls gilt Plan.
Die Route liest Live-Daten und vorhandene Schnappschüsse der Zeiterfassung. Sie
sperrt einen durch Live-Daten widerlegten Schnappschuss im Arbeitsspeicher des
API-Prozesses. Bei einem anschließenden Ausfall verwenden Szenario und Lohn-Detail
für diesen Monat den Plan. Die Sperre gilt bis zur erneuten Bestätigung durch
einen Lohnabruf oder bis zum Prozessneustart. Der Request-Body wird nicht
protokolliert.

| JSON-Feld            | Bedeutung                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `month`              | Lohnmonat als `JJJJ-MM` (2000–2100).                                                                                                                                                                                                                                                                                                                                      |
| `employeeId`         | Positive Personen-ID für ein Personenszenario. Für ein Grundlohn-Szenario für alle entfällt das Feld.                                                                                                                                                                                                                                                                     |
| `changes.contract`   | Optionale Vertragsfelder `weeklyHours`, `hourlyWageCents` (individueller Lohn), `wageMode`, `responsibilityLevelId`, `surchargeProfileId`, `employmentType`, `meals`, `benefitCents`, `benefitKind` und `benefitConfirmed`. Beträge in ganzen Cent, ohne Angabe bleibt der jeweilige Stand maßgeblich. Eine neue Beschäftigungsart gilt in der Schätzung als unbestätigt. |
| `changes.taxProfile` | Optionale Änderungen der Steuer- und SV-Merkmale. Ausgelassene Merkmale übernehmen den Stand am Monatsende bzw. am früheren Austritt. `null` setzt ein Merkmal auf offen.                                                                                                                                                                                                 |
| `changes.baseRate`   | Für alle Beschäftigten mit einem Grundlohn-Stand im Monat. Genau eines von `hourlyCents` (absolut) oder `deltaCents` (vorzeichenbehaftet). Dieses Szenario wird ohne Person, Vertrags- oder Steueränderungen angefragt.                                                                                                                                                   |

`changes: {}` ergibt für alle bekannten Beträge eine Differenz von null Cent zum
Lohn-Detail der angegebenen Person.
Ungültige Eingaben ergeben `400` mit `error` und deutscher `message`. Eine unbekannte
Person ergibt `404 employee_not_found`. Ohne Sitzung gilt `401`, ohne persönliche
Inhabersitzung `403`.

Erfolg liefert `{ success: true, data }`. Das Ergebnis enthält `estimated: true`,
`month`, `today` und bei `scope: 'person'` eine einzelne `row`. Bei
`scope: 'grundlohn'` enthält es `rows` und den Vergleich der Summen. Jede Zeile benennt
Person, Beschäftigungsart auf beiden Seiten, Stundenquelle der Basis (`baseSource`
ist `plan` oder `ist`), Arbeitsminuten, Hinweise und die Möglichkeit der
Vertragsübernahme (`canAdopt`).

`comparison.month` und `comparison.year` vergleichen jeweils `base`, `scenario` und
`delta` in den Feldern `grossCents`, `netCents`, `payoutCents` und `employerTotalCents`.
Jeder Betrag steckt in `value` und bleibt bei fehlenden Angaben `null`. `minimum: true`
kennzeichnet eine bekannte Untergrenze der Basis- oder Szenarioschätzung. `partial: true`
bei der AG-Kostendifferenz kennzeichnet die Änderung vergleichbarer bekannter Anteile,
etwa bei offenen Umlagen 2027. Die Jahreswerte sind der Monatswert mal zwölf. Bei offenem
PAP bleiben Netto und Auszahlung samt Differenz offen. Änderungen am Sachbezug
ersetzen die entsprechende Monatsabweichung in der Modellrechnung. Wird nur der
Gutscheinbetrag geändert, übernimmt die Schätzung die Sachbezugsart des Stands am
letzten Beschäftigungstag. Bei einem geänderten Betrag oder einer geänderten Art
bleibt die Steuerfreiheit offen, bis die Bestätigung ausdrücklich angegeben wird.

Konkrete, geänderte Wochenstunden lösen die Stundenmodellierung aus. Das Szenario
nutzt für diesen Fall die Sollstunden und gewichtet die Zuschlagsminuten aus dem Plan.
`weeklyHours: null` setzt das Soll auf offen und behält die Stundenquelle der Basis bei. Die Hinweise verwenden die Minijob-Prüfung auch
bei einem Wechsel der Beschäftigungsart sowie das SV-Monatsäquivalent für den
Übergangsbereich. Die Detailantwort der Monatslohn-API weist dieses Äquivalent in
`full.svMonthlyEquivalentCents` aus.

## Abrechnung des Steuerberaters (TASK-070)

Die Routen unter `/api/dienstplan/abrechnung` sind nur für `inhaber` mit persönlicher Sitzung
zugänglich. Alle Antworten tragen `Cache-Control: no-store`. Die Request-Bodies werden nicht
protokolliert.

| Route                         | Antwort in `data`                                                                                                                                                                                                                                                                 |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET …?monat=JJJJ-MM`         | `{ month, employees, months, audit }`. Je Person `{ id, displayName, employmentType, statement, checks, checkStatuses }`. `months` enthält `{ month, count }` für die erfassten Monate des gewählten Jahres. `audit` enthält die Änderungen des gewählten Monats, jüngste zuerst. |
| `PUT …/:employeeId/:month`    | Legt die Abrechnung an oder ersetzt sie vollständig mit `source: 'manuell'`. Antwort `{ statement, checks, checkStatuses, audit }`. Bei unveränderten Werten ist `audit: null`.                                                                                                   |
| `DELETE …/:employeeId/:month` | Löscht die Abrechnung. Antwort `{ stillEmployedInMonth, checks, checkStatuses, audit }` mit dem neuen Prüfstatus der leeren Abrechnung.                                                                                                                                           |

Der GET liefert Personen, deren Eintritt und Austritt den Monat einschließen oder berühren,
auch wenn sie inzwischen deaktiviert sind. Fehlende Beschäftigungsgrenzen gelten als offen.
Eine vorhandene Abrechnung nimmt die Person unabhängig vom Beschäftigungszeitraum in die Liste
auf. `employmentType` stammt aus dem Vertragsstand am Monatsende bzw. am früheren Austritt.
`statement: null` steht für eine fehlende Abrechnung.

Die PUT-Felder und Reihenfolge stammen aus `STATEMENT_FIELDS` in `lohn-abrechnung.core.js`.

| Gruppe           | Eingabefelder                                                                                                                                                                                                                                      |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stunden          | `hours` (0 bis 744, höchstens zwei Nachkommastellen)                                                                                                                                                                                               |
| Bezüge           | **`grossCents`**, `taxGrossCents`, `svGrossCents`, `taxFreeSurchargesCents`, `mealBenefitCents`, `benefitCents`                                                                                                                                    |
| Steuern          | `lohnsteuerCents`, `soliCents`, `kirchensteuerCents`                                                                                                                                                                                               |
| SV Arbeitnehmer  | `kvAnCents`, `rvAnCents`, `avAnCents`, `pvAnCents`                                                                                                                                                                                                 |
| Netto/Auszahlung | **`netCents`**, `deductionsCents`, **`payoutCents`**                                                                                                                                                                                               |
| Arbeitgeber      | `kvAgCents`, `rvAgCents`, `avAgCents`, `pvAgCents`, `leviesCents` (U1, U2, Insolvenzgeld), `flatRateCents` (nur Pauschsteuer des Minijobs; pauschale KV/RV stehen in `kvAgCents`/`rvAgCents`), `employerTotalCents` (Summe der Arbeitgeberanteile) |

Fett gesetzte Felder sind bei manueller Erfassung Pflicht. Geldbeträge sind ganze Cent bis
10.000.000. Nur `deductionsCents` sind vorzeichenbehaftet (bis −10.000.000 Cent, negativ für
Erstattungen oder Nettobezüge). Leere, fehlende oder mit `null` gesendete optionale Werte werden
als `null` gespeichert. Ausgewiesene Nullen bleiben erhalten. Die Antwort ergänzt `id`,
`employeeId`, `month`, `source`, `enteredAt` und `updatedAt`.

Ein ungültiger Monat ergibt 400 `invalid_month`. Bei Eingabefehlern liefert PUT 400
`validation_failed` mit deutscher `message` und `fieldErrors` je Feld. Bei unbekannter Person
liefert PUT 404 `employee_not_found`. Ohne vorhandene Abrechnung liefert DELETE 404
`payroll_statement_not_found`.

`checks` enthält bei Abweichungen `{ code, message, differenceCents, missing }`. Die Differenz
ist der erfasste minus der erwartete Betrag. `missing` enthält Feldnamen der leeren Einzelposten.
Die API prüft:

- `netto`: Netto gegen Gesamtbrutto abzüglich Lohnsteuer, Soli, Kirchensteuer und Arbeitnehmer-SV
  (bis einschließlich 100 Cent Abweichung zulässig).
- `auszahlung`: Auszahlung gegen Netto abzüglich beider Sachbezüge und sonstiger Abzüge
  (centgenau).
- `arbeitgeber`: Ausgewiesene Arbeitgeberanteile gesamt gegen die Summe der AG-SV, Umlagen und
  Pauschsteuer (centgenau).

`checkStatuses` nennt pro Prüfung `ok`, `abweichung` oder `nicht-pruefbar`, `checkMissing` je
Prüfung die leeren Felder. Leer heißt „nicht ausgewiesen“, nie 0: Fehlt eine Hauptgröße
(Gesamtbrutto oder Netto, Netto oder Auszahlung, AG-Summe), ist die Prüfung `nicht-pruefbar`.
Fehlen nur Einzelposten, ist sie eine `abweichung`, wenn kein fehlender Posten sie erklären
kann (alle Posten außer `deductionsCents` sind ≥ 0; Beispiel: Netto liegt schon über Brutto −
ausgewiesene Abzüge), sonst `nicht-pruefbar`. Fehlen die sonstigen Abzüge, bleibt die
Auszahlungsprüfung `nicht-pruefbar`. Eine ausgewiesene 0 macht einen Posten prüfbar. Hinweise
lassen das Speichern zu.

Im Monatsprotokoll stehen Einträge wie „Abrechnung 01/2027 erfasst“. `audit_log` verwendet
`payroll_statement`, die ID der Abrechnung sowie `create`, `update` oder `delete`.
`audit_log.data` enthält ausschließlich `{ employeeId, month }`.

Für TASK-071 liefert `statementsForMonths(months)` Abrechnungen je Person und Monat aus
`lohn-abrechnung.service.ts`. `statementTotals(statement)` liefert Teilbeträge und fehlende
Felder für Steuern (LSt + Soli + KiSt), SV (AN-SV + AG-Anteile, wie Konzept 8.4 „je Monat“)
und Arbeitgeberkosten (Gesamtbrutto + AG-Anteile). Ist die AG-Summe ausgewiesen, ersetzt sie in
SV-Summe und Arbeitgeberkosten die AG-Einzelposten. Eine Summe ohne ausgewiesenen Posten bleibt
`null`. Beim späteren Import (TASK-072) steht die Herkunft `csv` oder `pdf` in derselben
Tabelle. Deren Schema erlaubt unvollständige Abrechnungen.

## Lohnabgleich (TASK-071)

Alle Routen unter `/api/dienstplan/lohn/abgleich` erfordern eine persönliche Inhabersitzung
und antworten mit `Cache-Control: no-store`. Erfolgsantworten enthalten `{ success: true, data }`.
Die API verarbeitet Beträge in ganzen Cent.

| Methode und Pfad relativ zum Präfix                 | Eingaben und Ergebnis                                                                                                                                                                                                 |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET …?monat=JJJJ-MM`                               | Lohnfenster und Bankstatus, Personenzeilen (`rows`), offene Zuordnungen (`unassigned`), SV-Monat (`sv`), Lohnsteuerzeitraum (`tax`) und Personen für die Auswahl (`employees`).                                       |
| `GET …?jahr=JJJJ`                                   | Auszahlungsbalken (`payouts`), zwölf SV-Monate, Lohnsteuerzeiträume und BG-Ist (`bg`). Bei Teilsummen nennt die Antwort `monthsWithAmounts` und `complete: false`.                                                    |
| `PUT …/payee-links`                                 | `{ transactionId, employeeId }`. Bestätigt die Gegenseite einer gebuchten Lohnüberweisung für diese Person.                                                                                                           |
| `PUT …/payment-assignments/:transactionId`          | `{ employeeId, month }`. Ordnet eine Lohnüberweisung einzeln zu, auch in einen früheren Monat.                                                                                                                        |
| `DELETE …/payment-assignments/:transactionId`       | Entfernt die Einzelzuordnung. Die Buchung fällt wieder in das Zahlungsfenster und nutzt die bestätigte Gegenseite, falls vorhanden.                                                                                   |
| `PUT …/bar/:employeeId/:month`                      | `{ amountCents, paidOn, note? }`. Ein positiver Betrag und das Datum `JJJJ-MM-TT` bis heute sind Pflicht. Ersetzt den Eintrag je Person und Lohnmonat.                                                                |
| `DELETE …/bar/:employeeId/:month`                   | Entfernt den Eintrag.                                                                                                                                                                                                 |
| `PUT/DELETE …/geklaert/:scope/:period/:employeeId?` | PUT mit `{ note? }` markiert als geklärt, DELETE hebt die Markierung auf. `person` braucht die Personen-ID, `sv` verwendet den Beitragsmonat und `lohnsteuer` den ersten Monat des eingestellten Anmeldungszeitraums. |
| `PUT …/lohnsteuer-zeitraum/:year`                   | `{ frequency }` mit `monatlich`, `vierteljaehrlich` oder `jaehrlich`. Die Vorgabe je Jahr ist vierteljährlich.                                                                                                        |

Monat oder Jahr müssen eindeutig angegeben sein. Buchungs-IDs sind 16 kleine Hex-Zeichen.
Vermerke sind optional und bis zu 300 Zeichen lang. Falsche Eingaben liefern 400 mit
`error` und deutscher `message`. Unbekannte Personen oder Lohnbuchungen liefern 404.
Änderungen und Audit verwenden dieselbe Transaktion. PUT mit gleichen Werten und wiederholtes
DELETE liefern `changed: false`. Im Audit stehen nur Aktion, Bezug und Zeitraum ohne Betrag,
Datum der Auszahlung, Gegenseite, Anmeldungsrhythmus oder Vermerk.

`planCents` und `statementCents` der Personenzeilen sind die jeweiligen Auszahlungsbeträge.
`transferredCents`, `cashCents` und `actualCents` geben die bekannten Ist-Beträge an.
`planDifference` und `bankDifference` sind `null` oder `{ cents, flagged }`. Plan und Abrechnung
lassen sich auch bei fehlender Ist-Auszahlung vergleichen. Für den Bankvergleich muss das
Finanz-Summary die benötigten Tage des Zahlungsfensters abdecken, zusätzlich zu den
Monatsdateien. Ein positiver Differenzwert bedeutet, dass die zweite Quelle höher ist.
Fehlende Beträge bleiben `null`.
Die Buchungsvorschau enthält Buchungs-ID, Datum, Gegenpartei, Betrag, Lohnmonat und ggf.
den Monat aus dem Zweck. Die Regeln stehen im [Konzept Personalsteuerung](../domains/personalsteuerung.md#8-abgleich-plan--abrechnung--bank-umgesetzt-mit-task-071).

## Inhaber (unbezahlt) (TASK-091)

`employmentType: "mitinhaber"` („Inhaber (unbezahlt)“, Gesellschafter - nicht die Benutzerrolle
`inhaber`) gilt ab dem `validFrom` seines Vertragsstands. Ein Tag mit diesem Stand ist für jede
Lohnrechnung unbezahlt; ein Wechsel im Monat wirkt wie ein Austritt am Vortag. Ein Tag ohne
Stand zählt als bezahlt, vor dem ersten Stand gilt dessen Art. Fachliche Beschreibung: `docs/domains/personalsteuerung.md` 4.10.

| Route                                                     | Verhalten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /employees`, `PATCH /employees/:id`, Vertragsstände | Lohnfelder werden geleert (siehe Vertragsstände); keine Mindestlohn-Warnung. `wageComparison.minimumWage` und `minimumWage` je Stand: `{ status: "unpaid", limitCents: null, warning: null }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET /hours`, Profil                                      | Zeile mit `unpaid: true`, wenn der angezeigte Zeitraum (Monat, sonst Woche) ganz unbezahlt ist; `plannedHours` trägt dann ebenfalls `unpaid: true`. Ein ganz unbezahlter Zeitraum hat `unpaid: true`, `pay: { status: "unpaid", overtimeMinutes: null, hourlyWageCents: null, amountCents: 0 }` und `wageCost.*.status: "unpaid"` mit `amountCents: 0`; `minijob: null`. Plan- und Soll-Minuten bleiben. In den Summen zählen die Planminuten, nie „Soll offen“ oder „Stundenlohn offen“. Im Wechselmonat rechnen Bezahlung und Lohnkosten nur die bezahlten Tage (eine Nachtschicht über den Wechsel wird an Mitternacht geteilt); das Soll zählt unbezahlte Tage ohne Wochenstunden nicht als offen. Dann tragen Zeile und `full` `paidPeriod: { from, to, plannedMinutes }`; `targetMinutes` und `diffMinutes` gelten für diesen Teil, `plannedMinutes` für alle Stunden. |
| `GET /balance`, Profil                                    | Ganzes Jahr unbezahlt: `status: "unpaid"`, Anspruch und Rest `null`, genehmigte und geplante Tage gezählt. Wechsel im Jahr: anteiliger Anspruch aus den vollen Monaten je bezahltem Abschnitt, Urlaub nur in diesen Abschnitten.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `GET /lohn?monat=`                                        | Ganz unbezahlte Personen fehlen in `rows`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `GET /lohn/:id?monat=`                                    | Zeile mit `unpaid: true`, `full.status: "no-employment"` und 0 €.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `POST /lohn/szenario`                                     | Person ganz unbezahlt im Monat oder `changes.contract.employmentType: "mitinhaber"`: HTTP 400 `invalid_scenario`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GET /abrechnung?monat=`                                  | Ohne ganz unbezahlte Personen (außer es gibt schon eine Abrechnung für den Monat).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `PUT /lohn/:id/:month/ueberstunden`                       | Ganz unbezahlter Monat: HTTP 409 `unpaid_employee`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `PUT /abrechnung/:id/:month`                              | Neu erfassen für einen ganz unbezahlten Monat: HTTP 409 `unpaid_employee` („Für Inhaber (unbezahlt) gibt es keine Lohnabrechnung.“). Eine schon erfasste Abrechnung bleibt korrigierbar.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `GET /lohn/abgleich`                                      | Erwartet keine Auszahlung für ganz unbezahlte Monate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `GET /stundenmeldung`, `.csv`                             | Ganz unbezahlte Personen fehlen (auch in der Prüfsumme); im Wechselmonat nur Schichten und Urlaub bis zum Vortag.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## Schulungen (TASK-085)

Alle Routen liegen unter `/api/dienstplan`. Sie brauchen eine persönliche Sitzung des Inhabers
und liefern `Cache-Control: no-store`. Erfolgsantworten enthalten `{ success: true, data }`.

| Methode und Pfad                              | Antwort in `data`                                              |
| --------------------------------------------- | -------------------------------------------------------------- |
| `GET /employees/:id/trainings`                | `{ today, trainings, required, obligations, warnings, alert }` |
| `POST /employees/:id/trainings`               | Erfasster Eintrag, HTTP 201                                    |
| `DELETE /employees/:id/trainings/:trainingId` | `{ id, deleted: true }`, HTTP 200                              |
| `GET /trainings`                              | `{ today, employees }` mit allen aktiven Personen              |

Ein Eintrag enthält `{ id, employeeId, kind, title, date, createdAt }`. Die Einträge einer
Person sind vom jüngsten Datum zum ältesten sortiert, bei gleichem Datum nach absteigender ID.
In der Übersicht enthält jede Person `id`, `displayName`, `area` und dieselben Felder für
Einträge und Status wie im Profil. Inaktive Personen bleiben über die Profilroute erreichbar.

Zum Erfassen wird `{ kind, date, title? }` gesendet. `kind` ist `ifsg_erstbelehrung`,
`ifsg_belehrung`, `hygieneschulung` oder `sonstige`. `date` ist ein gültiger Kalendertag
im Format JJJJ-MM-TT, höchstens `today` (Berlin). Ein Titel ist bei `sonstige` erforderlich
und darf nach dem Kürzen von Leerraum am Rand höchstens 120 Zeichen lang sein. Bei den anderen
Arten muss das Feld in der Anfrage fehlen und ist in der Antwort `null`.

`required` ist `true` für Verkauf und Backstube (Pflichtbereiche, Vorgabe). Dort enthält
`obligations` je einen Eintrag
`{ kind, last, due, state }` für `ifsg_belehrung` und `hygieneschulung`. Fehlende Termine
haben `last: null`, `due: null` und `state: 'offen'`. Weitere Zustände sind `ok`, `bald`
und `ueberfaellig`. `alert` enthält den Hinweis für die Mitarbeiterliste mit Vorrang
`ueberfaellig` vor `bald` vor `offen` oder ist `null`. `warnings` enthält bei einer
zu alten Erstbescheinigung `{ code: 'ifsg_certificate_too_old', message }`.
Bei Büro und Fahrer (`required: false`) enthält `obligations` nur Pflichten mit einem erfassten
Termin (nie `offen`), `warnings` bleibt leer; ohne Eintrag ist `alert` `null`.
Die Regeln stehen in der [Domänen-Doku](../domains/dienstplan.md#schulungen-im-mitarbeiterprofil-task-085).

Fehlerantworten enthalten `{ success: false, error, message }`.

| HTTP | `error`                      | Wann                                                                                        |
| ---- | ---------------------------- | ------------------------------------------------------------------------------------------- |
| 400  | `invalid_training_kind`      | Schulungsart fehlt oder ist unbekannt.                                                      |
| 400  | `training_date_in_future`    | Das Datum liegt nach dem Berliner Kalendertag.                                              |
| 400  | `training_title_not_allowed` | `title` wurde für eine andere Art als `sonstige` gesendet.                                  |
| 400  | `validation_failed`          | Ungültiger Anfragekörper, ungültiges oder fehlendes Datum, fehlender oder ungültiger Titel. |
| 401  | `unauthorized`               | Keine gültige Sitzung.                                                                      |
| 403  | `forbidden`                  | Andere Rolle.                                                                               |
| 403  | `personal_session_required`  | Inhaber an einer PIN-Station.                                                               |
| 404  | `employee_not_found`         | Unbekannte Person.                                                                          |
| 404  | `training_not_found`         | Unbekannter Eintrag oder Eintrag einer anderen Person.                                      |

Migration `20270605000000-employee-trainings.js` legt `employee_trainings` mit Fremdschlüssel
auf `employees` an. Beim Erfassen und Löschen schreibt dieselbe Transaktion in `audit_log`
für `employee_training` die Aktion `create` bzw. `delete`, die Eintrags-ID und
`data: { kind, date, message }`. Die Meldung lautet „Schulung erfasst“ bzw. „Schulung gelöscht“.

## Ist-Zeiten aus der Zeiterfassung (TASK-073)

The Verwaltung records no working time. The standalone Zeiterfassung (`../zeiterfassung`, own
project, integration contract v1 `1.0.0`: `docs/integration/contract-v1.md` there) does; the API
only **reads** it into a local copy. Rules once in `src/services/zeiterfassung.core.js`, polling
and DB in `src/services/zeiterfassung-sync.service.ts`, built in `server.ts` and passed to the
Dienstplan router (`createApp({ zeiterfassung })`). Nothing is ever written to the Zeiterfassung -
corrections, absences and the month close happen there; the next round picks up the new revision.

- **Configuration** (box env, `/etc/bakery/bakery.env`): `ZEITERFASSUNG_URL` (base URL incl.
  `/api/integration/v1`; a bare `http://host:port` gets that path) and `ZEITERFASSUNG_TOKEN`
  (`ze_int_` + 43 characters, scopes `time-entries:read` and `months:read` only - never
  `absences-health:read`). Beide leer ergibt `no-config`. Der Netzwerkabruf läuft dann nicht.
  Die tägliche lokale Löschung abgelaufener Monatsschnappschüsse läuft weiter.
  One of them missing or malformed → status `error` / `bad_config`, also without a request. The API
  starts either way. Optional `ZEITERFASSUNG_POLL_MS` (default 600000, ≥ 10 s) and
  `ZEITERFASSUNG_TIMEOUT_MS` (default 10000, 1-60 s); invalid values fall back to the default
  with a `[WARN]`. Runbook §3.6 "Zeiterfassung".
- **Round** (every 10 min, unref'd timer, joined not doubled): once per process `GET /health`
  (no token; `data.contract` must start with `1.`), then `GET /time-entries?limit=500[&since=]`
  with `Authorization: Bearer …`, following `hasMore`/`nextCursor`. Page + `nextCursor` +
  `coverage` are stored in **one** transaction; an aborted round keeps the old cursor and the next
  round repeats the page (upsert by `id`, highest `revision` wins, `deleted: true` becomes a
  tombstone that is never shown and keeps a replayed older revision out). A page with one entry
  that does not match the contract is refused as a whole (`invalid_response`).
- **Errors** by the code of the error envelope, not only the HTTP status: `invalid_cursor` → drop
  the cursor and read from the start once in the same round; `bad_request`, `unauthorized`,
  `forbidden` (scope **or** the box not in the Zeiterfassung's `ZE_INTEGRATION_ALLOWED_CIDRS`),
  `not_found` (wrong URL), `rate_limited`, `internal`, plus our `network`, `timeout`,
  `invalid_response` and `unsupported_version` (schema with another major, e.g.
  `zeiterfassung-zeiten/v2`) → status `error`, cursor and data stay. Only the code is stored
  (`ze_sync_state.last_error`); the API answers its own German text (`ERROR_MESSAGES`), never the
  other side's `message`. Logged once per change, not every round. Redirects are refused (the
  token must not travel elsewhere).
- **Token:** only ever in the `Authorization` header - not in logs, answers, the audit log, the DB
  or `JSON.stringify(sync)` (tested). The sync writes no audit rows (no user action).
- **Retention:** sessions with a work date older than two years are deleted after each successful
  round.

`GET …/zeiterfassung/status` → `status`: `ok` (last round fine), `no-config`, `pending` (configured,
no round finished yet) or `error` (with `error` code + `message`); `lastSuccessAt`, `failingSince`
(first failure after the last success), `coverage` (`{ from, to }` or `null`) and
`unmatchedPersons: { count, personIds }` - ZE person ids of sessions without a known employee
(`personRef` missing, foreign or pointing to an unknown id); never names of the other side.

`GET …/ist?monat=JJJJ-MM` (else 400 `validation_failed`) → `{ month, status, reason, coverage,
covered, lastSuccessAt, employees, unmatchedPersons, sync }`. `status` is `ok` (month inside
`coverage`), `teilweise` (partly; `covered` is the part with data) or `no-data` with `reason`
`no-config` | `not-synced` | `no-coverage` | `outside-coverage` and `employees: null` - **never 0 h
and never an empty list** that would look like "did not work". Otherwise `employees` lists every
employee with sessions in the month: `{ employeeId, days: [{ date, sessions: [{ id, startAt,
endAt, breakMinutes, netMinutes, corrected, running, warnings, monthClosed }] }] }`. A session
belongs to its `workDate` (the day it started, also over midnight). Times as delivered (ISO with
offset), durations in whole minutes. No totals and no surcharges - those come from the
Zeiterfassung's `months/{m}/summary` über `/lohn` (TASK-074). `sync` repeats `status`/`error`/`message` so a
view can mark stale data.

The Verwaltung shows the status in "Stunden & Lohn" (`ZeiterfassungStatusLine`: „Zeiterfassung:
verbunden, Stand 14:20“ / „nicht eingerichtet“ / „nicht erreichbar seit …“ plus the hint on people
without mapping).

### „Wer ist da“ (TASK-090)

`GET …/zeiterfassung/anwesend` (same guards: `inhaber`, personal session; `Cache-Control:
no-store`) → `{ status, error, message, stand, ageMinutes, stale, staleAt, pollMs, now,
thresholdMinutes, people, unreadable }`. Computed from the read copy by `core.presence` / `core.freshness`, with the sync's
injected clock (`now`) - no extra request to the Zeiterfassung, so the answer is as fresh as the
last round (production polls every 60 s, `ZEITERFASSUNG_POLL_MS=60000`).

- `status`/`error`/`message` as in `/zeiterfassung/status`. `no-config` → `people: []`,
  `stand: null`, nothing read. On `error` (also `bad_config`) the last copy is still listed.
- `unreadable`: open sessions whose `startAt` cannot be read (no valid timestamp with offset) -
  not listed and not guessed, only counted, so the card never says „niemand eingestempelt“ then.
- `stand` = `ze_sync_state.last_success_at`, `ageMinutes` its age. `stale: true` when that is
  older than `STALE_POLL_FACTOR` (3) × `pollMs`, `staleAt` = from when (so the card can mark it
  even when it cannot reload); never stale without configuration or before the first round
  (`pending`).
- `people[]`: one entry per session with `status: 'laufend'` that is not a tombstone, sorted by
  start - `{ sessionId, employeeId, name, personKurz, state, since, startAt, breakSince,
workedMinutes, breakMinutes, openMinutes, breaksUnknown, forgotten }`. `name` is the
  employee's `display_name`; a session without a known employee has `employeeId: null`,
  `name: 'ohne Zuordnung'` and only `personKurz` (`…` + the last 4 characters of the ZE person id,
  never the full id; `null` for ids of 8 characters or fewer). `state` is `in_pause` when a break has no `endAt`, then `since` =
  `breakSince` = its start; else `anwesend` and `since` = start. `workedMinutes` = now − start −
  finished breaks − the running break (whole minutes, never negative; breaks clipped to start …
  now and counted as a union, overlaps once). `forgotten` („Gehen vergessen?“) when open **more than** `FORGOTTEN_THRESHOLD_MINUTES`
  (660 = 11 h, owner decision 2026-12-14 on P34 in `docs/offene-fragen.md`: § 3 ArbZG allows at
  most 10 h of work a day, so 11 h open exceeds that even with 1 h of breaks; the Zeiterfassung's
  own hint defaults to 14 h) or when the Zeiterfassung sent the warning `GEHEN_VERGESSEN`. `breaksUnknown: true`
  for a row whose breaks are not read yet or came malformed (see refill below): the row's
  `breakMinutes` stand in, a running break cannot be seen, `state` is `anwesend`. The
  Zeiterfassung sends `breakMinutes: null` for running sessions, so until the refill the worked
  time of such a row can include its breaks.

**Breaks in the read copy.** Since TASK-090 every session keeps its `breaks` (`[{ startAt,
endAt|null }]`, normalized by `core.normalizeBreaks`: sorted, valid timestamps, `endAt` not before
`startAt`, timestamps with offset, at most one open break and it is the last - no other break
ends after it started). A missing or malformed `breaks` field is stored as `NULL`
(unknown) - it does not reject the session or the page, because only the presence view uses it.

**Refill of rows read before TASK-090.** Migration `20270815000000-ze-session-breaks.js` adds the
column (`NULL` for existing rows) and sets `ze_sync_state.cursor` to `NULL` - once, only when it
adds the column. The next round then reads every session from the start, the same path as after
`invalid_cursor`. That is safe: the upsert by `id`/`revision` is idempotent, tombstones stay, an
older revision never wins; the only new rule in `core.mergeSessions` is that the **same**
revision replaces a live row whose `breaks` are still `NULL` when it brings breaks
(`fillsBreaks`). Coverage and timestamps are kept and rewritten by the round as before; month
snapshots (`ze_month_snapshots`) are not touched. The feed returns **revisions** (every
correction or warning change is one more entry), up to two years (the retention of both sides),
500 per page - so the first round after the deploy takes longer than usual and the card may show
„veraltet“ for a few minutes until it is done.

## Model

Migration `20270301000000-dienstplan.js` (additive, idempotent), models `Employee`,
`VacationEntitlement`, `ShiftTemplate`, `Shift`, `Absence`:

- `employees` - `display_name` (authoritative), `area` `verkauf|backstube|fahrer|buero`, `color`
  `#RRGGBB`, `employment_type`, `weekly_hours`, `hourly_wage_cents` (Spiegel für den Rückbau),
  `entry_date`/`exit_date` (each optional), `active`, `user_id` → users (optional, `SET NULL`;
  one login links to at most one employee, 409 `user_linked`), `note`. Employees are deactivated,
  never deleted.
- `employee_contracts` (`EmployeeContract`) verwaltet den Vertragsverlauf je Person.
- `vacation_entitlements` - one row per employee and `year` (unique): `entitlement_days` (the
  full annual entitlement) and `carryover_days`, both nullable. Per year, so changing next year's
  entitlement never rewrites an old year.
- `shift_templates` - name, times, break. A shift copies the times; changing or deleting a
  template does not touch shifts.
- `shifts` - `employee_id`, `date`, `start_time`, `end_time` (`HH:MM`), `break_minutes`, `note`.
- `absences` - `employee_id`, `type` `urlaub|frei|abwesend`, `status` `geplant|genehmigt`,
  `start_date`, `end_date` (whole days), `half_day` (single day only), `note`.

Migration `20270815000000-ze-session-breaks.js` (TASK-090) adds `ze_work_sessions.breaks` (TEXT,
JSON, `NULL` = unknown) and drops the read cursor once (refill, see „Wer ist da“).

Migration `20270501000000-zeiterfassung-lesekopie.js` (TASK-073, additive, raw SQL, no models):
`ze_work_sessions` (one row per ZE session `id`: `revision`, `deleted` tombstone, `employee_id`
from `personRef` - no foreign key, `ze_person_id`, `work_date`, `start_at`/`end_at` as delivered,
`status`, `break_minutes`, `net_minutes`, `corrected`, `warning_codes` JSON, `month_closed`,
`updated_at` of the ZE, `synced_at`) and `ze_sync_state` (one row: `cursor`, `coverage_from`/`_to`

- both `NULL` = `coverage: null` or no read yet - `last_attempt_at`, `last_success_at`,
  `last_error` code, `failing_since`).

## Rules (`vacation.core.js`)

- **Holidays Saarland**, computed from Easter (Meeus/Jones/Butcher): Neujahr, Karfreitag,
  Ostermontag, 1. Mai, Christi Himmelfahrt, Pfingstmontag, Fronleichnam, Mariä Himmelfahrt, 3. Oktober, Allerheiligen, 1./2. Weihnachtstag. Holidays are closed.
- **Ruhetag** = `closed_weekdays` from `HQ_FINANCE_DIR/config/targets.json` (same field and
  validation as the Tagesziel, `normalizeClosedWeekdays` in `targets.core.js`), read on every
  request. Without a valid list (file missing, unreadable, field invalid) Monday;
  `closedWeekdays.source` says `config` or `default`. An explicit `[]` is valid (open every day).
- **Day weight:** 0 closed (Ruhetag or holiday), 0.5 on 24.12. and 31.12. when open, else 1.
  Saturday and Sunday are normal opening days - the same 6-day week for everyone, regardless of
  the profile.
- **Vacation days of an absence** = sum of the day weights; `halfDay` counts at most 0.5 per day
  (0.5 also on 24.12., 0 on a closed day). Only `urlaub` uses up the account; `frei` and
  `abwesend` do not.
- **Pro-rata entitlement:** a person employed the whole year gets `entitlementDays`. With entry or
  exit in the year: 1/12 per full employment month, counted from the first day employed in the
  year (15.03. → 15.03.-14.04. is one month). A start day missing in the target month ends that
  month on the month's last day (§ 188 Abs. 3 BGB: 31.01. → 31.01.-28.02., 31.03. → 31.03.-30.04.).
  Rounding § 5 Abs. 2 BUrlG: a fraction of at least half a day rounds up to a full day; smaller
  fractions stay (2 decimals), they are never rounded down. The owner decided this for entry
  **and** exit. The statutory minimum can be higher: § 5 Abs. 1 BUrlG prorates only when the
  six-month waiting period is not completed in the year, so a person who enters before 1 July, or
  leaves in the second half of the year after the waiting period, is owed the full statutory
  minimum - the owner then enters the higher amount as that year's entitlement.
- **Balance** (`vacationBalance`): `status` `ok` | `no-config` (no entitlement for the year:
  `entitlement`, `remainingDays` are `null` = "offen", never 0; taken and planned are still
  counted) | `not-employed` (the employment does not touch the year). Approved (`genehmigt`) and
  planned (`geplant`) vacation in the year are counted separately (an absence across New Year
  counts in each year only its part). `remainingDays = entitlement + carryover − carryoverExpired
− approvedDays`, `remainingAfterPlannedDays = remainingDays − plannedDays`.
- **Carryover** (`carryoverDays`, `null` = none entered, counts 0 in `remainingDays`): approved
  vacation until 31.03. of the year uses it first (`carryoverUsed`). Until the deadline the rest
  is `carryoverOpen`; after 31.03. it is `carryoverExpired` ("verfallen"). Planned vacation does
  not use carryover. Without an entered carryover `carryoverUsed`, `carryoverExpired` and
  `carryoverOpen` are `null` (nothing to show), not 0.
- **Shifts:** every area (the former 400 `not_verkauf` is gone since 2026-11-08), active employees
  only (409 `employee_inactive`),
  inside the employment period on every day it has work minutes (400 `outside_employment`),
  `HH:MM` (400 `invalid_time`). **Over midnight (TASK-075):** end before start = the shift ends
  the next day (22:00-06:00, `endsNextDay: true`, `endDate` = next day); end `00:00` is midnight
  at the end of the start day (18:00-00:00 = 6 h, all on the start day); start equal to end is
  400 `same_start_end` (the old `end_before_start` is gone). Break a whole number of minutes
  shorter than the shift (400 `invalid_break`). No overlap with another shift of the same person,
  also across the date boundary (409 `shift_overlap`, the message names the other shift as
  „22:00-06:00 (+1)“; 06-12 and 12-18 touch, so do 22:00-06:00 and 06:00 the next day). A shift
  is stored and listed under its start date; its minutes count on their calendar day (see Hours).
  Wall clock: 23:00-05:00 is 6 h also in the night of the DST switch.
- **Absences:** fully inside the employment period (400 `outside_employment`), at most 366 days,
  end not before start (400 `invalid_range`), `halfDay` only for one day (400 `half_day_range`),
  no overlap with another absence of the same person (409 `absence_overlap` - it would count
  twice).
- **Warnings, not errors** (`warnings: [{ code, message }]` next to `data`): a shift on a day the
  person is absent (`absence_overlap`, also the next day of a shift over midnight) or on a closed
  day (`closed_day`; a shift over midnight belongs to the day with most of its minutes - Sun
  23:00-05:00 warns about the Monday Ruhetag, Mon 23:00-05:00 does not); an absence covering
  shifts of the person (`shift_overlap`, lists the dates, also a night shift from the day before).
- **Opening hours** (`days[].openingHours`, `opening-hours.core.js`): Tue-Fri 05:30-13:30, Sat
  05:30-12:30, Sun 08:00-11:00, Mon none. `{ opens, closes }` on open days, `null` on closed days
  (Ruhetag or holiday) - and on an open day whose weekday has no hours in the table (a finance
  config that opens Monday): "not on file", no estimate.
- **Verkauf besetzt** (`days[].verkaufBesetzt`): Verkauf people with at least one shift that day
  (also the part after midnight of a shift from the day before) and no whole-day absence (a half-day absence keeps the shift). Only Verkauf counts, although
  every area has shifts.
- **Besetzung** (`days[].besetzung`, `verkaufCoverage`) liefert ohne Öffnungszeit `null`,
  sonst `{ opens, closes, segments: [{ from, to, employeeIds }], gaps: [{ from, to }], breakCover, covered }`.
  `segments` reichen lückenlos von der Öffnung bis zum Ladenschluss. Je Abschnitt stehen die
  IDs der anwesenden Personen im Verkauf, sortiert nach Schichtbeginn. Ein Abschnitt ohne
  Person steht auch in `gaps`. Schichten über Mitternacht zählen ab 00:00 am Folgetag weiter.
  `covered` ist wahr, wenn `gaps` leer und jede Pause in `breakCover` abgedeckt ist.
- **Pausenabdeckung** (`breakCover`, TASK-078) enthält je Schicht mit geplanter oder laut
  `breakCheck` nötiger Pause
  `{ employeeId, breakMinutes, window: { from, to } | null, covered, coveredBy: [{ employeeId, from, to }], outsideOpeningHours }`.
  `window` enthält den frühesten und spätesten Pausenbeginn einschließlich beider Grenzen.
  Bei einem leeren Fenster liefert die API `window: null`, `covered: false` und `coveredBy: []`.
  Die Zeiten stehen in `HH:MM`, am Folgetag der Schicht mit Zusatz ` (+1)`.
  `coveredBy` nennt die zusammenhängenden Abschnitte je Vertretung im möglichen
  Pausenzeitraum (frühester Beginn bis spätester Beginn plus Pausenlänge), in denen
  die Person eine ganze Pause übernehmen kann. Eine eigene feste Pause der Vertretung
  verkürzt oder teilt ihre verfügbaren Abschnitte. Eine durchgehende Schließzeit, in die
  die ganze Pause passt, ergibt `outsideOpeningHours: true`, `covered: true` und
  `coveredBy: []`. Fehlende
  Öffnungszeiten eines offenen Tages gelten als unbekannt. Die Zuordnung von
  Nachtschichten und der Umgang mit langen Schichten stehen in den
  [Dienstplanregeln](../domains/dienstplan.md#regeln).
- **Namensreferenzen** (`substitutes: [{ id, displayName, area }]`) ergänzen die in
  `coveredBy` genannten Personen, die außerhalb der Mitarbeiterliste des abgefragten
  Zeitraums liegen. Die Verwaltung verwendet diese Daten für die Kurznamen in der
  Besetzungszeile. `employees` und `hours` enthalten aktive Personen sowie ausgeschiedene
  Personen mit Schichten oder Abwesenheiten im abgefragten Zeitraum.
- **Hours** (`hours[]`, `plannedHours` / `hoursByEmployee`), one per shown employee for
  `from`…`to`: `{ employeeId, from, to, weeklyHours, plannedMinutes, shiftCount, targetMinutes,
diffMinutes, targetDays, creditedDays, status }`. Plan = Σ (end − start − break) of the person's
  shifts in the range (any area, also on an absence or closed day). **Every minute counts on its
  calendar day** (`shiftWorkIntervals`, break placed in the middle of the shift): 31.12.
  22:00-01.01. 06:00 is 2 h in December and 6 h in January; wage, contract state and the Minijob
  check use the day of the minute. The endpoints therefore read the shifts from the day before
  `from`; `shifts[]` of the calendar still lists only shifts starting in the range, and
  `shiftCount` counts shifts with minutes in the range. Das Soll je Öffnungstag
  der Beschäftigung ist Wochenstunden des Tages × 60 ÷ offene Wochentage (6 bei Ruhetag Montag).
  24./31.12. zählen halb, Ruhetage und Feiertage zählen 0. Urlaub und Abwesenheit verringern
  das Tagesgewicht um einen ganzen oder halben Tag (`creditedDays`). Bei „frei“ bleibt das
  Gewicht gleich. Die API summiert die Tagessolle und rundet auf ganze Minuten.
  Fehlen für einen Tag mit verbleibendem Soll die Wochenstunden, sind `targetMinutes` und
  `diffMinutes` offen (`null`, `status: 'no-target'`). `diffMinutes` = Plan − Soll.
- **Overtime pay** (`overtimePay(hours, hourlyWageCents)`): overtime = `max(0, diffMinutes)`;
  `status` `ok` (`amountCents = round(overtime × cents ÷ 60)`) | `no-overtime` (0) | `no-wage`
  (overtime but no wage: `amountCents: null`, never 0) | `no-target` (no weekly hours). No
  surcharges, no carry-over between months - an estimate from the plan.
- **Month** (`monthHours({ month, today, employee, shifts, absences, closedWeekdays })`,
  provisional 2026-11-14): `phase` = `monthPhase(month, today)` `past` | `current` | `future`
  (`today` is required - the core never reads the clock; missing → `TypeError`). The
  `plannedHours` fields cover the counted range: `current` → first of the month … `today`
  (inclusive), else the whole month; `asOf` = `today` when current; `full` = `plannedHours` of the
  whole month. `pay` = `overtimePay` of the counted range - net within the month (minus hours of
  one week offset overtime of another); `future` → `{ status: 'future', overtimeMinutes: null,
  amountCents: null }`. `wageCost: { toDate, full }` enthält die geschätzten Lohnkosten bis
  heute (`null` bei künftigem Monat) und für den ganzen Monat. Die Kosten folgen den
  Vertragsständen der Schichttage. Ohne geplante Schichten beträgt der Betrag 0.
  Für Minijobs enthält `minijob` die Prüfung des geplanten Monatsbetrags
  `{ status: ok | over | no-wage | no-exit | no-limit | no-surcharges | open-benefit, limitCents, plannedCostCents, otherMinijobCents, totalCents, overCents, remainingCents }`.
  `plannedCostCents` bleibt unser Verdienst. `otherMinijobCents` ist der erwartete Verdienst beim
  anderen Arbeitgeber laut Stand am Monatsende bzw. am früheren Austritt. Ist er unbekannt
  (`null`), umfasst `totalCents` nur unseren Teil. `remainingCents` ist der verbleibende Spielraum
  nach dem geplanten Verdienst, mindestens 0 und bei offener Prüfung `null`. Dieselben Felder
  gelten für die Szenarien `variants.ifFree` und `variants.ifTaxable`. `over` bedeutet über der
  Grenze. Die Grenze kommt aus `MINIJOB_LIMIT_CENTS` für das jeweilige Jahr. `hoursOverview({ periods: { week?, month? }, today, employees, shifts, absences,
closedWeekdays })` runs `plannedHours` + `overtimePay` for the week and `monthHours` for the
  month and sums `{ plannedMinutes, targetMinutes, overtimeMinutes, amountCents, estimatedCount,
missingWageCount, noTargetCount }` (the month over its counted range): target and overtime only
  over people with a target; `amountCents` only over people with a wage, `null` when overtime
  exists only without a wage. The month totals add `phase`, `asOf`, `full: { plannedMinutes,
targetMinutes, noTargetCount }`, `wageCost: { toDate | null, full }` each `{ amountCents
(known wages only, null if none), missingWageCount }` and `minijob: { count, overCount,
openCount, limitCents }`; a future month has `overtimeMinutes`/`amountCents` `null`. Helpers
  `weekOf`, `monthOf`, `weekMonth`.
- **`days[]`**: `{ date, weekday (ISO), holidayName, restDay, closed, weight, halfDayName,
openingHours, kind, kindLabel, kindDetail, calendar, verkaufBesetzt, besetzung }`.
  **Calendar (Z14):** `closed`, `openingHours` and `kind` (`normal` | `ruhetag` | `geschlossen` |
  `wie-sonntag` | `sonderoeffnung` | `teigtag`) come from `kalender.core.js` `dayKind` when the
  app supplies a calendar (`DienstplanOptions.calendar`, wired in `app.ts` to the Backzettel
  source's `config.calendar`); `calendar` says `ok` | `missing` | `year-missing`. Without a
  calendar: Ruhetag or legal holiday = closed, as before. `weight` (vacation days, target hours)
  never depends on the calendar (provisional, see the domain doc). The `closed_day` warning names
  the reason ("Am 18.11.2026 ist der Laden geschlossen (Inventur)."). The browser computes no holidays, coverage, hours
  or balances itself.
- **Employee changes:** changing `entryDate`/`exitDate` so that shifts or absences fall outside →
  409 `entries_outside_employment`; deactivating them (`active: false`) while they have shifts
  from today on (also a night shift from yesterday still running today) → 409 `has_shifts`
  (delete the shifts first). A night shift that starts on the exit date and ends after it counts
  as outside. The profile's `upcomingShifts` also lists yesterday's night shift running today. Changing the area keeps the shifts
  (since 2026-11-08; they then simply stop counting for Verkauf). The calendar lists active employees plus inactive ones with entries in the range.

## Audit

Änderungen werden in derselben Transaktion in `audit_log` festgehalten. Für
`shift`, `absence`, `shift_template` und `vacation_entitlement` (ID `employeeId/year`) gelten
die Aktionen `create`, `update` und `delete`. Für `employee` gelten `create`, `update`,
`deactivate` und `reactivate`. `data` enthält bei
Stammdatenänderungen die geänderten Felder (`{ from, to }`). Für Notiz und Anzeigename stehen
dort nur `noteChanged` bzw. `nameChanged`. Für `employee_contract` (Vertragsstand angelegt/geändert/gelöscht)
gelten `create`, `update` und `delete`, mit der Mitarbeiter-ID als `entityId` und ausschließlich
`{ validFrom }` als `data` - nie Wochenstunden, Beschäftigungsart oder Lohn.
Für `employee_tax_profile` gelten `create`, `update` und `delete`, mit der Mitarbeiter-ID als
`entityId`. `data` enthält `validFrom` und die Meldung „Steuermerkmale ab TT.MM.JJJJ
angelegt/geändert/gelöscht“. Merkmalswerte werden nicht auditiert.
Für `wage_rate`, `responsibility_level` und `responsibility_level_rate` gelten
`create`, `update` und `delete`. Die Datensätze verwenden ihre eigene ID als
`entityId`. `data` enthält bei Grundlohn und Zulage ausschließlich `{ validFrom }`,
bei Stufen ist es `null`. Für `payroll_statement` stehen nur Personen-ID und Monat in `data`.
Ein PATCH oder PUT mit den aktuellen Werten gibt den Datensatz ohne Schreibvorgang oder
Audit-Eintrag zurück. Ändert sich an einer Schicht nur die Notiz oder bleibt sie unverändert,
liefert die Antwort weiterhin ihren Pausenhinweis, falls die Pause zu kurz ist. Die Prüfungen
auf Überschneidungen, Abwesenheiten und Schließtage entfallen dabei.

## Tests and seed

`tests/unit/vacationCore.test.js` (Easter and holidays over several years, Ruhetag, half days,
24./31.12., entry/exit mid-year, carryover expiry, no-config, opening hours, Besetzung, planned vs.
target hours, overtime pay incl. a missing wage, month boundaries and a week across two months,
month through today incl. today = first/last day, netting within the month, future month, wage
costs with open wages, Minijob limit exact/over),
`tests/integration/dienstplan.test.ts` (401/403 for other roles and PIN sessions, validation,
overlaps, warnings, audit without notes, calendar with opening hours, Besetzung and hours, profile
hours, hourly wage validation and audit, `/hours` incl. current/past/future month, wage costs
and the Minijob limit), `tests/migrations/pilotBaseline.test.ts`
(also: existing employees keep their rows, wage `NULL`). `createApp({ dienstplan: { today, financeDir } })`
pins the clock and the finance dir. The setup-dev seed (`seedDienstplan` in
`.claude/skills/setup-dev/scripts/lib/seed-next.mjs`) creates eight invented people with invented
hourly wages (two left open) through the API.

TASK-073: `tests/unit/zeiterfassungCore.test.js` (envelope, versions, sessions, merge, coverage,
month view, configuration - over the copied contract vectors in
`tests/fixtures/zeiterfassung-v1/` plus synthetic additions), `tests/integration/zeiterfassung.test.ts`
(mocked Zeiterfassung via stubbed `fetch`: paging, abort + resume, every error code, versions,
`no-config`, routes, access, token never leaked), `tests/migrations/zeiterfassung.test.ts`.
TASK-090 adds to the same files: `normalizeBreaks`, the refill rule of `mergeSessions`, `presence`
and `freshness` (unit), storing breaks, the refill round and `/zeiterfassung/anwesend` with a
fixed clock, stale and roles (integration), the breaks migration (migration test). UI:
`apps/bakery-management/src/app/admin/dienstplan/WerIstDaCard.spec.tsx`.

`tests/unit/contracts.core.test.js` prüft die tageweise Berechnung. Die Vertragsrouten und der
Datumswechsel sind in `tests/integration/dienstplan.test.ts` abgedeckt.
`tests/migrations/employeeContracts.test.ts` prüft Übernahme und Rückbau mit synthetischen Daten.

`tests/unit/lohnStundensatzCore.test.js`, `tests/migrations/grundlohnStufen.test.ts` und
der Grundlohn-Block in `tests/integration/dienstplan.test.ts` decken Verlauf, Lohnkosten,
Mindestlohn, Rückbau, Zugriff und Audit ab.

`tests/unit/lohnSteuermerkmaleCore.test.js`, `tests/integration/steuerSvMerkmale.test.ts`
und `tests/migrations/steuerSvMerkmale.test.ts` prüfen Stichtag, Minijob-Spielraum, Verlauf,
Eingabegrenzen, Zugriff, Protokollierung, Schema und Rückbau.
