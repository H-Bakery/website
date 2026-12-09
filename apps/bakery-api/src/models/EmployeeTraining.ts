import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class EmployeeTraining extends Model<
  InferAttributes<EmployeeTraining>,
  InferCreationAttributes<EmployeeTraining>
> {
  declare id: CreationOptional<number>
  declare employeeId: number
  declare kind: string
  declare title: string | null
  declare date: string
  declare createdAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof EmployeeTraining {
    return EmployeeTraining.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        employeeId: { type: DataTypes.INTEGER, allowNull: false },
        kind: { type: DataTypes.STRING(24), allowNull: false },
        title: { type: DataTypes.STRING(120), allowNull: true },
        date: { type: DataTypes.DATEONLY, allowNull: false },
        createdAt: DataTypes.DATE,
      },
      {
        sequelize,
        tableName: 'employee_trainings',
        underscored: true,
        timestamps: true,
        updatedAt: false,
      }
    )
  }
}
