'use strict'

/**
 * TASK-095 „WhatsApp-Freitext mit lokaler KI“ - additive, umkehrbare Migration.
 *
 * `eingang_entries` (alte Einträge bleiben gültig):
 *   kontext         frühere Nachrichten des Chats, die das Modell mitbekam
 *                   (JSON-Liste `[{ text, receivedAt }]`; Personendaten, wird
 *                   mit dem Eintrag anonymisiert). NULL bei Warenkorb-Einträgen.
 *   handled_reason  warum verworfen: `kein_bestellwunsch` („Kein Bestellwunsch“
 *                   bei einem KI-Vorschlag), sonst NULL. Bleibt nach der
 *                   Anonymisierung stehen (ein Code, kein Inhalt) - daraus
 *                   rechnet die Trefferquote.
 *
 * `eingang_ki_counters`: Zähler ohne Inhalte je Tag und Art (`modellfehler`,
 *   `zu_lang`, `keine_bestellung`), Primärschlüssel (day, kind).
 *
 * Idempotent: Spalten und Tabellen nur, wenn sie fehlen. `down()` entfernt genau
 * das, was `up()` angelegt hat.
 */

const ENTRIES = 'eingang_entries'
const COUNTERS = 'eingang_ki_counters'

/** Tables this migration creates (the pilot baseline test lists them). */
const TABLES = [COUNTERS]

async function tableNames(queryInterface) {
  return (await queryInterface.showAllTables()).map((t) =>
    typeof t === 'string' ? t : t.tableName
  )
}

module.exports = {
  TABLES,

  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable(ENTRIES)
    if (!columns['kontext']) {
      await queryInterface.addColumn(ENTRIES, 'kontext', {
        type: Sequelize.TEXT,
        allowNull: true,
      })
    }
    if (!columns['handled_reason']) {
      await queryInterface.addColumn(ENTRIES, 'handled_reason', {
        type: Sequelize.STRING(32),
        allowNull: true,
      })
    }
    if (!(await tableNames(queryInterface)).includes(COUNTERS)) {
      await queryInterface.createTable(COUNTERS, {
        day: { type: Sequelize.STRING(10), primaryKey: true, allowNull: false },
        kind: {
          type: Sequelize.STRING(24),
          primaryKey: true,
          allowNull: false,
        },
        count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
  },

  async down(queryInterface) {
    if ((await tableNames(queryInterface)).includes(COUNTERS)) {
      await queryInterface.dropTable(COUNTERS)
    }
    const columns = await queryInterface.describeTable(ENTRIES)
    for (const name of ['handled_reason', 'kontext']) {
      if (columns[name]) await queryInterface.removeColumn(ENTRIES, name)
    }
  },
}
