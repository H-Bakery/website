/**
 * Refresh-Token eines externen Kontos (TASK-104). Nur der Hash liegt in der
 * Datenbank; Rotation wie bei `RefreshToken` der Verwaltung, aber in eigener
 * Tabelle (`extern_refresh_tokens`).
 */
import {
  CreationOptional,
  DataTypes,
  ForeignKey,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class ExternRefreshToken extends Model<
  InferAttributes<ExternRefreshToken>,
  InferCreationAttributes<ExternRefreshToken>
> {
  declare id: CreationOptional<number>
  declare tokenHash: string
  declare sessionId: ForeignKey<number>
  declare expiresAt: Date
  declare revokedAt: CreationOptional<Date | null>
  declare replacedBy: CreationOptional<number | null>
  declare createdAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof ExternRefreshToken {
    ExternRefreshToken.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        tokenHash: { type: DataTypes.STRING(128), allowNull: false },
        sessionId: { type: DataTypes.INTEGER, allowNull: false },
        expiresAt: { type: DataTypes.DATE, allowNull: false },
        revokedAt: { type: DataTypes.DATE, allowNull: true },
        replacedBy: { type: DataTypes.INTEGER, allowNull: true },
        createdAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'ExternRefreshToken',
        tableName: 'extern_refresh_tokens',
        underscored: true,
        timestamps: true,
        updatedAt: false,
      }
    )
    return ExternRefreshToken
  }
}

export default ExternRefreshToken
