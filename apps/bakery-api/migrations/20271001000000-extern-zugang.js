'use strict'

/**
 * TASK-104 „Öffentlicher Zugang“ - additive migration.
 *
 * Die Sitzungen der externen Konten (Partner, später Kunden-App), **getrennt**
 * von `auth_sessions`/`refresh_tokens` der Verwaltung: kein gemeinsamer
 * Fremdschlüssel, keine gemeinsame Tabelle, ein anderes Signaturgeheimnis.
 *
 * extern_sessions        eine Anmeldung eines externen Kontos
 *   kind                 `partner` | `kunde`
 *   account_id           Id des Kontos in der Tabelle dieser Art (kein FK:
 *                        jede Art hat ihre eigene Tabelle)
 *   expires_at/revoked_at/revoke_reason
 * extern_refresh_tokens  Refresh-Token mit Rotation; nur der SHA-256 liegt hier
 *
 * Idempotent: Tabellen und Indizes werden nur angelegt, wenn sie fehlen.
 */

const SESSIONS = 'extern_sessions'
const TOKENS = 'extern_refresh_tokens'
const SESSION_ACCOUNT_INDEX = 'extern_sessions_account_index'
const TOKEN_HASH_UNIQUE = 'extern_refresh_tokens_hash_unique'
const TOKEN_SESSION_INDEX = 'extern_refresh_tokens_session_index'

/** Tables this migration creates (the pilot baseline test lists them). */
const TABLES = [SESSIONS, TOKENS]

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

module.exports = {
  TABLES,

  async up(queryInterface, Sequelize) {
    const existing = await tableNames(queryInterface)
    if (!existing.includes(SESSIONS)) {
      await queryInterface.createTable(SESSIONS, {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false,
        },
        kind: { type: Sequelize.STRING(16), allowNull: false },
        account_id: { type: Sequelize.INTEGER, allowNull: false },
        expires_at: { type: Sequelize.DATE, allowNull: false },
        revoked_at: { type: Sequelize.DATE, allowNull: true },
        revoke_reason: { type: Sequelize.STRING(32), allowNull: true },
        user_agent: { type: Sequelize.STRING(255), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    if (!existing.includes(TOKENS)) {
      await queryInterface.createTable(TOKENS, {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false,
        },
        token_hash: { type: Sequelize.STRING(128), allowNull: false },
        session_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: SESSIONS, key: 'id' },
          onDelete: 'CASCADE',
        },
        expires_at: { type: Sequelize.DATE, allowNull: false },
        revoked_at: { type: Sequelize.DATE, allowNull: true },
        replaced_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    await ensureIndex(
      queryInterface,
      SESSIONS,
      SESSION_ACCOUNT_INDEX,
      ['kind', 'account_id'],
      false
    )
    await ensureIndex(
      queryInterface,
      TOKENS,
      TOKEN_HASH_UNIQUE,
      ['token_hash'],
      true
    )
    await ensureIndex(
      queryInterface,
      TOKENS,
      TOKEN_SESSION_INDEX,
      ['session_id'],
      false
    )
  },

  async down(queryInterface) {
    const existing = await tableNames(queryInterface)
    if (existing.includes(TOKENS)) await queryInterface.dropTable(TOKENS)
    if (existing.includes(SESSIONS)) await queryInterface.dropTable(SESSIONS)
  },
}
