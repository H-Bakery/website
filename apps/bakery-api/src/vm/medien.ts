/**
 * Medien für Meta auf der VM (TASK-111 §6): Die Box lädt eine Datei in Teilen
 * zu 4 MiB hoch, die VM gibt einen zufälligen Link aus, der höchstens 1 h gilt.
 * Meta holt sie unter `GET /api/extern/medien/<token>`; die Box löscht sie,
 * sobald Meta sie hat.
 *
 * - Teile gehen als Strom auf die Platte (`medien/teile/<id>-<n>.teil`), der
 *   SHA-256 wird dabei gerechnet; nichts wird im Speicher gepuffert.
 * - `fertig` setzt zusammen und prüft Größe, SHA-256, Typ und Magic Bytes
 *   (JPEG bis 8 MiB, MP4 bis 100 MiB) sowie die Gesamtgrenze (507).
 * - Von einem Link kennt die VM nur den SHA-256 des Tokens.
 * - Gleicher SHA-256 wie eine gültige Datei: kein zweiter Upload, die Datei
 *   bekommt eine zweite Kennung (harte Verknüpfung) und einen neuen Link.
 */
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { pipeline } from 'stream/promises'
import { Transform } from 'stream'
import { Op } from 'sequelize'
import { Router } from 'express'

import type { VmContext } from './context'
import type { VmMedium } from './db/models'

/* eslint-disable @typescript-eslint/no-var-requires */
const sync = require('../services/extern-sync.core')
/* eslint-enable @typescript-eslint/no-var-requires */

const MiB = 1024 * 1024
const TOKEN = /^[A-Za-z0-9_-]{43}$/

export type MedienFehler =
  | { ok: false; status: number; error: string; message: string }
  | { ok: false; status: 'abgebrochen' }

export type MedienErgebnis<T> = { ok: true; data: T } | MedienFehler

/** Type guard: der Bundle-tsconfig fehlt `strictNullChecks`, `ok` allein engt nicht ein. */
export function istFehler<T>(r: MedienErgebnis<T>): r is MedienFehler {
  return r.ok === false
}

function fail(status: number, error: string, message: string): MedienFehler {
  return { ok: false, status, error, message }
}

const sha256hex = (text: string) =>
  createHash('sha256').update(text).digest('hex')

export class VmMedien {
  private readonly dir: string
  private readonly teileDir: string
  private readonly fertigStellend = new Set<string>()

  constructor(private readonly ctx: VmContext) {
    this.dir = path.resolve(ctx.settings.medienDir)
    this.teileDir = path.join(this.dir, 'teile')
  }

  private ensureDirs(): void {
    fs.mkdirSync(this.teileDir, { recursive: true, mode: 0o700 })
  }

  private dateiPfad(id: string): string {
    return path.join(this.dir, `${id}.dat`)
  }

  private teilPfad(id: string, n: number): string {
    return path.join(this.teileDir, `${id}-${n}.teil`)
  }

  private get ttlMs(): number {
    return this.ctx.settings.medienTtlMin * 60_000
  }

  private url(token: string): string {
    return `${this.ctx.settings.basisUrl.replace(
      /\/+$/,
      ''
    )}/api/extern/medien/${token}`
  }

  /** Alle Medien zusammen in Bytes (offene und fertige). */
  private async belegt(): Promise<number> {
    const sum = (await this.ctx.models.VmMedium.sum('groesse')) as number | null
    return Number(sum ?? 0)
  }

  async statistik(): Promise<{ anzahl: number; belegtMb: number }> {
    return {
      anzahl: await this.ctx.models.VmMedium.count(),
      belegtMb: Math.ceil((await this.belegt()) / MiB),
    }
  }

