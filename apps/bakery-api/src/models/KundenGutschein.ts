/**
 * Ein Rabatt-Gutschein bzw. eine Aktion der Kunden-App (TASK-105): gilt für
 * alle Karten, einmal je Karte. Keine Wertgutscheine.
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class KundenGutschein extends Model<
  InferAttributes<KundenGutschein>,
  InferCreationAttributes<KundenGutschein>
> {
  declare id: CreationOptional<number>
  declare titel: string
  /** Kurz, z. B. „−10 %“. */
  declare wert: string
  declare bedingung: CreationOptional<string | null>
  /** Freitext „In die Kasse“, den die Theke wörtlich zeigt. */
  declare kassenHinweis: CreationOptional<string | null>
  /** `YYYY-MM-DD` (Berlin) oder `null` = ab sofort. */
  declare gueltigVon: CreationOptional<string | null>
  declare gueltigBis: string
  declare aktiv: CreationOptional<boolean>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof KundenGutschein {
    KundenGutschein.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        titel: { type: DataTypes.STRING(80), allowNull: false },
        wert: { type: DataTypes.STRING(12), allowNull: false },
        bedingung: { type: DataTypes.STRING(200), allowNull: true },
        kassenHinweis: { type: DataTypes.STRING(200), allowNull: true },
        gueltigVon: { type: DataTypes.STRING(10), allowNull: true },
        gueltigBis: { type: DataTypes.STRING(10), allowNull: false },
        aktiv: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'KundenGutschein',
        tableName: 'kunden_gutscheine',
        underscored: true,
        timestamps: true,
      }
    )
    return KundenGutschein
  }
}

export default KundenGutschein
