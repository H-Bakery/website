/**
 * Pilot baseline migration (roadmap B2): fresh schema, models match it,
 * idempotent re-run, and an existing database that ran the 17 legacy
 * migrations keeps its partner data. Synthetic data only.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { DataTypes, Model, ModelStatic, QueryTypes, Sequelize } from 'sequelize'

import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS, MigrationEntry } from '../../src/db/migrations'
import { initializeModels, PILOT_MODELS } from '../../src/models'

const baseline = require('../../migrations/20261105000000-pilot-baseline.js')
const authMigration = require('../../migrations/20261106000000-auth-sessions-stations.js')
const preordersMigration = require('../../migrations/20261113000000-preorders-b7.js')
const deliveriesMigration = require('../../migrations/20270105000000-delivery-tours-b8.js')
const restMigration = require('../../migrations/20261201000000-rest-am-abend.js')
const doughDayMigration = require('../../migrations/20270201000000-backzettel-dough-day.js')
const bakedMigration = require('../../migrations/20270210000000-backzettel-baked.js')
const dienstplanMigration = require('../../migrations/20270301000000-dienstplan.js')
const invoicesMigration = require('../../migrations/20270320000000-invoices.js')
const invoicesPdfMigration = require('../../migrations/20270325000000-invoices-pdf-paid.js')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const noneTodayMigration = require('../../migrations/20270310000000-backzettel-none-today.js')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const hourlyWageMigration = require('../../migrations/20270401000000-dienstplan-hourly-wage.js')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const receiptsMigration = require('../../migrations/20270403000000-receipts.js')
const paymentMigration = require('../../migrations/20270402000000-preorders-external-payment.js')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const voiceMigration = require('../../migrations/20270410000000-voice-usage.js')

/** The 17 migrations the server ran before B2, now in migrations/archive/. */
const LEGACY_NAMES = [
  '20250801140000-create-users.js',
  '20250801140100-create-products.js',
  '20250801140200-create-orders.js',
  '20250801140300-create-order-items.js',
  '20250801140400-create-cash.js',
  '20250801140500-create-chats.js',
  '20250801140600-create-unsold-products.js',
  '20250801140700-create-recipes.js',
  '20250801140800-create-inventories.js',
  '20250801140900-create-notifications.js',
  '20250801141000-create-notification-preferences.js',
  '20250801141100-create-notification-templates.js',
  '20250801150000-create-production-tables.js',
  '20250802000000-create-sales-analytics-tables.js',
  '20250802000001-enhance-inventory-schema.js',
  '20250802000002-create-stock-adjustments.js',
  '20260830120000-create-partner-tables.js',
]
const LEGACY: MigrationEntry[] = LEGACY_NAMES.map((name) => ({
  name,
  module: require(`../../migrations/archive/${name}`),
}))

const CONTRACTS = '20270420000000-employee-contracts.js'
const ZEITERFASSUNG = '20270501000000-zeiterfassung-lesekopie.js'
const TRAININGS = '20270605000000-employee-trainings.js'
const GRUNDLOHN = '20270710000000-grundlohn-stufen.js'
const SHIFT_BATCHES = '20270620000000-dienstplan-shift-batches.js'
const ZUSCHLAEGE = '20270711000000-zuschlagsregeln.js'
const KENNZAHLEN = '20270810000000-kennzahlen-experimente.js'
const ZE_MONTHS = '20270805000000-ze-month-snapshots.js'
const ZE_BREAKS = '20270815000000-ze-session-breaks.js'
const EINGANG = '20270901000000-eingang.js'
const WHATSAPP_ANTWORTEN = '20270910000000-whatsapp-antworten.js'
const WHATSAPP_KI = '20270920000000-whatsapp-ki.js'
const EXTERN = '20271001000000-extern-zugang.js'
const KASSENPFLEGE = '20270925000000-kassenpflege.js'
const BEITRAEGE = '20271001000100-beitraege.js'
const BEITRAEGE_HERKUNFT = '20271001000200-beitrag-medien-herkunft.js'
const PORTAL = '20271010000000-geschaeftskunden-partner.js'
const KUNDEN_APP = '20271020000000-kunden-app.js'
const EXTERN_SYNC = '20271110000000-extern-sync.js'
const OVERTIME = '20270801000000-overtime-choices.js'
const RECONCILIATION = '20270803000000-lohn-abgleich.js'
const PAYROLL = '20270720000000-payroll-statements.js'
const SACHBEZUG = '20270712000000-sachbezug.js'
const STEUER_SV = '20270713000000-steuer-sv-merkmale.js'
const STUNDENMELDUNG = '20270714000000-stundenmeldung.js'
const beforeContracts = MIGRATIONS.filter(
  (m) =>
    m.name !== CONTRACTS &&
    m.name !== GRUNDLOHN &&
    m.name !== ZUSCHLAEGE &&
    m.name !== SACHBEZUG &&
    m.name !== STEUER_SV &&
    m.name !== STUNDENMELDUNG
)
const quiet = { log: () => undefined }

async function freshDb(): Promise<Sequelize> {
  return (await openDatabase({ storage: ':memory:' })).sequelize
}

async function tableNames(sequelize: Sequelize): Promise<string[]> {
  const rows = await sequelize.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    { type: QueryTypes.SELECT }
  )
  return rows.map((r) => r.name).sort()
}

async function columns(sequelize: Sequelize, table: string): Promise<string[]> {
  return Object.keys(
    await sequelize.getQueryInterface().describeTable(table)
  ).sort()
}

async function foreignKeyViolations(sequelize: Sequelize): Promise<unknown[]> {
  return sequelize.query('PRAGMA foreign_key_check', {
    type: QueryTypes.SELECT,
  })
}

