import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { ApiError } from '@bakery/shared/extern-client'

import { PartnerApp } from './PartnerApp'

const mock = {
  loggedIn: false,
  get: jest.fn(),
  post: jest.fn(),
  adopt: jest.fn(),
  logout: jest.fn().mockResolvedValue(undefined),
  download: jest.fn(),
}

jest.mock('../lib/api', () => ({
  client: {
    isLoggedIn: () => mock.loggedIn,
    subscribe: () => () => undefined,
    get: (...a: unknown[]) => mock.get(...a),
    post: (...a: unknown[]) => mock.post(...a),
    adopt: (...a: unknown[]) => mock.adopt(...a),
    logout: () => mock.logout(),
    download: (...a: unknown[]) => mock.download(...a),
  },
}))

const ME = {
  displayName: 'Ansprechperson',
  geschaeftskunde: {
    name: 'SV Beispielstadt',
    art: 'verein',
    artLabel: 'Verein',
  },
  hasBackschrank: false,
}

function routes(map: Record<string, unknown>) {
  mock.get.mockImplementation(async (path: string) => {
    const hit = map[path]
    if (hit instanceof Error) throw hit
    if (hit === undefined)
      throw new ApiError(404, 'not_found', 'Nicht gefunden.')
    return { data: hit }
  })
}

beforeEach(() => {
  mock.loggedIn = false
  mock.get.mockReset()
  mock.post.mockReset()
  mock.adopt.mockReset()
  window.location.hash = ''
})

