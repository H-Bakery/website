import { act, render, screen } from '@testing-library/react'

import AssistHighlight, { HIGHLIGHT_ATTR } from './AssistHighlight'

let mockSearch = 'assist=kasse-kennzahlen'
const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mockSearch),
  usePathname: () => '/admin/reports/2026-03-11',
  useRouter: () => ({ replace: mockReplace }),
}))

beforeEach(() => {
  jest.useFakeTimers()
  mockReplace.mockClear()
  Element.prototype.scrollIntoView = jest.fn()
  document.body.innerHTML = ''
})
afterEach(() => jest.useRealTimers())

function target(anker: string) {
  const el = document.createElement('div')
  el.setAttribute('data-assist-anker', anker)
  document.body.appendChild(el)
  return el
}

describe('AssistHighlight', () => {
  it('scrollt zur Stelle, hebt sie kurz hervor und entfernt den Parameter', () => {
    mockSearch = 'assist=kasse-kennzahlen&x=1'
    const el = target('kasse-kennzahlen')
    render(<AssistHighlight />)
    expect(el).toHaveAttribute(HIGHLIGHT_ATTR)
    expect(el.scrollIntoView).toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('Hervorgehoben')
    expect(mockReplace).toHaveBeenCalledWith('/admin/reports/2026-03-11', {
      scroll: false,
    })
    act(() => {
      jest.advanceTimersByTime(3500)
    })
    expect(el).not.toHaveAttribute(HIGHLIGHT_ATTR)
    expect(el).not.toHaveAttribute('tabindex')
  })

  it('wartet auf eine Stelle, die erst später erscheint', async () => {
    mockSearch = 'assist=kasse-kennzahlen'
    render(<AssistHighlight />)
    let el!: HTMLElement
    await act(async () => {
      el = target('kasse-kennzahlen')
      await Promise.resolve()
    })
    expect(el).toHaveAttribute(HIGHLIGHT_ATTR)
  })

  it('gibt nach 5 s auf und räumt die Adresse trotzdem auf', () => {
    mockSearch = 'assist=kasse-kennzahlen'
    render(<AssistHighlight />)
    act(() => {
      jest.advanceTimersByTime(5100)
    })
    expect(mockReplace).toHaveBeenCalled()
  })

  it('unbekannte Anker (auch Selektor-Tricks) werden ignoriert', () => {
    mockSearch = 'assist=%22%5D%2C%20body%20%5Bx'
    const el = target('kasse-kennzahlen')
    render(<AssistHighlight />)
    expect(el).not.toHaveAttribute(HIGHLIGHT_ATTR)
    expect(mockReplace).not.toHaveBeenCalled()
  })
})
