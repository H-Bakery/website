/**
 * Offener Anlass für den Marketing-Agenten (TASK-101, Migration 20271001):
 * ein neuer Upload „aus der Backstube“ oder eine Meldung „Ausverkauf“. Der
 * Agent liest sie und legt einen Entwurf an (`beitragId`, Status `erledigt`).
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class BeitragAnlass extends Model<
  InferAttributes<BeitragAnlass>,
  InferCreationAttributes<BeitragAnlass>
> {
  declare id: CreationOptional<number>
  declare typ: 'upload' | 'ausverkauf'
  declare art: string
  declare mediumId: CreationOptional<number | null>
  /** JSON: bei `ausverkauf` Produkte, Uhrzeit, Rabatt, Notiz. */
  declare daten: CreationOptional<string>
  declare status: CreationOptional<
    'offen' | 'erledigt' | 'verworfen' | 'abgelaufen'
  >
  declare beitragId: CreationOptional<number | null>
  declare erstelltVon: CreationOptional<number | null>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof BeitragAnlass {
    BeitragAnlass.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        typ: { type: DataTypes.STRING(16), allowNull: false },
        art: { type: DataTypes.STRING(16), allowNull: false },
        mediumId: { type: DataTypes.INTEGER, allowNull: true },
        daten: { type: DataTypes.TEXT, allowNull: false, defaultValue: '{}' },
        status: {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: 'offen',
        },
        beitragId: { type: DataTypes.INTEGER, allowNull: true },
        erstelltVon: { type: DataTypes.INTEGER, allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'BeitragAnlass',
        tableName: 'beitrag_anlaesse',
        underscored: true,
        timestamps: true,
      }
    )
    return BeitragAnlass
  }
}

export default BeitragAnlass
