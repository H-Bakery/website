/**
 * Sequelize models of the pilot (roadmap B2).
 *
 * `initializeModels()` initialises exactly the models whose tables the pilot
 * baseline migration creates (`migrations/20261105000000-pilot-baseline.js`):
 *
 *   User, RefreshToken, AuditLog                 users, refresh_tokens, audit_log
 *   Station, AuthSession                         stations, auth_sessions (B3 migration)
 *   Partner, PartnerDeliveryTemplate,
 *   PartnerVisit, PartnerVisitItem               Partners, PartnerDeliveryTemplates, ...
 *   PickupPoint, Preorder, PreorderItem          pickup_points, preorders, preorder_items
 *   BackzettelDay, BackzettelLine,
 *   BackzettelDelta                              backzettel_days/_lines/_deltas (Z3)
 *   DeliveryDepot, DeliveryDriver, DeliveryTour,
 *   DeliveryStop, DeliveryGeocache               delivery_* (B8 migration)
 *   RestCount                                    rest_counts (M4 „Rest am Abend“ migration)
 *   Employee, VacationEntitlement, ShiftTemplate,
 *   Shift, Absence                               employees, vacation_entitlements,
 *                                                shift_templates, shifts, absences
 *                                                (TASK-042 Dienstplan migration)
 *   Invoice, InvoiceLine                         invoices, invoice_lines (Rechnungen)
 *   InboxEntry                                   eingang_entries (TASK-093 WhatsApp-Eingang)
 *   InboxMessage, InboxOutbox, AppSetting        eingang_messages, eingang_outbox, app_settings
 *                                                (TASK-094 WhatsApp-Antworten)
 *   ExternSession, ExternRefreshToken            extern_sessions, extern_refresh_tokens
 *                                                (TASK-104 öffentlicher Zugang)
 *   Geschaeftskunde, ExternPartnerZugang,
 *   PartnerBestellung                            geschaeftskunden, extern_partner_zugaenge,
 *                                                partner_bestellungen (TASK-106 Partnerportal)
 *   Beitrag, BeitragMedium, BeitragAnlass        beitraege, beitrag_medien, beitrag_anlaesse
 *                                                (TASK-101 Beiträge)
 *   ExternKunde, KundenStempelregel,
 *   KundenGutschein, KundenBuchung,
 *   KundenScanFehler                             kunden_karten, kunden_* (TASK-105 Kunden-App)
 *
 * The legacy models (Cash, Chat, Product, Order, Inventory, Recipe, ...) were
 * deleted with the unmounted code in B12; their tables may still sit in an old
 * development database (harmless, unread).
 */
import { Sequelize } from 'sequelize'

import { default as User } from './User'
import { default as RefreshToken } from './RefreshToken'
import { default as AuditLog } from './AuditLog'
import { default as Station } from './Station'
import { default as AuthSession } from './AuthSession'
import { default as Partner } from './Partner'
import { default as PartnerDeliveryTemplate } from './PartnerDeliveryTemplate'
import { default as PartnerVisit } from './PartnerVisit'
import { default as PartnerVisitItem } from './PartnerVisitItem'
import { default as PickupPoint } from './PickupPoint'
import { default as Preorder } from './Preorder'
import { default as PreorderItem } from './PreorderItem'
import { default as BackzettelDay } from './BackzettelDay'
import { default as BackzettelLine } from './BackzettelLine'
import { default as BackzettelDelta } from './BackzettelDelta'
import { default as DeliveryDepot } from './DeliveryDepot'
import { default as DeliveryDriver } from './DeliveryDriver'
import { default as DeliveryTour } from './DeliveryTour'
import { default as DeliveryStop } from './DeliveryStop'
import { default as DeliveryGeocache } from './DeliveryGeocache'
import { default as RestCount } from './RestCount'
import { default as Employee } from './Employee'
import { default as EmployeeBenefitOverride } from './EmployeeBenefitOverride'
import { OvertimeChoice } from './OvertimeChoice'
import { EmployeeTaxProfile } from './EmployeeTaxProfile'
import { default as EmployeeContract } from './EmployeeContract'
import { default as PayrollStatement } from './PayrollStatement'
import { default as HoursReport } from './HoursReport'
import { EmployeeTraining } from './EmployeeTraining'
import {
  WageRate,
  ResponsibilityLevel,
  ResponsibilityLevelRate,
} from './WageSettings'
import { SurchargeProfile, SurchargeRule } from './SurchargeProfile'
import { default as VacationEntitlement } from './VacationEntitlement'
import { default as ShiftTemplate } from './ShiftTemplate'
import { default as Shift } from './Shift'
import { default as ShiftBatch } from './ShiftBatch'
import { default as Absence } from './Absence'
import { default as Invoice } from './Invoice'
import { default as InvoiceLine } from './InvoiceLine'
import { default as InboxEntry } from './InboxEntry'
import { default as InboxMessage } from './InboxMessage'
import { default as InboxKiCounter } from './InboxKiCounter'
import { default as InboxOutbox } from './InboxOutbox'
import { default as AppSetting } from './AppSetting'
import { default as ExternSession } from './ExternSession'
import { default as ExternRefreshToken } from './ExternRefreshToken'
import { default as Geschaeftskunde } from './Geschaeftskunde'
import { default as ExternPartnerZugang } from './ExternPartnerZugang'
import { default as PartnerBestellung } from './PartnerBestellung'
import { default as Beitrag } from './Beitrag'
import { default as BeitragMedium } from './BeitragMedium'
import { default as BeitragAnlass } from './BeitragAnlass'
import { default as ExternKunde } from './ExternKunde'
import { default as KundenStempelregel } from './KundenStempelregel'
import { default as KundenGutschein } from './KundenGutschein'
import { default as KundenBuchung } from './KundenBuchung'
import { default as KundenScanFehler } from './KundenScanFehler'
import { default as ExternSyncGesendet } from './ExternSyncGesendet'

