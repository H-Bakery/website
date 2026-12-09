'use strict'

/**
 * TASK-073 fixtures: the copied contract vectors (`vectors/*.json`) with
 * their placeholders filled, plus synthetic additions in the same format for
 * what the vectors do not cover. Invented people, ids and times only.
 */
const fs = require('fs')
const path = require('path')

const DIR = path.join(__dirname, 'vectors')

/** Replaces `"<id>"` / `"<sha256>"` with stable invented values. */
function fill(value, counter = { n: 0 }, parent = null) {
  if (Array.isArray(value)) return value.map((v) => fill(v, counter, parent))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, v] of Object.entries(value)) {
      if (v === '<id>') {
        out[key] =
          key === 'personId'
            ? `p_vec_${value.personRef ?? value.displayName ?? 'ohne'}`
                .toLowerCase()
                .replace(/[^a-z0-9_]+/g, '_')
            : `ws_vec_${++counter.n}`
      } else if (v === '<sha256>') {
        out[key] = `sha256:${'ab'.repeat(32)}`
      } else {
        out[key] = fill(v, counter, value)
      }
    }
    return out
  }
  return value
}

/** All vectors by name (`01-health` …), placeholders filled. */
function loadVectors() {
  const vectors = {}
  for (const file of fs.readdirSync(DIR).sort()) {
    if (!file.endsWith('.json')) continue
    const vector = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf-8'))
    vectors[vector.name] = fill(vector)
  }
  return vectors
}

const COVERAGE = { from: '2026-11-02', to: '2026-12-05' }

/** A session in contract shape (defaults: Vera, early shift on 03.12.). */
function session(overrides = {}) {
  return {
    id: 'ws_syn_1',
    revision: 1,
    personId: 'p_syn_vera',
    personRef: 'bakery-employee:7',
    workDate: '2026-12-03',
    startAt: '2026-12-03T03:00:00+01:00',
    endAt: '2026-12-03T11:30:00+01:00',
    status: 'abgeschlossen',
    breaks: [
      {
        startAt: '2026-12-03T07:00:00+01:00',
        endAt: '2026-12-03T07:30:00+01:00',
      },
    ],
    breakMinutes: 30,
    netMinutes: 480,
    sources: ['terminal'],
    corrected: false,
    timeQuality: 'ntp',
    warnings: [],
    monthClosed: false,
    deleted: false,
    updatedAt: '2026-12-05T10:00:00+01:00',
    ...overrides,
  }
}

/** Success envelope of `GET /time-entries`. */
function page(
  data,
  {
    nextCursor = null,
    hasMore = false,
    coverage = COVERAGE,
    schema = 'zeiterfassung-zeiten/v1',
  } = {}
) {
  return {
    success: true,
    schema,
    coverage,
    data,
    nextCursor,
    hasMore,
  }
}

function errorBody(error, message) {
  return { success: false, error, message }
}

const SYNTHETIC = {
  /** The Zeiterfassung is installed but has recorded nothing yet. */
  emptyNoCoverage: page([], { nextCursor: null, coverage: null }),
  /** Revision 2 of the same session: corrected end. */
  revision2: session({
    revision: 2,
    endAt: '2026-12-03T12:00:00+01:00',
    netMinutes: 510,
    corrected: true,
    updatedAt: '2026-12-05T11:00:00+01:00',
  }),
  /** A voided session (only id + revision matter). */
  deleted: session({ id: 'ws_syn_2', revision: 2, deleted: true }),
  deletedRev1: session({ id: 'ws_syn_2', revision: 1 }),
  /** Night shift Sunday → Monday: belongs to the day it started. */
  overnight: session({
    id: 'ws_syn_3',
    workDate: '2026-11-29',
    startAt: '2026-11-29T22:00:00+01:00',
    endAt: '2026-11-30T06:00:00+01:00',
    breaks: [],
    breakMinutes: 0,
    netMinutes: 480,
    warnings: ['PAUSE_ZU_KURZ'],
  }),
  /** Still clocked in. */
  running: session({
    id: 'ws_syn_4',
    workDate: '2026-12-05',
    startAt: '2026-12-05T03:00:00+01:00',
    endAt: null,
    status: 'laufend',
    breaks: [],
    breakMinutes: 0,
    netMinutes: null,
  }),
  /** Mapped to an employee id the Verwaltung does not know. */
  unknownEmployee: session({
    id: 'ws_syn_5',
    personId: 'p_syn_fremd',
    personRef: 'bakery-employee:999',
  }),
  /** No mapping at all. */
  unmatched: session({
    id: 'ws_syn_6',
    personId: 'p_syn_max',
    personRef: null,
  }),
  errors: {
    bad_request: errorBody('bad_request', 'Die Anfrage ist ungültig.'),
    rate_limited: errorBody('rate_limited', 'Zu viele Anfragen.'),
    internal: errorBody('internal', 'Interner Fehler.'),
  },
}

module.exports = {
  COVERAGE,
  loadVectors,
  session,
  page,
  errorBody,
  SYNTHETIC,
}
