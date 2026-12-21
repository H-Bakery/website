'use strict'

/**
 * TASK-111 T2 - Datenbank der VM (öffentliche App), Grundstand.
 *
 * Eigene Datenbank, **nicht** die der Box. Tabellen (Design §7):
 *
 * vm_meta                `instanz` (128 Bit Zufall, beim Anlegen der DB; ändert
 *                        sich nie), `register_erhalten_at`, `hallo_at`
 * vm_karten              Karten (Nummer, SHA-256 des Geheimnisses, QR-Schlüssel,
 *                        Zustand der Box)
 * vm_bestellungen        Bestellungen; `eingabe_json` mit Name/Telefon/Anmerkung
 *                        nur bis zur Quittung der Box
 * vm_snapshots           die letzte Version je Art (sortiment, zeiten, kundenkarte)
 * vm_medien              Medien für Meta (nur Hash des Tokens)
 * vm_sync_nonces         Einmal-Nonces der signierten Anfragen
 * vm_ereignisse          Zähler ohne Personendaten
 * extern_sessions,
 * extern_refresh_tokens  Sitzungen der Kontoart `kunde` (`user_agent` bleibt leer)
 *
 * Idempotent: Tabellen und Indizes werden nur angelegt, wenn sie fehlen.
 */

const crypto = require('crypto')

const TABLES = [
  'vm_meta',
  'vm_karten',
  'vm_bestellungen',
  'vm_snapshots',
  'vm_medien',
  'vm_sync_nonces',
  'vm_ereignisse',
  'extern_sessions',
  'extern_refresh_tokens',
]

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

/**
 * Dieselben Aufrufe, aber auf der Verbindung der Transaktion des Läufers
 * (ohne `transaction` laufen sie wie früher einzeln). Eine halbe Migration
 * bleibt so nie stehen.
 */
function scoped(queryInterface, transaction) {
  if (!transaction) return queryInterface
  const t = { transaction }
  return {
    showAllTables: () => queryInterface.showAllTables(t),
    showIndex: (table) => queryInterface.showIndex(table, t),
    addIndex: (table, fields, o) =>
      queryInterface.addIndex(table, fields, { ...o, ...t }),
    createTable: (name, cols) => queryInterface.createTable(name, cols, t),
    bulkInsert: (table, rows) => queryInterface.bulkInsert(table, rows, t),
    dropTable: (name) => queryInterface.dropTable(name, t),
    sequelize: {
      query: (sql, o) => queryInterface.sequelize.query(sql, { ...o, ...t }),
    },
  }
}

const id = (Sequelize) => ({
  type: Sequelize.INTEGER,
  autoIncrement: true,
  primaryKey: true,
  allowNull: false,
})

