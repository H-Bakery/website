/**
 * Kleine Einstellung als Schlüssel/Wert (TASK-094, Migration 20270910), z. B.
 * `whatsapp_oeffnungszeiten`. Der Wert ist JSON; wer ihn schreibt und prüft,
 * ist der jeweilige Dienst.
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class AppSetting extends Model<
  InferAttributes<AppSetting>,
  InferCreationAttributes<AppSetting>
> {
  declare key: string
  declare value: string
  declare updatedBy: CreationOptional<number | null>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof AppSetting {
    AppSetting.init(
      {
        key: { type: DataTypes.STRING(64), primaryKey: true },
        value: { type: DataTypes.TEXT, allowNull: false },
        updatedBy: { type: DataTypes.INTEGER, allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'AppSetting',
        tableName: 'app_settings',
        underscored: true,
        timestamps: true,
      }
    )
    return AppSetting
  }
}

export default AppSetting