  private neuesToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url')
    return { token, hash: sha256hex(token) }
  }

  /** `POST /medien` */
  async anlegen(input: {
    sha256: string
    groesse: number
    mime: string
    teile: number
  }): Promise<
    MedienErgebnis<{ id: string; url?: string; gueltigBis?: string }>
  > {
    const { models } = this.ctx
    const now = this.ctx.now()
    this.ensureDirs()
    // Wiederaufnahme: dieselbe Datei, noch nicht fertig, gibt dieselbe Kennung
    const offen = await models.VmMedium.findOne({
      where: {
        sha256: input.sha256,
        status: 'offen',
        gueltigBis: { [Op.gt]: now },
      },
    })
    if (offen) return { ok: true, data: { id: offen.id } }
    const vorhanden = await models.VmMedium.findOne({
      where: {
        sha256: input.sha256,
        status: 'fertig',
        gueltigBis: { [Op.gt]: now },
      },
    })
    if (vorhanden && fs.existsSync(this.dateiPfad(vorhanden.id))) {
      const grenze = this.ctx.settings.medienMaxMb * MiB
      if ((await this.belegt()) + vorhanden.groesse > grenze) {
        return fail(
          507,
          'insufficient_storage',
          'Kein Platz für weitere Medien.'
        )
      }
      const id = randomBytes(16).toString('base64url')
      try {
        fs.linkSync(this.dateiPfad(vorhanden.id), this.dateiPfad(id))
      } catch {
        fs.copyFileSync(this.dateiPfad(vorhanden.id), this.dateiPfad(id))
      }
      const { token, hash } = this.neuesToken()
      const gueltigBis = new Date(now.getTime() + this.ttlMs)
      await models.VmMedium.create({
        id,
        status: 'fertig',
        tokenHash: hash,
        mime: vorhanden.mime,
        groesse: vorhanden.groesse,
        sha256: vorhanden.sha256,
        teile: vorhanden.teile,
        erstelltAt: now,
        gueltigBis,
      })
      return {
        ok: true,
        data: {
          id,
          url: this.url(token),
          gueltigBis: gueltigBis.toISOString(),
        },
      }
    }
    if (
      (await this.belegt()) + input.groesse >
      this.ctx.settings.medienMaxMb * MiB
    ) {
      return fail(507, 'insufficient_storage', 'Kein Platz für weitere Medien.')
    }
    const id = randomBytes(16).toString('base64url')
    await models.VmMedium.create({
      id,
      status: 'offen',
      tokenHash: null,
      mime: input.mime,
      groesse: input.groesse,
      sha256: input.sha256,
      teile: input.teile,
      erstelltAt: now,
      gueltigBis: new Date(now.getTime() + this.ttlMs),
    })
    return { ok: true, data: { id } }
  }

  /** Das offene Medium (nicht abgelaufen) oder `null`. */
  private async offenes(id: string): Promise<VmMedium | null> {
    const row = await this.ctx.models.VmMedium.findByPk(id)
    if (
      !row ||
      row.status !== 'offen' ||
      new Date(row.gueltigBis).getTime() <= this.ctx.now().getTime()
    ) {
      return null
    }
    return row
  }

  /** Größe, die Teil `n` haben muss (alle 4 MiB, der letzte der Rest). */
  private teilGroesse(row: VmMedium, n: number): number {
    const teil = sync.MEDIEN_TEIL_MAX_BYTES as number
    return n < row.teile - 1 ? teil : row.groesse - (row.teile - 1) * teil
  }

  /**
   * `PUT /medien/:id/teil/:n`: schreibt den Strom auf die Platte. `erwartetHash`
   * ist `X-Bakery-Inhalt`. Bei jedem Fehler bleibt keine Teil-Datei zurück.
   */
  async teil(
    id: string,
    nText: string,
    req: NodeJS.ReadableStream & { headers: Record<string, unknown> },
    erwartetHash: string
  ): Promise<MedienErgebnis<{ ok: true }>> {
    const row = await this.offenes(id)
    if (!row) return fail(404, 'not_found', 'Nicht gefunden.')
    const param = sync.pruefeMedienTeilParameter(id, nText, row.teile)
    if (!param.ok) {
      return fail(400, 'bad_request', 'Die Anfrage ist ungültig.')
    }
    const n = param.value.n as number
    const erwartet = this.teilGroesse(row, n)
    const laenge = Number(req.headers['content-length'])
    if (Number.isFinite(laenge) && laenge > erwartet) {
      return fail(413, 'payload_too_large', 'Die Anfrage ist zu groß.')
    }
    this.ensureDirs()
    const ziel = this.teilPfad(id, n)
    const tmp = `${ziel}.${randomBytes(4).toString('hex')}.tmp`
    const hash = createHash('sha256')
    let bytes = 0
    let zuGross = false
    const zaehler = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        bytes += chunk.length
        if (bytes > erwartet) {
          zuGross = true
          cb(new Error('zu_gross'))
          return
        }
        hash.update(chunk)
        cb(null, chunk)
      },
    })
    try {
      await pipeline(
        req as NodeJS.ReadableStream,
        zaehler,
        fs.createWriteStream(tmp, { flags: 'wx', mode: 0o600 })
      )
    } catch {
      fs.rmSync(tmp, { force: true })
      if (zuGross) {
        return fail(413, 'payload_too_large', 'Die Anfrage ist zu groß.')
      }
      return { ok: false, status: 'abgebrochen' }
    }
    if (
      bytes !== erwartet ||
      !sync.pruefeKoerperHash(erwartetHash, hash.digest('hex'))
    ) {
      fs.rmSync(tmp, { force: true })
      return fail(400, 'bad_request', 'Die Anfrage ist ungültig.')
    }
    fs.renameSync(tmp, ziel)
    return { ok: true, data: { ok: true } }
  }

  /** `POST /medien/:id/fertig` */
  async fertig(
    id: string
  ): Promise<MedienErgebnis<{ url: string; gueltigBis: string }>> {
    const { models } = this.ctx
    const row = await models.VmMedium.findByPk(id)
    const now = this.ctx.now()
    if (!row || new Date(row.gueltigBis).getTime() <= now.getTime()) {
      return fail(404, 'not_found', 'Nicht gefunden.')
    }
    if (this.fertigStellend.has(id)) {
      return fail(409, 'conflict', 'Wird gerade bearbeitet.')
    }
    this.fertigStellend.add(id)
    try {
      if (row.status === 'offen') {
        const fehler = await this.zusammensetzen(row)
        if (fehler) return fehler
      } else if (!fs.existsSync(this.dateiPfad(id))) {
        return fail(404, 'not_found', 'Nicht gefunden.')
      }
      // Auch ein zweiter Aufruf (Antwort verloren) bekommt einen Link
      const { token, hash } = this.neuesToken()
      const gueltigBis = new Date(now.getTime() + this.ttlMs)
      await row.update({ status: 'fertig', tokenHash: hash, gueltigBis })
      return {
        ok: true,
        data: { url: this.url(token), gueltigBis: gueltigBis.toISOString() },
      }
    } finally {
      this.fertigStellend.delete(id)
    }
  }

  private async zusammensetzen(row: VmMedium): Promise<MedienFehler | null> {
    const ziel = this.dateiPfad(row.id)
    const tmp = `${ziel}.tmp`
    const hash = createHash('sha256')
    let gesamt = 0
    let kopf = Buffer.alloc(0)
    const abbruch = async (fehler: MedienFehler) => {
      fs.rmSync(tmp, { force: true })
      return fehler
    }
    this.ensureDirs()
    const fd = fs.openSync(tmp, 'w', 0o600)
    try {
      for (let n = 0; n < row.teile; n += 1) {
        const pfad = this.teilPfad(row.id, n)
        if (!fs.existsSync(pfad)) {
          fs.closeSync(fd)
          return abbruch(fail(409, 'teile_fehlen', 'Es fehlen noch Teile.'))
        }
        const teil = fs.readFileSync(pfad)
        if (teil.length !== this.teilGroesse(row, n)) {
          fs.closeSync(fd)
          return abbruch(fail(400, 'bad_request', 'Die Anfrage ist ungültig.'))
        }
        if (n === 0) kopf = teil.subarray(0, 12)
        hash.update(teil)
        gesamt += teil.length
        fs.writeSync(fd, teil)
      }
      fs.closeSync(fd)
    } catch (error) {
      try {
        fs.closeSync(fd)
      } catch {
        // schon zu
      }
      fs.rmSync(tmp, { force: true })
      throw error
    }
    if (
      gesamt !== row.groesse ||
      hash.digest('hex') !== row.sha256 ||
      !sync.passtZuTyp(row.mime, kopf)
    ) {
      // Falsche Datei: Medium und Teile weg, die Box fängt neu an
      await this.entfernen(row.id)
      fs.rmSync(tmp, { force: true })
      return fail(
        400,
        'invalid_medium',
        'Die Datei passt nicht zu den Angaben.'
      )
    }
    fs.renameSync(tmp, ziel)
    for (let n = 0; n < row.teile; n += 1) {
      fs.rmSync(this.teilPfad(row.id, n), { force: true })
    }
    return null
  }

  /** `DELETE /medien/:id` (auch für Unbekanntes: gleich Erfolg). */
  async entfernen(id: string): Promise<void> {
    const row = await this.ctx.models.VmMedium.findByPk(id)
    if (row) await row.destroy()
    fs.rmSync(this.dateiPfad(id), { force: true })
    fs.rmSync(`${this.dateiPfad(id)}.tmp`, { force: true })
    if (fs.existsSync(this.teileDir)) {
      for (const name of fs.readdirSync(this.teileDir)) {
        if (name.startsWith(`${id}-`)) {
          fs.rmSync(path.join(this.teileDir, name), { force: true })
        }
      }
    }
  }

  /** Abgelaufene Medien und herrenlose Dateien löschen (stündlich). */
  async aufraeumen(): Promise<number> {
    const { models } = this.ctx
    const now = this.ctx.now()
    let weg = 0
    const abgelaufen = await models.VmMedium.findAll({
      where: { gueltigBis: { [Op.lte]: now } },
      attributes: ['id'],
    })
    for (const row of abgelaufen) {
      await this.entfernen(row.id)
      weg += 1
    }
    if (!fs.existsSync(this.dir)) return weg
    const bekannt = new Set(
      (await models.VmMedium.findAll({ attributes: ['id'] })).map((m) => m.id)
    )
    const grenze = now.getTime() - 60 * 60_000
    const alt = (file: string) => {
      try {
        return fs.statSync(file).mtimeMs < grenze
      } catch {
        return false
      }
    }
    for (const name of fs.readdirSync(this.dir)) {
      const full = path.join(this.dir, name)
      if (name === 'teile') continue
      const id = name.replace(/\.dat(\.tmp)?$/, '')
      if (!bekannt.has(id) && alt(full)) {
        fs.rmSync(full, { force: true })
        weg += 1
      }
    }
    if (fs.existsSync(this.teileDir)) {
      for (const name of fs.readdirSync(this.teileDir)) {
        const full = path.join(this.teileDir, name)
        // Teile im Aufbau, die älter als 1 h sind: weg
        if (alt(full)) {
          fs.rmSync(full, { force: true })
          weg += 1
        }
      }
    }
    return weg
  }

  /** `GET|HEAD /api/extern/medien/:token` (Router für `createExternModule({ medien })`). */
  router(): Router {
    const router = Router()
    router.get('/:token', async (req, res) => {
      const token = String(req.params['token'])
      let row: VmMedium | null = null
      if (TOKEN.test(token)) {
        row = await this.ctx.models.VmMedium.findOne({
          where: {
            tokenHash: sha256hex(token),
            status: 'fertig',
            gueltigBis: { [Op.gt]: this.ctx.now() },
          },
        }).catch(() => null)
      }
      const nichtDa = () => {
        if (!res.headersSent)
          res.status(404).type('text/plain').send('Nicht gefunden.')
      }
      if (!row || !fs.existsSync(this.dateiPfad(row.id))) {
        nichtDa()
        return
      }
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'private, max-age=300')
      res.sendFile(
        this.dateiPfad(row.id),
        { headers: { 'Content-Type': row.mime }, dotfiles: 'allow' },
        (err) => {
          if (err) nichtDa()
        }
      )
    })
    return router
  }
}
