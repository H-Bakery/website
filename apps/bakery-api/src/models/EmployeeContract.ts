import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class EmployeeContract extends Model<
  InferAttributes<EmployeeContract>,
  InferCreationAttributes<EmployeeContract>
> {
  declare id: CreationOptional<number>
  declare employeeId: number
  declare validFrom: string
  declare employmentType: CreationOptional<string | null>
  declare weeklyHours: CreationOptional<number | null>
  declare wageMode: CreationOptional<'individuell' | 'grundlohn'>
  declare surchargeProfileId: CreationOptional<number | null>
  declare responsibilityLevelId: CreationOptional<number | null>
  declare hourlyWageCents: CreationOptional<number | null>
  declare employmentConfirmed: CreationOptional<boolean>
  declare mealBreakfast: CreationOptional<boolean>
  declare mealLunch: CreationOptional<boolean>
  declare mealDinner: CreationOptional<boolean>
  declare benefitCents: CreationOptional<number | null>
  declare benefitKind: CreationOptional<'gutschein' | 'sonstiges' | null>
  declare benefitConfirmed: CreationOptional<boolean>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof EmployeeContract {
    return EmployeeContract.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        employeeId: { type: DataTypes.INTEGER, allowNull: false },
        validFrom: { type: DataTypes.DATEONLY, allowNull: false },
        employmentType: { type: DataTypes.STRING(16), allowNull: true },
        weeklyHours: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
        wageMode: {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: 'individuell',
        },
        surchargeProfileId: { type: DataTypes.INTEGER, allowNull: true },
        responsibilityLevelId: { type: DataTypes.INTEGER, allowNull: true },
        hourlyWageCents: { type: DataTypes.INTEGER, allowNull: true },
        employmentConfirmed: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        mealBreakfast: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        mealLunch: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        mealDinner: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        benefitCents: { type: DataTypes.INTEGER, allowNull: true },
        benefitKind: { type: DataTypes.STRING(16), allowNull: true },
        benefitConfirmed: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'EmployeeContract',
        tableName: 'employee_contracts',
        underscored: true,
        timestamps: true,
        indexes: [
          {
            name: 'employee_contracts_employee_valid_from',
            unique: true,
            fields: ['employee_id', 'valid_from'],
          },
        ],
      }
    )
  }
}

export default EmployeeContract
