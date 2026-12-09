import {
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class EmployeeTaxProfile extends Model<
  InferAttributes<EmployeeTaxProfile>,
  InferCreationAttributes<EmployeeTaxProfile>
> {
  declare employeeId: number
  declare validFrom: string
  declare taxClass: number | null
  declare factor: number | null
  declare childAllowances: number | null
  declare churchTax: boolean | null
  declare healthInsurance: 'gesetzlich' | 'privat' | null
  declare kvAdditionalRate: number | null
  declare pvChildless: boolean | null
  declare pvChildrenUnder25: number | null
  declare rvExemptMinijob: boolean | null
  declare minijobFlatTax: boolean | null
  declare monthlyAllowanceCents: number | null
  declare otherMinijobCents: number | null

  static initModel(sequelize: Sequelize): typeof EmployeeTaxProfile {
    return EmployeeTaxProfile.init(
      {
        employeeId: { type: DataTypes.INTEGER, primaryKey: true },
        validFrom: { type: DataTypes.DATEONLY, primaryKey: true },
        taxClass: DataTypes.INTEGER,
        factor: DataTypes.DECIMAL(3, 3),
        childAllowances: DataTypes.DECIMAL(3, 1),
        churchTax: DataTypes.BOOLEAN,
        healthInsurance: DataTypes.STRING(10),
        kvAdditionalRate: DataTypes.DECIMAL(3, 2),
        pvChildless: DataTypes.BOOLEAN,
        pvChildrenUnder25: {
          type: DataTypes.INTEGER,
          field: 'pv_children_under_25',
        },
        rvExemptMinijob: DataTypes.BOOLEAN,
        minijobFlatTax: DataTypes.BOOLEAN,
        monthlyAllowanceCents: DataTypes.INTEGER,
        otherMinijobCents: DataTypes.INTEGER,
      },
      {
        sequelize,
        modelName: 'EmployeeTaxProfile',
        tableName: 'employee_tax_profiles',
        underscored: true,
        timestamps: false,
      }
    )
  }
}
