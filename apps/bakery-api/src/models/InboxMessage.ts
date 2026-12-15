/**
 * Folgenachricht eines Kunden zu einem Eintrag des WhatsApp-Eingangs
 * (TASK-094, Migration 20270910). Der Text ist Personendaten und wird mit dem
 * Eintrag anonymisiert (`anonymizeInboxEntries`).
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export class InboxMessage extends Model<
  InferAttributes<InboxMessage>,
  InferCreationAttributes<InboxMessage>
> {
  declare id: CreationOptional<number>
  declare entryId: number
  declare messageId: string
  declare text: CreationOptional<string>
  declare receivedAt: Date
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof InboxMessage {
    InboxMessage.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        entryId: { type: DataTypes.INTEGER, allowNull: false },
        messageId: { type: DataTypes.STRING(255), allowNull: false },
        text: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
        receivedAt: { type: DataTypes.DATE, allowNull: false },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'InboxMessage',
        tableName: 'eingang_messages',
        underscored: true,
        timestamps: true,
      }
    )
    return InboxMessage
  }
}

export default InboxMessage
