/**
 * TASK-073: the pure rules for reading the Zeiterfassung (contract v1,
 * 1.0.0) - envelope, version check, sessions, merge, coverage, month view,
 * configuration. Fixtures: copied contract vectors + synthetic additions.
 */
const core = require('../../src/services/zeiterfassung.core')
const {
  COVERAGE,
  loadVectors,
  page,
  session,
  SYNTHETIC,
} = require('../fixtures/zeiterfassung-v1')

const vectors = loadVectors()

const SCHEMA_OF = {
  '01-health': core.SCHEMAS.health,
  '02-time-entries-first-page': core.SCHEMAS.zeiten,
  '03-time-entries-from-date': core.SCHEMAS.zeiten,
  '04-time-entries-invalid-cursor': core.SCHEMAS.zeiten,
  '05-month-status-closed': core.SCHEMAS.monat,
  '06-month-summary-closed': core.SCHEMAS.monatssumme,
  '07-month-summary-health-scope': core.SCHEMAS.monatssumme,
  '08-month-before-go-live': core.SCHEMAS.monat,
  '09-month-future-summary': core.SCHEMAS.monatssumme,
  '10-month-malformed': core.SCHEMAS.monat,
  '11-employees': core.SCHEMAS.personen,
  '12-unauthorized': core.SCHEMAS.zeiten,
  '13-wrong-token': core.SCHEMAS.monat,
  '14-forbidden-scope': core.SCHEMAS.personen,
  '15-forbidden-network': core.SCHEMAS.monat,
}

const normalized = (raw) => core.normalizeSession(raw)

describe('Vertragsvektoren', () => {
  it('kennt alle kopierten Vektoren', () => {
    expect(Object.keys(vectors).sort()).toEqual(Object.keys(SCHEMA_OF).sort())
  })

  it.each(Object.keys(SCHEMA_OF))('%s passt zur Hülle', (name) => {
    const { request, response } = vectors[name]
    const list = request.path.includes('/time-entries')
    const result = core.parseEnvelope(response.body, SCHEMA_OF[name], { list })
    if (response.status === 200) {
      expect(result).toMatchObject({ ok: true, schema: SCHEMA_OF[name] })
      if (name === '01-health') expect(result).not.toHaveProperty('coverage')
      else expect(result.coverage).toEqual(COVERAGE)
    } else {
      expect(result).toEqual({ ok: false, error: response.body.error })
    }
  })

  it('liest die Sitzungen der ersten Seite (Zuordnung, personRef null)', () => {
    const body = vectors['02-time-entries-first-page'].response.body
    const result = core.parseEnvelope(body, core.SCHEMAS.zeiten, { list: true })
    expect(result).toMatchObject({
      ok: true,
      nextCursor: 'c_Mg',
      hasMore: true,
    })
    const sessions = result.data.map(normalized)
    expect(sessions.map((s) => s && s.employeeId)).toEqual([7, null])
    expect(sessions[0]).toMatchObject({
      workDate: '2026-11-02',
      breakMinutes: 30,
      netMinutes: 480,
      status: 'abgeschlossen',
      monthClosed: true,
      deleted: false,
    })
  })

  it('Monat vor dem Start / in der Zukunft ist eine gültige Antwort mit no-data', () => {
    for (const name of ['08-month-before-go-live', '09-month-future-summary']) {
      const r = core.parseEnvelope(vectors[name].response.body, SCHEMA_OF[name])
      expect(r.ok).toBe(true)
      expect(r.data).toMatchObject({ status: 'no-data', persons: [] })
    }
  })

  it('/health: Vertrag 1.x wird akzeptiert, 2.x abgelehnt', () => {
    const body = vectors['01-health'].response.body
    expect(
      core.checkHealth(core.parseEnvelope(body, core.SCHEMAS.health))
    ).toEqual({ ok: true, contract: '1.0.0' })
    const v2 = { ...body, data: { ...body.data, contract: '2.0.0' } }
    expect(
      core.checkHealth(core.parseEnvelope(v2, core.SCHEMAS.health))
    ).toEqual({ ok: false, error: 'unsupported_version' })
    const none = { ...body, data: { status: 'ok' } }
    expect(
      core.checkHealth(core.parseEnvelope(none, core.SCHEMAS.health))
    ).toEqual({ ok: false, error: 'invalid_response' })
  })
})

