/**
 * Ein Login fürs Partnerportal (TASK-106, Tabelle `extern_partner_zugaenge`) -
 * nicht in `users`: kein Verwaltungskonto, keine Rolle. Der Inhaber lädt per
 * Einladungslink ein (7 Tage, einmalig); den Link kennt die Datenbank nur als
 * SHA-256. Status: `eingeladen` (noch kein Passwort) → `aktiv` ⇄ `gesperrt`.
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export const ZUGANG_STATUS = ['eingeladen', 'aktiv', 'gesperrt'] as const
export type ZugangStatus = (typeof ZUGANG_STATUS)[number]

export class ExternPartnerZugang extends Model<
  InferAttributes<ExternPartnerZugang>,
  InferCreationAttributes<ExternPartnerZugang>
> {
  declare id: CreationOptional<number>
  declare geschaeftskundeId: number
  /** Kleingeschrieben, eindeutig: E-Mail-Adresse oder Benutzername. */
  declare login: string
  declare displayName: string
  declare passwordHash: CreationOptional<string | null>
  declare status: CreationOptional<ZugangStatus>
  declare inviteHash: CreationOptional<string | null>
  declare inviteExpiresAt: CreationOptional<Date | null>
  declare lastLoginAt: CreationOptional<Date | null>
  declare createdBy: CreationOptional<number | null>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof ExternPartnerZugang {
    ExternPartnerZugang.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        geschaeftskundeId: { type: DataTypes.INTEGER, allowNull: false },
        login: { type: DataTypes.STRING(254), allowNull: false },
        displayName: { type: DataTypes.STRING(120), allowNull: false },
        passwordHash: { type: DataTypes.STRING, allowNull: true },
        status: {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: 'eingeladen',
        },
        inviteHash: { type: DataTypes.STRING(128), allowNull: true },
        inviteExpiresAt: { type: DataTypes.DATE, allowNull: true },
        lastLoginAt: { type: DataTypes.DATE, allowNull: true },
        createdBy: { type: DataTypes.INTEGER, allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'ExternPartnerZugang',
        tableName: 'extern_partner_zugaenge',
        underscored: true,
        timestamps: true,
        // Der Hash verlässt nie versehentlich ein Modell: nur mit Scope.
        defaultScope: { attributes: { exclude: ['passwordHash'] } },
        scopes: { withSecrets: { attributes: { include: ['passwordHash'] } } },
      }
    )
    return ExternPartnerZugang
  }
}

export default ExternPartnerZugang
