'use strict'

/**
 * TASK-106 „Bäckerei Heusser Partner“ - additive migration.
 *
 * geschaeftskunden            Geschäftskunden (Backschrank-Markt, Verein, Gastro …).
 *                             `partner_id` verweist optional auf `Partners`
 *                             (Backschrank, TASK-037); alle bestehenden Partner
 *                             bleiben unverändert gültig.
 * extern_partner_zugaenge     Logins der Geschäftskunden fürs Partnerportal -
 *                             getrennt von `users` (TASK-104). Der Einladungslink
 *                             (7 Tage, einmalig) liegt nur als SHA-256 hier.
 * partner_bestellungen        Eingang der Bestellungen aus dem Portal. Eine
 *                             Anfrage zählt nirgends (nicht im Backzettel), bis
 *                             der Inhaber „Übernehmen“ drückt und daraus eine
 *                             Vorbestellung wird (wie der WhatsApp-Eingang, TASK-093).
 * invoices/preorders          je eine neue, optionale Spalte `business_customer_id`.
 *
 * Idempotent: Tabellen, Spalten und Indizes nur, wenn sie fehlen.
 */

const KUNDEN = 'geschaeftskunden'
const ZUGAENGE = 'extern_partner_zugaenge'
const BESTELLUNGEN = 'partner_bestellungen'
const TABLES = [KUNDEN, ZUGAENGE, BESTELLUNGEN]

async function tableNames(queryInterface) {
  return (await queryInterface.showAllTables()).map((t) =>
    typeof t === 'string' ? t : t.tableName
  )
}

async function ensureIndex(queryInterface, table, name, fields, unique) {
  const indexes = await queryInterface.showIndex(table)
  if (!indexes.some((i) => i.name === name)) {
    await queryInterface.addIndex(table, fields, { name, unique })
  }
}

async function ensureColumn(queryInterface, table, column, definition) {
  const columns = await queryInterface.describeTable(table)
  if (!columns[column])
    await queryInterface.addColumn(table, column, definition)
}

