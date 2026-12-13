# hq data (B4): reports, analytics, finance, Tagesziel

`apps/bakery-api/src/routes/hq-data.routes.ts` → `createHqDataRouter(options.hq)`, mounted at the
root **below** the global guard (its paths are absolute `/api/...`). It mounts three CommonJS
route modules - until B12 they also served the mock server (then `*.mock.js`, renamed at the
cutover); don't fork them:

| Module                     | Endpoints                                                                                                                                  | Access                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `routes/reports.routes.js` | `GET /api/reports/daily?from=&to=`, `/daily/:date`, `/monthly/:month`                                                                      | `inhaber` (also at a PIN station)    |
|                            | `GET /api/analytics/{revenue-trends,product-performance,payment-methods,summary}?startDate=&endDate=`                                      | `inhaber` (also at a PIN station)    |
| `routes/finance.routes.js` | `GET /api/finance/summary`, `/months?from=&to=`, `/year[/:year]`, `/month[/:month]` (`finance-report.core.js`)                             | `inhaber`, **personal session only** |
|                            | `GET /api/finance/kennzahlen` (`kennzahlen.core.js`, optional `config/kennzahlen.json`)                                                    | `inhaber`, **personal session only** |
|                            | `GET /api/finance/transactions?month=&category=&account=&kind=&direction=in\|out&q=`, `/transactions/:id` (`finance-transactions.core.js`) | `inhaber`, **personal session only** |
|                            | `GET /api/finance/accounts?year=JJJJ` (`finance-accounts.core.js`, `balances.json`)                                                        | `inhaber`, **persönliche Sitzung**   |
| `routes/targets.routes.js` | `GET /api/finance/targets`, `/targets/status?date=`, `/targets/period?from=&to=`                                                           | `inhaber`, **personal session only** |

The formulas live in `src/services/{reports,reports-files,finance,finance-report,kennzahlen,targets}.core.js`. Shapes are
exactly the mock's (deep-equal bodies, pinned by the contract suite), including the module-local
error bodies (`{ error, message }` for reports, `{ success: false, error, message }` for
finance/targets); 401/403 come from the auth guards via `sendError`.

- **Role guards.** finance/targets call `auth.requireRole('inhaber')` (`ownerOnly`).
  `createRoleGuards()` hands them the real `requireRole` plus `requirePersonalSession`
  (`FINANCE_PERSONAL_SESSION_ONLY = true`); a role outside `PILOT_ROLES` throws at mount time.
  Their unit tests use `tests/helpers/roleGuards.js` (the Bearer token is the role).
  reports.routes has no guard of its own; the router puts `requireRole('inhaber')` on
  the prefixes `/api/reports` and `/api/analytics` only (so an unknown path there is 403 for a
  non-owner, 404 for the owner, and other routes are untouched).
- **Pilot decision:** reports and analytics are **owner only** (Verkauf has no screen for them;
  widen `REPORTS_ROLES` when it does). Finance and Tagesziel additionally need a **password
  session**: the targets are derived from staff costs, and a 4-digit PIN on a shared tablet should
  not open them. Flip `FINANCE_PERSONAL_SESSION_ONLY` if the owner wants them at the station (the
  dashboard tile then shows its "Anmeldung erforderlich" state on the tablet).
- **Paths.** `HQ_REPORTS_DIR` (holds `converted/`) and `HQ_FINANCE_DIR` (holds
  `finance-summary.json`, `config/targets.json`) are read by `loadConfig()` (resolved against the
  working directory) and passed through `createApp({ hq: { reportsDir, financeDir } })`. Unset,
  the modules fall back to `<website>/../hq/data/...` via `__dirname` - which in the bundle is
  `dist/apps/bakery-api/bundle/`, by luck the same depth as `src/routes/`. Don't rely on it: on the
  box set both (see `deploy/bakery.env.example`); production logs a `[WARN]` when they are unset.
- **Missing data is never an error and never sample data:** reports answer gaps /
  `available: false`, finance `status: 'no-data'`, targets `status: 'no-target'`.
