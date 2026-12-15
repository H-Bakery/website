/**
 * Eine Anmeldung eines externen Kontos (TASK-104, Migration 20271001). Getrennt
 * von `AuthSession` der Verwaltung: andere Tabelle, anderes Token-Geheimnis.
 * `kind` + `accountId` verweisen auf die Tabelle der jeweiligen Kontoart
 * (`partner` → `extern_partner_zugaenge`); ohne Fremdschlüssel.
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export const EXTERN_KINDS = ['partner', 'kunde'] as const
export type ExternKind = (typeof EXTERN_KINDS)[number]

export class ExternSession extends Model<
  InferAttributes<ExternSession>,
  InferCreationAttributes<ExternSession>
> {
  declare id: CreationOptional<number>
  declare kind: ExternKind
  declare accountId: number
  declare expiresAt: Date
  declare revokedAt: CreationOptional<Date | null>
  /** `logout`, `reuse`, `passwort`, `gesperrt`, `entfernt` */
  declare revokeReason: CreationOptional<string | null>
  declare userAgent: CreationOptional<string | null>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof ExternSession {
    ExternSession.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        kind: { type: DataTypes.STRING(16), allowNull: false },
        accountId: { type: DataTypes.INTEGER, allowNull: false },
        expiresAt: { type: DataTypes.DATE, allowNull: false },
        revokedAt: { type: DataTypes.DATE, allowNull: true },
        revokeReason: { type: DataTypes.STRING(32), allowNull: true },
        userAgent: { type: DataTypes.STRING(255), allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'ExternSession',
        tableName: 'extern_sessions',
        underscored: true,
        timestamps: true,
      }
    )
    return ExternSession
  }
}

export default ExternSession
