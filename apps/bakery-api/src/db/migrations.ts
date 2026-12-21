/**
 * Static migration list.
 *
 * Every migration is `require`d with a string literal so esbuild bundles it
 * into `main.js` - no glob, no `sequelize-cli` shell-out, nothing read from
 * disk at runtime. A new migration is one new line here; the order of this
 * list is the order of execution.
 *
 * B2: one pilot baseline replaces the 17 legacy migrations (archived in
 * `migrations/archive/`, not loaded). The baseline is idempotent, so a
 * database that ran the legacy list - whose names stay in `SequelizeMeta` -
 * runs it once and keeps its partner data (see the migration's header).
 */
/* eslint-disable @typescript-eslint/no-var-requires */

export interface LegacyMigration {
  up: (queryInterface: unknown, Sequelize: unknown) => Promise<unknown>
  down?: (queryInterface: unknown, Sequelize: unknown) => Promise<unknown>
}

export interface MigrationEntry {
  name: string
  module: LegacyMigration
}

export const MIGRATIONS: MigrationEntry[] = [
  {
    name: '20261105000000-pilot-baseline.js',
    module: require('../../migrations/20261105000000-pilot-baseline.js'),
  },
  {
    // B3: stations, auth_sessions, refresh_tokens.session_id
    name: '20261106000000-auth-sessions-stations.js',
    module: require('../../migrations/20261106000000-auth-sessions-stations.js'),
  },
  {
    // Z3: Backzettel snapshot columns, delta acknowledgement
    name: '20261112000000-backzettel-z3.js',
    module: require('../../migrations/20261112000000-backzettel-z3.js'),
  },
  {
    // B7: preorders.not_collected_at, Sammelstelle Mörsbach seed
    name: '20261113000000-preorders-b7.js',
    module: require('../../migrations/20261113000000-preorders-b7.js'),
  },
  {
    // W4 verification round 2: preorders.paid_amount
    name: '20261114000000-preorders-paid-amount.js',
    module: require('../../migrations/20261114000000-preorders-paid-amount.js'),
  },
  {
    // W4 verification round 4: preorders.request_id (idempotent create)
    name: '20261116000000-preorders-request-id.js',
    module: require('../../migrations/20261116000000-preorders-request-id.js'),
  },
  {
    // M4 (after the pilot): rest_counts - „Rest am Abend“
    name: '20261201000000-rest-am-abend.js',
    module: require('../../migrations/20261201000000-rest-am-abend.js'),
  },
  {
    // B8: delivery tours on the real API (depot, drivers, tours, stops, geocache)
    name: '20270105000000-delivery-tours-b8.js',
    module: require('../../migrations/20270105000000-delivery-tours-b8.js'),
  },
  {
    // M4 follow-up: rest_counts.line_rows (count lines as they were)
    name: '20270106000000-rest-count-line-rows.js',
    module: require('../../migrations/20270106000000-rest-count-line-rows.js'),
  },
  {
    // Z10: backzettel_lines/_deltas.bake_date (Teigtag ≠ Backtag), backfilled
    name: '20270201000000-backzettel-dough-day.js',
    module: require('../../migrations/20270201000000-backzettel-dough-day.js'),
  },
  {
    // Z10 O5 (2026-11-08): baked_at/_by on backzettel_lines/_deltas (Backliste)
    name: '20270210000000-backzettel-baked.js',
    module: require('../../migrations/20270210000000-backzettel-baked.js'),
  },
  {
    // TASK-042 (after the pilot): employees, entitlements, shifts, absences
    name: '20270301000000-dienstplan.js',
    module: require('../../migrations/20270301000000-dienstplan.js'),
  },
  {
    // Backzettel-Abgleich: backzettel_lines.none_today („Heute keine“ bei
    // offener Grundmenge), additive
    name: '20270310000000-backzettel-none-today.js',
    module: require('../../migrations/20270310000000-backzettel-none-today.js'),
  },
  {
    // Ausgangsrechnungen (ZUGFeRD/Factur-X): invoices, invoice_lines
    name: '20270320000000-invoices.js',
    module: require('../../migrations/20270320000000-invoices.js'),
  },
  {
    // Rechnungen: festgeschriebenes PDF, „bereits bezahlt“, number_key,
    // anonymized_at für liegengebliebene Entwürfe
    name: '20270325000000-invoices-pdf-paid.js',
    module: require('../../migrations/20270325000000-invoices-pdf-paid.js'),
  },
  {
    // Dienstplan: employees.hourly_wage_cents (Stundenlohn, geschätzte
    // Überstundenbezahlung), additive, NULL = offen
    name: '20270401000000-dienstplan-hourly-wage.js',
    module: require('../../migrations/20270401000000-dienstplan-hourly-wage.js'),
  },
  {
    name: '20270402000000-preorders-external-payment.js',
    module: require('../../migrations/20270402000000-preorders-external-payment.js'),
  },
  {
    name: '20270403000000-receipts.js',
    module: require('../../migrations/20270403000000-receipts.js'),
  },
  {
    name: '20270410000000-voice-usage.js',
    module: require('../../migrations/20270410000000-voice-usage.js'),
  },
  {
    name: '20270420000000-employee-contracts.js',
    module: require('../../migrations/20270420000000-employee-contracts.js'),
  },
  {
    // TASK-073: read copy of the Zeiterfassung (ze_work_sessions,
    // ze_sync_state), additive
    name: '20270501000000-zeiterfassung-lesekopie.js',
    module: require('../../migrations/20270501000000-zeiterfassung-lesekopie.js'),
  },
  {
    name: '20270605000000-employee-trainings.js',
    module: require('../../migrations/20270605000000-employee-trainings.js'),
  },
  {
    name: '20270620000000-dienstplan-shift-batches.js',
    module: require('../../migrations/20270620000000-dienstplan-shift-batches.js'),
  },
  {
    name: '20270710000000-grundlohn-stufen.js',
    module: require('../../migrations/20270710000000-grundlohn-stufen.js'),
  },
  {
    name: '20270711000000-zuschlagsregeln.js',
    module: require('../../migrations/20270711000000-zuschlagsregeln.js'),
  },
  {
    name: '20270712000000-sachbezug.js',
    module: require('../../migrations/20270712000000-sachbezug.js'),
  },
  {
    name: '20270713000000-steuer-sv-merkmale.js',
    module: require('../../migrations/20270713000000-steuer-sv-merkmale.js'),
  },
  {
    name: '20270714000000-stundenmeldung.js',
    module: require('../../migrations/20270714000000-stundenmeldung.js'),
  },
  {
    name: '20270720000000-payroll-statements.js',
    module: require('../../migrations/20270720000000-payroll-statements.js'),
  },
  {
    name: '20270801000000-overtime-choices.js',
    module: require('../../migrations/20270801000000-overtime-choices.js'),
  },
  {
    name: '20270803000000-lohn-abgleich.js',
    module: require('../../migrations/20270803000000-lohn-abgleich.js'),
  },
  {
    name: '20270805000000-ze-month-snapshots.js',
    module: require('../../migrations/20270805000000-ze-month-snapshots.js'),
  },
  {
    name: '20270810000000-kennzahlen-experimente.js',
    module: require('../../migrations/20270810000000-kennzahlen-experimente.js'),
  },
  {
    // TASK-090: breaks of each Zeiterfassung session, additive; drops the
    // read cursor once so the next round refills existing rows
    name: '20270815000000-ze-session-breaks.js',
    module: require('../../migrations/20270815000000-ze-session-breaks.js'),
  },
  {
    // TASK-093: eingang_entries - WhatsApp-Eingang (Warenkorb-Nachrichten
    // vor dem Speichern als Vorbestellung), additive
    name: '20270901000000-eingang.js',
    module: require('../../migrations/20270901000000-eingang.js'),
  },
  {
    // TASK-094: WhatsApp-Antworten - Chat-Felder an eingang_entries, Folge-
    // nachrichten, Ausgang (Reaktionen/Texte) und app_settings, additive
    name: '20270910000000-whatsapp-antworten.js',
    module: require('../../migrations/20270910000000-whatsapp-antworten.js'),
  },
  {
    // TASK-095: WhatsApp-Freitext mit lokaler KI - Kontext und Verwerf-Grund
    // an eingang_entries, Zähler ohne Inhalte, additive
    name: '20270920000000-whatsapp-ki.js',
    module: require('../../migrations/20270920000000-whatsapp-ki.js'),
  },
  {
    // TASK-098: kassenpflege_erledigt - abgehakte Punkte der Kassenpflege-
    // Liste (Schlüssel + Wert beim Abhaken), additive
    name: '20270925000000-kassenpflege.js',
    module: require('../../migrations/20270925000000-kassenpflege.js'),
  },
  {
    // TASK-104: extern_sessions + extern_refresh_tokens - Sitzungen der
    // externen Konten (Partner, Kunden-App), getrennt von der Verwaltung, additive
    name: '20271001000000-extern-zugang.js',
    module: require('../../migrations/20271001000000-extern-zugang.js'),
  },
  {
    // TASK-101: beitraege, beitrag_medien, beitrag_anlaesse - Marketing-
    // Beiträge mit Freigabe durch Menschen, additive
    name: '20271001000100-beitraege.js',
    module: require('../../migrations/20271001000100-beitraege.js'),
  },
  {
    // TASK-101: beitrag_medien.herkunft (person | agent), additive
    name: '20271001000200-beitrag-medien-herkunft.js',
    module: require('../../migrations/20271001000200-beitrag-medien-herkunft.js'),
  },
  {
    // TASK-106: Geschäftskunden, Partner-Zugänge, Eingang der Portal-Bestellungen
    // und business_customer_id an invoices/preorders, additive
    name: '20271010000000-geschaeftskunden-partner.js',
    module: require('../../migrations/20271010000000-geschaeftskunden-partner.js'),
  },
  {
    // TASK-105: Kunden-App - Karten ohne Personendaten, Stempelregeln,
    // Gutscheine, Buchungen der Theke; App-Bestellungen im Eingang, additive
    name: '20271020000000-kunden-app.js',
    module: require('../../migrations/20271020000000-kunden-app.js'),
  },
  {
    // TASK-111 T3a: Abgleich der Box mit der VM - extern_sync_gesendet,
    // kunden_karten.qr_schluessel, eingang_entries.vm_bestellung, additive
    name: '20271110000000-extern-sync.js',
    module: require('../../migrations/20271110000000-extern-sync.js'),
  },
]
