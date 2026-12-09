import {
  Attributes,
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { STATEMENT_FIELDS } = require('../services/lohn-abrechnung.core') as {
  STATEMENT_FIELDS: readonly { name: PayrollAmountField | 'hours' }[]
}

export type PayrollAmountField = Exclude<
  keyof Attributes<PayrollStatement>,
  | 'id'
  | 'employeeId'
  | 'month'
  | 'hoursHundredths'
  | 'source'
  | 'enteredAt'
  | 'updatedAt'
>

export class PayrollStatement extends Model<
  InferAttributes<PayrollStatement>,
  InferCreationAttributes<PayrollStatement>
> {
  declare id: CreationOptional<number>
  declare employeeId: number
  declare month: string
  declare hoursHundredths: number | null
  declare grossCents: number | null
  declare taxGrossCents: number | null
  declare svGrossCents: number | null
  declare taxFreeSurchargesCents: number | null
  declare mealBenefitCents: number | null
  declare benefitCents: number | null
  declare lohnsteuerCents: number | null
  declare soliCents: number | null
  declare kirchensteuerCents: number | null
  declare kvAnCents: number | null
  declare rvAnCents: number | null
  declare avAnCents: number | null
  declare pvAnCents: number | null
  declare netCents: number | null
  declare deductionsCents: number | null
  declare payoutCents: number | null
  declare kvAgCents: number | null
  declare rvAgCents: number | null
  declare avAgCents: number | null
  declare pvAgCents: number | null
  declare leviesCents: number | null
  declare flatRateCents: number | null
  declare employerTotalCents: number | null
  declare source: 'manuell' | 'csv' | 'pdf'
  declare enteredAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof PayrollStatement {
    const amounts = Object.fromEntries(
      STATEMENT_FIELDS.filter(({ name }) => name !== 'hours').map(
        ({ name }) => [name, { type: DataTypes.INTEGER, allowNull: true }]
      )
    ) as Record<
      PayrollAmountField,
      { type: typeof DataTypes.INTEGER; allowNull: true }
    >
    return PayrollStatement.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        employeeId: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'employees', key: 'id' },
          onDelete: 'CASCADE',
        },
        month: { type: DataTypes.TEXT, allowNull: false },
        hoursHundredths: { type: DataTypes.INTEGER, allowNull: true },
        ...amounts,
        source: { type: DataTypes.TEXT, allowNull: false },
        enteredAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'PayrollStatement',
        tableName: 'payroll_statements',
        underscored: true,
        timestamps: true,
        createdAt: 'enteredAt',
        indexes: [{ unique: true, fields: ['employee_id', 'month'] }],
      }
    )
  }
}

export default PayrollStatement