// Sequelize instance - set during initializeModels
let _sequelize: Sequelize | undefined

export function getSequelize(): Sequelize {
  if (!_sequelize) {
    throw new Error('Sequelize not initialized. Call initializeModels() first.')
  }
  return _sequelize
}

// Keep backward-compatible named export for existing imports
export { _sequelize as sequelize }

export {
  User,
  RefreshToken,
  AuditLog,
  Station,
  AuthSession,
  Partner,
  PartnerDeliveryTemplate,
  PartnerVisit,
  PartnerVisitItem,
  PickupPoint,
  Preorder,
  PreorderItem,
  BackzettelDay,
  BackzettelLine,
  BackzettelDelta,
  DeliveryDepot,
  DeliveryDriver,
  DeliveryTour,
  DeliveryStop,
  DeliveryGeocache,
  RestCount,
  Employee,
  EmployeeContract,
  PayrollStatement,
  HoursReport,
  EmployeeTraining,
  EmployeeBenefitOverride,
  EmployeeTaxProfile,
  OvertimeChoice,
  SurchargeProfile,
  SurchargeRule,
  WageRate,
  ResponsibilityLevel,
  ResponsibilityLevelRate,
  VacationEntitlement,
  ShiftTemplate,
  ShiftBatch,
  Shift,
  Absence,
  Invoice,
  InvoiceLine,
  InboxEntry,
  InboxMessage,
  InboxOutbox,
  InboxKiCounter,
  AppSetting,
  ExternSession,
  ExternRefreshToken,
  Geschaeftskunde,
  ExternPartnerZugang,
  PartnerBestellung,
  Beitrag,
  BeitragMedium,
  BeitragAnlass,
  ExternKunde,
  KundenStempelregel,
  KundenGutschein,
  KundenBuchung,
  KundenScanFehler,
  ExternSyncGesendet,
}

/** The models `initializeModels()` sets up, in dependency order. */
export const PILOT_MODELS = [
  User,
  Station,
  AuthSession,
  RefreshToken,
  AuditLog,
  Partner,
  PartnerDeliveryTemplate,
  PartnerVisit,
  PartnerVisitItem,
  PickupPoint,
  Preorder,
  PreorderItem,
  BackzettelDay,
  BackzettelLine,
  BackzettelDelta,
  DeliveryDepot,
  DeliveryDriver,
  DeliveryTour,
  DeliveryStop,
  DeliveryGeocache,
  RestCount,
  Employee,
  EmployeeContract,
  PayrollStatement,
  HoursReport,
  EmployeeTraining,
  EmployeeBenefitOverride,
  EmployeeTaxProfile,
  OvertimeChoice,
  SurchargeProfile,
  SurchargeRule,
  WageRate,
  ResponsibilityLevel,
  ResponsibilityLevelRate,
  VacationEntitlement,
  ShiftTemplate,
  ShiftBatch,
  Shift,
  Absence,
  Invoice,
  InvoiceLine,
  InboxEntry,
  InboxMessage,
  InboxOutbox,
  InboxKiCounter,
  AppSetting,
  ExternSession,
  ExternRefreshToken,
  Geschaeftskunde,
  ExternPartnerZugang,
  PartnerBestellung,
  BeitragMedium,
  BeitragAnlass,
  Beitrag,
  ExternKunde,
  KundenStempelregel,
  KundenGutschein,
  KundenBuchung,
  KundenScanFehler,
  ExternSyncGesendet,
] as const

export async function initializeModels(seq: Sequelize): Promise<void> {
  _sequelize = seq
  for (const model of PILOT_MODELS) {
    model.initModel(seq)
  }
  setupAssociations()
}

