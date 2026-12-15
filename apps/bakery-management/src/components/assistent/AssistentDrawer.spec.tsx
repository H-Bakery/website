import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import AssistentDrawer from './AssistentDrawer'
import AssistentLauncher from './AssistentLauncher'
import { AssistentRequestError } from '../../lib/assistentApi'
import { fakeSession, WithSession } from '../../lib/testing/fakeSession'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
  usePathname: () => '/admin',
  useSearchParams: () => new URLSearchParams(),
}))

const mockStream = jest.fn()
const mockStatus = jest.fn()
const mockJump = jest.fn()
jest.mock('../../lib/assistentApi', () => ({
  ...jest.requireActual('../../lib/assistentApi'),
  streamChat: (...args: unknown[]) => mockStream(...args),
  fetchAssistentStatus: () => mockStatus(),
  reportJump: () => mockJump(),
}))

/** sessionStorage ist in test-setup.ts nur eine Attrappe. */
function useMemorySessionStorage() {
  const data = new Map<string, string>()
  const store = window.sessionStorage as unknown as Record<string, jest.Mock>
  store['getItem'].mockImplementation((k: string) => data.get(k) ?? null)
  store['setItem'].mockImplementation((k: string, v: string) => {
    data.set(k, String(v))
  })
  store['removeItem'].mockImplementation((k: string) => {
    data.delete(k)
  })
  return data
}

const ACTIVE = { aktiv: true, erreichbar: true }

function drawer(
  props: Partial<React.ComponentProps<typeof AssistentDrawer>> = {}
) {
  return render(
    <AssistentDrawer
      open
      onClose={props.onClose ?? jest.fn()}
      role="inhaber"
      sessionKind="personal"
      status={ACTIVE}
      {...props}
    />
  )
}

beforeEach(() => {
  jest.clearAllMocks()
  useMemorySessionStorage()
  mockStatus.mockResolvedValue(ACTIVE)
})

