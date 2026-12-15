/**
 * TASK-096: Werkzeugtabelle des Assistenten - nur GET auf erlaubte Pfade,
 * nichts zu Lohn/Bank/Benutzern, Schlüssel-Sperrliste, Argumentprüfung,
 * Rechnen im Code. Mit einer erfundenen Datenquelle, ohne Netz und ohne Modell.
 */
import {
  ALLOWED_PATHS,
  buildTools,
  clean,
  createToolbox,
  differenz,
  isAllowedPath,
  isoWeek,
  redact,
  validateArgs,
  verschiebe,
  type DataSource,
} from '../../src/services/assistent-tools'

const TODAY = '2026-03-12'

function source(
  answers: Record<string, unknown> = {},
  seen: string[] = []
): DataSource {
  return {
    async get(path) {
      seen.push(path)
      const hit = Object.entries(answers).find(([prefix]) =>
        path.startsWith(prefix)
      )
      return hit
        ? { status: 200, body: hit[1] }
        : { status: 404, body: { error: 'not_found' } }
    },
  }
}

describe('Werkzeugtabelle', () => {
  const tools = buildTools()

  it('feste Liste, eindeutige Namen, nur für den Inhaber', () => {
    const names = tools.map((t) => t.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names).toEqual(
      expect.arrayContaining([
        'tagesuebersicht',
        'kasse',
        'vergleich',
        'vorbestellungen',
        'whatsapp_eingang',
        'backzettel',
        'backliste',
        'wer_ist_da',
        'dienstplan',
        'kennzahlen_woche',
        'rest_auswertung',
        'abgleich',
        'produkte_suchen',
        'seite_suchen',
      ])
    )
    for (const tool of tools) {
      expect(tool.role).toBe('inhaber')
      expect(tool.description.length).toBeGreaterThan(20)
      expect(tool.parameters).toMatchObject({ type: 'object' })
    }
  })

  it('kein Werkzeug für Lohn, Steuern, Bank, Finanzen, Benutzer, Rechnungen, Belege', () => {
    for (const tool of tools) {
      expect(tool.name).not.toMatch(
        /lohn|gehalt|steuer|bank|finanz|user|benutzer|rechnung|beleg|passwort|iban|auth/i
      )
      for (const endpoint of tool.endpoints)
        expect(endpoint).not.toMatch(
          /lohn|finance|bank|users|invoices|receipts|auth|stations|payroll|tax/i
        )
    }
  })

  it('jeder Endpunkt eines Werkzeugs ist ein erlaubter Pfad (Präfix)', () => {
    const prefixes = [
      '/api/reports/daily',
      '/api/preorders/sums',
      '/api/eingang',
      '/api/backzettel/',
      '/api/dienstplan',
      '/api/kennzahlen/woche',
      '/api/rest/summary',
      '/api/abgleich',
      '/api/products',
    ]
    for (const tool of tools)
      for (const endpoint of tool.endpoints)
        expect(prefixes.some((p) => endpoint.startsWith(p))).toBe(true)
  })
})

