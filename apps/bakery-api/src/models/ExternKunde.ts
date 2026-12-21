/**
 * Eine Karte der Kunden-App (TASK-105, Migration 20271020). Ohne Personendaten:
 * nur Kartennummer, der Hash des Geheimnisses auf dem Handy und der Status.
 * Sitzungen laufen über `extern_sessions` (Art `kunde`).
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export const KUNDE_STATUSES = ['aktiv', 'gesperrt'] as const
export type KundeStatus = (typeof KUNDE_STATUSES)[number]

export class ExternKunde extends Model<
  InferAttributes<ExternKunde>,
  InferCreationAttributes<ExternKunde>
> {
  declare id: CreationOptional<number>
  /** 6 Zeichen ohne Trennstrich (`kundenkarte.core.js`). */
  declare kartenNummer: string
  /** SHA-256 (hex) des Karten-Geheimnisses. */
  declare geheimnisHash: string
  declare status: CreationOptional<KundeStatus>
  /** TASK-111: Schlüssel des Prüfcodes dieser Karte (43 Zeichen base64url). */
  declare qrSchluessel: CreationOptional<string | null>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof ExternKunde {
    ExternKunde.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        kartenNummer: { type: DataTypes.STRING(8), allowNull: false },
        geheimnisHash: { type: DataTypes.STRING(128), allowNull: false },
        status: {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: 'aktiv',
        },
        qrSchluessel: { type: DataTypes.STRING(64), allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'ExternKunde',
        tableName: 'kunden_karten',
        underscored: true,
        timestamps: true,
      }
    )
    return ExternKunde
  }
}

export default ExternKunde
