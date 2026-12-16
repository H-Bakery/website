/**
 * Eine Bestellung aus dem Partnerportal (TASK-106, `partner_bestellungen`) - der
 * **Eingang**: sie zählt nirgends (nicht im Backzettel, nicht in der Abholliste),
 * bis der Inhaber „Übernehmen“ drückt; dann entsteht eine Vorbestellung
 * (`preorderId`). Status `neu` → `uebernommen` | `verworfen`.
 * `items` ist JSON: `[{ productId, name, unitPrice, quantity }]` (Preis-Snapshot).
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

export const BESTELLUNG_STATUS = ['neu', 'uebernommen', 'verworfen'] as const
export type BestellungStatus = (typeof BESTELLUNG_STATUS)[number]

export interface BestellPosition {
  productId: string
  name: string
  unitPrice: number
  quantity: number
}

export class PartnerBestellung extends Model<
  InferAttributes<PartnerBestellung>,
  InferCreationAttributes<PartnerBestellung>
> {
  declare id: CreationOptional<number>
  declare geschaeftskundeId: number
  declare zugangId: CreationOptional<number | null>
  declare reference: CreationOptional<string | null>
  declare status: CreationOptional<BestellungStatus>
  declare pickupDate: string
  declare pickupTime: CreationOptional<string | null>
  declare note: CreationOptional<string | null>
  declare items: string
  declare totalCents: CreationOptional<number>
  declare requestId: CreationOptional<string | null>
  declare preorderId: CreationOptional<number | null>
  declare rejectReason: CreationOptional<string | null>
  declare handledAt: CreationOptional<Date | null>
  declare handledBy: CreationOptional<number | null>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  positions(): BestellPosition[] {
    try {
      const parsed = JSON.parse(this.items) as unknown
      return Array.isArray(parsed) ? (parsed as BestellPosition[]) : []
    } catch {
      return []
    }
  }

  static initModel(sequelize: Sequelize): typeof PartnerBestellung {
    PartnerBestellung.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        geschaeftskundeId: { type: DataTypes.INTEGER, allowNull: false },
        zugangId: { type: DataTypes.INTEGER, allowNull: true },
        reference: { type: DataTypes.STRING(16), allowNull: true },
        status: {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: 'neu',
        },
        pickupDate: { type: DataTypes.DATEONLY, allowNull: false },
        pickupTime: { type: DataTypes.STRING(5), allowNull: true },
        note: { type: DataTypes.TEXT, allowNull: true },
        items: { type: DataTypes.TEXT, allowNull: false },
        totalCents: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
        requestId: { type: DataTypes.STRING(64), allowNull: true },
        preorderId: { type: DataTypes.INTEGER, allowNull: true },
        rejectReason: { type: DataTypes.STRING(300), allowNull: true },
        handledAt: { type: DataTypes.DATE, allowNull: true },
        handledBy: { type: DataTypes.INTEGER, allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'PartnerBestellung',
        tableName: 'partner_bestellungen',
        underscored: true,
        timestamps: true,
      }
    )
    return PartnerBestellung
  }
}

export default PartnerBestellung
