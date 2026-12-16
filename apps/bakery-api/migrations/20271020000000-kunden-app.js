'use strict'

/**
 * TASK-105 „Kunden-App“ - additive, umkehrbare Migration.
 *
 * kunden_karten           eine Karte der Kunden-App, **ohne Personendaten**:
 *   karten_nummer        6 Zeichen (`kundenkarte.core.js`), eindeutig
 *   geheimnis_hash       SHA-256 des Karten-Geheimnisses (nur das Handy kennt
 *                        es; damit holt es sich eine Sitzung)
 *   status               `aktiv` | `gesperrt`
 * kunden_stempelregeln   Stempelkarten, die der Inhaber anlegt (Name, Felder,
 *                        Tageslimit, Prämie, Kassenhinweis „In die Kasse“)
 * kunden_gutscheine      Rabatt-Gutscheine/Aktionen (keine Wertgutscheine), für
 *                        alle Karten, einmal je Karte einlösbar
 * kunden_buchungen       jede Buchung der Theke: `stempel` (+n), `praemie`
 *                        (−Feldzahl), `gutschein` (Einlösung); Rückgängig setzt
 *                        `storniert_at`, gelöscht wird nichts
 * kunden_scan_fehler     falsche Prüfcodes/unbekannte Karten an der Theke (Konto,
 *                        Karte, Zeit) - Sperren je Karte und je Konto überleben
 *                        einen Neustart; Zeilen älter als ein Tag werden gelöscht
 *
 * `eingang_entries` (alte Einträge bleiben gültig):
 *   extern_kunde_id      Karte, von der eine App-Bestellung kam (`source = app`)
 *   app_rueckfrage       Rückfrage der Bäckerei, die die App anzeigt
 *                        (Personendaten-nah: wird mit dem Eintrag anonymisiert)
 *
 * Idempotent: Tabellen, Spalten und Indizes nur, wenn sie fehlen.
 *
 * down(): löscht die `kunden_*`-Tabellen, lässt die zwei Spalten und den Index
 * an `eingang_entries` aber **bewusst stehen** (dokumentierter No-op, wie
 * TASK-107): `removeColumn` baut die Tabelle unter SQLite neu und löscht dabei
 * über `ON DELETE CASCADE` alle `eingang_messages` und verliert Indizes. Die
 * Spalten sind nullable und stören älteren Code nicht; ein erneutes up()
 * erkennt sie.
 */

const KUNDEN = 'kunden_karten'
const REGELN = 'kunden_stempelregeln'
const GUTSCHEINE = 'kunden_gutscheine'
const BUCHUNGEN = 'kunden_buchungen'
const SCAN_FEHLER = 'kunden_scan_fehler'
const ENTRIES = 'eingang_entries'

/** Tables this migration creates (the pilot baseline test lists them). */
const TABLES = [KUNDEN, REGELN, GUTSCHEINE, BUCHUNGEN, SCAN_FEHLER]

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

const id = (Sequelize) => ({
  type: Sequelize.INTEGER,
  autoIncrement: true,
  primaryKey: true,
  allowNull: false,
})

