/**
 * Geschäftskunde (TASK-106): ein Betrieb oder Verein, der mit der Bäckerei
 * zusammenarbeitet und im Partnerportal seine Bestellungen und Rechnungen sieht
 * (CAP-Markt mit dem Backschrank, Vereine, später Gastro und Kantinen).
 *
 * Eigene Tabelle statt `Partners` zu erweitern: `Partners` trägt die Regeln des
 * Backschranks (Liefertage, Abrechnungsmodell, Besuche). Ein Verein hat die
 * nicht. `partnerId` verknüpft einen Geschäftskunden vom Typ `backschrank`
 * mit seinem Backschrank-Datensatz; sonst bleibt es leer.
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export const KUNDE_ARTEN = [
  'backschrank',
  'verein',
  'gastro',
  'sonstige',
] as const
export type KundeArt = (typeof KUNDE_ARTEN)[number]

export class Geschaeftskunde extends Model<
  InferAttributes<Geschaeftskunde>,
  InferCreationAttributes<Geschaeftskunde>
> {
  declare id: CreationOptional<number>
  declare name: string
  declare art: CreationOptional<KundeArt>
  declare partnerId: CreationOptional<number | null>
  declare contactName: CreationOptional<string | null>
  declare email: CreationOptional<string | null>
  declare phone: CreationOptional<string | null>
  declare street: CreationOptional<string>
  declare zip: CreationOptional<string>
  declare city: CreationOptional<string>
  declare notes: CreationOptional<string | null>
  declare active: CreationOptional<boolean>
  declare createdBy: CreationOptional<number | null>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof Geschaeftskunde {
    Geschaeftskunde.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        name: { type: DataTypes.STRING(120), allowNull: false },
        art: {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: 'sonstige',
        },
        partnerId: { type: DataTypes.INTEGER, allowNull: true },
        contactName: { type: DataTypes.STRING(120), allowNull: true },
        email: { type: DataTypes.STRING(254), allowNull: true },
        phone: { type: DataTypes.STRING(40), allowNull: true },
        street: {
          type: DataTypes.STRING(120),
          allowNull: false,
          defaultValue: '',
        },
        zip: { type: DataTypes.STRING(16), allowNull: false, defaultValue: '' },
        city: {
          type: DataTypes.STRING(120),
          allowNull: false,
          defaultValue: '',
        },
        notes: { type: DataTypes.TEXT, allowNull: true },
        active: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        createdBy: { type: DataTypes.INTEGER, allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'Geschaeftskunde',
        tableName: 'geschaeftskunden',
        underscored: true,
        timestamps: true,
      }
    )
    return Geschaeftskunde
  }
}

export default Geschaeftskunde