- **`/api/finance/transactions[/:id]`** read `transactions/JJJJ-MM.json` below `HQ_FINANCE_DIR`
  (one file per month from hq's `import_bank_csv.py`, `schema_version` 1). Single bookings carry
  names and purposes, so they pass the whitelist `sanitizeTransaction` (counterparty IBAN masked,
  no BIC/mandate/creditor/E2E reference, no own account, no source file) and are sent with
  `Cache-Control: no-store`. List: no `month` = latest file; a month without a file answers
  `available: false` and an empty list; bad `month`/filters 400 `validation`. Detail: id must be
  8-40 lowercase hex (400 otherwise), unknown id 404 `not_found`; `related` = the newest 10 other
  bookings of the same counterparty across all months. No `transactions/` → `status: 'no-data'`.
- Der Filter `account` akzeptiert wie `category` einen syntaktisch gültigen Schlüssel auch dann,
  wenn er im gewählten Monat keine Treffer liefert. Kontoschlüssel haben 1–32 Zeichen aus
  Kleinbuchstaben, Ziffern, Bindestrich und Unterstrich und beginnen alphanumerisch. Ungültige
  Schlüssel ergeben 400 `validation` mit `message`. `data.accounts` enthält `{key,label,short,count}`
  für alle Konten im Monat vor Anwendung der Filter.
- **`/api/finance/accounts`** liest `balances.json` mit `schema_version: 1` aus `HQ_FINANCE_DIR`
  und verwendet denselben Loader für Einzelbuchungen wie die Buchungsliste. Ohne `year` gilt das
  laufende Jahr in der Zeitzone Europe/Berlin. Ein ungültiges Jahr ergibt 400 `validation`.
  Antworten für berechtigte Sitzungen tragen `Cache-Control: no-store`. Ein fehlender, unlesbarer
  oder ungültiger Export ergibt `status: 'no-data'` mit deutschem Grund.
  - `data.accounts` enthält die Vereinigung der Konten aus Export und Buchungen, je Konto
    `key`, `label`, `short`, `balance`, `as_of`, `overdrawn`, `stale`, `first_booking`,
    `last_booking`, `transactions` und `checks: {ok,mismatch_count}`. Für Konten nur aus
    Buchungen sind Stand, Standsdatum und Prüfungsdaten `null`. `overdrawn` gilt bei negativem
    Stand. `stale` gilt ohne Standsdatum oder wenn es mehr als drei Kalendertage zurückliegt.
    Die Whitelist lässt nur Kontoschlüssel, Aggregatwerte und die nötigen Datumsangaben durch.
  - `year_flow` und `month_flow` summieren die Bewegungen nach Buchungsdatum. `expense` und
    `transfers_out` sind negativ. `net` ist die Summe aus `income`, `expense`, `transfers_in`
    und `transfers_out`. Interne Umbuchungen zählen ausschließlich als `transfers_in` oder
    `transfers_out`. Ohne Buchungen für Konto und Zeitraum bleibt der Umsatzblock `null`.
    `current_month` und `month_flow` bleiben bei anderen Jahren `null`.
  - `daily` enthält pro Kalendertag `{date,balance}`. `months` enthält je Monat
    `{month,income,expense,balance}`. Für den Stand zählt jeweils der letzte Wert der exportierten
    Historie bis zum Stichtag, vor dem ersten Punkt `null`. Im laufenden Jahr endet die Reihe
    heute. `years` liefert die Auswahl aus Export, Buchungen und aktuellem sowie gewähltem Jahr.
  - `total` („Alle Konten“) summiert die letzten Kontostände nur, wenn alle vorliegen. Sonst
    liefert es `balance: null` und `balance_reason`. Beide Umsatzblöcke summieren die
    importierten Buchungen aller Konten mit bekanntem Schlüssel.
- **`/api/finance/year|month`** also read the cash-register reports (`HQ_REPORTS_DIR`, passed as
  `reportsDir` by `hq-data.routes.ts`) for the monthly Kasse totals of the Kassenabgleich; a month
  without reports has no `kasse` (`null`), never zeros.
- **`/api/finance/kennzahlen`** liest die letzten zwölf Monate mit
  `aggregateDay(…, { includeVat: true })`. Für Kasse netto gilt je Abschluss zuerst
  `daily_summary.net_revenue`, dann die Summe `daily_summary.vat_breakdown[*].net`.
  Es folgen Brutto abzüglich `daily_summary.vat_totals` und der konfigurierbare Schätzsatz.
  Bei Tagen mit ausschließlich alten Abschlüssen greift der bisherige Fallback für den
  gesamten Tag. Ungültige Schlüssel der optionalen `config/kennzahlen.json` werden
  protokolliert und fallen auf die Vorgaben in `kennzahlen.core.js` zurück.
  Ohne Finanzübersicht gilt `status: 'no-data'`.
- **Kassenpositionen** mit `netted` entfallen vor der Aggregation für Berichte und Analysen.
  `unpaired_correction: true` bleibt in der Positionsrechnung. Die
  [Kassenregeln](../domains/kassenberichte.md#regeln) gelten auch für Abgleich und Wochenkennzahlen.
  Der Umsatz der Bons und die Bonzählung verwenden weiterhin die Bonfelder.
- **Bundling.** The modules are `require`d by literal from TS, so esbuild bundles them and the
  `*.core.js` files they pull in; `scripts/boot-smoke.sh` checks `/api/reports/daily` and
  `/api/finance/targets/status` from the bundle against `tests/fixtures/hq-data.synthetic.js`.
- `createTestApp()` silences the modules' startup log (`hq.log`).
- The old `routes/reports.routes.ts` (hardcoded fake numbers, never mounted since B0) was deleted
  before `reports.mock.js` took over its name in B12.

Tests: `tests/integration/hqData.test.ts` (roles, station session, no-hq answers, mount scope),
`tests/contract/hq-data.contract.test.ts` (recorded mock vs. real on a synthetic hq tree, recorded
mock login vs. real session - the runner takes `mockHeaders`/`realHeaders` for that), and the cores'
own suites
`tests/unit/{reportsCore,financeCore,financeRoutes,financeReportCore,financeReportRoutes,financeTransactions,financeAccountsCore,financeAccountsRoutes,kennzahlenCore,kennzahlenRoutes,targetsCore,targetsRoutes}.test.js`.