describe('pilot baseline on a fresh database', () => {
  let sequelize: Sequelize

  beforeAll(async () => {
    sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
  })
  afterAll(() => sequelize.close())

  it('opens the static list, followed by B3 auth, Z3 Backzettel, B7 preorders, M4 rest, B8 tours, Z10, O5 and the Dienstplan', () => {
    expect(MIGRATIONS.map((m) => m.name)).toEqual([
      '20261105000000-pilot-baseline.js',
      '20261106000000-auth-sessions-stations.js',
      '20261112000000-backzettel-z3.js',
      '20261113000000-preorders-b7.js',
      '20261114000000-preorders-paid-amount.js',
      '20261116000000-preorders-request-id.js',
      '20261201000000-rest-am-abend.js',
      '20270105000000-delivery-tours-b8.js',
      '20270106000000-rest-count-line-rows.js',
      '20270201000000-backzettel-dough-day.js',
      '20270210000000-backzettel-baked.js',
      '20270301000000-dienstplan.js',
      '20270310000000-backzettel-none-today.js',
      '20270320000000-invoices.js',
      '20270325000000-invoices-pdf-paid.js',
      '20270401000000-dienstplan-hourly-wage.js',
      '20270402000000-preorders-external-payment.js',
      '20270403000000-receipts.js',
      '20270410000000-voice-usage.js',
      CONTRACTS,
      ZEITERFASSUNG,
      TRAININGS,
      SHIFT_BATCHES,
      GRUNDLOHN,
      ZUSCHLAEGE,
      SACHBEZUG,
      STEUER_SV,
      STUNDENMELDUNG,
      PAYROLL,
      OVERTIME,
      RECONCILIATION,
      ZE_MONTHS,
      KENNZAHLEN,
      ZE_BREAKS,
      EINGANG,
      WHATSAPP_ANTWORTEN,
      WHATSAPP_KI,
      KASSENPFLEGE,
      EXTERN,
      BEITRAEGE,
      BEITRAEGE_HERKUNFT,
      PORTAL,
      KUNDEN_APP,
      EXTERN_SYNC,
    ])
  })

  it('creates exactly the pilot tables (with the B3 auth, B7, M4, B8 and Dienstplan tables)', async () => {
    expect(await tableNames(sequelize)).toEqual(
      [
        ...baseline.TABLES,
        ...authMigration.TABLES,
        ...preordersMigration.TABLES,
        ...deliveriesMigration.TABLES,
        ...restMigration.TABLES,
        ...dienstplanMigration.TABLES,
        ...invoicesMigration.TABLES,
        ...receiptsMigration.TABLES,
        'voice_usage',
        'employee_contracts',
        'employee_trainings',
        'ze_work_sessions',
        'ze_sync_state',
        'ze_month_snapshots',
        'kennzahlen_ziele',
        'kennzahlen_experimente',
        'kassenpflege_erledigt',
        'wage_rates',
        'responsibility_levels',
        'responsibility_level_rates',
        'shift_batches',
        'surcharge_profiles',
        'surcharge_rules',
        'employee_benefit_overrides',
        'employee_tax_profiles',
        'hours_reports',
        'payroll_statements',
        'overtime_choices',
        'cash_payouts',
        'payee_links',
        'payment_assignments',
        'payroll_reconciliations',
        'payroll_tax_periods',
        'eingang_entries',
        'eingang_messages',
        'eingang_outbox',
        'eingang_ki_counters',
        'app_settings',
        'extern_sessions',
        'extern_refresh_tokens',
        'beitraege',
        'beitrag_anlaesse',
        'beitrag_medien',
        'geschaeftskunden',
        'extern_partner_zugaenge',
        'partner_bestellungen',
        'kunden_karten',
        'kunden_stempelregeln',
        'kunden_gutscheine',
        'kunden_buchungen',
        'kunden_scan_fehler',
        'extern_sync_gesendet',
        'SequelizeMeta',
      ].sort()
    )
  })

  it('gives users, preorders and preorder_items the planned columns', async () => {
    expect(await columns(sequelize, 'users')).toEqual(
      [
        'active',
        'created_at',
        'display_name',
        'id',
        'password_hash',
        'pin_hash',
        'role',
        'updated_at',
        'username',
      ].sort()
    )
    expect(await columns(sequelize, 'preorders')).toEqual(
      expect.arrayContaining([
        'code',
        'channel',
        'customer_name',
        'customer_phone',
        'pickup_date',
        'pickup_time',
        'pickup_point_id',
        'status',
        'paid',
        'note',
        'created_by',
        'updated_by',
        'anonymized_at',
        'not_collected_at',
      ])
    )
    expect(await columns(sequelize, 'preorder_items')).toEqual(
      expect.arrayContaining([
        'preorder_id',
        'product_id',
        'product_name',
        'unit_price',
        'quantity',
        'variant',
      ])
    )
    expect(await columns(sequelize, 'backzettel_lines')).toEqual(
      expect.arrayContaining([
        'date',
        'item_id',
        'variant',
        'base',
        'seasonal',
        'preorders',
        'cap',
        'correction',
        'correction_reason',
        'correction_by',
        'total',
        'done_at',
        'done_by',
        'baked_at',
        'baked_by',
        'none_today',
      ])
    )
  })

  it('has a column for every attribute of every pilot model', async () => {
    await initializeModels(sequelize)
    for (const model of PILOT_MODELS as unknown as ModelStatic<Model>[]) {
      const table = model.getTableName() as string
      const actual = await columns(sequelize, table)
      const expected = Object.values(model.getAttributes()).map(
        (attribute) => attribute.field as string
      )
      expect({
        table,
        missing: expected.filter((c) => !actual.includes(c)),
      }).toEqual({
        table,
        missing: [],
      })
    }
  })

  it('round-trips a preorder with items through the models', async () => {
    await initializeModels(sequelize)
    const { PickupPoint, Preorder, PreorderItem, User, AuditLog } =
      await import('../../src/models')
    const user = await User.create({
      username: 'test.inhaber',
      displayName: 'Test Inhaber',
      role: 'inhaber',
      passwordHash: 'scrypt$synthetic',
    })
    await PickupPoint.create({
      id: 'test-sammelstelle',
      name: 'Test-Sammelstelle',
      weekday: 6,
      orderDeadline: { weekday: 5, time: '12:00' },
    })
    const preorder = await Preorder.create({
      code: 'TE-2026-11-21-01',
      channel: 'sammelstelle',
      customerName: 'Erika Beispiel',
      pickupDate: '2026-11-21',
      pickupPointId: 'test-sammelstelle',
      createdBy: user.id,
    })
    await PreorderItem.create({
      preorderId: preorder.id,
      productId: 'testzopf',
      productName: 'Testzopf',
      unitPrice: 7.5,
      quantity: 2,
      variant: 'nuss',
    })
    await AuditLog.create({
      userId: user.id,
      action: 'create',
      entity: 'preorder',
      entityId: String(preorder.id),
      data: { items: 1 },
    })

    const loaded = await Preorder.findByPk(preorder.id, {
      include: [
        { model: PreorderItem, as: 'items' },
        { model: PickupPoint, as: 'pickupPoint' },
      ],
    })
    expect(loaded?.status).toBe('offen')
    expect(loaded?.paid).toBe(false)
    expect(loaded?.items?.[0]).toMatchObject({ variant: 'nuss', quantity: 2 })
    expect(Number(loaded?.items?.[0].unitPrice)).toBe(7.5)
    expect(
      (loaded as unknown as { pickupPoint: { orderDeadline: unknown } })
        .pickupPoint.orderDeadline
    ).toEqual({ weekday: 5, time: '12:00' })

    await expect(
      Preorder.create({
        code: 'TE-2026-11-21-01',
        channel: 'telefon',
        customerName: 'Max Muster',
        pickupDate: '2026-11-21',
      })
    ).rejects.toThrow()
  })

  it('never serialises password or PIN hashes, however the user was loaded', async () => {
    await initializeModels(sequelize)
    const { User } = await import('../../src/models')
    const created = await User.create({
      username: 'test.geheim',
      displayName: 'Test Geheim',
      role: 'verkauf',
      passwordHash: 'scrypt$synthetic-secret',
      pinHash: 'scrypt$synthetic-pin',
    })
    const withSecrets = await User.scope('withSecrets').findByPk(created.id)
    const explicit = await User.findAll({
      attributes: ['id', 'username', 'passwordHash', 'pinHash'],
      where: { id: created.id },
    })
    const plain = await User.findByPk(created.id)

    // The hashes are readable on the instance where login needs them ...
    expect(withSecrets?.passwordHash).toBe('scrypt$synthetic-secret')
    expect(withSecrets?.pinHash).toBe('scrypt$synthetic-pin')
    // ... but never in JSON.
    for (const user of [created, withSecrets, explicit[0], plain]) {
      const json = JSON.stringify(user)
      expect(json).toContain('test.geheim')
      expect(json).not.toMatch(/synthetic-secret|synthetic-pin/)
      expect(user?.toJSON()).not.toHaveProperty('passwordHash')
      expect(user?.toJSON()).not.toHaveProperty('pinHash')
    }
    // The default scope still keeps them out of ordinary queries.
    expect(plain?.get('passwordHash')).toBeUndefined()
  })

  it("stores 'no variant' as '' in preorder_items, backzettel_lines and backzettel_deltas", async () => {
    for (const table of [
      'preorder_items',
      'backzettel_lines',
      'backzettel_deltas',
    ]) {
      const variant = (
        await sequelize.getQueryInterface().describeTable(table)
      )['variant']
      expect({ table, allowNull: variant.allowNull }).toEqual({
        table,
        allowNull: false,
      })
      expect(String(variant.defaultValue).replace(/'/g, '')).toBe('')
    }
    await initializeModels(sequelize)
    const { PreorderItem, Preorder } = await import('../../src/models')
    const preorder = await Preorder.create({
      code: 'TE-2026-11-28-01',
      channel: 'telefon',
      customerName: 'Erika Beispiel',
      pickupDate: '2026-11-28',
    })
    const item = await PreorderItem.create({
      preorderId: preorder.id,
      productId: 'testbrot',
      productName: 'Testbrot',
      unitPrice: 3,
      quantity: 1,
    })
    expect((await PreorderItem.findByPk(item.id))?.variant).toBe('')
  })

  it('allows one Backzettel line per day, item and variant - also without variant', async () => {
    await sequelize.query(
      "INSERT INTO backzettel_days (date, created_at, updated_at) VALUES ('2026-11-24', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
    )
    const [day] = await sequelize.query<{
      status: string
      season_factor: number
    }>(
      "SELECT status, season_factor FROM backzettel_days WHERE date = '2026-11-24'",
      { type: QueryTypes.SELECT }
    )
    expect(day).toEqual({ status: 'draft', season_factor: 1 })

    const insertLine = (variant?: string) =>
      sequelize.query(
        variant === undefined
          ? "INSERT INTO backzettel_lines (date, item_id, created_at, updated_at) VALUES ('2026-11-24', 'testbrot', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
          : "INSERT INTO backzettel_lines (date, item_id, variant, created_at, updated_at) VALUES ('2026-11-24', 'testbrot', :variant, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
        { replacements: { variant: variant ?? null } }
      )
    await insertLine()
    await insertLine('nuss')
    await expect(insertLine()).rejects.toMatchObject({
      name: 'SequelizeUniqueConstraintError',
    })
    await expect(insertLine('')).rejects.toMatchObject({
      name: 'SequelizeUniqueConstraintError',
    })
    await expect(insertLine('nuss')).rejects.toMatchObject({
      name: 'SequelizeUniqueConstraintError',
    })
    // A line belongs to a day.
    await expect(
      sequelize.query(
        "INSERT INTO backzettel_lines (date, item_id, created_at, updated_at) VALUES ('2026-12-01', 'testbrot', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
      )
    ).rejects.toThrow(/FOREIGN KEY/)
  })

  it('is idempotent: running up() again changes nothing', async () => {
    const before = await tableNames(sequelize)
    await baseline.up(sequelize.getQueryInterface(), Sequelize)
    expect(await tableNames(sequelize)).toEqual(before)
  })
})

describe('pilot baseline on a database that ran the legacy migrations', () => {
  let sequelize: Sequelize

  beforeAll(async () => {
    sequelize = await freshDb()
    await runMigrations(sequelize, { ...quiet, migrations: LEGACY })

    const now = "'2026-09-01 08:00:00'"
    await sequelize.query(
      `INSERT INTO Users (id, username, password, email, firstName, lastName, role, isActive, createdAt, updatedAt)
       VALUES (7, 'alt.admin', 'bcrypt-synthetic', 'alt@example.org', 'Alt', 'Admin', 'admin', 1, ${now}, ${now}),
              (8, 'alt.staff', 'bcrypt-synthetic', 'staff@example.org', 'Alt', 'Staff', 'staff', 1, ${now}, ${now})`
    )
    await sequelize.query(
      `INSERT INTO Partners (id, name, slug, deliveryDays, settlementModel, active, createdAt, updatedAt)
       VALUES (1, 'Testmarkt', 'testmarkt', '[2,3]', 'commission', 1, ${now}, ${now})`
    )
    await sequelize.query(
      `INSERT INTO PartnerVisits (id, partnerId, businessDate, visitAt, visitType, sequence, staffId, staffName, createdAt, updatedAt)
       VALUES (1, 1, '2026-09-01', ${now}, 'initial', 1, 8, 'Alt Staff', ${now}, ${now})`
    )
    await sequelize.query(
      `INSERT INTO PartnerVisitItems (visitId, productId, productSlug, productName, unitPrice, countedQty, deliveredQty, createdAt, updatedAt)
       VALUES (1, 9001, 'testbrot', 'Testbrot', 2.5, NULL, 10, ${now}, ${now})`
    )

    // What the server does on startup with the new static list.
    await runMigrations(sequelize, quiet)
  })
  afterAll(() => sequelize.close())

  it('records the baseline as executed next to the legacy names', async () => {
    const rows = await sequelize.query<{ name: string }>(
      'SELECT name FROM SequelizeMeta',
      { type: QueryTypes.SELECT }
    )
    expect(rows.map((r) => r.name)).toEqual(
      expect.arrayContaining([
        ...LEGACY_NAMES,
        '20261105000000-pilot-baseline.js',
      ])
    )
  })

  it('keeps the partner data', async () => {
    const visits = await sequelize.query(
      'SELECT v.staffId, v.staffName, i.productSlug, i.countedQty, i.deliveredQty FROM PartnerVisits v JOIN PartnerVisitItems i ON i.visitId = v.id',
      { type: QueryTypes.SELECT }
    )
    expect(visits).toEqual([
      {
        staffId: 8,
        staffName: 'Alt Staff',
        productSlug: 'testbrot',
        countedQty: null,
        deliveredQty: 10,
      },
    ])
  })

  it('rebuilds the legacy users table into the pilot shape, keeping ids, disabled', async () => {
    const tables = await tableNames(sequelize)
    expect(tables).toContain('users')
    expect(tables).not.toContain('Users')
    expect(tables).not.toContain('users__b2')

    const users = await sequelize.query(
      'SELECT id, username, display_name, role, password_hash, pin_hash, active FROM users ORDER BY id',
      { type: QueryTypes.SELECT }
    )
    expect(users).toEqual([
      {
        id: 7,
        username: 'alt.admin',
        display_name: 'Alt Admin',
        role: 'inhaber',
        password_hash: baseline.LEGACY_PASSWORD_HASH,
        pin_hash: null,
        active: 0,
      },
      {
        id: 8,
        username: 'alt.staff',
        display_name: 'Alt Staff',
        role: 'verkauf',
        password_hash: baseline.LEGACY_PASSWORD_HASH,
        pin_hash: null,
        active: 0,
      },
    ])
  })

  it('leaves no dangling foreign keys and creates the new pilot tables', async () => {
    expect(await foreignKeyViolations(sequelize)).toEqual([])
    const tables = await tableNames(sequelize)
    for (const table of baseline.TABLES) expect(tables).toContain(table)
  })

  it('works with the pilot models afterwards', async () => {
    await initializeModels(sequelize)
    const { PartnerVisit, User } = await import('../../src/models')
    const user = await User.create({
      username: 'neu.backstube',
      displayName: 'Neu Backstube',
      role: 'backstube',
      passwordHash: 'scrypt$synthetic',
    })
    expect(user.id).toBeGreaterThan(8)
    const visit = await PartnerVisit.findByPk(1, {
      include: [{ model: User, as: 'staff' }],
    })
    expect(visit?.staff?.username).toBe('alt.staff')
    await visit?.update({ note: 'nach B2 geändert' })
    expect(await foreignKeyViolations(sequelize)).toEqual([])
  })

  it('a second startup runs nothing', async () => {
    const again = await runMigrations(sequelize, quiet)
    expect(again.executed).toEqual([])
    expect(again.pending).toEqual([])
  })
})

describe('pilot baseline on a database with a sync()-shaped users table', () => {
  let sequelize: Sequelize
  const partnerMigration = LEGACY.filter(
    (m) => m.name === '20260830120000-create-partner-tables.js'
  )

  beforeAll(async () => {
    sequelize = await freshDb()
    // What the old `sequelize.sync()` left behind: lowercase `users`, no
    // first/last name, `isActive` instead of `active`.
    await sequelize.query(
      `CREATE TABLE users (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         username VARCHAR(255) NOT NULL UNIQUE,
         password VARCHAR(255) NOT NULL,
         email VARCHAR(255),
         role TEXT DEFAULT 'user',
         isActive TINYINT(1) DEFAULT 1,
         createdAt DATETIME NOT NULL,
         updatedAt DATETIME NOT NULL)`
    )
    const now = "'2026-09-01 08:00:00'"
    await sequelize.query(
      `INSERT INTO users (id, username, password, email, role, isActive, createdAt, updatedAt)
       VALUES (3, 'sync.admin', 'bcrypt-synthetic', 'a@example.org', 'admin', 1, ${now}, ${now}),
              (5, 'sync.user', 'bcrypt-synthetic', 'u@example.org', 'user', 1, ${now}, ${now})`
    )
    await runMigrations(sequelize, { ...quiet, migrations: partnerMigration })
    await sequelize.query(
      `INSERT INTO Partners (id, name, slug, deliveryDays, settlementModel, active, createdAt, updatedAt)
       VALUES (1, 'Testmarkt', 'testmarkt', '[2]', 'commission', 1, ${now}, ${now})`
    )
    await sequelize.query(
      `INSERT INTO PartnerVisits (id, partnerId, businessDate, visitAt, visitType, sequence, staffId, staffName, createdAt, updatedAt)
       VALUES (1, 1, '2026-09-01', ${now}, 'initial', 1, 5, 'Sync User', ${now}, ${now})`
    )
    await runMigrations(sequelize, quiet)
  })
  afterAll(() => sequelize.close())

  it('rebuilds it: display name falls back to the username, roles mapped, disabled', async () => {
    const users = await sequelize.query(
      'SELECT id, username, display_name, role, password_hash, active FROM users ORDER BY id',
      { type: QueryTypes.SELECT }
    )
    expect(users).toEqual([
      {
        id: 3,
        username: 'sync.admin',
        display_name: 'sync.admin',
        role: 'inhaber',
        password_hash: baseline.LEGACY_PASSWORD_HASH,
        active: 0,
      },
      {
        id: 5,
        username: 'sync.user',
        display_name: 'sync.user',
        role: 'verkauf',
        password_hash: baseline.LEGACY_PASSWORD_HASH,
        active: 0,
      },
    ])
    expect(await columns(sequelize, 'users')).not.toContain('isActive')
  })

  it('keeps PartnerVisits.staffId valid and leaves no dangling keys', async () => {
    const [visit] = await sequelize.query<{ staffId: number }>(
      'SELECT staffId FROM PartnerVisits WHERE id = 1',
      { type: QueryTypes.SELECT }
    )
    expect(visit.staffId).toBe(5)
    expect(await foreignKeyViolations(sequelize)).toEqual([])
    expect(await tableNames(sequelize)).not.toContain('users__b2')
  })
})

describe('legacy users rebuild is atomic', () => {
  async function legacyDb(rows: string): Promise<Sequelize> {
    const sequelize = await freshDb()
    // No NOT NULL on username: lets a test plant a row the new table rejects.
    await sequelize.query(
      `CREATE TABLE users (id INTEGER PRIMARY KEY, username VARCHAR(255), role TEXT, createdAt DATETIME, updatedAt DATETIME)`
    )
    await sequelize.query(
      `INSERT INTO users (id, username, role) VALUES ${rows}`
    )
    return sequelize
  }

  it('rolls back completely when the copy fails, and keeps foreign keys on', async () => {
    const sequelize = await legacyDb(
      "(1, 'ok.user', 'admin'), (2, NULL, 'user')"
    )
    await expect(runMigrations(sequelize, quiet)).rejects.toThrow()

    expect(await tableNames(sequelize)).toEqual(['SequelizeMeta', 'users'])
    expect(await columns(sequelize, 'users')).toContain('createdAt')
    const rows = await sequelize.query(
      'SELECT id, username FROM users ORDER BY id',
      {
        type: QueryTypes.SELECT,
      }
    )
    expect(rows).toEqual([
      { id: 1, username: 'ok.user' },
      { id: 2, username: null },
    ])
    const [fk] = await sequelize.query<{ foreign_keys: number }>(
      'PRAGMA foreign_keys',
      { type: QueryTypes.SELECT }
    )
    expect(fk.foreign_keys).toBe(1)

    // Fixing the data lets the next start succeed.
    await sequelize.query(
      "UPDATE users SET username = 'fixed.user' WHERE id = 2"
    )
    await runMigrations(sequelize, quiet)
    expect(await columns(sequelize, 'users')).toContain('password_hash')
    await sequelize.close()
  })

  it('cleans up a users__b2 left over by an interrupted earlier run', async () => {
    const sequelize = await legacyDb("(1, 'ok.user', 'admin')")
    await sequelize.query('CREATE TABLE users__b2 (id INTEGER PRIMARY KEY)')
    await runMigrations(sequelize, quiet)
    const tables = await tableNames(sequelize)
    expect(tables).toContain('users')
    expect(tables).not.toContain('users__b2')
    const users = await sequelize.query(
      'SELECT id, username, role FROM users',
      {
        type: QueryTypes.SELECT,
      }
    )
    expect(users).toEqual([{ id: 1, username: 'ok.user', role: 'inhaber' }])
    await sequelize.close()
  })
})

describe('Beiträge: herkunft-Migration down()', () => {
  it('lässt gefüllte Tabellen, medium_id und den Unique-Index unberührt', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
    await sequelize.query('PRAGMA foreign_keys = ON')
    await sequelize.query(
      "INSERT INTO beitrag_medien (id, datei, typ, mime, groesse, art, herkunft, created_at, updated_at) VALUES (1, 'a.mp4', 'video', 'video/mp4', 10, 'video', 'agent', datetime('now'), datetime('now'))"
    )
    await sequelize.query(
      "INSERT INTO beitrag_anlaesse (id, typ, art, medium_id, daten, status, created_at, updated_at) VALUES (1, 'upload', 'story', 1, '{}', 'offen', datetime('now'), datetime('now'))"
    )
    await MIGRATIONS.find((m) => m.name === BEITRAEGE_HERKUNFT)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    const rows = await sequelize.query<{ medium_id: number | null }>(
      'SELECT medium_id FROM beitrag_anlaesse WHERE id = 1',
      { type: QueryTypes.SELECT }
    )
    expect(rows[0].medium_id).toBe(1)
    expect(await columns(sequelize, 'beitrag_medien')).toContain('herkunft')
    const indexes = (await sequelize
      .getQueryInterface()
      .showIndex('beitrag_medien')) as unknown as {
      name: string
      unique: boolean
    }[]
    expect(
      indexes.some((i) => i.name === 'beitrag_medien_datei_unique' && i.unique)
    ).toBe(true)
    await sequelize.close()
  })
})

describe('pilot baseline down()', () => {
  it('drops every baseline table (after B7 and B3 auth are undone)', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
    await MIGRATIONS.find((m) => m.name === EXTERN_SYNC)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === KUNDEN_APP)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === PORTAL)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === EXTERN)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === KASSENPFLEGE)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === WHATSAPP_KI)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === WHATSAPP_ANTWORTEN)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === EINGANG)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === KENNZAHLEN)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === ZE_MONTHS)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === RECONCILIATION)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === OVERTIME)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === PAYROLL)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === STUNDENMELDUNG)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === STEUER_SV)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === SACHBEZUG)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === ZUSCHLAEGE)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === GRUNDLOHN)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === SHIFT_BATCHES)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === TRAININGS)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === ZEITERFASSUNG)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === BEITRAEGE_HERKUNFT)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await MIGRATIONS.find((m) => m.name === BEITRAEGE)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await voiceMigration.down(sequelize.getQueryInterface())
    await receiptsMigration.down(sequelize.getQueryInterface(), Sequelize)
    await invoicesMigration.down(sequelize.getQueryInterface(), Sequelize)
    await MIGRATIONS.find((m) => m.name === CONTRACTS)?.module.down?.(
      sequelize.getQueryInterface(),
      Sequelize
    )
    await dienstplanMigration.down(sequelize.getQueryInterface(), Sequelize)
    await deliveriesMigration.down(sequelize.getQueryInterface(), Sequelize)
    await restMigration.down(sequelize.getQueryInterface(), Sequelize)
    await preordersMigration.down(sequelize.getQueryInterface(), Sequelize)
    await authMigration.down(sequelize.getQueryInterface(), Sequelize)
    expect(
      Object.keys(
        await sequelize.getQueryInterface().describeTable('refresh_tokens')
      )
    ).not.toContain('session_id')
    await baseline.down(sequelize.getQueryInterface(), Sequelize)
    expect(await tableNames(sequelize)).toEqual(['SequelizeMeta'])
    await sequelize.close()
  })
})

