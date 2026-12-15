import { copyText, shareForStatus } from './beitraegeShare'

const file = () => new File(['x'], 'beitrag-1.jpg', { type: 'image/jpeg' })

describe('shareForStatus', () => {
  it('teilt Datei und Text und kopiert den Text zusätzlich', async () => {
    const share = jest.fn().mockResolvedValue(undefined)
    const writeText = jest.fn().mockResolvedValue(undefined)
    const f = file()
    const outcome = await shareForStatus(
      { text: 'Guten Morgen!', file: f },
      {
        navigator: { share, canShare: () => true, clipboard: { writeText } },
        download: jest.fn(),
      }
    )
    expect(outcome).toBe('geteilt')
    expect(writeText).toHaveBeenCalledWith('Guten Morgen!')
    expect(share).toHaveBeenCalledWith({ text: 'Guten Morgen!', files: [f] })
  })

  it('Abbruch im Teilen-Fenster ist kein Fehler und lädt nichts herunter', async () => {
    const download = jest.fn()
    const abort = Object.assign(new Error('x'), { name: 'AbortError' })
    const outcome = await shareForStatus(
      { text: 'T', file: file() },
      {
        navigator: {
          share: jest.fn().mockRejectedValue(abort),
          canShare: () => true,
          clipboard: { writeText: jest.fn().mockResolvedValue(undefined) },
        },
        download,
      }
    )
    expect(outcome).toBe('abgebrochen')
    expect(download).not.toHaveBeenCalled()
  })

  it('ohne Share-API (oder wenn Dateien nicht gehen): Download, Text bleibt kopiert', async () => {
    const download = jest.fn()
    const writeText = jest.fn().mockResolvedValue(undefined)
    const f = file()
    for (const nav of [
      { clipboard: { writeText } },
      {
        share: jest.fn(),
        canShare: () => false,
        clipboard: { writeText },
      },
    ]) {
      download.mockClear()
      const outcome = await shareForStatus(
        { text: 'T', file: f },
        { navigator: nav, download }
      )
      expect(outcome).toBe('heruntergeladen')
      expect(download).toHaveBeenCalledWith(f)
    }
    expect(writeText).toHaveBeenCalledWith('T')
  })

  it('ein anderer Fehler des Teilens fällt auf den Download zurück', async () => {
    const download = jest.fn()
    const outcome = await shareForStatus(
      { text: 'T', file: file() },
      {
        navigator: {
          share: jest.fn().mockRejectedValue(new Error('NotAllowedError')),
          canShare: () => true,
        },
        download,
      }
    )
    expect(outcome).toBe('heruntergeladen')
  })

  it('nur Text: teilt den Text, sonst kopiert', async () => {
    const share = jest.fn().mockResolvedValue(undefined)
    expect(
      await shareForStatus({ text: 'Nur Text' }, { navigator: { share } })
    ).toBe('geteilt')
    expect(
      await shareForStatus(
        { text: 'Nur Text' },
        {
          navigator: {
            clipboard: { writeText: jest.fn().mockResolvedValue(undefined) },
          },
        }
      )
    ).toBe('kopiert')
  })

  it('copyText meldet, ob die Ablage ging', async () => {
    expect(await copyText('a', { navigator: {} })).toBe(false)
    expect(
      await copyText('a', {
        navigator: {
          clipboard: { writeText: jest.fn().mockRejectedValue(new Error('x')) },
        },
      })
    ).toBe(false)
    expect(
      await copyText('a', {
        navigator: {
          clipboard: { writeText: jest.fn().mockResolvedValue(undefined) },
        },
      })
    ).toBe(true)
  })
})