describe('parsePersonRef', () => {
  it.each([
    ['bakery-employee:7', 7],
    ['bakery-employee:123', 123],
    [null, null],
    [undefined, null],
    ['andere-firma:7', null],
    ['bakery-employee:', null],
    ['bakery-employee:07', null],
    ['bakery-employee:7a', null],
    ['bakery-employee:-1', null],
    [7, null],
  ])('%p → %p', (ref, id) => {
    expect(core.parsePersonRef(ref)).toBe(id)
  })
})

describe('parseEnvelope', () => {
  it('nimmt eine gültige Listen-Hülle und ignoriert Zusatzfelder', () => {
    const body = {
      ...page([session()], { nextCursor: 'c_1' }),
      extra: { neu: true },
    }
    expect(
      core.parseEnvelope(body, core.SCHEMAS.zeiten, { list: true })
    ).toEqual({
      ok: true,
      schema: 'zeiterfassung-zeiten/v1',
      coverage: COVERAGE,
      data: body.data,
      nextCursor: 'c_1',
      hasMore: false,
    })
  })

  it('coverage: null ist gültig (noch nichts erfasst)', () => {
    expect(
      core.parseEnvelope(SYNTHETIC.emptyNoCoverage, core.SCHEMAS.zeiten, {
        list: true,
      })
    ).toMatchObject({ ok: true, coverage: null })
  })

  it('fehlendes oder kaputtes coverage → ungültig', () => {
    const { coverage, ...without } = page([])
    expect(coverage).toBeDefined()
    expect(
      core.parseEnvelope(without, core.SCHEMAS.zeiten, { list: true })
    ).toEqual({ ok: false, error: 'invalid_response' })
    for (const bad of [
      { from: '2026-12-05', to: '2026-11-02' },
      { from: '2026-13-01', to: '2026-12-01' },
      { from: '2026-11-02' },
      'heute',
    ]) {
      expect(
        core.parseEnvelope(page([], { coverage: bad }), core.SCHEMAS.zeiten, {
          list: true,
        })
      ).toEqual({ ok: false, error: 'invalid_response' })
    }
  })

  it('andere Hauptversion, fremdes oder fehlendes schema → unsupported_version', () => {
    for (const schema of [
      'zeiterfassung-zeiten/v2',
      'zeiterfassung-monat/v1',
      undefined,
      'zeiten',
    ]) {
      const body = { ...page([]), schema }
      expect(
        core.parseEnvelope(body, core.SCHEMAS.zeiten, { list: true })
      ).toEqual({ ok: false, error: 'unsupported_version' })
    }
  })

  it('Fehlerhülle liefert den Code, unbekannte Codes sind ungültig', () => {
    for (const [code, body] of Object.entries(SYNTHETIC.errors)) {
      expect(core.parseEnvelope(body, core.SCHEMAS.zeiten)).toEqual({
        ok: false,
        error: code,
      })
    }
    expect(
      core.parseEnvelope(
        { success: false, error: 'kaputt', message: 'x' },
        core.SCHEMAS.zeiten
      )
    ).toEqual({ ok: false, error: 'invalid_response' })
  })

  it('Listen brauchen data[], nextCursor und hasMore', () => {
    const ok = page([])
    for (const bad of [
      { ...ok, data: {} },
      { ...ok, hasMore: 'nein' },
      { ...ok, nextCursor: 5 },
      { ...ok, nextCursor: '' },
    ]) {
      expect(
        core.parseEnvelope(bad, core.SCHEMAS.zeiten, { list: true })
      ).toEqual({ ok: false, error: 'invalid_response' })
    }
    for (const bad of [null, 'text', [], { success: 'ja' }]) {
      expect(
        core.parseEnvelope(bad, core.SCHEMAS.zeiten, { list: true })
      ).toEqual({ ok: false, error: 'invalid_response' })
    }
  })
})

