/**
 * Ein Beitrag (TASK-101, Migration 20271001): Entwurf für Social-Media-Kanäle.
 * Texte, Kanäle, Medien und Ergebnisse stehen als JSON in Textspalten; die
 * Logik (Übergänge, Prüfungen) steht in `beitraege.core.js`.
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class Beitrag extends Model<
  InferAttributes<Beitrag>,
  InferCreationAttributes<Beitrag>
> {
  declare id: CreationOptional<number>
  declare art: string
  declare status: CreationOptional<string>
  declare titel: CreationOptional<string | null>
  declare texte: CreationOptional<string>
  declare kanaele: CreationOptional<string>
  declare medien: CreationOptional<string>
  declare geplantFuer: CreationOptional<Date | null>
  declare quelle: CreationOptional<string>
  declare erstelltVon: CreationOptional<number | null>
  declare anlassId: CreationOptional<number | null>
  declare freigegebenVon: CreationOptional<number | null>
  declare freigegebenAm: CreationOptional<Date | null>
  declare freigabeAutomatisch: CreationOptional<boolean>
  declare verworfenVon: CreationOptional<number | null>
  declare verworfenAm: CreationOptional<Date | null>
  declare ergebnisse: CreationOptional<string | null>
  declare veroeffentlichtAm: CreationOptional<Date | null>
  declare fehler: CreationOptional<string | null>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof Beitrag {
    Beitrag.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        art: { type: DataTypes.STRING(16), allowNull: false },
        status: {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: 'entwurf',
        },
        titel: { type: DataTypes.STRING(120), allowNull: true },
        texte: { type: DataTypes.TEXT, allowNull: false, defaultValue: '{}' },
        kanaele: { type: DataTypes.TEXT, allowNull: false, defaultValue: '[]' },
        medien: { type: DataTypes.TEXT, allowNull: false, defaultValue: '[]' },
        geplantFuer: { type: DataTypes.DATE, allowNull: true },
        quelle: {
          type: DataTypes.STRING(8),
          allowNull: false,
          defaultValue: 'agent',
        },
        erstelltVon: { type: DataTypes.INTEGER, allowNull: true },
        anlassId: { type: DataTypes.INTEGER, allowNull: true },
        freigegebenVon: { type: DataTypes.INTEGER, allowNull: true },
        freigegebenAm: { type: DataTypes.DATE, allowNull: true },
        freigabeAutomatisch: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        verworfenVon: { type: DataTypes.INTEGER, allowNull: true },
        verworfenAm: { type: DataTypes.DATE, allowNull: true },
        ergebnisse: { type: DataTypes.TEXT, allowNull: true },
        veroeffentlichtAm: { type: DataTypes.DATE, allowNull: true },
        fehler: { type: DataTypes.STRING(255), allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'Beitrag',
        tableName: 'beitraege',
        underscored: true,
        timestamps: true,
      }
    )
    return Beitrag
  }
}

export default Beitrag
