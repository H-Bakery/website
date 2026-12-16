'use strict'

/**
 * TASK-101 „Beiträge in der Verwaltung“ - additive, umkehrbare Migration.
 *
 * `beitraege`: Entwürfe für Social-Media-Kanäle (vom Marketing-Agenten oder
 *   einer Person), Freigabe durch einen Menschen, Zeitplan und Ergebnis je Kanal.
 *   art          morgengruss | verkaufsstart | angebot | ausverkauf | story | sonstiges
 *   status       entwurf → freigegeben → geplant → veroeffentlicht | fehler | verworfen
 *   texte        JSON: Text je Kanal (öffentlicher Inhalt, keine Personendaten)
 *   kanaele      JSON: Liste der Kanäle
 *   medien       JSON: Liste der `beitrag_medien.id`
 *   quelle       agent | person
 *   ergebnisse   JSON: je Kanal { ok, link?, fehler?, at } - nur Codes/Links, nie Zugangsdaten
 *   freigabe_automatisch  Freigabe laut Einstellung „nicht nötig“ (kein Mensch)
 * `beitrag_medien`: hochgeladene Fotos/Videos; die Datei liegt unter MEDIEN_DIR.
 * `beitrag_anlaesse`: offene Anlässe für den Agenten (Upload, Ausverkauf-Meldung).
 *
 * Idempotent: Tabellen und Indizes nur, wenn sie fehlen. Die Einstellungen
 * stehen in `app_settings` (Schlüssel `beitraege_einstellungen`).
 */

const BEITRAEGE = 'beitraege'
const MEDIEN = 'beitrag_medien'
const ANLAESSE = 'beitrag_anlaesse'

/** Tables this migration creates (the pilot baseline test lists them). */
const TABLES = [BEITRAEGE, MEDIEN, ANLAESSE]

async function tableNames(queryInterface) {
  return (await queryInterface.showAllTables()).map((t) =>
    typeof t === 'string' ? t : t.tableName
  )
}

const userRef = (Sequelize) => ({
  type: Sequelize.INTEGER,
  allowNull: true,
  references: { model: 'users', key: 'id' },
  onDelete: 'SET NULL',
})

async function ensureIndex(queryInterface, table, fields, name, unique) {
  const indexes = await queryInterface.showIndex(table)
  if (!indexes.some((i) => i.name === name)) {
    await queryInterface.addIndex(table, fields, { name, unique: !!unique })
  }
}

module.exports = {
  TABLES,

  async up(queryInterface, Sequelize) {
    const tables = await tableNames(queryInterface)
    if (!tables.includes(MEDIEN)) {
      await queryInterface.createTable(MEDIEN, {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false,
        },
        datei: { type: Sequelize.STRING(64), allowNull: false },
        typ: { type: Sequelize.STRING(8), allowNull: false },
        mime: { type: Sequelize.STRING(32), allowNull: false },
        groesse: { type: Sequelize.INTEGER, allowNull: false },
        breite: { type: Sequelize.INTEGER, allowNull: true },
        hoehe: { type: Sequelize.INTEGER, allowNull: true },
        dauer_sek: { type: Sequelize.INTEGER, allowNull: true },
        art: { type: Sequelize.STRING(16), allowNull: true },
        notiz: { type: Sequelize.STRING(280), allowNull: true },
        hochgeladen_von: userRef(Sequelize),
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    if (!tables.includes(ANLAESSE)) {
      await queryInterface.createTable(ANLAESSE, {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false,
        },
        typ: { type: Sequelize.STRING(16), allowNull: false },
        art: { type: Sequelize.STRING(16), allowNull: false },
        medium_id: {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: MEDIEN, key: 'id' },
          onDelete: 'SET NULL',
        },
        daten: { type: Sequelize.TEXT, allowNull: false, defaultValue: '{}' },
        status: {
          type: Sequelize.STRING(16),
          allowNull: false,
          defaultValue: 'offen',
        },
        beitrag_id: { type: Sequelize.INTEGER, allowNull: true },
        erstellt_von: userRef(Sequelize),
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    if (!tables.includes(BEITRAEGE)) {
      await queryInterface.createTable(BEITRAEGE, {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false,
        },
        art: { type: Sequelize.STRING(16), allowNull: false },
        status: {
          type: Sequelize.STRING(16),
          allowNull: false,
          defaultValue: 'entwurf',
        },
        titel: { type: Sequelize.STRING(120), allowNull: true },
        texte: { type: Sequelize.TEXT, allowNull: false, defaultValue: '{}' },
        kanaele: { type: Sequelize.TEXT, allowNull: false, defaultValue: '[]' },
        medien: { type: Sequelize.TEXT, allowNull: false, defaultValue: '[]' },
        geplant_fuer: { type: Sequelize.DATE, allowNull: true },
        quelle: {
          type: Sequelize.STRING(8),
          allowNull: false,
          defaultValue: 'agent',
        },
        erstellt_von: userRef(Sequelize),
        anlass_id: { type: Sequelize.INTEGER, allowNull: true },
        freigegeben_von: userRef(Sequelize),
        freigegeben_am: { type: Sequelize.DATE, allowNull: true },
        freigabe_automatisch: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        verworfen_von: userRef(Sequelize),
        verworfen_am: { type: Sequelize.DATE, allowNull: true },
        ergebnisse: { type: Sequelize.TEXT, allowNull: true },
        veroeffentlicht_am: { type: Sequelize.DATE, allowNull: true },
        fehler: { type: Sequelize.STRING(255), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    await ensureIndex(
      queryInterface,
      MEDIEN,
      ['datei'],
      'beitrag_medien_datei_unique',
      true
    )
    await ensureIndex(
      queryInterface,
      ANLAESSE,
      ['status'],
      'beitrag_anlaesse_status_index'
    )
    await ensureIndex(
      queryInterface,
      BEITRAEGE,
      ['status', 'geplant_fuer'],
      'beitraege_status_plan_index'
    )
  },

  async down(queryInterface) {
    const tables = await tableNames(queryInterface)
    for (const table of [BEITRAEGE, ANLAESSE, MEDIEN]) {
      if (tables.includes(table)) await queryInterface.dropTable(table)
    }
  },
}