module.exports = {
  TABLES,

  async up(queryInterface, Sequelize) {
    const existing = await tableNames(queryInterface)
    if (!existing.includes(KUNDEN)) {
      await queryInterface.createTable(KUNDEN, {
        id: id(Sequelize),
        karten_nummer: { type: Sequelize.STRING(8), allowNull: false },
        geheimnis_hash: { type: Sequelize.STRING(128), allowNull: false },
        status: {
          type: Sequelize.STRING(16),
          allowNull: false,
          defaultValue: 'aktiv',
        },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    if (!existing.includes(REGELN)) {
      await queryInterface.createTable(REGELN, {
        id: id(Sequelize),
        name: { type: Sequelize.STRING(60), allowNull: false },
        stempel_ziel: { type: Sequelize.INTEGER, allowNull: false },
        tageslimit: { type: Sequelize.INTEGER, allowNull: false },
        praemie: { type: Sequelize.STRING(80), allowNull: false },
        beschreibung: { type: Sequelize.STRING(200), allowNull: true },
        stempel_hinweis: { type: Sequelize.STRING(200), allowNull: true },
        kassen_hinweis: { type: Sequelize.STRING(200), allowNull: true },
        aktiv: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    if (!existing.includes(GUTSCHEINE)) {
      await queryInterface.createTable(GUTSCHEINE, {
        id: id(Sequelize),
        titel: { type: Sequelize.STRING(80), allowNull: false },
        wert: { type: Sequelize.STRING(12), allowNull: false },
        bedingung: { type: Sequelize.STRING(200), allowNull: true },
        kassen_hinweis: { type: Sequelize.STRING(200), allowNull: true },
        gueltig_von: { type: Sequelize.STRING(10), allowNull: true },
        gueltig_bis: { type: Sequelize.STRING(10), allowNull: false },
        aktiv: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    if (!existing.includes(BUCHUNGEN)) {
      await queryInterface.createTable(BUCHUNGEN, {
        id: id(Sequelize),
        kunde_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: KUNDEN, key: 'id' },
          onDelete: 'CASCADE',
        },
        art: { type: Sequelize.STRING(16), allowNull: false },
        regel_id: { type: Sequelize.INTEGER, allowNull: true },
        gutschein_id: { type: Sequelize.INTEGER, allowNull: true },
        anzahl: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        user_id: { type: Sequelize.INTEGER, allowNull: true },
        storniert_at: { type: Sequelize.DATE, allowNull: true },
        storniert_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    if (!existing.includes(SCAN_FEHLER)) {
      await queryInterface.createTable(SCAN_FEHLER, {
        id: id(Sequelize),
        user_id: { type: Sequelize.INTEGER, allowNull: true },
        kunde_id: { type: Sequelize.INTEGER, allowNull: true },
        am: { type: Sequelize.DATE, allowNull: false },
      })
    }
    await ensureIndex(
      queryInterface,
      SCAN_FEHLER,
      'kunden_scan_fehler_user_index',
      ['user_id', 'am'],
      false
    )
    await ensureIndex(
      queryInterface,
      SCAN_FEHLER,
      'kunden_scan_fehler_kunde_index',
      ['kunde_id', 'am'],
      false
    )
    await ensureIndex(
      queryInterface,
      KUNDEN,
      'kunden_karten_nummer_unique',
      ['karten_nummer'],
      true
    )
    await ensureIndex(
      queryInterface,
      BUCHUNGEN,
      'kunden_buchungen_kunde_index',
      ['kunde_id'],
      false
    )
    await ensureIndex(
      queryInterface,
      BUCHUNGEN,
      'kunden_buchungen_gutschein_index',
      ['gutschein_id'],
      false
    )

    const columns = await queryInterface.describeTable(ENTRIES)
    if (!columns['extern_kunde_id']) {
      await queryInterface.addColumn(ENTRIES, 'extern_kunde_id', {
        type: Sequelize.INTEGER,
        allowNull: true,
      })
    }
    if (!columns['app_rueckfrage']) {
      await queryInterface.addColumn(ENTRIES, 'app_rueckfrage', {
        type: Sequelize.TEXT,
        allowNull: true,
      })
    }
    await ensureIndex(
      queryInterface,
      ENTRIES,
      'eingang_entries_extern_kunde_index',
      ['extern_kunde_id'],
      false
    )
  },

  async down(queryInterface) {
    // `eingang_entries.extern_kunde_id`, `app_rueckfrage` und ihr Index
    // bleiben stehen (siehe Kopf) - kein removeColumn unter SQLite.
    const existing = await tableNames(queryInterface)
    for (const table of [SCAN_FEHLER, BUCHUNGEN, GUTSCHEINE, REGELN, KUNDEN]) {
      if (existing.includes(table)) await queryInterface.dropTable(table)
    }
  },
}
