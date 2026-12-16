/**
 * Ein falscher Prüfcode oder eine unbekannte Karte an der Theke (TASK-105,
 * Review #274). Zählt die Sperren je Karte (5 in 10 Min.) und je Konto
 * (10 in 1 Std.) in der Datenbank, damit sie einen Neustart überleben. `am`
 * kommt von der Uhr des Dienstes; Zeilen älter als ein Tag werden gelöscht.
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class KundenScanFehler extends Model<
  InferAttributes<KundenScanFehler>,
  InferCreationAttributes<KundenScanFehler>
> {
  declare id: CreationOptional<number>
  declare userId: number | null
  declare kundeId: number | null
  declare am: Date

  static initModel(sequelize: Sequelize): typeof KundenScanFehler {
    KundenScanFehler.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        userId: { type: DataTypes.INTEGER, allowNull: true },
        kundeId: { type: DataTypes.INTEGER, allowNull: true },
        am: { type: DataTypes.DATE, allowNull: false },
      },
      {
        sequelize,
        modelName: 'KundenScanFehler',
        tableName: 'kunden_scan_fehler',
        underscored: true,
        timestamps: false,
      }
    )
    return KundenScanFehler
  }
}

export default KundenScanFehler
