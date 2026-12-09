import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  NonAttribute,
  Sequelize,
} from 'sequelize'

export class SurchargeProfile extends Model<
  InferAttributes<SurchargeProfile>,
  InferCreationAttributes<SurchargeProfile>
> {
  declare id: CreationOptional<number>
  declare name: string
  declare rules?: NonAttribute<SurchargeRule[]>

  static initModel(sequelize: Sequelize) {
    return SurchargeProfile.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        name: { type: DataTypes.STRING(80), allowNull: false },
      },
      {
        sequelize,
        tableName: 'surcharge_profiles',
        underscored: true,
        timestamps: false,
      }
    )
  }
}

export class SurchargeRule extends Model<
  InferAttributes<SurchargeRule>,
  InferCreationAttributes<SurchargeRule>
> {
  declare id: CreationOptional<number>
  declare profileId: number
  declare kind: string
  declare fromTime: string | null
  declare toTime: string | null
  declare percent: number
  declare validFrom: string
  declare requiresStartBeforeMidnight: boolean

  static initModel(sequelize: Sequelize) {
    return SurchargeRule.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        profileId: { type: DataTypes.INTEGER, allowNull: false },
        kind: { type: DataTypes.STRING(16), allowNull: false },
        fromTime: DataTypes.STRING(5),
        toTime: DataTypes.STRING(5),
        percent: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
        validFrom: { type: DataTypes.DATEONLY, allowNull: false },
        requiresStartBeforeMidnight: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
        },
      },
      {
        sequelize,
        tableName: 'surcharge_rules',
        underscored: true,
        timestamps: false,
      }
    )
  }
}
