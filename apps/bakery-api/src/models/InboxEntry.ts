/**
 * Ein Eintrag im „WhatsApp-Eingang“ (TASK-093, Migration 20270901).
 *
 * Eine als Warenkorb-Bestellung erkannte Nachricht, **bevor** ein Mensch sie
 * als Vorbestellung speichert. Bis dahin zählt sie nirgends. `rawText`,
 * `phone`, `pushName` und `parsed` sind Personendaten: der nächtliche Lauf
 * (`anonymize-preorders`) löscht sie 14 Tage nach „übernommen/verworfen“,
 * offene Einträge nach 30 Tagen (`anonymizeInboxEntries`).
 */
import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize'

/** `source` der Einträge, die ein Sprachmodell vorgeschlagen hat (TASK-095). */
export const SOURCE_KI = 'whatsapp-ki'
/** `source` der Bestellungen aus der Kunden-App (TASK-105). */
export const SOURCE_APP = 'app'

export const INBOX_STATUSES = ['neu', 'uebernommen', 'verworfen'] as const
export type InboxStatus = (typeof INBOX_STATUSES)[number]

export class InboxEntry extends Model<
  InferAttributes<InboxEntry>,
  InferCreationAttributes<InboxEntry>
> {
  declare id: CreationOptional<number>
  declare source: CreationOptional<string>
  declare messageId: string
  declare reference: string
  declare phone: CreationOptional<string | null>
  declare pushName: CreationOptional<string | null>
  declare rawText: CreationOptional<string>
  /** Die gelesene Bestellung (`parseOrderMessage().order`) als JSON. */
  declare parsed: CreationOptional<string | null>
  declare status: CreationOptional<InboxStatus>
  declare preorderId: CreationOptional<number | null>
  declare receivedAt: Date
  declare handledAt: CreationOptional<Date | null>
  declare handledBy: CreationOptional<number | null>
  declare anonymizedAt: CreationOptional<Date | null>
  /** TASK-094: rohe `remoteJid` des Einzelchats (Personendaten). */
  declare chatJid: CreationOptional<string | null>
  /** TASK-094: `{ id, remoteJid, participant? }` als JSON (Personendaten). */
  declare messageKey: CreationOptional<string | null>
  /** TASK-094: zuletzt gewünschte Reaktion (💤, 👀, ✅). */
  declare reaction: CreationOptional<string | null>
  declare lastIncomingAt: CreationOptional<Date | null>
  declare questionOpenAt: CreationOptional<Date | null>
  declare replyUnseenAt: CreationOptional<Date | null>
  /** TASK-095: frühere Chat-Nachrichten fürs Modell (JSON, Personendaten). */
  declare kontext: CreationOptional<string | null>
  /** TASK-095: `kein_bestellwunsch`, wenn ein KI-Vorschlag so verworfen wurde. */
  declare handledReason: CreationOptional<string | null>
  /** TASK-105: Karte der Kunden-App (`source = app`). */
  declare externKundeId: CreationOptional<number | null>
  /** TASK-105: Rückfrage der Bäckerei, die die App zeigt (Personendaten-nah). */
  declare appRueckfrage: CreationOptional<string | null>
  /** TASK-111: `<instanz>:<uid>` einer Bestellung von der VM (eindeutig). */
  declare vmBestellung: CreationOptional<string | null>
  declare createdAt: CreationOptional<Date>
  declare updatedAt: CreationOptional<Date>

  static initModel(sequelize: Sequelize): typeof InboxEntry {
    InboxEntry.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        source: {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: 'whatsapp',
        },
        messageId: { type: DataTypes.STRING(255), allowNull: false },
        reference: { type: DataTypes.STRING(16), allowNull: false },
        phone: { type: DataTypes.STRING(32), allowNull: true },
        pushName: { type: DataTypes.STRING(255), allowNull: true },
        rawText: {
          type: DataTypes.TEXT,
          allowNull: false,
          defaultValue: '',
        },
        parsed: { type: DataTypes.TEXT, allowNull: true },
        status: {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: 'neu',
        },
        preorderId: { type: DataTypes.INTEGER, allowNull: true },
        receivedAt: { type: DataTypes.DATE, allowNull: false },
        handledAt: { type: DataTypes.DATE, allowNull: true },
        handledBy: { type: DataTypes.INTEGER, allowNull: true },
        anonymizedAt: { type: DataTypes.DATE, allowNull: true },
        chatJid: { type: DataTypes.STRING(128), allowNull: true },
        messageKey: { type: DataTypes.TEXT, allowNull: true },
        reaction: { type: DataTypes.STRING(16), allowNull: true },
        lastIncomingAt: { type: DataTypes.DATE, allowNull: true },
        questionOpenAt: { type: DataTypes.DATE, allowNull: true },
        replyUnseenAt: { type: DataTypes.DATE, allowNull: true },
        kontext: { type: DataTypes.TEXT, allowNull: true },
        handledReason: { type: DataTypes.STRING(32), allowNull: true },
        externKundeId: { type: DataTypes.INTEGER, allowNull: true },
        appRueckfrage: { type: DataTypes.TEXT, allowNull: true },
        vmBestellung: { type: DataTypes.STRING(64), allowNull: true },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: 'InboxEntry',
        tableName: 'eingang_entries',
        underscored: true,
        timestamps: true,
      }
    )
    return InboxEntry
  }
}

export default InboxEntry
