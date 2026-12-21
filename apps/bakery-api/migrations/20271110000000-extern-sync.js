'use strict'

/**
 * TASK-111 T3a „Abgleich der Box mit der VM“ - additive, umkehrbare Migration.
 *
 * extern_sync_gesendet   was die Box der **aktuellen** VM-Instanz schon geschickt
 *                        hat: eine Zeile je `(instanz, art, schluessel)` mit der
 *                        `version` des Gesendeten (`art`: `karte` | `bestellung`;
 *                        `schluessel`: Kartennummer bzw. `uid`). Gleiche Version =
 *                        nichts zu tun. Beim Instanzwechsel fallen die Zeilen der
 *                        alten Instanz weg (Design §4.6, §8.2).
 *
 * kunden_karten.qr_schluessel   Schlüssel des Prüfcodes je Karte (43 Zeichen
 *                        base64url). Die VM würfelt ihn; die Box braucht ihn an der
 *                        Theke. Bestehende Karten (Entwicklungsdatenbanken) bekommen
 *                        hier einen zufälligen und gehen beim nächsten Vollabgleich
 *                        an die VM (§3.1).
 * eingang_entries.vm_bestellung `<instanz>:<uid>` einer Bestellung von der VM
 *                        (eindeutig; §4.6). Nie eine fortlaufende ID der VM.
 *
 * Idempotent: Tabellen, Spalten und Indizes nur, wenn sie fehlen.
 *
 * down(): löscht `extern_sync_gesendet`, lässt die zwei Spalten aber **bewusst
 * stehen** (dokumentierter No-op, wie `20271020000000-kunden-app.js`, TASK-107):
 * `removeColumn` baut die Tabelle unter SQLite neu und löschte dabei über
 * `ON DELETE CASCADE` alle `kunden_buchungen` bzw. `eingang_messages`. Beide
 * Spalten sind nullable und stören älteren Code nicht; ein erneutes up()
 * erkennt sie.
 */

const crypto = require('crypto')

const GESENDET = 'extern_sync_gesendet'
const KARTEN = 'kunden_karten'
const ENTRIES = 'eingang_entries'

/** Tables this migration creates (the pilot baseline test lists them). */
const TABLES = [GESENDET]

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
    if (!existing.includes(GESENDET)) {
      await queryInterface.createTable(GESENDET, {
        instanz: { type: Sequelize.STRING(32), allowNull: false },
        art: { type: Sequelize.STRING(16), allowNull: false },
        schluessel: { type: Sequelize.STRING(64), allowNull: false },
        version: { type: Sequelize.STRING(64), allowNull: false },
        gesendet_at: { type: Sequelize.DATE, allowNull: false },
      })
    }
    await ensureIndex(
      queryInterface,
      GESENDET,
      'extern_sync_gesendet_pk',
      ['instanz', 'art', 'schluessel'],
      true
    )

    const karten = await queryInterface.describeTable(KARTEN)
    if (!karten['qr_schluessel']) {
      await queryInterface.addColumn(KARTEN, 'qr_schluessel', {
        type: Sequelize.STRING(64),
        allowNull: true,
      })
    }
    // Karten ohne Schlüssel (Entwicklungsdatenbanken): jeder bekommt einen eigenen
    const ohne = await queryInterface.sequelize.query(
      'SELECT id FROM kunden_karten WHERE qr_schluessel IS NULL',
      { type: 'SELECT' }
    )
    for (const row of ohne) {
      await queryInterface.sequelize.query(
        'UPDATE kunden_karten SET qr_schluessel = :k WHERE id = :id',
        {
          replacements: {
            k: crypto.randomBytes(32).toString('base64url'),
            id: row.id,
          },
        }
      )
    }

    const entries = await queryInterface.describeTable(ENTRIES)
    if (!entries['vm_bestellung']) {
      await queryInterface.addColumn(ENTRIES, 'vm_bestellung', {
        type: Sequelize.STRING(64),
        allowNull: true,
      })
    }
    await ensureIndex(
      queryInterface,
      ENTRIES,
      'eingang_entries_vm_bestellung_unique',
      ['vm_bestellung'],
      true
    )
  },

  async down(queryInterface) {
    // `kunden_karten.qr_schluessel`, `eingang_entries.vm_bestellung` und ihr
    // Index bleiben stehen (siehe Kopf) - kein removeColumn unter SQLite.
    const existing = await tableNames(queryInterface)
    if (existing.includes(GESENDET)) await queryInterface.dropTable(GESENDET)
  },
}
