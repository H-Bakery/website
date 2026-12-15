'use strict'

/**
 * TASK-094 „WhatsApp-Antworten an Kunden“ - additive, umkehrbare Migration.
 *
 * `eingang_entries` (Spalten dazu, alte Einträge bleiben gültig - ohne
 * `chat_jid` gibt es für sie weder Reaktionen noch Texte):
 *   chat_jid          rohe `remoteJid` des Einzelchats (Personendaten, anonymisiert)
 *   message_key       `{ id, remoteJid, participant? }` als JSON (anonymisiert)
 *   reaction          zuletzt gewünschte Reaktion (💤 / 👀 / ✅), NULL = keine
 *   last_incoming_at  letzte eingehende Nachricht des Chats (7-Tage-Regel)
 *   question_open_at  „Rückfrage offen“ seit (NULL = keine)
 *   reply_unseen_at   Antwort des Kunden, noch nicht gesehen (NULL = keine)
 *
 * `eingang_messages`: Folgenachrichten des Kunden zu einem Eintrag
 *   (`message_id` je Eintrag eindeutig = idempotent; Text wird anonymisiert).
 * `eingang_outbox`: Aufträge an den Empfänger (Reaktion oder Text) mit Lease,
 *   Zustand und Fehlercode (kein Fehlertext); Text wird anonymisiert.
 * `app_settings`: kleine Einstellungen (Schlüssel/Wert), z. B. die
 *   Öffnungszeiten für die Reaktionen 💤/👀.
 *
 * Idempotent: Tabellen, Spalten und Indizes nur, wenn sie fehlen. `down()`
 * entfernt genau das, was `up()` angelegt hat.
 */

const ENTRIES = 'eingang_entries'
const MESSAGES = 'eingang_messages'
const OUTBOX = 'eingang_outbox'
const SETTINGS = 'app_settings'

const MESSAGES_UNIQUE = 'eingang_messages_entry_message_unique'
const OUTBOX_DUE = 'eingang_outbox_status_index'
const OUTBOX_ENTRY = 'eingang_outbox_entry_index'
const ENTRIES_CHAT = 'eingang_entries_chat_jid_index'

/** Tables this migration creates (the pilot baseline test lists them). */
const TABLES = [MESSAGES, OUTBOX, SETTINGS]

async function tableNames(queryInterface) {
  return (await queryInterface.showAllTables()).map((t) =>
    typeof t === 'string' ? t : t.tableName
  )
}

module.exports = {
  TABLES,

  async up(queryInterface, Sequelize) {
    const tables = await tableNames(queryInterface)
    const columns = await queryInterface.describeTable(ENTRIES)
    const add = async (name, definition) => {
      if (!columns[name])
        await queryInterface.addColumn(ENTRIES, name, definition)
    }
    await add('chat_jid', { type: Sequelize.STRING(128), allowNull: true })
    await add('message_key', { type: Sequelize.TEXT, allowNull: true })
    await add('reaction', { type: Sequelize.STRING(16), allowNull: true })
    await add('last_incoming_at', { type: Sequelize.DATE, allowNull: true })
    await add('question_open_at', { type: Sequelize.DATE, allowNull: true })
    await add('reply_unseen_at', { type: Sequelize.DATE, allowNull: true })
    const entryIndexes = await queryInterface.showIndex(ENTRIES)
    if (!entryIndexes.some((i) => i.name === ENTRIES_CHAT)) {
      await queryInterface.addIndex(ENTRIES, ['chat_jid'], {
        name: ENTRIES_CHAT,
      })
    }

    if (!tables.includes(MESSAGES)) {
      await queryInterface.createTable(MESSAGES, {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false,
        },
        entry_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: ENTRIES, key: 'id' },
          onDelete: 'CASCADE',
        },
        message_id: { type: Sequelize.STRING(255), allowNull: false },
        text: { type: Sequelize.TEXT, allowNull: false, defaultValue: '' },
        received_at: { type: Sequelize.DATE, allowNull: false },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    const messageIndexes = await queryInterface.showIndex(MESSAGES)
    if (!messageIndexes.some((i) => i.name === MESSAGES_UNIQUE)) {
      await queryInterface.addIndex(MESSAGES, ['entry_id', 'message_id'], {
        name: MESSAGES_UNIQUE,
        unique: true,
      })
    }

    if (!tables.includes(OUTBOX)) {
      await queryInterface.createTable(OUTBOX, {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false,
        },
        entry_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: ENTRIES, key: 'id' },
          onDelete: 'CASCADE',
        },
        art: { type: Sequelize.STRING(16), allowNull: false },
        kind: { type: Sequelize.STRING(16), allowNull: true },
        emoji: { type: Sequelize.STRING(16), allowNull: true },
        text: { type: Sequelize.TEXT, allowNull: true },
        status: {
          type: Sequelize.STRING(16),
          allowNull: false,
          defaultValue: 'wartet',
        },
        attempts: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
        lease_until: { type: Sequelize.DATE, allowNull: true },
        error_code: { type: Sequelize.STRING(64), allowNull: true },
        wa_message_id: { type: Sequelize.STRING(255), allowNull: true },
        queued_at: { type: Sequelize.DATE, allowNull: false },
        sent_at: { type: Sequelize.DATE, allowNull: true },
        created_by: {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: 'users', key: 'id' },
          onDelete: 'SET NULL',
        },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    const outboxIndexes = await queryInterface.showIndex(OUTBOX)
    if (!outboxIndexes.some((i) => i.name === OUTBOX_DUE)) {
      await queryInterface.addIndex(OUTBOX, ['status', 'lease_until'], {
        name: OUTBOX_DUE,
      })
    }
    if (!outboxIndexes.some((i) => i.name === OUTBOX_ENTRY)) {
      await queryInterface.addIndex(OUTBOX, ['entry_id'], {
        name: OUTBOX_ENTRY,
      })
    }

    if (!tables.includes(SETTINGS)) {
      await queryInterface.createTable(SETTINGS, {
        key: { type: Sequelize.STRING(64), primaryKey: true, allowNull: false },
        value: { type: Sequelize.TEXT, allowNull: false },
        updated_by: {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: 'users', key: 'id' },
          onDelete: 'SET NULL',
        },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
  },

  async down(queryInterface) {
    const tables = await tableNames(queryInterface)
    for (const table of [OUTBOX, MESSAGES, SETTINGS]) {
      if (tables.includes(table)) await queryInterface.dropTable(table)
    }
    if (tables.includes(ENTRIES)) {
      const indexes = await queryInterface.showIndex(ENTRIES)
      if (indexes.some((i) => i.name === ENTRIES_CHAT)) {
        await queryInterface.removeIndex(ENTRIES, ENTRIES_CHAT)
      }
      const columns = await queryInterface.describeTable(ENTRIES)
      for (const name of [
        'reply_unseen_at',
        'question_open_at',
        'last_incoming_at',
        'reaction',
        'message_key',
        'chat_jid',
      ]) {
        if (columns[name]) await queryInterface.removeColumn(ENTRIES, name)
      }
    }
  },
}