describe('Pfad-Erlaubnisliste', () => {
  it.each([
    '/api/reports/daily?from=2026-03-01&to=2026-03-08',
    '/api/preorders/sums?date=2026-03-12',
    '/api/eingang?status=neu',
    '/api/backzettel/2026-03-12',
    '/api/backzettel/2026-03-12/bake-list',
    '/api/dienstplan?from=2026-03-12&to=2026-03-13',
    '/api/dienstplan/zeiterfassung/anwesend',
    '/api/kennzahlen/woche?week=2026-W11',
    '/api/products',
  ])('erlaubt %s', (path) => expect(isAllowedPath(path)).toBe(true))

  it.each([
    '/api/finance/summary',
    '/api/finance/accounts',
    '/api/users',
    '/api/auth/me',
    '/api/invoices',
    '/api/receipts',
    '/api/lohn/abrechnung',
    '/api/dienstplan/lohn?month=2026-03',
    '/api/dienstplan/employees',
    '/api/dienstplan?from=2026-03-12&to=2026-03-13&x=1',
    '/api/backzettel/2026-03-12/confirm',
    '/api/backzettel/../users',
    '/api/products/12',
    '/api/eingang/12',
    '/api/eingang?status=neu&q=Meyer',
    'http://evil.example/api/products',
  ])('sperrt %s', (path) => expect(isAllowedPath(path)).toBe(false))

  it('die Liste hat nur verankerte Ausdrücke', () => {
    for (const re of ALLOWED_PATHS) {
      expect(re.source.startsWith('^')).toBe(true)
      expect(re.source.endsWith('$')).toBe(true)
    }
  })

  it('ein Werkzeug fragt nie einen gesperrten Pfad ab', async () => {
    const seen: string[] = []
    const box = createToolbox({ data: source({}, seen), today: TODAY })
    for (const tool of box.tools) {
      const args: Record<string, unknown> =
        tool.name === 'vergleich'
          ? {
              metrik: 'umsatz',
              a: { zeitraum: 'gestern' },
              b: { verschiebung: 'vorperiode' },
            }
          : tool.name === 'produkte_suchen'
          ? { suche: 'brot' }
          : tool.name === 'seite_suchen'
          ? { frage: 'vorbestellungen' }
          : { zeitraum: 'gestern' }
      await box.run(tool.name, JSON.stringify(args))
    }
    expect(seen.length).toBeGreaterThan(10)
    for (const path of seen) expect(isAllowedPath(path)).toBe(true)
  })
})

describe('redact / clean', () => {
  it('entfernt Lohn-, Bank-, Kontakt- und Geheimnis-Schlüssel rekursiv', () => {
    const out = redact({
      name: 'Erika Muster',
      hourlyWageCents: 1500,
      lohn: 1,
      iban: 'DE00 0000',
      nested: [{ phone: '+49 0', passwordHash: 'x', ok: 1, steuerklasse: 3 }],
      token: 't',
      notiz: 'privat',
    })
    expect(out).toEqual({ name: 'Erika Muster', nested: [{ ok: 1 }] })
  })

  it('kürzt Texte und entfernt Steuerzeichen', () => {
    expect(clean('a\u0000b\n\nc')).toBe('a b c')
    expect(clean('x'.repeat(300), 20)).toHaveLength(20)
    expect(redact('y'.repeat(500))).toHaveLength(200)
  })
})

describe('validateArgs', () => {
  const schema = {
    type: 'object',
    properties: {
      zeitraum: { type: 'string', enum: ['heute', 'gestern'] },
      suche: { type: 'string', maxLength: 5 },
    },
    required: ['suche'],
    additionalProperties: false,
  }
  it('prüft Pflichtfelder, Aufzählung, Länge und unbekannte Felder', () => {
    expect(validateArgs(schema, { suche: 'a' })).toBeNull()
    expect(validateArgs(schema, {})).toMatch(/Pflichtfeld/)
    expect(validateArgs(schema, { suche: 'a', zeitraum: 'morgen' })).toMatch(
      /erlaubt/
    )
    expect(validateArgs(schema, { suche: 'abcdefg' })).toMatch(/zu lang/)
    expect(validateArgs(schema, { suche: 'a', x: 1 })).toMatch(/Unbekannt/)
    expect(validateArgs(schema, 'text')).toMatch(/Objekt/)
    expect(validateArgs(schema, { suche: 5 })).toMatch(/Text/)
  })
})

