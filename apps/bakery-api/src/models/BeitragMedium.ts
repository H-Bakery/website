/**
 * Ein hochgeladenes Foto oder Video für Beiträge (TASK-101, Migration
 * 20271001). Die Datei liegt unter `MEDIEN_DIR` (`datei` = gespeicherter
 * Name, nie ein Name des Clients).
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class BeitragMedium extends Model<
  InferAttributes<BeitragMedium>,
  InferCreationAttributes<BeitragMedium>
> {
  declare id: CreationOptional<number>
  declare datei: string
  declare typ: 'bild' | 'video'
  declare mime: string
  declare groesse: number
  declare breite: CreationOptional<number | null>
  declare hoehe: CreationOptional<number | null>
  declare dauerSek: CreationOptional<number | null>
  declare art: CreationOptional<string | null>
  declare notiz: CreationOptional<string | null>
  declare hochgeladenVon: CreationOptional<number | null>
  /** `person` (Verwaltung) oder `agent` (Marketing-Agent). */
  declare herkunft: CreationOptional<'person' | 'agent'>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof BeitragMedium {
    BeitragMedium.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        datei: { type: DataTypes.STRING(64), allowNull: false },
        typ: { type: DataTypes.STRING(8), allowNull: false },
        mime: { type: DataTypes.STRING(32), allowNull: false },
        groesse: { type: DataTypes.INTEGER, allowNull: false },
        breite: { type: DataTypes.INTEGER, allowNull: true },
        hoehe: { type: DataTypes.INTEGER, allowNull: true },
        dauerSek: { type: DataTypes.INTEGER, allowNull: true },
        art: { type: DataTypes.STRING(16), allowNull: true },
        notiz: { type: DataTypes.STRING(280), allowNull: true },
        hochgeladenVon: { type: DataTypes.INTEGER, allowNull: true },
        herkunft: {
          type: DataTypes.STRING(8),
          allowNull: false,
          defaultValue: 'person',
        },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'BeitragMedium',
        tableName: 'beitrag_medien',
        underscored: true,
        timestamps: true,
      }
    )
    return BeitragMedium
  }
}

export default BeitragMedium