describe('M4 Rest am Abend migration (rest_counts)', () => {
  it('creates rest_counts with one row per day, item, variant and product, idempotently', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
    expect(await columns(sequelize, 'rest_counts')).toEqual(
      [
        'business_date',
        'counted_by',
        'created_at',
        'factor',
        'id',
        'item_id',
        'item_name',
        'item_unit',
        'line_rows',
        'name',
        'product_id',
        'qty',
        'revision',
        'unit',
        'updated_at',
        'variant',
      ].sort()
    )
    const insert = (variant?: string, productId?: string) =>
      sequelize.query(
        `INSERT INTO rest_counts (business_date, item_id${
          variant === undefined ? '' : ', variant'
        }${
          productId === undefined ? '' : ', product_id'
        }, unit, item_unit, qty, created_at, updated_at) VALUES ('2026-12-01', 'testbrot'${
          variant === undefined ? '' : ', :variant'
        }${
          productId === undefined ? '' : ', :productId'
        }, 'Stück', 'Stück', 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        { replacements: { variant, productId } }
      )
    await insert()
    await insert('nuss')
    await insert('', 'testbrot-klein')
    await expect(insert('', '')).rejects.toMatchObject({
      name: 'SequelizeUniqueConstraintError',
    })
    await expect(insert('nuss')).rejects.toMatchObject({
      name: 'SequelizeUniqueConstraintError',
    })
    const before = await tableNames(sequelize)
    await restMigration.up(sequelize.getQueryInterface(), Sequelize)
    expect(await tableNames(sequelize)).toEqual(before)
    await restMigration.down(sequelize.getQueryInterface(), Sequelize)
    expect(await tableNames(sequelize)).not.toContain('rest_counts')
    await sequelize.close()
  })
})

describe('B7 preorders migration', () => {
  it('adds preorders.not_collected_at and the Mörsbach point, idempotently', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
    expect(await columns(sequelize, 'preorders')).toContain('not_collected_at')
    const points = () =>
      sequelize.query<{ id: string; weekday: number; window: string }>(
        'SELECT id, weekday, "window" FROM pickup_points',
        { type: QueryTypes.SELECT }
      )
    expect(await points()).toEqual([
      { id: 'kindergarten-moersbach', weekday: 6, window: '09:00-09:30' },
    ])
    await preordersMigration.up(sequelize.getQueryInterface(), Sequelize)
    expect(await points()).toHaveLength(1)
    await preordersMigration.down(sequelize.getQueryInterface(), Sequelize)
    expect(await columns(sequelize, 'preorders')).not.toContain(
      'not_collected_at'
    )
    expect(await tableNames(sequelize)).not.toContain('preorder_codes')
    // the point stays: preorders may reference it
    expect(await points()).toHaveLength(1)
    await sequelize.close()
  })
})

describe('B7 code registry (preorder_codes)', () => {
  it('backfills the codes of existing preorders, idempotently', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
    const qi = sequelize.getQueryInterface()
    await preordersMigration.down(qi, Sequelize)
    const now = new Date()
    await qi.bulkInsert('preorders', [
      {
        code: 'LA-2026-11-17-01',
        channel: 'telefon',
        customer_name: 'Testkunde',
        pickup_date: '2026-11-17',
        status: 'offen',
        paid: false,
        created_at: now,
        updated_at: now,
      },
    ])
    await preordersMigration.up(qi, Sequelize)
    await preordersMigration.up(qi, Sequelize)
    expect(
      await sequelize.query('SELECT code FROM preorder_codes', {
        type: QueryTypes.SELECT,
      })
    ).toEqual([{ code: 'LA-2026-11-17-01' }])
    await sequelize.close()
  })
})

describe('B3 auth migration (stations, auth_sessions)', () => {
  it('adds refresh_tokens.session_id and the two tables, idempotently', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
    expect(await columns(sequelize, 'refresh_tokens')).toContain('session_id')
    expect(await columns(sequelize, 'stations')).toEqual(
      [
        'created_at',
        'created_by',
        'id',
        'last_used_at',
        'name',
        'revoked_at',
        'token_hash',
        'updated_at',
      ].sort()
    )
    expect(await columns(sequelize, 'auth_sessions')).toEqual(
      [
        'created_at',
        'expires_at',
        'id',
        'kind',
        'revoke_reason',
        'revoked_at',
        'station_id',
        'updated_at',
        'user_agent',
        'user_id',
      ].sort()
    )
    const before = await tableNames(sequelize)
    await authMigration.up(sequelize.getQueryInterface(), Sequelize)
    expect(await tableNames(sequelize)).toEqual(before)
    expect(await foreignKeyViolations(sequelize)).toEqual([])
    await sequelize.close()
  })
})

describe('B3 auth migration: usernames', () => {
  it('lower-cases legacy usernames unless the normalised name is taken', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, {
      ...quiet,
      migrations: MIGRATIONS.filter((m) => m.name.includes('pilot-baseline')),
    })
    const now = "'2026-09-01 08:00:00'"
    await sequelize.query(
      `INSERT INTO users (id, username, display_name, role, password_hash, active, created_at, updated_at)
       VALUES (1, 'Alt.Admin', 'Alt Admin', 'inhaber', '!legacy-user-disabled', 0, ${now}, ${now}),
              (2, ' alt.staff ', 'Alt Staff', 'verkauf', '!legacy-user-disabled', 0, ${now}, ${now}),
              (3, 'Doppelt', 'Doppelt A', 'verkauf', '!legacy-user-disabled', 0, ${now}, ${now}),
              (4, 'doppelt', 'Doppelt B', 'verkauf', '!legacy-user-disabled', 0, ${now}, ${now}),
              (5, 'schon.klein', 'Klein', 'verkauf', '!legacy-user-disabled', 0, ${now}, ${now})`
    )
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    let warnings: string[] = []
    try {
      await runMigrations(sequelize, quiet)
      // Idempotent.
      await authMigration.up(sequelize.getQueryInterface(), Sequelize)
      warnings = warn.mock.calls.map((c) => String(c[0]))
    } finally {
      warn.mockRestore()
    }
    const users = await sequelize.query<{ id: number; username: string }>(
      'SELECT id, username FROM users ORDER BY id',
      { type: QueryTypes.SELECT }
    )
    expect(users).toEqual([
      { id: 1, username: 'alt.admin' },
      { id: 2, username: 'alt.staff' },
      { id: 3, username: 'Doppelt' },
      { id: 4, username: 'doppelt' },
      { id: 5, username: 'schon.klein' },
    ])
    // Only the collision is reported, on each run.
    expect(warnings.length).toBeGreaterThan(0)
    expect(warnings.every((w) => w.includes('users.id 3'))).toBe(true)
    await sequelize.close()
  })
})

describe('B8 delivery tours migration', () => {
  it('creates the tour tables and the depot row, idempotently, and drops them again', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
    for (const table of deliveriesMigration.TABLES) {
      expect(await tableNames(sequelize)).toContain(table)
    }
    expect(await columns(sequelize, 'delivery_stops')).toEqual(
      expect.arrayContaining([
        'tour_id',
        'position',
        'pickup_point_id',
        'import_key',
        'anonymized_at',
      ])
    )
    const depot = () =>
      sequelize.query<{ id: number; city: string }>(
        'SELECT id, city FROM delivery_depot',
        { type: QueryTypes.SELECT }
      )
    expect(await depot()).toEqual([
      { id: 1, city: deliveriesMigration.DEPOT.city },
    ])
    await deliveriesMigration.up(sequelize.getQueryInterface(), Sequelize)
    expect(await depot()).toHaveLength(1)
    await deliveriesMigration.down(sequelize.getQueryInterface(), Sequelize)
    for (const table of deliveriesMigration.TABLES) {
      expect(await tableNames(sequelize)).not.toContain(table)
    }
    await sequelize.close()
  })
})

describe('Z10 Backzettel dough-day migration (bake_date)', () => {
  const Z10 = '20270201000000-backzettel-dough-day.js'
  const SAT = '2026-11-28'
  const TUE = '2026-12-01'
  const fixture = require('../fixtures/backzettel.synthetic')
  const core = require('../../src/services/backzettel.core')
  const dayCore = require('../../src/services/backzettel-day.core')
  const configCore = require('../../src/services/backzettel-config.core')

  /** A database with a day confirmed by the v1 path, then the Z10 migration. */
  async function confirmedV1Day() {
    const sequelize = await freshDb()
    await runMigrations(sequelize, {
      ...quiet,
      migrations: MIGRATIONS.filter((m) => m.name !== Z10),
    })
    expect(await columns(sequelize, 'backzettel_lines')).not.toContain(
      'bake_date'
    )
    // The v1 confirm path: computeDay → linesForConfirm + computedSnapshot.
    const config = configCore.normalizeConfig(fixture.config())
    const result = core.computeDay({ config, date: SAT })
    const lines = dayCore.linesForConfirm(result.lines)
    const snapshot = dayCore.computedSnapshot(result)
    await sequelize.query(
      `INSERT INTO backzettel_days (date, status, season_factor, confirmed_at, preorder_snapshot, computed_snapshot, created_at, updated_at)
       VALUES (:date, 'confirmed', 1, CURRENT_TIMESTAMP, '[]', :snap, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
              (:tue, 'draft', 1, NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      { replacements: { date: SAT, tue: TUE, snap: JSON.stringify(snapshot) } }
    )
    for (const l of lines) {
      await sequelize.query(
        `INSERT INTO backzettel_lines (date, item_id, variant, name, section, unit, base, seasonal, preorders, cap, correction, total, done_at, created_at, updated_at)
         VALUES (:date, :itemId, :variant, :name, :section, :unit, :base, :seasonal, :preorders, :cap, :correction, :total, :doneAt, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        {
          replacements: {
            ...l,
            date: SAT,
            cap: l.cap ?? null,
            doneAt: l.itemId === 'weck' ? '2026-11-28 05:00:00' : null,
          },
        }
      )
    }
    // A draft day with a correction only.
    await sequelize.query(
      `INSERT INTO backzettel_lines (date, item_id, variant, correction, correction_reason, created_at, updated_at)
       VALUES (:tue, 'weck', '', 4, 'Testgrund', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      { replacements: { tue: TUE } }
    )
    await initializeModels(sequelize)
    const { Preorder, PreorderItem } = await import('../../src/models')
    const preorder = await Preorder.create({
      code: 'LA-2026-11-28-01',
      channel: 'laden',
      customerName: 'Testkunde',
      pickupDate: SAT,
    })
    await PreorderItem.create({
      preorderId: preorder.id,
      productId: 'test-weck',
      productName: 'Test test-weck',
      unitPrice: 1,
      quantity: 5,
    })
    // A Nachtrag recorded after the confirm (snapshot [] → +5).
    await sequelize.query(
      `INSERT INTO backzettel_deltas (date, item_id, variant, qty, preorder_id, kind, created_at)
       VALUES (:date, 'weck', '', 5, :id, 'added', CURRENT_TIMESTAMP)`,
      { replacements: { date: SAT, id: preorder.id } }
    )
    const result2 = await runMigrations(sequelize, quiet)
    expect(result2.executed).toEqual([Z10])
    return { sequelize, lines, snapshot, config }
  }

  async function indexes(sequelize: Sequelize, table: string) {
    const list = (await sequelize
      .getQueryInterface()
      .showIndex(table)) as unknown as {
      name: string
      unique: boolean
      fields: { attribute: string }[]
    }[]
    return Object.fromEntries(
      list
        .filter((i) => !i.name.startsWith('sqlite_autoindex'))
        .map((i) => [
          i.name,
          { unique: i.unique, fields: i.fields.map((f) => f.attribute) },
        ])
    )
  }

  it('backfills bake_date = date on lines and deltas and swaps the unique index', async () => {
    const { sequelize } = await confirmedV1Day()
    for (const table of ['backzettel_lines', 'backzettel_deltas']) {
      const rows = await sequelize.query<{ date: string; bake_date: string }>(
        `SELECT date, bake_date FROM ${table}`,
        { type: QueryTypes.SELECT }
      )
      expect(rows.length).toBeGreaterThan(0)
      for (const r of rows) expect(r.bake_date).toBe(r.date)
    }
    const lineIndexes = await indexes(sequelize, 'backzettel_lines')
    expect(lineIndexes[doughDayMigration.OLD_LINES_INDEX]).toBeUndefined()
    expect(lineIndexes[doughDayMigration.LINES_INDEX]).toEqual({
      unique: true,
      fields: ['date', 'bake_date', 'item_id', 'variant'],
    })
    expect(lineIndexes['backzettel_lines_bake_date']).toEqual({
      unique: false,
      fields: ['bake_date'],
    })
    expect(
      (await indexes(sequelize, 'backzettel_deltas'))[
        'backzettel_deltas_bake_date'
      ]
    ).toEqual({ unique: false, fields: ['bake_date'] })

    // One line per sheet, bake day, item and variant: Saturday's sheet may
    // hold Tuesday's Weck next to its own.
    const insert = (bakeDate: string) =>
      sequelize.query(
        `INSERT INTO backzettel_lines (date, bake_date, item_id, created_at, updated_at) VALUES (:date, :bakeDate, 'weck', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        { replacements: { date: SAT, bakeDate } }
      )
    // Without a bake date the column is '' (never 'Invalid date').
    await sequelize.query(
      `INSERT INTO backzettel_lines (date, item_id, variant, created_at, updated_at) VALUES (:date, 'weck', 'probe', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      { replacements: { date: SAT } }
    )
    expect(
      await sequelize.query(
        "SELECT bake_date FROM backzettel_lines WHERE variant = 'probe'",
        { type: QueryTypes.SELECT }
      )
    ).toEqual([{ bake_date: '' }])
    await insert(TUE)
    await expect(insert(TUE)).rejects.toMatchObject({
      name: 'SequelizeUniqueConstraintError',
    })
    await expect(insert(SAT)).rejects.toMatchObject({
      name: 'SequelizeUniqueConstraintError',
    })
    expect(await foreignKeyViolations(sequelize)).toEqual([])
    await sequelize.close()
  })

  it('a day confirmed before Z10 reads as before (v1 layout, legacy plan)', async () => {
    const { sequelize, lines, snapshot, config } = await confirmedV1Day()
    const { createBackzettelService } = await import(
      '../../src/services/backzettel.service'
    )
    const { createBackzettelSource } = await import(
      '../../src/services/backzettel-source'
    )
    const hqDir = fs.mkdtempSync(path.join(os.tmpdir(), 'z10-mig-hq-'))
    try {
      fs.mkdirSync(path.join(hqDir, 'config'), { recursive: true })
      fs.writeFileSync(
        path.join(hqDir, 'config', 'backzettel.yaml'),
        JSON.stringify(fixture.config())
      )
      const service = createBackzettelService(
        createBackzettelSource({ hqDir, cacheMs: 0 })
      )
      const day: any = await service.getDay(SAT)
      expect(day).toMatchObject({
        status: 'confirmed',
        sheetVersion: 1,
        plan: { version: 1, doughDate: SAT, bakeDates: [{ date: SAT }] },
        configChangedSinceConfirm: false,
        deltasPending: false,
      })
      expect(day.doughs).toBeUndefined()
      expect(day.machine).toBeUndefined()
      // Frozen Hefeteig, fillings, prep, warnings: exactly as confirmed.
      for (const k of ['hefeteig', 'fillings', 'prep', 'warnings']) {
        expect(day[k]).toEqual(snapshot[k])
      }
      // The lines: the v1 reading of the same rows (without bake_date) -
      // plus only the additive Z10 fields, with the bake day = the day.
      const v1 = dayCore.frozenSections(
        lines.map((l: any) => ({ ...l, date: SAT })),
        config,
        snapshot.unsetKeys
      )
      const ADDITIVE = [
        'bakeDate',
        'doughDate',
        'lead',
        'variantKind',
        'variantLabel',
      ]
      const got = day.sections.map((s: any) => ({
        id: s.id,
        lines: s.lines.map((l: any) => {
          for (const k of ADDITIVE.slice(1)) expect(l).toHaveProperty(k)
          expect(l.bakeDate).toBe(SAT)
          expect(l.doughDate).toBe(SAT)
          expect(l.lead).toBe(0)
          const v1Line: Record<string, unknown> = {}
          for (const [k, v] of Object.entries(l)) {
            if (!ADDITIVE.includes(k)) v1Line[k] = v
          }
          return v1Line
        }),
      }))
      expect(got).toEqual(
        v1.map((s: any) => ({
          id: s.id,
          lines: s.lines.map(({ line }: any) => expect.objectContaining(line)),
        }))
      )
      const weck =
        got[0] &&
        day.sections
          .flatMap((s: any) => s.lines)
          .find((l: any) => l.itemId === 'weck')
      expect(weck).toMatchObject({
        key: 'weck|',
        doneAt: expect.anything(),
        delta: { qty: 5, open: 1, count: 1 },
      })
      expect(day.deltas).toEqual([
        expect.objectContaining({
          key: 'weck|',
          bakeDate: SAT,
          itemId: 'weck',
          qty: 5,
          kind: 'added',
          preorderMovedTo: null,
        }),
      ])
      // The draft's correction row still counts on its own day.
      const tue: any = await service.getDay(TUE)
      expect(tue.status).toBe('draft')
      const tueWeck = tue.sections
        .flatMap((s: any) => s.lines)
        .find((l: any) => l.itemId === 'weck')
      expect(tueWeck).toMatchObject({
        key: 'weck|',
        bakeDate: TUE,
        correction: 4,
        id: expect.any(Number),
      })
      await service.idle()
    } finally {
      fs.rmSync(hqDir, { recursive: true, force: true })
      await sequelize.close()
    }
  })

  it('down() leaves the schema as before Z10: foreign keys and every index', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, {
      ...quiet,
      migrations: MIGRATIONS.filter((m) => m.name !== Z10),
    })
    const schema = async () => {
      const out: Record<string, unknown> = {}
      for (const table of ['backzettel_lines', 'backzettel_deltas']) {
        out[`${table}:fk`] = await sequelize.query(
          `PRAGMA foreign_key_list(${table})`,
          { type: QueryTypes.SELECT }
        )
        out[`${table}:indexes`] = await indexes(sequelize, table)
        out[`${table}:columns`] = await columns(sequelize, table)
      }
      return out
    }
    const before = await schema()
    // the baseline really has cascading keys and the deltas indexes
    expect(JSON.stringify(before)).toContain('CASCADE')
    expect(JSON.stringify(before)).toContain('SET NULL')
    expect(Object.keys(before['backzettel_deltas:indexes'] as object)).toEqual(
      expect.arrayContaining([
        'backzettel_deltas_date',
        'backzettel_deltas_preorder_id',
      ])
    )
    const qi = sequelize.getQueryInterface()
    await doughDayMigration.up(qi, Sequelize)
    await doughDayMigration.down(qi, Sequelize)
    expect(await schema()).toEqual(before)
    await sequelize.close()
  })

  it('is idempotent, and down() restores the old index (same-day sheets only)', async () => {
    const { sequelize } = await confirmedV1Day()
    const qi = sequelize.getQueryInterface()
    const before = await indexes(sequelize, 'backzettel_lines')
    await doughDayMigration.up(qi, Sequelize)
    expect(await indexes(sequelize, 'backzettel_lines')).toEqual(before)

    // A line baked on another day than its sheet: down() refuses.
    await sequelize.query(
      `INSERT INTO backzettel_lines (date, bake_date, item_id, created_at, updated_at) VALUES (:date, :tue, 'weck', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      { replacements: { date: SAT, tue: TUE } }
    )
    await expect(doughDayMigration.down(qi, Sequelize)).rejects.toThrow(
      /anderen Tag gebacken/
    )
    await sequelize.query(
      'DELETE FROM backzettel_lines WHERE bake_date <> date'
    )
    const count = async () =>
      (
        await sequelize.query<{ n: number }>(
          'SELECT COUNT(*) AS n FROM backzettel_lines',
          { type: QueryTypes.SELECT }
        )
      )[0].n
    const rows = await count()
    await doughDayMigration.down(qi, Sequelize)
    expect(await columns(sequelize, 'backzettel_lines')).not.toContain(
      'bake_date'
    )
    expect(await columns(sequelize, 'backzettel_deltas')).not.toContain(
      'bake_date'
    )
    expect(await count()).toBe(rows)
    expect(
      (await indexes(sequelize, 'backzettel_lines'))[
        doughDayMigration.OLD_LINES_INDEX
      ]
    ).toEqual({ unique: true, fields: ['date', 'item_id', 'variant'] })
    expect(await foreignKeyViolations(sequelize)).toEqual([])
    await doughDayMigration.up(qi, Sequelize)
    expect(await indexes(sequelize, 'backzettel_lines')).toEqual(before)
    await sequelize.close()
  })
})

describe('Z10 O5 migration (baked_at/_by)', () => {
  const BAKED = '20270210000000-backzettel-baked.js'

  async function schema(sequelize: Sequelize) {
    const out: Record<string, unknown> = {}
    for (const table of bakedMigration.TABLES as string[]) {
      out[`${table}:fk`] = await sequelize.query(
        `PRAGMA foreign_key_list(${table})`,
        { type: QueryTypes.SELECT }
      )
      out[`${table}:indexes`] = await sequelize
        .getQueryInterface()
        .showIndex(table)
      out[`${table}:columns`] = await columns(sequelize, table)
    }
    return out
  }

  it('adds nullable baked_at/baked_by (FK users, SET NULL) to lines and deltas; idempotent; down() restores the schema', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, {
      ...quiet,
      migrations: MIGRATIONS.filter((m) => m.name !== BAKED),
    })
    const before = await schema(sequelize)
    // A row from before the migration keeps its data and reads unticked.
    await sequelize.query(
      `INSERT INTO backzettel_days (date, status, season_factor, created_at, updated_at)
       VALUES ('2026-11-28', 'draft', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    )
    await sequelize.query(
      `INSERT INTO backzettel_lines (date, bake_date, item_id, total, done_at, created_at, updated_at)
       VALUES ('2026-11-28', '2026-11-29', 'weck', 12, '2026-11-28 05:00:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    )
    const result = await runMigrations(sequelize, quiet)
    expect(result.executed).toEqual([BAKED])
    for (const table of bakedMigration.TABLES as string[]) {
      expect(await columns(sequelize, table)).toEqual(
        expect.arrayContaining(['baked_at', 'baked_by'])
      )
      const fks = await sequelize.query<{
        from: string
        table: string
        on_delete: string
      }>(`PRAGMA foreign_key_list(${table})`, { type: QueryTypes.SELECT })
      expect(fks.find((f) => f.from === 'baked_by')).toMatchObject({
        table: 'users',
        on_delete: 'SET NULL',
      })
    }
    expect(
      await sequelize.query(
        'SELECT total, done_at, baked_at, baked_by FROM backzettel_lines',
        { type: QueryTypes.SELECT }
      )
    ).toEqual([
      {
        total: 12,
        done_at: '2026-11-28 05:00:00',
        baked_at: null,
        baked_by: null,
      },
    ])
    const qi = sequelize.getQueryInterface()
    const after = await schema(sequelize)
    await bakedMigration.up(qi, Sequelize)
    expect(await schema(sequelize)).toEqual(after)
    await bakedMigration.down(qi, Sequelize)
    expect(await schema(sequelize)).toEqual(before)
    expect(await foreignKeyViolations(sequelize)).toEqual([])
    await sequelize.close()
  })
})

describe('„Heute keine“ migration (backzettel_lines.none_today)', () => {
  const NONE_TODAY = '20270310000000-backzettel-none-today.js'

  async function schema(sequelize: Sequelize) {
    return {
      fk: await sequelize.query('PRAGMA foreign_key_list(backzettel_lines)', {
        type: QueryTypes.SELECT,
      }),
      indexes: await sequelize
        .getQueryInterface()
        .showIndex('backzettel_lines'),
      columns: await columns(sequelize, 'backzettel_lines'),
    }
  }

  it('adds none_today NOT NULL DEFAULT 0; stored days keep their meaning; idempotent; down() restores the schema', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, {
      ...quiet,
      migrations: MIGRATIONS.filter((m) => m.name !== NONE_TODAY),
    })
    const before = await schema(sequelize)
    expect(before.columns).not.toContain('none_today')
    // Rows from before the migration: a draft correction, a frozen line
    // without a correction (an open base reads „offen“) and one with.
    await sequelize.query(
      `INSERT INTO backzettel_days (date, status, season_factor, created_at, updated_at)
       VALUES ('2026-11-28', 'draft', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    )
    await sequelize.query(
      `INSERT INTO backzettel_lines (date, bake_date, item_id, correction, correction_reason, total, created_at, updated_at)
       VALUES ('2026-11-28', '2026-11-28', 'weck', 0, NULL, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
              ('2026-11-28', '2026-11-29', 'weck', 5, 'Testgrund', 17, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    )
    const result = await runMigrations(sequelize, quiet)
    expect(result.executed).toEqual([NONE_TODAY])
    const described = await sequelize
      .getQueryInterface()
      .describeTable('backzettel_lines')
    expect(described['none_today']).toMatchObject({ allowNull: false })
    // nothing was decided before: no row turns into „Heute keine“
    expect(
      await sequelize.query(
        'SELECT bake_date, correction, correction_reason, total, none_today FROM backzettel_lines ORDER BY bake_date',
        { type: QueryTypes.SELECT }
      )
    ).toEqual([
      {
        bake_date: '2026-11-28',
        correction: 0,
        correction_reason: null,
        total: 0,
        none_today: 0,
      },
      {
        bake_date: '2026-11-29',
        correction: 5,
        correction_reason: 'Testgrund',
        total: 17,
        none_today: 0,
      },
    ])
    const qi = sequelize.getQueryInterface()
    const after = await schema(sequelize)
    await noneTodayMigration.up(qi, Sequelize)
    expect(await schema(sequelize)).toEqual(after)
    await noneTodayMigration.down(qi, Sequelize)
    expect(await schema(sequelize)).toEqual(before)
    expect(await foreignKeyViolations(sequelize)).toEqual([])
    await sequelize.close()
  })
})

describe('Stundenlohn migration (employees.hourly_wage_cents)', () => {
  const HOURLY_WAGE = '20270401000000-dienstplan-hourly-wage.js'

  async function schema(sequelize: Sequelize) {
    return {
      fk: await sequelize.query('PRAGMA foreign_key_list(employees)', {
        type: QueryTypes.SELECT,
      }),
      indexes: await sequelize.getQueryInterface().showIndex('employees'),
      columns: await columns(sequelize, 'employees'),
    }
  }

  it('adds hourly_wage_cents NULL; existing employees keep everything and read "offen"; idempotent; down() restores the schema', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, {
      ...quiet,
      migrations: beforeContracts.filter((m) => m.name !== HOURLY_WAGE),
    })
    const before = await schema(sequelize)
    expect(before.columns).not.toContain('hourly_wage_cents')
    // A box database from before: a login, an employee linked to it, a shift.
    await sequelize.query(
      `INSERT INTO users (id, username, display_name, role, password_hash, active, created_at, updated_at)
       VALUES (7, 'test.verkauf', 'Test Verkauf', 'verkauf', 'x', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    )
    await sequelize.query(
      `INSERT INTO employees (id, display_name, area, weekly_hours, user_id, note, active, created_at, updated_at)
       VALUES (1, 'Erika Beispiel', 'verkauf', 30, 7, 'Testnotiz', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
              (2, 'Max Muster', 'backstube', NULL, NULL, NULL, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    )
    await sequelize.query(
      `INSERT INTO shifts (employee_id, date, start_time, end_time, break_minutes, created_at, updated_at)
       VALUES (1, '2026-11-10', '06:00', '12:00', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    )
    const result = await runMigrations(sequelize, {
      ...quiet,
      migrations: beforeContracts,
    })
    expect(result.executed).toEqual([HOURLY_WAGE])
    const described = await sequelize
      .getQueryInterface()
      .describeTable('employees')
    expect(described['hourly_wage_cents']).toMatchObject({ allowNull: true })
    expect(
      await sequelize.query(
        'SELECT id, display_name, area, weekly_hours, user_id, note, active, hourly_wage_cents FROM employees ORDER BY id',
        { type: QueryTypes.SELECT }
      )
    ).toEqual([
      {
        id: 1,
        display_name: 'Erika Beispiel',
        area: 'verkauf',
        weekly_hours: 30,
        user_id: 7,
        note: 'Testnotiz',
        active: 1,
        hourly_wage_cents: null,
      },
      {
        id: 2,
        display_name: 'Max Muster',
        area: 'backstube',
        weekly_hours: null,
        user_id: null,
        note: null,
        active: 0,
        hourly_wage_cents: null,
      },
    ])
    expect(
      await sequelize.query('SELECT employee_id, date FROM shifts', {
        type: QueryTypes.SELECT,
      })
    ).toEqual([{ employee_id: 1, date: '2026-11-10' }])
    const qi = sequelize.getQueryInterface()
    const after = await schema(sequelize)
    // foreign key and indexes survive (no table rebuild)
    expect(after.fk).toEqual(before.fk)
    expect(after.indexes).toEqual(before.indexes)
    await hourlyWageMigration.up(qi, Sequelize)
    expect(await schema(sequelize)).toEqual(after)
    await hourlyWageMigration.down(qi, Sequelize)
    expect(await schema(sequelize)).toEqual(before)
    expect(await foreignKeyViolations(sequelize)).toEqual([])
    // without the Dienstplan tables both directions do nothing
    await dienstplanMigration.down(qi, Sequelize)
    await hourlyWageMigration.up(qi, Sequelize)
    await hourlyWageMigration.down(qi, Sequelize)
    expect(await tableNames(sequelize)).not.toContain('employees')
    await sequelize.close()
  })
})

describe('TASK-042 Dienstplan migration', () => {
  it('creates the Dienstplan tables, idempotently, and drops them again', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, { ...quiet, migrations: beforeContracts })
    for (const table of dienstplanMigration.TABLES) {
      expect(await tableNames(sequelize)).toContain(table)
    }
    expect(await columns(sequelize, 'employees')).toEqual(
      [
        'active',
        'area',
        'color',
        'created_at',
        'display_name',
        'employment_type',
        'entry_date',
        'exit_date',
        'hourly_wage_cents',
        'id',
        'note',
        'updated_at',
        'user_id',
        'weekly_hours',
      ].sort()
    )
    expect(await columns(sequelize, 'absences')).toEqual(
      expect.arrayContaining([
        'employee_id',
        'type',
        'status',
        'start_date',
        'end_date',
        'half_day',
      ])
    )
    const insertEntitlement = () =>
      sequelize.query(
        `INSERT INTO vacation_entitlements (employee_id, year, created_at, updated_at)
         VALUES (1, 2026, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
    await sequelize.query(
      `INSERT INTO employees (display_name, area, created_at, updated_at)
       VALUES ('Erika Beispiel', 'verkauf', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    )
    await insertEntitlement()
    await expect(insertEntitlement()).rejects.toMatchObject({
      name: 'SequelizeUniqueConstraintError',
    })
    const before = await tableNames(sequelize)
    await dienstplanMigration.up(sequelize.getQueryInterface(), Sequelize)
    expect(await tableNames(sequelize)).toEqual(before)
    await dienstplanMigration.down(sequelize.getQueryInterface(), Sequelize)
    for (const table of dienstplanMigration.TABLES) {
      expect(await tableNames(sequelize)).not.toContain(table)
    }
    await sequelize.close()
  })
})

describe('Rechnungen migration (invoices, invoice_lines)', () => {
  it('is idempotent, keeps numbers unique and lets drafts go without one', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
    const qi = sequelize.getQueryInterface()
    // a second run changes nothing
    await invoicesMigration.up(qi, Sequelize)
    const tables = await tableNames(sequelize)
    for (const table of invoicesMigration.TABLES) {
      expect(tables).toContain(table)
    }

    const insert = (number: string | null) =>
      sequelize.query(
        `INSERT INTO invoices (number, created_at, updated_at)
         VALUES (?, '2026-11-15', '2026-11-15')`,
        { replacements: [number] }
      )
    await insert(null)
    await insert(null)
    await insert('TEST-1')
    await expect(insert('TEST-1')).rejects.toMatchObject({
      name: 'SequelizeUniqueConstraintError',
    })
    const rows = await sequelize.query(
      'SELECT status, buyer_country, payment_term_days FROM invoices',
      { type: QueryTypes.SELECT }
    )
    expect(rows).toHaveLength(3)
    expect(rows[0]).toEqual({
      status: 'entwurf',
      buyer_country: 'DE',
      payment_term_days: 14,
    })

    await invoicesMigration.down(qi, Sequelize)
    const after = await tableNames(sequelize)
    for (const table of invoicesMigration.TABLES) {
      expect(after).not.toContain(table)
    }
    await sequelize.close()
  })
})

describe('Rechnungen: down() verwirft keine ausgestellten Rechnungen', () => {
  const insert = (sequelize: Sequelize, number: string, status: string) =>
    sequelize.query(
      `INSERT INTO invoices (number, status, created_at, updated_at)
       VALUES (?, ?, '2026-11-15', '2026-11-15')`,
      { replacements: [number, status] }
    )

  it('bricht ab, sobald es eine ausgestellte oder stornierte Rechnung gibt', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
    const qi = sequelize.getQueryInterface()
    await insert(sequelize, 'TEST-ENTWURF', 'entwurf')
    await insert(sequelize, 'TEST-AUSGESTELLT', 'ausgestellt')

    await expect(invoicesMigration.down(qi, Sequelize)).rejects.toThrow(
      /1 ausgestellte oder stornierte Rechnung/
    )
    expect(await tableNames(sequelize)).toEqual(
      expect.arrayContaining(['invoices', 'invoice_lines'])
    )
    const rows = await sequelize.query('SELECT number FROM invoices', {
      type: QueryTypes.SELECT,
    })
    expect(rows).toHaveLength(2)

    // nur mit ausdrücklicher Freigabe
    process.env.INVOICES_ALLOW_DROP = '1'
    try {
      await invoicesMigration.down(qi, Sequelize)
    } finally {
      delete process.env.INVOICES_ALLOW_DROP
    }
    expect(await tableNames(sequelize)).not.toContain('invoices')
    await sequelize.close()
  })

  it('löscht Tabellen, in denen nur Entwürfe liegen', async () => {
    const sequelize = await freshDb()
    await runMigrations(sequelize, quiet)
    await insert(sequelize, 'TEST-ENTWURF', 'entwurf')
    await invoicesMigration.down(sequelize.getQueryInterface(), Sequelize)
    expect(await tableNames(sequelize)).not.toContain('invoices')
    await sequelize.close()
  })
})

describe('Rechnungen: PDF, bezahlt, number_key (Migration 20270325)', () => {
  it('trägt number_key für vorhandene Rechnungen nach und ist idempotent', async () => {
    const sequelize = await freshDb()
    const qi = sequelize.getQueryInterface()
    const before = MIGRATIONS.filter(
      (m) => m.name < '20270325000000-invoices-pdf-paid.js'
    )
    await runMigrations(sequelize, { ...quiet, migrations: before })
    expect(Object.keys(await qi.describeTable('invoices'))).not.toContain('pdf')
    await sequelize.query(
      `INSERT INTO invoices (number, status, created_at, updated_at)
       VALUES ('  Test 2026/7', 'ausgestellt', '2026-11-15', '2026-11-15'),
              (NULL, 'entwurf', '2026-11-15', '2026-11-15')`
    )

    await invoicesPdfMigration.up(qi, Sequelize)
    await invoicesPdfMigration.up(qi, Sequelize)
    const columns = Object.keys(await qi.describeTable('invoices'))
    for (const column of invoicesPdfMigration.COLUMNS) {
      expect(columns).toContain(column)
    }
    const rows = await sequelize.query(
      'SELECT number, number_key, paid, paid_method, pdf FROM invoices ORDER BY id',
      { type: QueryTypes.SELECT }
    )
    expect(rows).toEqual([
      {
        number: '  Test 2026/7',
        number_key: 'test 2026/7',
        paid: 0,
        paid_method: '',
        pdf: null,
      },
      { number: null, number_key: null, paid: 0, paid_method: '', pdf: null },
    ])
    // die Vergleichsform ist eindeutig
    await expect(
      sequelize.query(
        `INSERT INTO invoices (number, number_key, created_at, updated_at)
         VALUES ('TEST 2026/7', 'test 2026/7', '2026-11-15', '2026-11-15')`
      )
    ).rejects.toMatchObject({ name: 'SequelizeUniqueConstraintError' })

    await invoicesPdfMigration.down(qi, Sequelize)
    expect(Object.keys(await qi.describeTable('invoices'))).not.toContain(
      'number_key'
    )
    await sequelize.close()
  })
})

describe('Zahlungsweg und Mischzahlung bei Vorbestellungen', () => {
  it.each([false, true])(
    'ergänzt beide Spalten idempotent und erfasst vorhandene Bestellungen mit Standardwert (externe Spalte vorhanden: %s)',
    async (hasExternalPayment) => {
      const sequelize = await freshDb()
      try {
        const qi = sequelize.getQueryInterface()
        const name = '20270402000000-preorders-external-payment.js'
        await runMigrations(sequelize, {
          ...quiet,
          migrations: MIGRATIONS.filter((m) => m.name !== name),
        })
        await sequelize.query(
          `INSERT INTO preorders (id, code, channel, pickup_date, created_at, updated_at)
             VALUES (1, 'TEST-ABHOLUNG', 'laden', '2026-11-19', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
        )
        await sequelize.query(
          `INSERT INTO preorder_items (preorder_id, product_id, product_name, unit_price, quantity, created_at, updated_at)
           VALUES (1, 'test-brot', 'Testbrot', 2.5, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
        )
        if (hasExternalPayment) {
          await qi.addColumn('preorders', 'external_payment', {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
          })
          await sequelize.query('UPDATE preorders SET external_payment = 1')
        }
        expect((await runMigrations(sequelize, quiet)).executed).toEqual([name])
        const described = await qi.describeTable('preorders')
        expect(described.mixed_payment).toMatchObject({ allowNull: false })
        const readFlags = () =>
          sequelize.query(
            'SELECT external_payment, mixed_payment FROM preorders',
            {
              type: QueryTypes.SELECT,
            }
          )
        const original = {
          external_payment: Number(hasExternalPayment),
          mixed_payment: 0,
        }
        expect(await readFlags()).toEqual([original])
        await expect(
          sequelize.query('UPDATE preorders SET mixed_payment = NULL')
        ).rejects.toThrow()
        await sequelize.query('UPDATE preorders SET mixed_payment = 1')
        await paymentMigration.up(qi, Sequelize)
        expect(await readFlags()).toEqual([{ ...original, mixed_payment: 1 }])
        await paymentMigration.down(qi, Sequelize)
        await paymentMigration.down(qi, Sequelize)
        const remaining = await columns(sequelize, 'preorders')
        expect(remaining).not.toContain('mixed_payment')
        expect(remaining).not.toContain('external_payment')
        expect(
          await sequelize.query('SELECT preorder_id FROM preorder_items', {
            type: QueryTypes.SELECT,
          })
        ).toEqual([{ preorder_id: 1 }])
        expect(await foreignKeyViolations(sequelize)).toEqual([])
      } finally {
        await sequelize.close()
      }
    }
  )
})

describe('Wochenkennzahlen-Migration', () => {
  it('legt leere Zielbänder und Experimente an und baut beide Tabellen wieder ab', async () => {
    const sequelize = await freshDb()
    try {
      await runMigrations(sequelize, {
        ...quiet,
        migrations: MIGRATIONS.filter((m) => m.name !== KENNZAHLEN),
      })
      const before = await tableNames(sequelize)
      const migration = MIGRATIONS.find((m) => m.name === KENNZAHLEN)?.module
      expect(migration).toBeDefined()
      await migration?.up(sequelize.getQueryInterface(), Sequelize)
      await migration?.up(sequelize.getQueryInterface(), Sequelize)
      expect(await columns(sequelize, 'kennzahlen_ziele')).toEqual(
        ['kpi_key', 'min', 'max', 'updated_at', 'updated_by'].sort()
      )
      expect(await columns(sequelize, 'kennzahlen_experimente')).toEqual(
        [
          'id',
          'hypothese',
          'messgroesse',
          'start',
          'ende',
          'status',
          'ergebnis',
          'bewertung',
          'created_at',
          'updated_at',
          'created_by',
          'updated_by',
        ].sort()
      )
      expect(
        await sequelize.query('SELECT kpi_key FROM kennzahlen_ziele', {
          type: QueryTypes.SELECT,
        })
      ).toEqual([])
      await migration?.down?.(sequelize.getQueryInterface(), Sequelize)
      expect(await tableNames(sequelize)).toEqual(before)
    } finally {
      await sequelize.close()
    }
  })
})