describe('Rechnen im Code', () => {
  it('differenz in Cent, Prozent mit einer Nachkommastelle', () => {
    expect(differenz(110.1, 100, 'euro')).toMatchObject({
      differenz: 10.1,
      prozent: 10.1,
      prozentText: '+10,1 %',
    })
    expect(differenz(0.3, 0.1, 'euro').differenz).toBe(0.2)
    expect(differenz(50, 100, 'stueck')).toMatchObject({
      differenz: -50,
      prozent: -50,
    })
    expect(differenz(5, 0, 'stueck').prozent).toBeNull()
    expect(differenz(null, 1, 'euro').differenz).toBeNull()
  })

  it('verschiebe: Monate um ganze Kalendermonate, Februar und Jahreswechsel', () => {
    const month = (von: string, bis: string) => ({ art: 'monat', von, bis })
    expect(verschiebe(month('2026-11-01', '2026-11-30'), 'vorperiode')).toEqual(
      {
        von: '2026-10-01',
        bis: '2026-10-31',
      }
    )
    expect(
      verschiebe(month('2026-12-01', '2026-12-31'), 'ein_jahr_frueher')
    ).toEqual({ von: '2025-12-01', bis: '2025-12-31' })
    expect(verschiebe(month('2028-03-01', '2028-03-31'), 'vorperiode')).toEqual(
      {
        von: '2028-02-01',
        bis: '2028-02-29',
      }
    )
    expect(
      verschiebe(month('2028-02-01', '2028-02-29'), 'ein_jahr_frueher')
    ).toEqual({ von: '2027-02-01', bis: '2027-02-28' })
  })

  it('verschiebe: Woche, Jahr (364 Tage, gleicher Wochentag) und Vorperiode', () => {
    expect(
      verschiebe({ von: '2026-03-11', bis: '2026-03-11' }, 'eine_woche_frueher')
    ).toEqual({ von: '2026-03-04', bis: '2026-03-04' })
    expect(
      verschiebe({ von: '2026-03-09', bis: '2026-03-15' }, 'vorperiode')
    ).toEqual({ von: '2026-03-02', bis: '2026-03-08' })
    expect(
      verschiebe({ von: '2026-03-11', bis: '2026-03-11' }, 'ein_jahr_frueher')
    ).toEqual({ von: '2025-03-12', bis: '2025-03-12' })
    expect(verschiebe({ von: '2026-03-11', bis: '2026-03-11' }, 'x')).toBeNull()
  })

  it('isoWeek am Jahreswechsel', () => {
    expect(isoWeek('2026-03-09')).toBe('2026-W11')
    expect(isoWeek('2025-12-29')).toBe('2026-W01')
    expect(isoWeek('2026-12-28')).toBe('2026-W53')
    expect(isoWeek('2027-01-04')).toBe('2027-W01')
  })
})