function setupAssociations(): void {
  // Auth
  User.hasMany(RefreshToken, { foreignKey: 'userId', as: 'refreshTokens' })
  RefreshToken.belongsTo(User, { foreignKey: 'userId', as: 'user' })
  AuditLog.belongsTo(User, { foreignKey: 'userId', as: 'user' })
  User.hasMany(AuthSession, { foreignKey: 'userId', as: 'sessions' })
  AuthSession.belongsTo(User, { foreignKey: 'userId', as: 'user' })
  AuthSession.belongsTo(Station, { foreignKey: 'stationId', as: 'station' })
  AuthSession.hasMany(RefreshToken, {
    foreignKey: 'sessionId',
    as: 'refreshTokens',
  })
  RefreshToken.belongsTo(AuthSession, {
    foreignKey: 'sessionId',
    as: 'session',
  })

  // Sales partners (Backschrank, TASK-037)
  Partner.hasMany(PartnerDeliveryTemplate, {
    foreignKey: 'partnerId',
    as: 'templates',
  })
  Partner.hasMany(PartnerVisit, { foreignKey: 'partnerId', as: 'visits' })
  PartnerDeliveryTemplate.belongsTo(Partner, {
    foreignKey: 'partnerId',
    as: 'partner',
  })
  PartnerVisit.belongsTo(Partner, { foreignKey: 'partnerId', as: 'partner' })
  PartnerVisit.hasMany(PartnerVisitItem, {
    foreignKey: 'visitId',
    as: 'items',
    onDelete: 'CASCADE',
  })
  PartnerVisit.belongsTo(User, { foreignKey: 'staffId', as: 'staff' })
  PartnerVisitItem.belongsTo(PartnerVisit, {
    foreignKey: 'visitId',
    as: 'visit',
  })

  // Preorders (B7)
  Preorder.hasMany(PreorderItem, {
    foreignKey: 'preorderId',
    as: 'items',
    onDelete: 'CASCADE',
  })
  PreorderItem.belongsTo(Preorder, { foreignKey: 'preorderId', as: 'preorder' })
  Preorder.belongsTo(PickupPoint, {
    foreignKey: 'pickupPointId',
    as: 'pickupPoint',
  })
  PickupPoint.hasMany(Preorder, {
    foreignKey: 'pickupPointId',
    as: 'preorders',
  })
  Preorder.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' })
  Preorder.belongsTo(User, { foreignKey: 'updatedBy', as: 'updater' })

  // Backzettel (Z3)
  BackzettelDay.hasMany(BackzettelLine, { foreignKey: 'date', as: 'lines' })
  BackzettelLine.belongsTo(BackzettelDay, { foreignKey: 'date', as: 'day' })
  BackzettelDay.hasMany(BackzettelDelta, { foreignKey: 'date', as: 'deltas' })
  BackzettelDelta.belongsTo(BackzettelDay, { foreignKey: 'date', as: 'day' })

  // Delivery tours (B8)
  DeliveryTour.hasMany(DeliveryStop, {
    foreignKey: 'tourId',
    as: 'stops',
    onDelete: 'CASCADE',
  })
  DeliveryStop.belongsTo(DeliveryTour, { foreignKey: 'tourId', as: 'tour' })
  DeliveryTour.belongsTo(DeliveryDriver, {
    foreignKey: 'driverId',
    as: 'driver',
  })
  DeliveryDriver.belongsTo(User, { foreignKey: 'userId', as: 'user' })
  DeliveryStop.belongsTo(PickupPoint, {
    foreignKey: 'pickupPointId',
    as: 'pickupPoint',
  })

  // Dienstplan (TASK-042)
  Employee.belongsTo(User, { foreignKey: 'userId', as: 'user' })
  ResponsibilityLevel.hasMany(ResponsibilityLevelRate, {
    as: 'versions',
    foreignKey: 'responsibilityLevelId',
    onDelete: 'CASCADE',
  })
  SurchargeProfile.hasMany(SurchargeRule, {
    as: 'rules',
    foreignKey: 'profileId',
    onDelete: 'CASCADE',
  })
  Employee.hasMany(EmployeeContract, {
    foreignKey: 'employeeId',
    as: 'contracts',
    onDelete: 'CASCADE',
  })
  EmployeeContract.belongsTo(Employee, {
    foreignKey: 'employeeId',
    as: 'employee',
  })
  Employee.hasMany(EmployeeTraining, {
    foreignKey: 'employeeId',
    as: 'trainings',
    onDelete: 'CASCADE',
  })
  Employee.hasMany(VacationEntitlement, {
    foreignKey: 'employeeId',
    as: 'entitlements',
  })
  VacationEntitlement.belongsTo(Employee, {
    foreignKey: 'employeeId',
    as: 'employee',
  })
  Employee.hasMany(Shift, { foreignKey: 'employeeId', as: 'shifts' })
  Shift.belongsTo(Employee, { foreignKey: 'employeeId', as: 'employee' })
  Employee.hasMany(Absence, { foreignKey: 'employeeId', as: 'absences' })
  Absence.belongsTo(Employee, { foreignKey: 'employeeId', as: 'employee' })

  // Rechnungen
  Invoice.hasMany(InvoiceLine, {
    foreignKey: 'invoiceId',
    as: 'lines',
    onDelete: 'CASCADE',
  })
  InvoiceLine.belongsTo(Invoice, { foreignKey: 'invoiceId', as: 'invoice' })
}

/** Models with a table in the pilot schema (for tooling and tests). */
export function getAllModels(): unknown[] {
  return [...PILOT_MODELS]
}