describe('normalizeSession', () => {
  it('Schicht über Mitternacht gehört zum Tag des Beginns', () => {
    expect(normalized(SYNTHETIC.overnight)).toMatchObject({
      workDate: '2026-11-29',
      endAt: '2026-11-30T06:00:00+01:00',
      warnings: ['PAUSE_ZU_KURZ'],
    })
  })

  it('laufende Sitzung ohne Ende und ohne Netto-Minuten', () => {
    expect(normalized(SYNTHETIC.running)).toMatchObject({
      status: 'laufend',
      endAt: null,
      netMinutes: null,
    })
  })

  it('gelöschte Revision braucht nur id und revision', () => {
    expect(normalized({ id: 'ws_x', revision: 3, deleted: true })).toEqual({
      id: 'ws_x',
      revision: 3,
      deleted: true,
    })
  })

  it('verwirft, was nicht zum Vertrag passt; unbekannte Warnungscodes bleiben Codes', () => {
    expect(
      normalized(session({ warnings: ['NEU_IN_V1_1', 7] })).warnings
    ).toEqual(['NEU_IN_V1_1'])
    for (const bad of [
      session({ id: '' }),
      session({ revision: 0 }),
      session({ revision: 1.5 }),
      session({ workDate: '03.12.2026' }),
      session({ status: 'pausiert' }),
      session({ netMinutes: 1.5 }),
      session({ personId: null }),
      null,
    ]) {
      expect(normalized(bad)).toBeNull()
    }
  })
})

describe('mergeSessions', () => {
  const v1 = normalized(session())
  const v2 = normalized(SYNTHETIC.revision2)

  it('neue Revision ersetzt die alte', () => {
    const r = core.mergeSessions([v1], [v2])
    expect(r.sessions).toEqual([v2])
    expect(r.changed).toEqual(['ws_syn_1'])
  })

  it('ältere Revision nach neuerer ändert nichts', () => {
    expect(core.mergeSessions([v2], [v1])).toEqual({
      sessions: [v2],
      changed: [],
    })
  })

  it('deleted wird zum Grabstein, eine ältere Revision holt ihn nicht zurück', () => {
    const tomb = normalized(SYNTHETIC.deleted)
    const r = core.mergeSessions([normalized(SYNTHETIC.deletedRev1)], [tomb])
    expect(r.sessions).toEqual([{ id: 'ws_syn_2', revision: 2, deleted: true }])
    expect(
      core.mergeSessions(r.sessions, [normalized(SYNTHETIC.deletedRev1)])
        .changed
    ).toEqual([])
  })

  it('dieselbe Seite zweimal ist idempotent', () => {
    const pageA = [v1, normalized(SYNTHETIC.overnight)]
    const once = core.mergeSessions([], pageA)
    const twice = core.mergeSessions(once.sessions, pageA)
    expect(twice.sessions).toEqual(once.sessions)
    expect(twice.changed).toEqual([])
  })

  it('mehrere Revisionen in einer Seite: die höchste gewinnt', () => {
    expect(core.mergeSessions([], [v1, v2, v1]).sessions).toEqual([v2])
  })
})

describe('coverageStatus', () => {
  const coverage = { from: '2026-11-02', to: '2026-12-05' }
  it.each([
    ['2026-11-10', '2026-11-20', 'ok'],
    ['2026-11-02', '2026-12-05', 'ok'],
    ['2026-11-01', '2026-11-30', 'teilweise'],
    ['2026-12-01', '2026-12-31', 'teilweise'],
    ['2026-10-01', '2026-10-31', 'no-data'],
    ['2026-12-06', '2026-12-31', 'no-data'],
  ])('%s … %s → %s', (from, to, expected) => {
    expect(core.coverageStatus({ coverage, from, to })).toBe(expected)
  })

  it('coverage: null → no-data', () => {
    expect(
      core.coverageStatus({
        coverage: null,
        from: '2026-11-01',
        to: '2026-11-30',
      })
    ).toBe('no-data')
  })

  it('monthRange und coveredRange', () => {
    expect(core.monthRange('2028-02')).toEqual({
      from: '2028-02-01',
      to: '2028-02-29',
    })
    expect(core.monthRange('2027-13')).toBeNull()
    expect(
      core.coveredRange({ coverage, from: '2026-11-01', to: '2026-11-30' })
    ).toEqual({ from: '2026-11-02', to: '2026-11-30' })
  })
})

