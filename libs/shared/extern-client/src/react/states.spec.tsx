import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ApiError } from '../client'
import { StateView, useAsync } from './states'

function Demo({ load }: { load: () => Promise<string[]> }) {
  const state = useAsync(load, [])
  return (
    <StateView state={state} isEmpty={(d) => d.length === 0} empty="Nichts da.">
      {(d) => (
        <ul>
          {d.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
    </StateView>
  )
}

describe('StateView', () => {
  it('zeigt Laden, dann die Daten', async () => {
    render(<Demo load={() => Promise.resolve(['Brot'])} />)
    expect(screen.getByRole('status')).toHaveTextContent('Wird geladen')
    expect(await screen.findByText('Brot')).toBeInTheDocument()
  })

  it('zeigt einen leeren Zustand', async () => {
    render(<Demo load={() => Promise.resolve([])} />)
    expect(await screen.findByText('Nichts da.')).toBeInTheDocument()
  })

  it('zeigt Fehler mit deutschem Text und lädt auf Wunsch neu', async () => {
    const load = jest
      .fn()
      .mockRejectedValueOnce(
        new ApiError(500, 'internal_error', 'Interner Serverfehler.')
      )
      .mockResolvedValueOnce(['Semmel'])
    render(<Demo load={load} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Interner Serverfehler.'
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Erneut versuchen' })
    )
    await waitFor(() => expect(screen.getByText('Semmel')).toBeInTheDocument())
    expect(load).toHaveBeenCalledTimes(2)
  })
})
