/**
 * Auftrag an den WhatsApp-Empfänger auf der Box (TASK-094, Migration
 * 20270910): eine Reaktion oder ein Text. `text` ist Personendaten (wird mit
 * dem Eintrag anonymisiert); der Fehler ist nur ein Code, nie ein Text.
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export const OUTBOX_ARTS = ['reaktion', 'text'] as const
export type OutboxArt = (typeof OUTBOX_ARTS)[number]
export const OUTBOX_KINDS = ['bestaetigung', 'rueckfrage'] as const
export type OutboxKind = (typeof OUTBOX_KINDS)[number]
/** `ersetzt`: eine neuere Reaktion hat diese abgelöst, bevor sie rausging. */
export const OUTBOX_STATUSES = [
  'wartet',
  'in_arbeit',
  'gesendet',
  'fehler',
  'ersetzt',
] as const
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number]

export class InboxOutbox extends Model<
  InferAttributes<InboxOutbox>,
  InferCreationAttributes<InboxOutbox>
> {
  declare id: CreationOptional<number>
  declare entryId: number
  declare art: OutboxArt
  declare kind: CreationOptional<OutboxKind | null>
  declare emoji: CreationOptional<string | null>
  declare text: CreationOptional<string | null>
  declare status: CreationOptional<OutboxStatus>
  declare attempts: CreationOptional<number>
  declare leaseUntil: CreationOptional<Date | null>
  declare errorCode: CreationOptional<string | null>
  declare waMessageId: CreationOptional<string | null>
  declare queuedAt: Date
  declare sentAt: CreationOptional<Date | null>
  declare createdBy: CreationOptional<number | null>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof InboxOutbox {
    InboxOutbox.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        entryId: { type: DataTypes.INTEGER, allowNull: false },
        art: { type: DataTypes.STRING(16), allowNull: false },
        kind: { type: DataTypes.STRING(16), allowNull: true },
        emoji: { type: DataTypes.STRING(16), allowNull: true },
        text: { type: DataTypes.TEXT, allowNull: true },
        status: {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: 'wartet',
        },
        attempts: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
        leaseUntil: { type: DataTypes.DATE, allowNull: true },
        errorCode: { type: DataTypes.STRING(64), allowNull: true },
        waMessageId: { type: DataTypes.STRING(255), allowNull: true },
        queuedAt: { type: DataTypes.DATE, allowNull: false },
        sentAt: { type: DataTypes.DATE, allowNull: true },
        createdBy: { type: DataTypes.INTEGER, allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'InboxOutbox',
        tableName: 'eingang_outbox',
        underscored: true,
        timestamps: true,
      }
    )
    return InboxOutbox
  }
}

export default InboxOutbox
