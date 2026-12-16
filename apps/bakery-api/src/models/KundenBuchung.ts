/**
 * Eine Buchung der Theke auf einer Kundenkarte (TASK-105): Stempel (+n),
 * Prämie (−Feldzahl) oder Gutschein-Einlösung. Rückgängig setzt
 * `storniertAt`; der Stand rechnet `cardBalance()` (`kundenkarte.core.js`).
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export const BUCHUNG_ARTEN = ['stempel', 'praemie', 'gutschein'] as const
export type BuchungArt = (typeof BUCHUNG_ARTEN)[number]

export class KundenBuchung extends Model<
  InferAttributes<KundenBuchung>,
  InferCreationAttributes<KundenBuchung>
> {
  declare id: CreationOptional<number>
  declare kundeId: number
  declare art: BuchungArt
  declare regelId: CreationOptional<number | null>
  declare gutscheinId: CreationOptional<number | null>
  declare anzahl: CreationOptional<number>
  /** Wer an der Theke gebucht hat (Verwaltung). */
  declare userId: CreationOptional<number | null>
  declare storniertAt: CreationOptional<Date | null>
  declare storniertBy: CreationOptional<number | null>
  declare createdAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof KundenBuchung {
    KundenBuchung.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        kundeId: { type: DataTypes.INTEGER, allowNull: false },
        art: { type: DataTypes.STRING(16), allowNull: false },
        regelId: { type: DataTypes.INTEGER, allowNull: true },
        gutscheinId: { type: DataTypes.INTEGER, allowNull: true },
        anzahl: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        userId: { type: DataTypes.INTEGER, allowNull: true },
        storniertAt: { type: DataTypes.DATE, allowNull: true },
        storniertBy: { type: DataTypes.INTEGER, allowNull: true },
        createdAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'KundenBuchung',
        tableName: 'kunden_buchungen',
        underscored: true,
        timestamps: true,
        updatedAt: false,
      }
    )
    return KundenBuchung
  }
}

export default KundenBuchung
