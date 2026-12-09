import {
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class OvertimeChoice extends Model<
  InferAttributes<OvertimeChoice>,
  InferCreationAttributes<OvertimeChoice>
> {
  declare employeeId: number
  declare month: string
  declare mode: 'auszahlung' | 'freizeit'

  static initModel(sequelize: Sequelize): typeof OvertimeChoice {
    return OvertimeChoice.init(
      {
        employeeId: { type: DataTypes.INTEGER, primaryKey: true },
        month: { type: DataTypes.STRING(7), primaryKey: true },
        mode: { type: DataTypes.STRING(10), allowNull: false },
      },
      {
        sequelize,
        modelName: 'OvertimeChoice',
        tableName: 'overtime_choices',
        underscored: true,
        timestamps: false,
      }
    )
  }
}
