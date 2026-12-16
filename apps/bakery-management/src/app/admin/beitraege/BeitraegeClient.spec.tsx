import React from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import BeitraegeClient from './BeitraegeClient'
import {
  actOnBeitrag,
  getBeitraegeSettings,
  getKanalStatus,
  listAnlaesse,
  listBeitraege,
  markBeitragShared,
  type Beitrag,
  type BeitraegeSettings,
} from '../../../lib/beitraegeApi'
import { shareForStatus } from '../../../lib/beitraegeShare'
import { WithSession, fakeSession } from '../../../lib/testing/fakeSession'
import type { PilotRole } from '../../../lib/roles'

jest.mock('../../../lib/beitraegeApi', () => ({
  ...jest.requireActual('../../../lib/beitraegeApi'),
  listBeitraege: jest.fn(),
  listAnlaesse: jest.fn(),
  getBeitraegeSettings: jest.fn(),
  getKanalStatus: jest.fn(),
  actOnBeitrag: jest.fn(),
  markBeitragShared: jest.fn(),
  fetchMediumBlob: jest.fn(),
}))
jest.mock('../../../lib/beitraegeShare', () => ({
  shareForStatus: jest.fn(),
}))

const settings = (
  over: Partial<BeitraegeSettings> = {}
): BeitraegeSettings => ({
  kanaele: { whatsapp: true, instagram: false, facebook: false },
  zeiten: {
    morgengruss: '06:00',
    verkaufsstart: null,
    angebot: null,
    ausverkauf: null,
    story: null,
    sonstiges: null,
  },
  freigabeRollen: ['backstube', 'verkauf'],
  freigabeNoetig: {
    morgengruss: true,
    verkaufsstart: true,
    angebot: true,
    ausverkauf: true,
    story: true,
    sonstiges: true,
  },
  aktionen: [],
  darfFreigeben: true,
  ...over,
})

function beitrag(over: Partial<Beitrag> = {}): Beitrag {
  return {
    id: 7,
    art: 'morgengruss',
    artLabel: 'Morgengruß',
    status: 'entwurf',
    statusLabel: 'Entwurf',
    titel: null,
    texte: { whatsapp: 'Guten Morgen! Frische Brötchen sind da.' },
    kanaele: ['whatsapp'],
    medien: [],
    geplantFuer: null,
    quelle: 'agent',
    anlassId: null,
    freigegebenVon: null,
    freigegebenAm: null,
    freigabeAutomatisch: false,
    ergebnisse: null,
    veroeffentlichtAm: null,
    fehler: null,
    verworfenAm: null,
    createdAt: '2026-12-15T04:00:00.000Z',
    ...over,
  }
}

function renderAs(role: PilotRole) {
  return renderWithTheme(
    <WithSession value={fakeSession({ role })}>
      <BeitraegeClient />
    </WithSession>
  )
}

beforeEach(() => {
  ;(listBeitraege as jest.Mock).mockReset().mockResolvedValue([beitrag()])
  ;(listAnlaesse as jest.Mock).mockReset().mockResolvedValue([])
  ;(getBeitraegeSettings as jest.Mock).mockReset().mockResolvedValue(settings())
  ;(getKanalStatus as jest.Mock).mockReset().mockResolvedValue([])
  ;(actOnBeitrag as jest.Mock).mockReset()
  ;(markBeitragShared as jest.Mock).mockReset()
  ;(shareForStatus as jest.Mock).mockReset()
})

it('zeigt den Entwurf, und der Verkauf gibt ihn frei', async () => {
  ;(actOnBeitrag as jest.Mock).mockResolvedValue(
    beitrag({ status: 'freigegeben' })
  )
  renderAs('verkauf')
  expect(await screen.findByText('Morgengruß')).toBeVisible()
  expect(screen.getByTestId('beitrag-status-7')).toHaveTextContent('Entwurf')
  await userEvent.click(screen.getByRole('button', { name: 'Freigeben' }))
  await waitFor(() => expect(actOnBeitrag).toHaveBeenCalledWith(7, 'freigeben'))
})

it('ohne Freigabe-Recht: keine Knöpfe, aber ein Hinweis', async () => {
  ;(getBeitraegeSettings as jest.Mock).mockResolvedValue(
    settings({ darfFreigeben: false })
  )
  renderAs('backstube')
  expect(await screen.findByText(/darf sie aber nicht freigeben/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Freigeben' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Verwerfen' })).toBeNull()
  // hochladen darf sie
  expect(
    screen.getByRole('button', { name: 'Foto/Video aus der Backstube' })
  ).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Ausverkauf melden' })).toBeNull()
})

