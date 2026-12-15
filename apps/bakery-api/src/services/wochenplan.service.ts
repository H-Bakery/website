/**
 * Wochenplan (TASK-097): `GET /api/wochenplan/:kw` und die „Hinweise der
 * Woche“. Liest Dienstplan (Kalender + Schichten), Vorbestellungen, Partner
 * und den WhatsApp-Eingang; die Regeln stehen in `wochenplan.core.js`.
 */
import type { Request } from 'express'
import { Op } from 'sequelize'

import { audit } from '../auth/audit'
import {
  AppSetting,
  InboxEntry,
  Partner,
  PartnerDeliveryTemplate,
  Preorder,
  PreorderItem,
  getSequelize,
} from '../models'
import type { DienstplanService } from './dienstplan.service'
import type { KennzahlenWocheService } from './kennzahlen-woche.service'
import type { KassenpflegeService } from './kassenpflege.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('./wochenplan.core')
/* eslint-enable @typescript-eslint/no-var-requires */

export class WochenplanError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
    this.name = 'WochenplanError'
  }
}

const INVALID_WEEK = new WochenplanError(
  400,
  'invalid_week',
  'Bitte eine gültige ISO-Woche im Format JJJJ-Www angeben, z. B. 2026-W51.'
)

type Calendar = {
  employees: { id: number; displayName: string; area: string }[]
  shifts: Record<string, unknown>[]
  days: Record<string, unknown>[]
}

export class WochenplanService {
  constructor(
    private readonly dienstplan: DienstplanService,
    private readonly kennzahlenWoche?: KennzahlenWocheService,
    private readonly kassenpflege?: KassenpflegeService,
    private readonly log?: (message: string) => void
  ) {}

  private week(value: unknown) {
    const bounds = core.parseWeek(value)
    if (!bounds) throw INVALID_WEEK
    return bounds as { week: string; from: string; to: string }
  }

  private async hinweise(week: string) {
    const row = await AppSetting.findByPk(core.hinweiseKey(week))
    return row ? { text: row.value, updatedAt: row.updatedAt } : null
  }

  /** `names`: auch den Inhaber-Teil (Namen) liefern. */
  async read(weekParam: unknown, names: boolean): Promise<unknown> {
    const bounds = this.week(weekParam)
    const calendar = (
      await this.dienstplan.calendarRange(bounds.from, bounds.to)
    ).data as Calendar
    const [preorders, partners, templates, hinweise, eingaenge] =
      await Promise.all([
        Preorder.findAll({
          where: {
            pickupDate: { [Op.between]: [bounds.from, bounds.to] },
            status: { [Op.ne]: 'storniert' },
          },
          include: [{ model: PreorderItem, as: 'items' }],
        }),
        Partner.findAll({ where: { active: true } }),
        PartnerDeliveryTemplate.findAll({ where: { active: true } }),
        this.hinweise(bounds.week),
        InboxEntry.count({ where: { status: 'neu' } }),
      ])
    const plan = core.buildWochenplan({
      bounds,
      today: this.dienstplan.today(),
      days: calendar.days,
      shifts: calendar.shifts,
      employees: calendar.employees,
      preorders: preorders.map((p) => p.get({ plain: true })),
      partners: partners.map((p) => p.get({ plain: true })),
      templates: templates.map((t) => t.get({ plain: true })),
      hinweise,
      offeneEingaenge: eingaenge,
    })
    if (!names) delete plan.inhaber
    else {
      const punkte = await this.kassenpflegePunkte()
      if (punkte) plan.kassenpflege = punkte
    }
    return plan
  }

  /**
   * Offene Aufgaben der Kassenpflege (TASK-098) für den Inhaber-Teil des
   * Montagsplans. `null` = Quelle fehlt oder ist ausgefallen: dann fehlt das
   * Feld ganz (nicht `[]`), und der Plan kommt trotzdem.
   */
  private async kassenpflegePunkte() {
    if (!this.kassenpflege) return null
    try {
      const data = await this.kassenpflege.read()
      if (data.status !== 'ok') {
        this.log?.(`Wochenplan: Kassenpflege nicht verfügbar (${data.status})`)
        return null
      }
      return data.offen.map(({ titel, art, key }) => ({ titel, art, key }))
    } catch {
      this.log?.('Wochenplan: Kassenpflege konnte nicht gelesen werden')
      return null
    }
  }

  /**
   * Die Kacheln der Wochenkennzahlen (`kennzahlen-woche.service`) in Kurzform
   * für den Wochenbericht an den Inhaber - Werte und Vergleiche kommen
   * unverändert aus derselben Quelle wie die Seite „Kennzahlen“.
   */
  async kennzahlen(weekParam: unknown): Promise<unknown> {
    if (!this.kennzahlenWoche) {
      throw new WochenplanError(
        503,
        'no_kennzahlen',
        'Die Wochenkennzahlen sind nicht verfügbar.'
      )
    }
    const selection = this.kennzahlenWoche.windows(weekParam)
    if (!selection.windows) throw INVALID_WEEK
    const week = (await this.kennzahlenWoche.readWeek(selection)) as {
      week: string
      von: string
      bis: string
      kacheln: Record<string, unknown>[]
    }
    return {
      woche: week.week,
      von: week.von,
      bis: week.bis,
      kacheln: week.kacheln.map((k) => ({
        key: k['key'],
        titel: k['titel'],
        einheit: k['einheit'],
        status: k['status'],
        wert: k['wert'] ?? null,
        fehlt: k['fehlt'] ?? null,
        vorwoche: k['vorwoche'],
        vorjahreswoche: k['vorjahreswoche'],
      })),
    }
  }

  /** Nur die Hinweise der Woche (Verwaltung, Inhaber). */
  async readHinweise(weekParam: unknown) {
    const bounds = this.week(weekParam)
    const h = await this.hinweise(bounds.week)
    return {
      woche: bounds.week,
      text: h ? h.text : null,
      aktualisiert: h ? h.updatedAt : null,
      maxZeichen: core.HINWEISE_MAX,
    }
  }

  async saveHinweise(weekParam: unknown, body: unknown, req: Request) {
    const bounds = this.week(weekParam)
    const raw =
      body && typeof body === 'object'
        ? (body as Record<string, unknown>)['text']
        : undefined
    if (raw === undefined) {
      throw new WochenplanError(
        400,
        'invalid_body',
        'text fehlt (Text oder null zum Löschen).'
      )
    }
    const checked = core.normalizeHinweise(raw)
    if (!checked.ok) {
      throw new WochenplanError(400, 'invalid_hinweise', checked.message)
    }
    const key = core.hinweiseKey(bounds.week)
    await getSequelize().transaction(async (transaction) => {
      if (checked.text === null) {
        await AppSetting.destroy({ where: { key }, transaction })
      } else {
        await AppSetting.upsert(
          { key, value: checked.text, updatedBy: req.user?.id ?? null },
          { transaction }
        )
      }
      // Der Text selbst kommt nicht ins Protokoll.
      await audit(
        req,
        'update',
        'wochenhinweise',
        bounds.week,
        { gesetzt: checked.text !== null },
        { transaction }
      )
    })
    return this.readHinweise(bounds.week)
  }
}