describe('Werkzeugkasten', () => {
  const box = createToolbox({ data: source(), today: TODAY })

  it('unbekanntes Werkzeug, kaputtes JSON, falsche Argumente, zu lange Argumente', async () => {
    expect((await box.run('loesche_alles', '{}')).antwort).toMatchObject({
      fehler: expect.stringMatching(/gibt es nicht/),
    })
    expect((await box.run('kasse', '{kaputt')).antwort).toMatchObject({
      fehler: expect.stringMatching(/JSON/),
    })
    expect(
      (await box.run('kasse', '{"zeitraum":"irgendwann"}')).antwort
    ).toMatchObject({ fehler: expect.stringMatching(/erlaubt/) })
    expect((await box.run('kasse', '{"x":1}')).antwort).toMatchObject({
      fehler: expect.stringMatching(/Unbekannt/),
    })
    expect(
      (await box.run('kasse', JSON.stringify({ zeitraum: 'a'.repeat(3000) })))
        .antwort
    ).toMatchObject({ fehler: expect.stringMatching(/zu lang/) })
  })

  it('Modell-Jahr wird nicht geglaubt: ein Datum weit weg von heute wird abgelehnt', async () => {
    const res = await box.run('kasse', '{"datum":"2024-03-11"}')
    expect(res.antwort).toMatchObject({ fehler: expect.any(String) })
  })

  it('Datenfehler (403/500/Ausnahme) werden zu einer Meldung ohne Details', async () => {
    const failing = createToolbox({
      data: {
        get: async () => {
          throw new Error('Verbindung zu geheim.example verloren')
        },
      },
      today: TODAY,
    })
    const res = await failing.run('kasse', '{"zeitraum":"gestern"}')
    expect(JSON.stringify(res.antwort)).not.toContain('geheim')
    const forbidden = createToolbox({
      data: { get: async () => ({ status: 403, body: {} }) },
      today: TODAY,
    })
    expect(
      (await forbidden.run('kasse', '{"zeitraum":"gestern"}')).antwort
    ).toMatchObject({ fehler: expect.stringMatching(/Berechtigung/) })
  })

  it('Dienstplan: Namen und Zeiten, aber keine Lohnfelder', async () => {
    const data = {
      '/api/dienstplan?': {
        success: true,
        data: {
          employees: [
            {
              id: 1,
              displayName: 'Erika Muster',
              hourlyWageCents: 1500,
              wageComparison: { x: 1 },
              contract: { iban: 'DE00' },
            },
          ],
          shifts: [
            {
              employeeId: 1,
              date: '2026-03-12',
              startTime: '05:00',
              endTime: '13:00',
            },
          ],
          absences: [],
          days: [],
        },
      },
    }
    const b = createToolbox({ data: source(data), today: TODAY })
    const res = await b.run('dienstplan', '{"zeitraum":"heute"}')
    const text = JSON.stringify(res.antwort)
    expect(text).toContain('Erika Muster')
    expect(text).toContain('05:00')
    expect(text).not.toMatch(/1500|hourly|wage|iban|DE00/i)
  })

  it('WhatsApp-Eingang: nur Anzahl und Eckdaten, keine Texte und Nummern', async () => {
    const data = {
      '/api/eingang?': {
        success: true,
        data: [
          {
            id: 1,
            phone: '+4915200000000',
            pushName: 'Erika B.',
            rawText: 'Hallo, ich brauche ...',
            receivedAt: '2026-03-12T07:00:00Z',
            source: 'whatsapp',
          },
        ],
      },
    }
    const b = createToolbox({ data: source(data), today: TODAY })
    const res = await b.run('whatsapp_eingang', '{}')
    const text = JSON.stringify(res.antwort)
    expect(text).toContain('"offen":1')
    expect(text).not.toMatch(/4915|Erika|Hallo/)
  })

  it('seite_suchen braucht keine Daten und liefert Ziele', async () => {
    const res = await box.run(
      'seite_suchen',
      '{"frage":"Wo sind die Vorbestellungen?"}'
    )
    expect(res.ziele?.[0]?.id).toMatch(/vorbestellungen/)
  })
})

describe('Richtung bei Daten ohne Jahr', () => {
  const paths = async (tool: string, args: object, today: string) => {
    const seen: string[] = []
    const box = createToolbox({ data: source({}, seen), today })
    await box.run(tool, JSON.stringify(args))
    return seen
  }

  it('Kasse (vergangen): am 15.12. ist „10.01.“ der 10.01. dieses Jahres', async () => {
    const seen = await paths('kasse', { tag_monat: '10.01.' }, '2026-12-15')
    expect(seen[0]).toContain('from=2026-01-10&to=2026-01-10')
  })

  it('Kasse (vergangen): am 05.01. ist „28.12.“ der des Vorjahres', async () => {
    const seen = await paths('kasse', { tag_monat: '28.12.' }, '2027-01-05')
    expect(seen[0]).toContain('from=2026-12-28')
  })

  it.each(['backzettel', 'backliste'])(
    '%s zählt als vergangen',
    async (tool) => {
      const seen = await paths(tool, { tag_monat: '28.12.' }, '2027-01-05')
      expect(seen[0]).toContain('2026-12-28')
    }
  )

  it('Vorbestellungen und Dienstplan (voraus): am 15.12. ist „10.01.“ der 10.01. nächsten Jahres', async () => {
    expect(
      (await paths('vorbestellungen', { tag_monat: '10.01.' }, '2026-12-15'))[0]
    ).toContain('date=2027-01-10')
    expect(
      (await paths('dienstplan', { tag_monat: '10.01.' }, '2026-12-15'))[0]
    ).toContain('from=2027-01-10')
  })

  it('Vorbestellungen: weiter als 60 Tage voraus gilt das vergangene Datum', async () => {
    expect(
      (await paths('vorbestellungen', { tag_monat: '10.03.' }, '2026-12-15'))[0]
    ).toContain('date=2026-03-10')
  })
})

