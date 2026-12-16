/**
 * Eine Stempelkarte, wie der Inhaber sie einstellt (TASK-105). Zum Start gibt
 * es eine (Tagesbrot); das Modell erlaubt mehrere.
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class KundenStempelregel extends Model<
  InferAttributes<KundenStempelregel>,
  InferCreationAttributes<KundenStempelregel>
> {
  declare id: CreationOptional<number>
  declare name: string
  /** Felder bis zur Prämie (2 … 20). */
  declare stempelZiel: number
  /** Höchstens so viele Stempel je Karte und Tag. */
  declare tageslimit: number
  declare praemie: string
  declare beschreibung: CreationOptional<string | null>
  /** Was die Theke nach einem Stempel in die Kasse bucht (meist nichts). */
  declare stempelHinweis: CreationOptional<string | null>
  /** Freitext „In die Kasse“ für die Prämie. */
  declare kassenHinweis: CreationOptional<string | null>
  declare aktiv: CreationOptional<boolean>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof KundenStempelregel {
    KundenStempelregel.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        name: { type: DataTypes.STRING(60), allowNull: false },
        stempelZiel: { type: DataTypes.INTEGER, allowNull: false },
        tageslimit: { type: DataTypes.INTEGER, allowNull: false },
        praemie: { type: DataTypes.STRING(80), allowNull: false },
        beschreibung: { type: DataTypes.STRING(200), allowNull: true },
        stempelHinweis: { type: DataTypes.STRING(200), allowNull: true },
        kassenHinweis: { type: DataTypes.STRING(200), allowNull: true },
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
        modelName: 'KundenStempelregel',
        tableName: 'kunden_stempelregeln',
        underscored: true,
        timestamps: true,
      }
    )
    return KundenStempelregel
  }
}

export default KundenStempelregel
