import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '../../../lib/wochenplanApi'
import { WochenHinweiseCard } from './WochenHinweiseCard'

jest.mock('../../../lib/wochenplanApi', () => ({
  ...jest.requireActual('../../../lib/wochenplanApi'),
  fetchHinweise: jest.fn(),
  saveHinweise: jest.fn(),
}))
const mocked = jest.mocked(api)

const base = { woche: '2026-W52', aktualisiert: null, maxZeichen: 1500 }

beforeEach(() => jest.clearAllMocks())

describe('WochenHinweiseCard', () => {
  it('shows the saved text and saves a change', async () => {
    mocked.fetchHinweise.mockResolvedValue({
      ...base,
      text: 'Lieferung früher.',
    })
    mocked.saveHinweise.mockResolvedValue({
      ...base,
      text: 'Lieferung später.',
    })
    render(<WochenHinweiseCard week="2026-W52" label="KW 52" />)
    const field = await screen.findByLabelText('Hinweise der Woche')
    await waitFor(() => expect(field).toHaveValue('Lieferung früher.'))
    const button = screen.getByRole('button', { name: 'Speichern' })
    expect(button).toBeDisabled()
    await userEvent.clear(field)
    await userEvent.type(field, 'Lieferung später.')
    await userEvent.click(button)
    expect(mocked.saveHinweise).toHaveBeenCalledWith(
      '2026-W52',
      'Lieferung später.'
    )
    expect(await screen.findByText('Gespeichert.')).toBeInTheDocument()
  })

  it('deletes with an empty text and shows an error', async () => {
    mocked.fetchHinweise.mockResolvedValue({ ...base, text: 'Alt' })
    mocked.saveHinweise.mockRejectedValue(new Error('Keine Verbindung.'))
    render(<WochenHinweiseCard week="2026-W52" label="KW 52" />)
    const field = await screen.findByLabelText('Hinweise der Woche')
    await waitFor(() => expect(field).toHaveValue('Alt'))
    await userEvent.clear(field)
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    expect(mocked.saveHinweise).toHaveBeenCalledWith('2026-W52', null)
    expect(await screen.findByText('Keine Verbindung.')).toBeInTheDocument()
  })
})