module.exports = {
  TABLES,

  async up(queryInterface, Sequelize) {
    const existing = await tableNames(queryInterface)
    const id = {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
      allowNull: false,
    }
    if (!existing.includes(KUNDEN)) {
      await queryInterface.createTable(KUNDEN, {
        id,
        name: { type: Sequelize.STRING(120), allowNull: false },
        art: {
          type: Sequelize.STRING(16),
          allowNull: false,
          defaultValue: 'sonstige',
        },
        partner_id: { type: Sequelize.INTEGER, allowNull: true },
        contact_name: { type: Sequelize.STRING(120), allowNull: true },
        email: { type: Sequelize.STRING(254), allowNull: true },
        phone: { type: Sequelize.STRING(40), allowNull: true },
        street: {
          type: Sequelize.STRING(120),
          allowNull: false,
          defaultValue: '',
        },
        zip: { type: Sequelize.STRING(16), allowNull: false, defaultValue: '' },
        city: {
          type: Sequelize.STRING(120),
          allowNull: false,
          defaultValue: '',
        },
        notes: { type: Sequelize.TEXT, allowNull: true },
        active: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        created_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    if (!existing.includes(ZUGAENGE)) {
      await queryInterface.createTable(ZUGAENGE, {
        id,
        geschaeftskunde_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: KUNDEN, key: 'id' },
          onDelete: 'CASCADE',
        },
        login: { type: Sequelize.STRING(254), allowNull: false },
        display_name: { type: Sequelize.STRING(120), allowNull: false },
        password_hash: { type: Sequelize.STRING, allowNull: true },
        status: {
          type: Sequelize.STRING(16),
          allowNull: false,
          defaultValue: 'eingeladen',
        },
        invite_hash: { type: Sequelize.STRING(128), allowNull: true },
        invite_expires_at: { type: Sequelize.DATE, allowNull: true },
        last_login_at: { type: Sequelize.DATE, allowNull: true },
        created_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    if (!existing.includes(BESTELLUNGEN)) {
      await queryInterface.createTable(BESTELLUNGEN, {
        id,
        geschaeftskunde_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: KUNDEN, key: 'id' },
          onDelete: 'CASCADE',
        },
        zugang_id: { type: Sequelize.INTEGER, allowNull: true },
        reference: { type: Sequelize.STRING(16), allowNull: true },
        status: {
          type: Sequelize.STRING(16),
          allowNull: false,
          defaultValue: 'neu',
        },
        pickup_date: { type: Sequelize.DATEONLY, allowNull: false },
        pickup_time: { type: Sequelize.STRING(5), allowNull: true },
        note: { type: Sequelize.TEXT, allowNull: true },
        items: { type: Sequelize.TEXT, allowNull: false },
        total_cents: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
        request_id: { type: Sequelize.STRING(64), allowNull: true },
        preorder_id: { type: Sequelize.INTEGER, allowNull: true },
        reject_reason: { type: Sequelize.STRING(300), allowNull: true },
        handled_at: { type: Sequelize.DATE, allowNull: true },
        handled_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    await ensureIndex(
      queryInterface,
      KUNDEN,
      // Ein Backschrank gehört höchstens einem Geschäftskunden (NULL ist mehrfach erlaubt).
      'geschaeftskunden_partner_unique',
      ['partner_id'],
      true
    )
    await ensureIndex(
      queryInterface,
      ZUGAENGE,
      'extern_partner_zugaenge_login_unique',
      ['login'],
      true
    )
    await ensureIndex(
      queryInterface,
      ZUGAENGE,
      'extern_partner_zugaenge_kunde_index',
      ['geschaeftskunde_id'],
      false
    )
    await ensureIndex(
      queryInterface,
      ZUGAENGE,
      'extern_partner_zugaenge_invite_index',
      ['invite_hash'],
      false
    )
    await ensureIndex(
      queryInterface,
      BESTELLUNGEN,
      'partner_bestellungen_kunde_index',
      ['geschaeftskunde_id', 'status'],
      false
    )
    await ensureIndex(
      queryInterface,
      BESTELLUNGEN,
      'partner_bestellungen_request_unique',
      ['geschaeftskunde_id', 'request_id'],
      true
    )

    for (const table of ['invoices', 'preorders']) {
      await ensureColumn(queryInterface, table, 'business_customer_id', {
        type: Sequelize.INTEGER,
        allowNull: true,
      })
      await ensureIndex(
        queryInterface,
        table,
        `${table}_business_customer_index`,
        ['business_customer_id'],
        false
      )
    }
  },

  /**
   * Nur die neuen Tabellen und die Indizes auf `invoices`/`preorders` entfernen.
   * Die nullable Spalten `business_customer_id` bleiben bewusst stehen:
   * `removeColumn` baut die Tabelle auf SQLite neu auf und löscht dabei per
   * CASCADE `invoice_lines`/`preorder_items`, verliert Indizes und den
   * AUTOINCREMENT-Zähler. Eine Spalte stört nicht - ABER ihre Werte: mit
   * `geschaeftskunden` fällt auch der AUTOINCREMENT-Zähler, ein später neu
   * angelegter Kunde mit id 1 sähe sonst alte Vorbestellungen und Rechnungen.
   * Deshalb zuerst ein einfaches UPDATE auf NULL (kein Tabellenumbau).
   */
  async down(queryInterface) {
    for (const table of ['invoices', 'preorders']) {
      const columns = await queryInterface.describeTable(table)
      if (columns['business_customer_id']) {
        await queryInterface.sequelize.query(
          `UPDATE ${table} SET business_customer_id = NULL WHERE business_customer_id IS NOT NULL`
        )
      }
    }
    for (const table of ['invoices', 'preorders']) {
      const indexes = await queryInterface.showIndex(table)
      const name = `${table}_business_customer_index`
      if (indexes.some((i) => i.name === name)) {
        await queryInterface.removeIndex(table, name)
      }
    }
    const existing = await tableNames(queryInterface)
    for (const table of [BESTELLUNGEN, ZUGAENGE, KUNDEN]) {
      if (existing.includes(table)) await queryInterface.dropTable(table)
    }
  },
}
