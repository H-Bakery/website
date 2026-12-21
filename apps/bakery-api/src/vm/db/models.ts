/**
 * Modelle der VM-Datenbank (TASK-111, Design §7). Eigene Klassen, eigene
 * Sequelize-Instanz: kein Import aus `src/models/index.ts` (das sind die
 * Modelle der Box). Nur die zwei Sitzungsmodelle sind geteilt - als
 * **Unterklassen**, damit Box und VM im selben Prozess (Tests) nicht dieselbe
 * Klasse an zwei Datenbanken binden.
 */
import { DataTypes, Model, Sequelize } from 'sequelize'

import { ExternRefreshToken } from '../../models/ExternRefreshToken'
import { ExternSession } from '../../models/ExternSession'

export class VmMeta extends Model {
  declare key: string
  declare value: string
}

export class VmKarte extends Model {
  declare id: number
  declare kartenNummer: string
  declare geheimnisHash: string
  declare qrSchluessel: string
  declare status: 'aktiv' | 'gesperrt'
  declare zustandJson: string | null
  declare zustandVersion: string | null
  declare zustandAt: Date | null
  declare erstelltAt: Date
  declare letzteAnmeldungAt: string | null
  declare boxQuittiertAt: Date | null
}

export class VmBestellung extends Model {
  declare id: number
  declare uid: string
  declare karteId: number
  declare bestellId: string
  declare reference: string
  declare abholtag: string
  declare eingabeJson: string | null
  declare anzeigeJson: string
  declare status: 'eingegangen' | 'rueckfrage' | 'bestaetigt' | 'abgelehnt'
  declare statusJson: string | null
  declare statusVersion: string | null
  declare eingegangenAt: Date
  declare boxQuittiertAt: Date | null
  declare boxErgebnis: 'eingang' | 'ungueltig' | null
}

export class VmSnapshot extends Model {
  declare art: 'sortiment' | 'zeiten' | 'kundenkarte'
  declare version: string
  declare datenJson: string
  declare erhaltenAt: Date
}

export class VmMedium extends Model {
  declare id: string
  declare status: 'offen' | 'fertig'
  declare tokenHash: string | null
  declare mime: 'image/jpeg' | 'video/mp4'
  declare groesse: number
  declare sha256: string
  declare teile: number
  declare erstelltAt: Date
  declare gueltigBis: Date
}

export class VmNonce extends Model {
  declare nonce: string
  declare behaltenBis: number
}

export class VmEreignis extends Model {
  declare id: number
  declare art: string
  declare tag: string
  declare anzahl: number
  declare gemeldet: number
}

export class VmExternSession extends ExternSession {}
export class VmExternRefreshToken extends ExternRefreshToken {}

export interface VmModels {
  VmMeta: typeof VmMeta
  VmKarte: typeof VmKarte
  VmBestellung: typeof VmBestellung
  VmSnapshot: typeof VmSnapshot
  VmMedium: typeof VmMedium
  VmNonce: typeof VmNonce
  VmEreignis: typeof VmEreignis
  ExternSession: typeof VmExternSession
  ExternRefreshToken: typeof VmExternRefreshToken
}

const base = (table: string, extra: object = {}) => ({
  tableName: table,
  underscored: true,
  timestamps: false,
  ...extra,
})

const T = DataTypes

/**
 * Bindet die Modelle an die VM-Datenbank. Mehrfach pro Prozess erlaubt (jeder
 * Aufruf braucht eine **eigene** Sequelize-Instanz: die Klassen sind global,
 * der letzte Aufruf gewinnt - ein Prozess hat eine VM-Datenbank).
 */
