/**
 * Zähler ohne Inhalte für die KI-Vorschläge des WhatsApp-Eingangs (TASK-095,
 * Migration 20270920): je Tag und Art (`modellfehler`, `zu_lang`,
 * `keine_bestellung`) eine Zahl. Vorgeschlagen / übernommen / verworfen
 * rechnet die API aus den Einträgen selbst.
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export const KI_COUNTER_KINDS = [
  'modellfehler',
  'zu_lang',
  'keine_bestellung',
] as const
export type KiCounterKind = (typeof KI_COUNTER_KINDS)[number]

export class InboxKiCounter extends Model<
  InferAttributes<InboxKiCounter>,
  InferCreationAttributes<InboxKiCounter>
> {
  declare day: string
  declare kind: KiCounterKind
  declare count: number
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof InboxKiCounter {
    InboxKiCounter.init(
      {
        day: { type: DataTypes.STRING(10), primaryKey: true },
        kind: { type: DataTypes.STRING(24), primaryKey: true },
        count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'InboxKiCounter',
        tableName: 'eingang_ki_counters',
        underscored: true,
        timestamps: true,
      }
    )
    return InboxKiCounter
  }
}

export default InboxKiCounter
