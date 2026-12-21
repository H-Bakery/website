/**
 * Was die Box der aktuellen VM-Instanz schon geschickt hat (TASK-111 T3a,
 * Migration 20271110): je `(instanz, art, schluessel)` die `version` des
 * Gesendeten. Gleiche Version = nichts zu tun. Keine Personendaten: der
 * Schlüssel ist eine Kartennummer bzw. die zufällige `uid` einer Bestellung.
 */
import {
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export const SYNC_ARTEN = ['karte', 'bestellung'] as const
export type SyncArt = (typeof SYNC_ARTEN)[number]

export class ExternSyncGesendet extends Model<
  InferAttributes<ExternSyncGesendet>,
  InferCreationAttributes<ExternSyncGesendet>
> {
  declare instanz: string
  declare art: SyncArt
  declare schluessel: string
  declare version: string
  declare gesendetAt: Date

  static initModel(sequelize: Sequelize): typeof ExternSyncGesendet {
    ExternSyncGesendet.init(
      {
        instanz: { type: DataTypes.STRING(32), primaryKey: true },
        art: { type: DataTypes.STRING(16), primaryKey: true },
        schluessel: { type: DataTypes.STRING(64), primaryKey: true },
        version: { type: DataTypes.STRING(64), allowNull: false },
        gesendetAt: { type: DataTypes.DATE, allowNull: false },
      },
      {
        sequelize,
        modelName: 'ExternSyncGesendet',
        tableName: 'extern_sync_gesendet',
        underscored: true,
        timestamps: false,
      }
    )
    return ExternSyncGesendet
  }
}

export default ExternSyncGesendet
