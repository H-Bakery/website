/**
 * A shift by its start date, including shifts over midnight. The API checks
 * overlaps for the same person (`vacation.core.js`).
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  NonAttribute,
  Sequelize,
} from 'sequelize'
import type Employee from './Employee'

export class Shift extends Model<
  InferAttributes<Shift>,
  InferCreationAttributes<Shift>
> {
  declare id: CreationOptional<number>
  declare employeeId: number
  declare date: string
  declare startTime: string
  declare endTime: string
  declare breakMinutes: CreationOptional<number>
  declare note: CreationOptional<string | null>
  declare batchId: CreationOptional<number | null>
  declare batchEdited: CreationOptional<boolean>
  declare employee?: NonAttribute<Employee>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof Shift {
    Shift.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        employeeId: { type: DataTypes.INTEGER, allowNull: false },
        date: { type: DataTypes.DATEONLY, allowNull: false },
        startTime: { type: DataTypes.STRING(5), allowNull: false },
        endTime: { type: DataTypes.STRING(5), allowNull: false },
        breakMinutes: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
        note: { type: DataTypes.TEXT, allowNull: true },
        batchId: { type: DataTypes.INTEGER, allowNull: true },
        batchEdited: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'Shift',
        tableName: 'shifts',
        underscored: true,
        timestamps: true,
      }
    )
    return Shift
  }
}

export default Shift