describe('AssistentDrawer', () => {
  it('Frage mit Enter: Statuszeile, Antwort, Quellen und Sprungknopf - ohne selbst zu springen', async () => {
    mockStream.mockImplementation(async (_msgs, onEvent) => {
      onEvent({ type: 'status', text: 'Sehe in den Kassenabschlüssen nach …' })
      onEvent({ type: 'text', delta: 'Gestern waren es ' })
      onEvent({ type: 'text', delta: '123,00 €.' })
      onEvent({ type: 'quellen', items: ['Kasse Mittwoch, 11.03.2026'] })
      onEvent({
        type: 'vorschlaege',
        items: [
          {
            id: 'kassentag',
            label: 'Kassenabschluss 11.03.2026',
            url: '/admin/reports/2026-03-11?assist=kasse-kennzahlen',
            anker: 'kasse-kennzahlen',
          },
          // nicht in der Zieltabelle: wird nie als Knopf gezeigt
          { id: 'x', label: 'Fremd', url: '/admin/users', anker: null },
          {
            id: 'y',
            label: 'Extern',
            url: 'https://evil.example/',
            anker: null,
          },
        ],
      })
      onEvent({ type: 'ende' })
    })
    drawer()
    const input = screen.getByLabelText('Frage an den Assistenten')
    await userEvent.type(input, 'Wie war gestern?{Enter}')
    expect(await screen.findByText(/123,00 €/)).toBeInTheDocument()
    expect(screen.getByText('Kasse Mittwoch, 11.03.2026')).toBeInTheDocument()
    const button = screen.getByRole('button', {
      name: 'Zur Seite: Kassenabschluss 11.03.2026',
    })
    expect(screen.queryByText(/Fremd/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Extern/)).not.toBeInTheDocument()
    // nichts passiert ohne Klick
    expect(mockPush).not.toHaveBeenCalled()
    expect(mockJump).not.toHaveBeenCalled()
    await userEvent.click(button)
    expect(mockPush).toHaveBeenCalledWith(
      '/admin/reports/2026-03-11?assist=kasse-kennzahlen'
    )
    expect(mockJump).toHaveBeenCalledTimes(1)
  })

  it('schickt nur Text an die API (Verlauf ohne Vorschläge)', async () => {
    mockStream.mockResolvedValue(undefined)
    drawer()
    await userEvent.type(
      screen.getByLabelText('Frage an den Assistenten'),
      'Hallo{Enter}'
    )
    await waitFor(() => expect(mockStream).toHaveBeenCalled())
    expect(mockStream.mock.calls[0][0]).toEqual([
      { role: 'user', content: 'Hallo' },
    ])
  })

  it('Umschalt+Enter macht eine neue Zeile statt zu senden', async () => {
    drawer()
    const input = screen.getByLabelText('Frage an den Assistenten')
    await userEvent.type(input, 'a{Shift>}{Enter}{/Shift}b')
    expect(mockStream).not.toHaveBeenCalled()
    expect((input as HTMLTextAreaElement).value).toBe('a\nb')
  })

  it('Antwort mit Liste und Fettdruck wird als Element gezeigt, nie als HTML', async () => {
    mockStream.mockImplementation(async (_m, onEvent) => {
      onEvent({
        type: 'text',
        delta: '**12 Bons** gestern.\n- Brot: 4\n- <b>Brötchen</b>: 9',
      })
      onEvent({ type: 'ende' })
    })
    drawer()
    await userEvent.type(
      screen.getByLabelText('Frage an den Assistenten'),
      'x{Enter}'
    )
    expect(await screen.findAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByText('12 Bons').tagName).toBe('STRONG')
    expect(screen.getByText('<b>Brötchen</b>: 9')).toBeInTheDocument()
  })

  it('Vorschlags-Chip im leeren Zustand stellt die Frage', async () => {
    mockStream.mockResolvedValue(undefined)
    drawer()
    await userEvent.click(
      screen.getByRole('button', { name: 'Umsatz gestern' })
    )
    await waitFor(() => expect(mockStream).toHaveBeenCalled())
    expect(mockStream.mock.calls[0][0]).toEqual([
      { role: 'user', content: 'Umsatz gestern' },
    ])
  })

  it('Esc schließt', () => {
    const onClose = jest.fn()
    drawer({ onClose })
    fireEvent.keyDown(screen.getByTestId('assistent-drawer'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('„beschäftigt“ der API: Hinweis, Frage bleibt im Eingabefeld, kein leerer Eintrag', async () => {
    mockStream.mockRejectedValue(
      new AssistentRequestError(
        'Der Assistent beantwortet gerade eine andere Frage.',
        409,
        'assistent_busy'
      )
    )
    drawer()
    const input = screen.getByLabelText('Frage an den Assistenten')
    await userEvent.type(input, 'Umsatz?{Enter}')
    expect(await screen.findByTestId('assistent-notice')).toHaveTextContent(
      /andere Frage/
    )
    expect((input as HTMLTextAreaElement).value).toBe('Umsatz?')
    expect(screen.queryByTestId('assistent-antwort')).not.toBeInTheDocument()
  })

  it('Fehler im Strom bleiben als Hinweis an der Antwort stehen', async () => {
    mockStream.mockImplementation(async (_m, onEvent) => {
      onEvent({
        type: 'fehler',
        code: 'timeout',
        message: 'Das dauert zu lange.',
      })
      onEvent({ type: 'ende' })
    })
    drawer()
    await userEvent.type(
      screen.getByLabelText('Frage an den Assistenten'),
      'x{Enter}'
    )
    expect(await screen.findByText('Das dauert zu lange.')).toBeInTheDocument()
  })

  it('Zahlen-Hinweis der API steht sichtbar unter der Antwort', async () => {
    mockStream.mockImplementation(async (_m, onEvent) => {
      onEvent({ type: 'text', delta: 'Es waren 4711 Bons.' })
      onEvent({
        type: 'hinweis',
        text: 'Hinweis: Eine Zahl in dieser Antwort ist nicht aus den App-Daten belegt.',
      })
      onEvent({ type: 'ende' })
    })
    drawer()
    await userEvent.type(
      screen.getByLabelText('Frage an den Assistenten'),
      'x{Enter}'
    )
    expect(
      await screen.findByText(/nicht aus den App-Daten belegt/)
    ).toBeInTheDocument()
    expect(screen.getByText('Es waren 4711 Bons.')).toBeInTheDocument()
  })

  it('Modell nicht erreichbar: deutscher Hinweis und Seitensuche ohne Modell', async () => {
    drawer({ status: { aktiv: true, erreichbar: false } })
    const search = screen.getByLabelText('Seite suchen')
    await userEvent.type(search, 'Vorbestellungen')
    const button = await screen.findByRole('button', {
      name: /Vorbestellungen/,
    })
    await userEvent.click(button)
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringMatching(/^\/admin\/preorders/)
    )
    expect(mockStream).not.toHaveBeenCalled()
  })

  it('Verlauf liegt im sessionStorage; „Neues Gespräch“ leert ihn', async () => {
    const data = useMemorySessionStorage()
    mockStream.mockImplementation(async (_m, onEvent) => {
      onEvent({ type: 'text', delta: 'Antwort' })
    })
    drawer()
    await userEvent.type(
      screen.getByLabelText('Frage an den Assistenten'),
      'Frage eins{Enter}'
    )
    await screen.findByText('Antwort')
    await waitFor(() =>
      expect(data.get('bakery-assistent-verlauf')).toContain('Frage eins')
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Neues Gespräch' })
    )
    expect(screen.queryByText('Antwort')).not.toBeInTheDocument()
    expect(data.get('bakery-assistent-verlauf')).toBe('[]')
  })
})

describe('AssistentLauncher', () => {
  const renderFor = (role: 'inhaber' | 'verkauf', kind = 'personal') =>
    render(
      <WithSession
        value={fakeSession({
          role,
          sessionKind: kind as 'personal' | 'station',
        })}
      >
        <AssistentLauncher />
      </WithSession>
    )

  it('Inhaber mit persönlicher Sitzung sieht den Knopf und öffnet die Schublade', async () => {
    renderFor('inhaber')
    const button = await screen.findByRole('button', { name: /Assistent/ })
    await userEvent.click(button)
    expect(await screen.findByTestId('assistent-drawer')).toBeInTheDocument()
  })

  it('andere Rollen und Stations-Sitzungen sehen keinen Knopf und fragen die API nicht', async () => {
    renderFor('verkauf')
    renderFor('inhaber', 'station')
    await act(async () => undefined)
    expect(screen.queryByRole('button', { name: /Assistent/ })).toBeNull()
    expect(mockStatus).not.toHaveBeenCalled()
  })

  it('ohne eingerichtetes Modell: kein Knopf', async () => {
    mockStatus.mockResolvedValue({ aktiv: false, erreichbar: null })
    renderFor('inhaber')
    await act(async () => undefined)
    expect(screen.queryByRole('button', { name: /Assistent/ })).toBeNull()
  })
})