export function initVmModels(sequelize: Sequelize): VmModels {
  VmMeta.init(
    {
      key: { type: T.STRING(40), primaryKey: true },
      value: { type: T.TEXT, allowNull: false },
    },
    { sequelize, modelName: 'VmMeta', ...base('vm_meta') }
  )
  VmKarte.init(
    {
      id: { type: T.INTEGER, autoIncrement: true, primaryKey: true },
      kartenNummer: { type: T.STRING(8), allowNull: false },
      geheimnisHash: { type: T.STRING(64), allowNull: false },
      qrSchluessel: { type: T.STRING(64), allowNull: false },
      status: { type: T.STRING(16), allowNull: false, defaultValue: 'aktiv' },
      zustandJson: { type: T.TEXT, allowNull: true },
      zustandVersion: { type: T.STRING(64), allowNull: true },
      zustandAt: { type: T.DATE, allowNull: true },
      erstelltAt: { type: T.DATE, allowNull: false },
      letzteAnmeldungAt: { type: T.STRING(10), allowNull: true },
      boxQuittiertAt: { type: T.DATE, allowNull: true },
    },
    { sequelize, modelName: 'VmKarte', ...base('vm_karten') }
  )
  VmBestellung.init(
    {
      id: { type: T.INTEGER, autoIncrement: true, primaryKey: true },
      uid: { type: T.STRING(22), allowNull: false },
      karteId: { type: T.INTEGER, allowNull: false },
      bestellId: { type: T.STRING(64), allowNull: false },
      reference: { type: T.STRING(8), allowNull: false },
      abholtag: { type: T.STRING(10), allowNull: false },
      eingabeJson: { type: T.TEXT, allowNull: true },
      anzeigeJson: { type: T.TEXT, allowNull: false },
      status: {
        type: T.STRING(16),
        allowNull: false,
        defaultValue: 'eingegangen',
      },
      statusJson: { type: T.TEXT, allowNull: true },
      statusVersion: { type: T.STRING(64), allowNull: true },
      eingegangenAt: { type: T.DATE, allowNull: false },
      boxQuittiertAt: { type: T.DATE, allowNull: true },
      boxErgebnis: { type: T.STRING(16), allowNull: true },
    },
    { sequelize, modelName: 'VmBestellung', ...base('vm_bestellungen') }
  )
  VmSnapshot.init(
    {
      art: { type: T.STRING(16), primaryKey: true },
      version: { type: T.STRING(64), allowNull: false },
      datenJson: { type: T.TEXT, allowNull: false },
      erhaltenAt: { type: T.DATE, allowNull: false },
    },
    { sequelize, modelName: 'VmSnapshot', ...base('vm_snapshots') }
  )
  VmMedium.init(
    {
      id: { type: T.STRING(22), primaryKey: true },
      status: { type: T.STRING(8), allowNull: false, defaultValue: 'offen' },
      tokenHash: { type: T.STRING(64), allowNull: true },
      mime: { type: T.STRING(16), allowNull: false },
      groesse: { type: T.INTEGER, allowNull: false },
      sha256: { type: T.STRING(64), allowNull: false },
      teile: { type: T.INTEGER, allowNull: false },
      erstelltAt: { type: T.DATE, allowNull: false },
      gueltigBis: { type: T.DATE, allowNull: false },
    },
    { sequelize, modelName: 'VmMedium', ...base('vm_medien') }
  )
  VmNonce.init(
    {
      nonce: { type: T.STRING(22), primaryKey: true },
      behaltenBis: { type: T.INTEGER, allowNull: false },
    },
    { sequelize, modelName: 'VmNonce', ...base('vm_sync_nonces') }
  )
  VmEreignis.init(
    {
      id: { type: T.INTEGER, autoIncrement: true, primaryKey: true },
      art: { type: T.STRING(40), allowNull: false },
      tag: { type: T.STRING(10), allowNull: false },
      anzahl: { type: T.INTEGER, allowNull: false, defaultValue: 0 },
      gemeldet: { type: T.INTEGER, allowNull: false, defaultValue: 0 },
    },
    { sequelize, modelName: 'VmEreignis', ...base('vm_ereignisse') }
  )
  ExternSession.initModel(sequelize, VmExternSession)
  ExternRefreshToken.initModel(sequelize, VmExternRefreshToken)
  return {
    VmMeta,
    VmKarte,
    VmBestellung,
    VmSnapshot,
    VmMedium,
    VmNonce,
    VmEreignis,
    ExternSession: VmExternSession,
    ExternRefreshToken: VmExternRefreshToken,
  }
}
