import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export default class ShiftBatch extends Model<
  InferAttributes<ShiftBatch>,
  InferCreationAttributes<ShiftBatch>
> {
  declare id: CreationOptional<number>
  declare createdAt: CreationOptional<Date>
  declare createdBy: number | null
  declare fromDate: string
  declare toDate: string
  declare shiftCount: number
  declare undoneAt: CreationOptional<Date | null>

  static initModel(sequelize: Sequelize): typeof ShiftBatch {
    ShiftBatch.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        createdAt: DataTypes.DATE,
        createdBy: { type: DataTypes.INTEGER, allowNull: true },
        fromDate: { type: DataTypes.DATEONLY, allowNull: false },
        toDate: { type: DataTypes.DATEONLY, allowNull: false },
        shiftCount: { type: DataTypes.INTEGER, allowNull: false },
        undoneAt: { type: DataTypes.DATE, allowNull: true },
      },
      {
        sequelize,
        modelName: 'ShiftBatch',
        tableName: 'shift_batches',
        underscored: true,
        updatedAt: false,
      }
    )
    return ShiftBatch
  }
}
