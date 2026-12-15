import { render, screen } from '@testing-library/react'

import AssistentText, { parseBlocks, renderInline } from './AssistentText'

describe('parseBlocks', () => {
  it('trennt Absätze und Aufzählungen', () => {
    expect(parseBlocks('Kurz:\n- eins\n- zwei\n\nSchluss')).toEqual([
      { type: 'p', text: 'Kurz:' },
      { type: 'ul', items: ['eins', 'zwei'] },
      { type: 'p', text: 'Schluss' },
    ])
  })
  it('kommt mit leerem Text und Windows-Zeilenenden zurecht', () => {
    expect(parseBlocks('')).toEqual([])
    expect(parseBlocks('- a\r\n- b')).toEqual([
      { type: 'ul', items: ['a', 'b'] },
    ])
  })
})

describe('AssistentText', () => {
  it('zeigt Liste und Fettdruck als Elemente', () => {
    const { container } = render(
      <AssistentText
        text={'**123,00 €** gestern.\n- Brot: 4\n- Brötchen: **9**'}
      />
    )
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(container.querySelectorAll('strong')).toHaveLength(2)
    expect(screen.getByText('123,00 €').tagName).toBe('STRONG')
  })

  it('führt kein HTML aus und macht keine Links', () => {
    const evil =
      '<img src=x onerror=alert(1)> **<b>x</b>** [a](https://e.example) https://e.example'
    const { container } = render(<AssistentText text={evil} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>')
  })

  it('lässt unvollständigen Fettdruck beim Streamen als Text stehen', () => {
    expect(renderInline('Es sind **12')).toHaveLength(1)
    const { container } = render(<AssistentText text="Es sind **12" />)
    expect(container.querySelector('strong')).toBeNull()
    expect(container.textContent).toBe('Es sind **12')
  })
})
