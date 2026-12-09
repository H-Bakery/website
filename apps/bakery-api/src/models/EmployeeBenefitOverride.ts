import {
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class EmployeeBenefitOverride extends Model<
  InferAttributes<EmployeeBenefitOverride>,
  InferCreationAttributes<EmployeeBenefitOverride>
> {
  declare employeeId: number
  declare month: string
  declare mealCents: number | null
  declare benefitCents: number | null

  static initModel(sequelize: Sequelize): typeof EmployeeBenefitOverride {
    return EmployeeBenefitOverride.init(
      {
        employeeId: { type: DataTypes.INTEGER, primaryKey: true },
        month: { type: DataTypes.STRING(7), primaryKey: true },
        mealCents: { type: DataTypes.INTEGER, allowNull: true },
        benefitCents: { type: DataTypes.INTEGER, allowNull: true },
      },
      {
        sequelize,
        modelName: 'EmployeeBenefitOverride',
        tableName: 'employee_benefit_overrides',
        underscored: true,
        timestamps: false,
      }
    )
  }
}

export default EmployeeBenefitOverride