it('„Ausverkauf melden“ und die Einstellungen gibt es nur für die richtigen Rollen', async () => {
  const { unmount } = renderAs('verkauf')
  expect(
    await screen.findByRole('button', { name: 'Ausverkauf melden' })
  ).toBeVisible()
  expect(screen.queryByRole('tab', { name: 'Einstellungen' })).toBeNull()
  unmount()
  renderAs('inhaber')
  expect(
    await screen.findByRole('tab', { name: 'Einstellungen' })
  ).toBeVisible()
})

it('Einstellungen zeigen je Kanal den Zustand (Token läuft ab am …)', async () => {
  ;(getKanalStatus as jest.Mock).mockResolvedValue([
    { kanal: 'whatsapp', zustand: 'manuell', text: 'Von Hand.', ablauf: null },
    {
      kanal: 'instagram',
      zustand: 'laeuft_ab',
      text: 'Token läuft bald ab am 24.01.2027.',
      ablauf: '2027-01-24T00:00:00.000Z',
    },
    {
      kanal: 'facebook',
      zustand: 'nicht_eingerichtet',
      text: 'Nicht eingerichtet (Token-Datei oder FB_PAGE_ID fehlt).',
      ablauf: null,
    },
  ])
  renderAs('inhaber')
  await userEvent.click(
    await screen.findByRole('tab', { name: 'Einstellungen' })
  )
  expect(await screen.findByTestId('kanal-status-instagram')).toHaveTextContent(
    'Token läuft bald ab am 24.01.2027.'
  )
  expect(screen.getByTestId('kanal-status-facebook')).toHaveTextContent(
    'Nicht eingerichtet'
  )
})

it('für WhatsApp-Status teilen, danach als geteilt markieren', async () => {
  ;(listBeitraege as jest.Mock).mockResolvedValue([
    beitrag({ status: 'freigegeben', freigegebenVon: 'Test verkauf' }),
  ])
  ;(shareForStatus as jest.Mock).mockResolvedValue({
    outcome: 'geteilt',
    textKopiert: true,
  })
  ;(markBeitragShared as jest.Mock).mockResolvedValue(
    beitrag({
      status: 'veroeffentlicht',
      ergebnisse: { whatsapp: { ok: true, manuell: true } },
    })
  )
  renderAs('verkauf')
  await userEvent.click(
    await screen.findByRole('button', { name: 'Für WhatsApp-Status teilen' })
  )
  expect(shareForStatus).toHaveBeenCalledWith({
    text: 'Guten Morgen! Frische Brötchen sind da.',
    file: null,
  })
  expect(
    await screen.findByText(/Geteilt\. Wenn der Status steht/)
  ).toBeVisible()
  await userEvent.click(
    screen.getByRole('button', { name: 'Als geteilt markieren' })
  )
  await waitFor(() =>
    expect(markBeitragShared).toHaveBeenCalledWith(7, 'whatsapp')
  )
})

it('Teilen: war die Ablage nicht möglich, sagt die Karte es ehrlich', async () => {
  ;(listBeitraege as jest.Mock).mockResolvedValue([
    beitrag({ status: 'freigegeben', freigegebenVon: 'Test verkauf' }),
  ])
  ;(shareForStatus as jest.Mock).mockResolvedValue({
    outcome: 'geteilt',
    textKopiert: false,
  })
  renderAs('verkauf')
  await userEvent.click(
    await screen.findByRole('button', { name: 'Für WhatsApp-Status teilen' })
  )
  expect(
    await screen.findByText(/Der Text konnte nicht kopiert werden/)
  ).toBeVisible()
})

it('ein Entwurf mit vergangener Zeit zeigt einen Hinweis', async () => {
  ;(listBeitraege as jest.Mock).mockResolvedValue([
    beitrag({
      status: 'entwurf',
      geplantFuer: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
    }),
  ])
  renderAs('verkauf')
  expect(await screen.findByText(/mehr als 2 Stunden zurück/)).toBeVisible()
})

it('ein Entwurf wird nicht zum Teilen angeboten', async () => {
  renderAs('verkauf')
  await screen.findByText('Morgengruß')
  expect(
    screen.queryByRole('button', { name: 'Für WhatsApp-Status teilen' })
  ).toBeNull()
})

it('zeigt „Heute ist nichts zu tun.“ bei leerer Liste', async () => {
  ;(listBeitraege as jest.Mock).mockResolvedValue([])
  renderAs('inhaber')
  expect(await screen.findByText('Heute ist nichts zu tun.')).toBeVisible()
})
