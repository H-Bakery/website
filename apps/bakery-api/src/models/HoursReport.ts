import {
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class HoursReport extends Model<
  InferAttributes<HoursReport>,
  InferCreationAttributes<HoursReport>
> {
  declare month: string
  declare confirmedAt: Date
  declare confirmedBy: number
  declare checksum: string

  static initModel(sequelize: Sequelize): typeof HoursReport {
    return HoursReport.init(
      {
        month: {
          type: DataTypes.STRING(7),
          primaryKey: true,
          allowNull: false,
        },
        confirmedAt: { type: DataTypes.DATE, allowNull: false },
        confirmedBy: { type: DataTypes.INTEGER, allowNull: false },
        checksum: { type: DataTypes.STRING(64), allowNull: false },
      },
      {
        sequelize,
        modelName: 'HoursReport',
        tableName: 'hours_reports',
        underscored: true,
        timestamps: false,
      }
    )
  }
}

export default HoursReport