describe('Ergebnisformen', () => {
  it('Dienstplan: Abwesenheit nur „Urlaub“ oder „abwesend“, nie krank oder Grund', async () => {
    const data = {
      '/api/dienstplan?': {
        success: true,
        data: {
          employees: [{ id: 1, displayName: 'Erika Muster' }],
          shifts: [],
          absences: [
            {
              employeeId: 1,
              type: 'urlaub',
              startDate: '2026-12-21',
              endDate: '2026-12-23',
            },
            {
              employeeId: 1,
              type: 'krank',
              startDate: '2026-12-24',
              endDate: '2026-12-24',
            },
            {
              employeeId: 1,
              type: 'frei',
              startDate: '2026-12-27',
              endDate: '2026-12-27',
            },
            {
              employeeId: 1,
              type: 'abwesend',
              startDate: '2026-12-28',
              endDate: '2026-12-28',
            },
          ],
          days: [],
        },
      },
    }
    const b = createToolbox({ data: source(data), today: TODAY })
    const res = await b.run('dienstplan', '{"zeitraum":"naechste_woche"}')
    const arten = (
      res.antwort as { abwesenheiten: Array<{ art: string }> }
    ).abwesenheiten.map((a) => a.art)
    expect(arten).toEqual(['Urlaub', 'abwesend', 'abwesend', 'abwesend'])
    expect(JSON.stringify(res.antwort)).not.toMatch(/krank|frei/)
  })

  it('Rest und Abgleich: nur ausdrücklich gewählte Felder, keine Unterobjekte', async () => {
    const secret = 'GEHEIM-NICHT-WEITERGEBEN'
    const rest = {
      '/api/rest/summary': {
        success: true,
        data: {
          configStatus: 'ok',
          counts: { days: 7, counted: 5, internal: secret },
          totals: [
            {
              unit: 'Stück',
              items: 3,
              baked: 100,
              cap: 10,
              shopBaked: 90,
              rest: 9,
              rate: 0.1,
              extra: secret,
            },
          ],
          items: [
            {
              name: 'Musterbrot',
              unit: 'Stück',
              days: 5,
              baked: 20,
              rest: 2,
              rate: 0.1,
              weeks: [{ x: secret }],
              variants: [{ y: secret }],
              restExceedsDates: ['2026-12-01'],
            },
          ],
          days: [{ z: secret }],
        },
      },
      '/api/abgleich': {
        success: true,
        data: {
          configStatus: 'ok',
          counts: { days: 7, bakeDays: 6, hidden: secret },
          signals: { pruefen: 1, auffaellig: 2, ok: 3, ohneAmpel: 0 },
          items: [
            {
              name: 'Musterbrot',
              unit: 'Stück',
              baked: 20,
              sold: 18,
              rest: 2,
              unexplained: 0,
              ampel: 'ok',
              plu: [1, 2],
              gaps: { noReport: [secret] },
              overproduction: true,
            },
          ],
          euro: { total: 99999, secret },
          unmatched: [{ name: secret }],
        },
      },
    }
    const b = createToolbox({ data: source(rest), today: TODAY })
    const r = await b.run('rest_auswertung', '{"zeitraum":"letzte_woche"}')
    const a = await b.run('abgleich', '{"zeitraum":"letzte_woche"}')
    const text = JSON.stringify([r.antwort, a.antwort])
    expect(text).not.toContain(secret)
    expect(text).not.toContain('99999')
    expect(text).not.toContain('plu')
    expect(r.antwort).toMatchObject({
      tage: { days: 7, counted: 5 },
      posten: [{ name: 'Musterbrot', baked: 20, rest: 2 }],
    })
    expect(a.antwort).toMatchObject({
      ampeln: { pruefen: 1, auffaellig: 2 },
      posten: [{ name: 'Musterbrot', sold: 18, zuViel: true }],
    })
  })
})
