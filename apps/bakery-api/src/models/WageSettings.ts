import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  NonAttribute,
  Sequelize,
} from 'sequelize'

export class WageRate extends Model<
  InferAttributes<WageRate>,
  InferCreationAttributes<WageRate>
> {
  declare id: CreationOptional<number>
  declare validFrom: string
  declare hourlyCents: number

  static initModel(sequelize: Sequelize) {
    return WageRate.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        validFrom: { type: DataTypes.DATEONLY, allowNull: false },
        hourlyCents: { type: DataTypes.INTEGER, allowNull: false },
      },
      {
        sequelize,
        tableName: 'wage_rates',
        underscored: true,
        timestamps: false,
      }
    )
  }
}

export class ResponsibilityLevel extends Model<
  InferAttributes<ResponsibilityLevel>,
  InferCreationAttributes<ResponsibilityLevel>
> {
  declare id: CreationOptional<number>
  declare name: string
  declare versions?: NonAttribute<ResponsibilityLevelRate[]>

  static initModel(sequelize: Sequelize) {
    return ResponsibilityLevel.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        name: { type: DataTypes.STRING(80), allowNull: false },
      },
      {
        sequelize,
        tableName: 'responsibility_levels',
        underscored: true,
        timestamps: false,
      }
    )
  }
}

export class ResponsibilityLevelRate extends Model<
  InferAttributes<ResponsibilityLevelRate>,
  InferCreationAttributes<ResponsibilityLevelRate>
> {
  declare id: CreationOptional<number>
  declare responsibilityLevelId: number
  declare validFrom: string
  declare centsPerHour: number | null
  declare centsPerMonth: number | null

  static initModel(sequelize: Sequelize) {
    return ResponsibilityLevelRate.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        responsibilityLevelId: { type: DataTypes.INTEGER, allowNull: false },
        validFrom: { type: DataTypes.DATEONLY, allowNull: false },
        centsPerHour: DataTypes.INTEGER,
        centsPerMonth: DataTypes.INTEGER,
      },
      {
        sequelize,
        tableName: 'responsibility_level_rates',
        underscored: true,
        timestamps: false,
      }
    )
  }
}
