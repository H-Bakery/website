'use strict'

/**
 * TASK-093 „WhatsApp-Eingang“ - additive migration.
 *
 * `eingang_entries`: Nachrichten, die der Empfänger auf der Box (ein zweites
 * verknüpftes WhatsApp-Gerät) als Warenkorb-Bestellung erkannt hat. Sie sind
 * **keine** Vorbestellungen: bis ein Mensch in der Erfassungsmaske speichert,
 * zählen sie nirgends (nicht im Backzettel, nicht in der Abholliste).
 *
 *   source        `whatsapp`
 *   message_id    ID der WhatsApp-Nachricht; eindeutig je Quelle (idempotent)
 *   reference     Bestell-Nr. `W-XXXX` aus der Nachricht
 *   phone         Absender, E.164 (NULL, wenn WhatsApp ihn nicht nennt)
 *   push_name     Anzeigename in WhatsApp
 *   raw_text      Originaltext (Personendaten; wird anonymisiert)
 *   parsed        gelesene Bestellung als JSON (Personendaten; wird anonymisiert)
 *   status        `neu` → `uebernommen` | `verworfen`
 *   preorder_id   Vorbestellung nach „Übernehmen“ (NULL, wenn sie fehlt/gelöscht)
 *   received_at   Zeitpunkt laut WhatsApp
 *   handled_at/_by  wer es übernommen oder verworfen hat
 *   anonymized_at Personendaten gelöscht (14 Tage nach Erledigung, 30 Tage offen)
 *
 * Idempotent: Tabelle und Indizes werden nur angelegt, wenn sie fehlen.
 */

const TABLE = 'eingang_entries'
const UNIQUE_MESSAGE = 'eingang_entries_source_message_unique'
const STATUS_INDEX = 'eingang_entries_status_index'

/** Tables this migration creates (the pilot baseline test lists them). */
const TABLES = [TABLE]

async function tableNames(queryInterface) {
  return (await queryInterface.showAllTables()).map((t) =>
    typeof t === 'string' ? t : t.tableName
  )
}

module.exports = {
  TABLES,

  async up(queryInterface, Sequelize) {
    if (!(await tableNames(queryInterface)).includes(TABLE)) {
      await queryInterface.createTable(TABLE, {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false,
        },
        source: {
          type: Sequelize.STRING(16),
          allowNull: false,
          defaultValue: 'whatsapp',
        },
        message_id: { type: Sequelize.STRING(255), allowNull: false },
        reference: { type: Sequelize.STRING(16), allowNull: false },
        phone: { type: Sequelize.STRING(32), allowNull: true },
        push_name: { type: Sequelize.STRING(255), allowNull: true },
        raw_text: { type: Sequelize.TEXT, allowNull: false, defaultValue: '' },
        parsed: { type: Sequelize.TEXT, allowNull: true },
        status: {
          type: Sequelize.STRING(16),
          allowNull: false,
          defaultValue: 'neu',
        },
        preorder_id: { type: Sequelize.INTEGER, allowNull: true },
        received_at: { type: Sequelize.DATE, allowNull: false },
        handled_at: { type: Sequelize.DATE, allowNull: true },
        handled_by: {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: 'users', key: 'id' },
          onDelete: 'SET NULL',
        },
        anonymized_at: { type: Sequelize.DATE, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    const indexes = await queryInterface.showIndex(TABLE)
    if (!indexes.some((i) => i.name === UNIQUE_MESSAGE)) {
      await queryInterface.addIndex(TABLE, ['source', 'message_id'], {
        name: UNIQUE_MESSAGE,
        unique: true,
      })
    }
    if (!indexes.some((i) => i.name === STATUS_INDEX)) {
      await queryInterface.addIndex(TABLE, ['status'], { name: STATUS_INDEX })
    }
  },

  async down(queryInterface) {
    if ((await tableNames(queryInterface)).includes(TABLE)) {
      await queryInterface.dropTable(TABLE)
    }
  },
}