describe('PartnerApp', () => {
  it('ohne Sitzung: Anmeldung; falsche Daten zeigen die Fehlermeldung der API', async () => {
    mock.post.mockRejectedValue(
      new ApiError(
        401,
        'invalid_credentials',
        'Login oder Passwort stimmt nicht.'
      )
    )
    render(<PartnerApp />)
    fireEvent.change(await screen.findByLabelText('E-Mail oder Benutzername'), {
      target: { value: 'a@example.test' },
    })
    fireEvent.change(screen.getByLabelText('Passwort'), {
      target: { value: 'x' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Anmelden' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Login oder Passwort stimmt nicht.'
    )
  })

  it('Anmeldung übernimmt die Tokens', async () => {
    mock.post.mockResolvedValue({
      data: { token: 't', refreshToken: 'r', expiresIn: 900 },
    })
    render(<PartnerApp />)
    fireEvent.change(await screen.findByLabelText('E-Mail oder Benutzername'), {
      target: { value: 'a@example.test' },
    })
    fireEvent.change(screen.getByLabelText('Passwort'), {
      target: { value: 'geheim-1234' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Anmelden' }))
    await waitFor(() =>
      expect(mock.adopt).toHaveBeenCalledWith({
        token: 't',
        refreshToken: 'r',
        expiresIn: 900,
      })
    )
    expect(mock.post).toHaveBeenCalledWith(
      '/partner/auth/login',
      { login: 'a@example.test', password: 'geheim-1234' },
      { auth: false }
    )
  })

  it('Einladungslink: Passwort wiederholen, Token aus dem Fragment, nie in der URL-Query', async () => {
    window.location.hash = '#einladung=pi_abc123'
    mock.post.mockResolvedValue({
      data: { token: 't', refreshToken: 'r', expiresIn: 900 },
    })
    render(<PartnerApp />)
    fireEvent.change(await screen.findByLabelText(/Neues Passwort/), {
      target: { value: 'Passwort-2026' },
    })
    fireEvent.change(screen.getByLabelText('Passwort wiederholen'), {
      target: { value: 'anderes' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Passwort speichern/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'stimmen nicht überein'
    )
    expect(mock.post).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Passwort wiederholen'), {
      target: { value: 'Passwort-2026' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Passwort speichern/ }))
    await waitFor(() =>
      expect(mock.post).toHaveBeenCalledWith(
        '/partner/auth/einladung',
        { token: 'pi_abc123', password: 'Passwort-2026' },
        { auth: false }
      )
    )
  })

  it('angemeldet: Start mit nächster Bestellung und offenen Rechnungen', async () => {
    mock.loggedIn = true
    routes({
      '/partner/me': ME,
      '/partner/start': {
        geschaeftskunde: 'SV Beispielstadt',
        nextOrder: {
          ref: 'b1',
          pickupDate: '2030-01-03',
          statusLabel: 'Bestätigt',
        },
        openRequests: 2,
        unpaidInvoices: { count: 1, overdue: 1, amount: 123.45 },
        hasBackschrank: false,
      },
    })
    render(<PartnerApp />)
    expect(await screen.findByText(/Do, 03.01.2030/)).toBeInTheDocument()
    expect(screen.getByText(/2 Bestellungen warten/)).toBeInTheDocument()
    expect(screen.getByText(/1 überfällig/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Backschrank' })).toBeNull()
  })

  it('leere Liste zeigt einen Hinweis, Fehler bietet „Erneut versuchen“', async () => {
    mock.loggedIn = true
    window.location.hash = '#/bestellungen'
    routes({ '/partner/me': ME, '/partner/bestellungen': [] })
    const { unmount } = render(<PartnerApp />)
    expect(
      await screen.findByText(/Noch keine Bestellungen/)
    ).toBeInTheDocument()
    unmount()

    routes({
      '/partner/me': ME,
      '/partner/bestellungen': new ApiError(
        0,
        'network',
        'Keine Verbindung zum Server.'
      ),
    })
    render(<PartnerApp />)
    expect(
      await screen.findByText('Keine Verbindung zum Server.')
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Erneut versuchen' })
    ).toBeInTheDocument()
  })

  it('Rechnungen: Status, Fälligkeit und PDF-Download', async () => {
    mock.loggedIn = true
    window.location.hash = '#/rechnungen'
    routes({
      '/partner/me': ME,
      '/partner/rechnungen': [
        {
          id: 7,
          number: 'RE-1',
          invoiceDate: '2026-03-01',
          dueDate: '2026-03-15',
          status: 'ueberfaellig',
          statusLabel: 'Überfällig',
          paidOn: null,
          amount: 12.5,
          open: 12.5,
        },
      ],
    })
    mock.download.mockResolvedValue({
      blob: new Blob(['x']),
      filename: 'RE-1.pdf',
    })
    jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined)
    URL.createObjectURL = jest.fn(() => 'blob:x')
    URL.revokeObjectURL = jest.fn()
    render(<PartnerApp />)
    expect(await screen.findByText('Überfällig')).toBeInTheDocument()
    expect(screen.getByText('fällig 15.03.2026')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }))
    await waitFor(() =>
      expect(mock.download).toHaveBeenCalledWith('/partner/rechnungen/7/pdf')
    )
  })

  it('neue Bestellung: sendet nur Produkt und Menge, zeigt gesperrte Tage', async () => {
    mock.loggedIn = true
    window.location.hash = '#/bestellungen/neu'
    routes({
      '/partner/me': ME,
      '/partner/sortiment': {
        products: [
          {
            id: 'musterweck',
            name: 'Musterweck',
            category: 'Brötchen',
            price: 0.45,
            leadHours: 0,
          },
        ],
        earliest: '2030-01-02',
        lastDate: '2031-01-01',
        closedDays: [{ date: '2030-01-07', message: 'Am Montag ist Ruhetag.' }],
      },
    })
    mock.post.mockResolvedValue({ data: { ref: 'b5' } })
    render(<PartnerApp />)
    const qty = await screen.findByLabelText(/Musterweck/)
    const submit = screen.getByRole('button', { name: 'Bestellung absenden' })
    expect(submit).toBeDisabled()
    fireEvent.change(qty, { target: { value: '20' } })
    fireEvent.change(screen.getByLabelText(/Wunschtermin/), {
      target: { value: '2030-01-07' },
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Ruhetag')
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/Wunschtermin/), {
      target: { value: '2030-01-08' },
    })
    fireEvent.click(submit)
    await waitFor(() => expect(mock.post).toHaveBeenCalled())
    const [path, body] = mock.post.mock.calls[0]
    expect(path).toBe('/partner/bestellungen')
    expect(body).toMatchObject({
      pickupDate: '2030-01-08',
      items: [{ productId: 'musterweck', quantity: 20 }],
    })
    expect(typeof body.requestId).toBe('string')
    await waitFor(() => expect(window.location.hash).toBe('#/bestellungen/b5'))
  })
})