describe('istMonth', () => {
  const sessions = [
    session(),
    SYNTHETIC.overnight,
    SYNTHETIC.running,
    SYNTHETIC.unmatched,
    SYNTHETIC.unknownEmployee,
    session({
      id: 'ws_syn_7',
      startAt: '2026-12-03T13:00:00+01:00',
      endAt: '2026-12-03T15:00:00+01:00',
      breaks: [],
      breakMinutes: 0,
      netMinutes: 120,
    }),
  ].map(normalized)
  const base = {
    configured: true,
    lastSuccessAt: '2026-12-05T09:00:00.000Z',
    coverage: COVERAGE,
    sessions,
    employeeIds: [7, 8],
  }

  it.each([
    [{ configured: false }, 'no-config'],
    [{ lastSuccessAt: null }, 'not-synced'],
    [{ coverage: null }, 'no-coverage'],
    [{ month: '2026-10' }, 'outside-coverage'],
  ])(
    'ohne Daten (%p) → no-data, nie 0 und nie eine leere Liste',
    (override, reason) => {
      const r = core.istMonth({ ...base, month: '2026-12', ...override })
      expect(r).toMatchObject({
        status: 'no-data',
        reason,
        employees: null,
        covered: null,
      })
    }
  )

  it('teilweise: Sitzungen je Mitarbeiter und Tag, nicht zugeordnete gesondert', () => {
    const r = core.istMonth({ ...base, month: '2026-12' })
    expect(r.status).toBe('teilweise')
    expect(r.covered).toEqual({ from: '2026-12-01', to: '2026-12-05' })
    expect(r.employees).toHaveLength(1)
    expect(r.employees[0].employeeId).toBe(7)
    expect(r.employees[0].days.map((d) => d.date)).toEqual([
      '2026-12-03',
      '2026-12-05',
    ])
    expect(r.employees[0].days[0].sessions.map((s) => s.id)).toEqual([
      'ws_syn_1',
      'ws_syn_7',
    ])
    expect(r.employees[0].days[1].sessions[0]).toMatchObject({
      running: true,
      endAt: null,
      netMinutes: null,
    })
    expect(r.unmatchedPersons).toEqual({
      count: 2,
      personIds: ['p_syn_fremd', 'p_syn_max'],
    })
    expect(JSON.stringify(r)).not.toMatch(/Vera|Max|Muster|Beispiel/)
  })

  it('November: die Nachtschicht vom 29. steht am 29.', () => {
    const r = core.istMonth({ ...base, month: '2026-11' })
    expect(r.status).toBe('teilweise')
    expect(r.employees[0].days).toEqual([
      expect.objectContaining({ date: '2026-11-29' }),
    ])
  })
})

describe('parseConfig', () => {
  const token = `ze_int_${'A'.repeat(43)}`
  it('beides leer → no-config', () => {
    expect(core.parseConfig(undefined, '')).toEqual({
      state: 'no-config',
      url: null,
      token: null,
    })
  })
  it('vollständig → ok, nackter Host bekommt den Pfad', () => {
    expect(core.parseConfig('http://127.0.0.1:8080', token)).toEqual({
      state: 'ok',
      url: 'http://127.0.0.1:8080/api/integration/v1',
      token,
    })
    expect(
      core.parseConfig('https://zeit.example.test/api/integration/v1/', token)
        .url
    ).toBe('https://zeit.example.test/api/integration/v1')
  })
  it.each([
    ['http://127.0.0.1:8080', ''],
    ['', token],
    ['ftp://zeit', token],
    ['nicht eine url', token],
    ['http://user:pw@zeit', token],
    ['http://zeit/?x=1', token],
    ['http://zeit', 'ze_int_kurz'],
    ['http://zeit', `Bearer ${token}`],
  ])('%p / Token → bad_config ohne den Token im Text', (url, t) => {
    const r = core.parseConfig(url, t)
    expect(r.state).toBe('bad_config')
    expect(r.token).toBeNull()
    expect(r.problem).not.toContain(token)
  })
})

it('retentionCutoff: zwei Jahre', () => {
  expect(core.retentionCutoff('2026-12-09')).toBe('2024-12-09')
})

it('jeder gespeicherte Code hat einen deutschen Text', () => {
  for (const code of [
    ...core.CONTRACT_ERRORS,
    'network',
    'timeout',
    'invalid_response',
    'unsupported_version',
    'bad_config',
    'store_failed',
  ]) {
    expect(core.ERROR_MESSAGES[code]).toEqual(expect.any(String))
  }
})