module.exports = {
  TABLES,

  async up(rawQueryInterface, Sequelize, options) {
    const queryInterface = scoped(rawQueryInterface, options?.transaction)
    const existing = await tableNames(queryInterface)
    const create = async (name, columns) => {
      if (!existing.includes(name)) {
        await queryInterface.createTable(name, columns)
      }
    }

    await create('vm_meta', {
      key: { type: Sequelize.STRING(40), primaryKey: true, allowNull: false },
      value: { type: Sequelize.TEXT, allowNull: false },
    })
    // Die Instanz entsteht genau einmal, mit der Datenbank (§4.2, §4.6).
    const [rows] = await queryInterface.sequelize.query(
      "SELECT value FROM vm_meta WHERE key = 'instanz'"
    )
    if (rows.length === 0) {
      await queryInterface.bulkInsert('vm_meta', [
        { key: 'instanz', value: crypto.randomBytes(16).toString('base64url') },
      ])
    }

    await create('vm_karten', {
      id: id(Sequelize),
      karten_nummer: { type: Sequelize.STRING(8), allowNull: false },
      geheimnis_hash: { type: Sequelize.STRING(64), allowNull: false },
      qr_schluessel: { type: Sequelize.STRING(64), allowNull: false },
      status: {
        type: Sequelize.STRING(16),
        allowNull: false,
        defaultValue: 'aktiv',
      },
      zustand_json: { type: Sequelize.TEXT, allowNull: true },
      zustand_version: { type: Sequelize.STRING(64), allowNull: true },
      zustand_at: { type: Sequelize.DATE, allowNull: true },
      erstellt_at: { type: Sequelize.DATE, allowNull: false },
      letzte_anmeldung_at: { type: Sequelize.STRING(10), allowNull: true },
      box_quittiert_at: { type: Sequelize.DATE, allowNull: true },
    })
    await ensureIndex(
      queryInterface,
      'vm_karten',
      'vm_karten_nummer_unique',
      ['karten_nummer'],
      true
    )
    await ensureIndex(
      queryInterface,
      'vm_karten',
      'vm_karten_quittung_index',
      ['box_quittiert_at'],
      false
    )

    await create('vm_bestellungen', {
      id: id(Sequelize),
      uid: { type: Sequelize.STRING(22), allowNull: false },
      karte_id: { type: Sequelize.INTEGER, allowNull: false },
      bestell_id: { type: Sequelize.STRING(64), allowNull: false },
      reference: { type: Sequelize.STRING(8), allowNull: false },
      abholtag: { type: Sequelize.STRING(10), allowNull: false },
      eingabe_json: { type: Sequelize.TEXT, allowNull: true },
      anzeige_json: { type: Sequelize.TEXT, allowNull: false },
      status: {
        type: Sequelize.STRING(16),
        allowNull: false,
        defaultValue: 'eingegangen',
      },
      status_json: { type: Sequelize.TEXT, allowNull: true },
      status_version: { type: Sequelize.STRING(64), allowNull: true },
      eingegangen_at: { type: Sequelize.DATE, allowNull: false },
      box_quittiert_at: { type: Sequelize.DATE, allowNull: true },
      box_ergebnis: { type: Sequelize.STRING(16), allowNull: true },
    })
    await ensureIndex(
      queryInterface,
      'vm_bestellungen',
      'vm_bestellungen_uid_unique',
      ['uid'],
      true
    )
    await ensureIndex(
      queryInterface,
      'vm_bestellungen',
      'vm_bestellungen_karte_bestell_unique',
      ['karte_id', 'bestell_id'],
      true
    )
    await ensureIndex(
      queryInterface,
      'vm_bestellungen',
      'vm_bestellungen_quittung_index',
      ['box_quittiert_at'],
      false
    )

    await create('vm_snapshots', {
      art: { type: Sequelize.STRING(16), primaryKey: true, allowNull: false },
      version: { type: Sequelize.STRING(64), allowNull: false },
      daten_json: { type: Sequelize.TEXT, allowNull: false },
      erhalten_at: { type: Sequelize.DATE, allowNull: false },
    })

    await create('vm_medien', {
      id: { type: Sequelize.STRING(22), primaryKey: true, allowNull: false },
      status: {
        type: Sequelize.STRING(8),
        allowNull: false,
        defaultValue: 'offen',
      },
      token_hash: { type: Sequelize.STRING(64), allowNull: true },
      mime: { type: Sequelize.STRING(16), allowNull: false },
      groesse: { type: Sequelize.INTEGER, allowNull: false },
      sha256: { type: Sequelize.STRING(64), allowNull: false },
      teile: { type: Sequelize.INTEGER, allowNull: false },
      erstellt_at: { type: Sequelize.DATE, allowNull: false },
      gueltig_bis: { type: Sequelize.DATE, allowNull: false },
    })
    await ensureIndex(
      queryInterface,
      'vm_medien',
      'vm_medien_token_index',
      ['token_hash'],
      false
    )

    await create('vm_sync_nonces', {
      nonce: { type: Sequelize.STRING(22), primaryKey: true, allowNull: false },
      behalten_bis: { type: Sequelize.INTEGER, allowNull: false },
    })
    await ensureIndex(
      queryInterface,
      'vm_sync_nonces',
      'vm_sync_nonces_bis_index',
      ['behalten_bis'],
      false
    )

    await create('vm_ereignisse', {
      id: id(Sequelize),
      art: { type: Sequelize.STRING(40), allowNull: false },
      tag: { type: Sequelize.STRING(10), allowNull: false },
      anzahl: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      gemeldet: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
    })
    await ensureIndex(
      queryInterface,
      'vm_ereignisse',
      'vm_ereignisse_art_tag_unique',
      ['art', 'tag'],
      true
    )

    // Sitzungen der Kontoart `kunde`: dieselben Spalten wie auf der Box
    await create('extern_sessions', {
      id: id(Sequelize),
      kind: { type: Sequelize.STRING(16), allowNull: false },
      account_id: { type: Sequelize.INTEGER, allowNull: false },
      expires_at: { type: Sequelize.DATE, allowNull: false },
      revoked_at: { type: Sequelize.DATE, allowNull: true },
      revoke_reason: { type: Sequelize.STRING(32), allowNull: true },
      user_agent: { type: Sequelize.STRING(255), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    })
    await create('extern_refresh_tokens', {
      id: id(Sequelize),
      token_hash: { type: Sequelize.STRING(128), allowNull: false },
      session_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'extern_sessions', key: 'id' },
        onDelete: 'CASCADE',
      },
      expires_at: { type: Sequelize.DATE, allowNull: false },
      revoked_at: { type: Sequelize.DATE, allowNull: true },
      replaced_by: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
    })
    await ensureIndex(
      queryInterface,
      'extern_sessions',
      'extern_sessions_account_index',
      ['kind', 'account_id'],
      false
    )
    await ensureIndex(
      queryInterface,
      'extern_refresh_tokens',
      'extern_refresh_tokens_hash_unique',
      ['token_hash'],
      true
    )
    await ensureIndex(
      queryInterface,
      'extern_refresh_tokens',
      'extern_refresh_tokens_session_index',
      ['session_id'],
      false
    )
  },

  async down(rawQueryInterface, _Sequelize, options) {
    const queryInterface = scoped(rawQueryInterface, options?.transaction)
    const existing = await tableNames(queryInterface)
    for (const name of [...TABLES].reverse()) {
      if (existing.includes(name)) await queryInterface.dropTable(name)
    }
  },
}
