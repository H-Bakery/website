// eslint-disable-next-line @typescript-eslint/no-var-requires
const config = require('../next.config.js')

describe('API-Adresse der Kunden-App (next.config.js)', () => {
  const alt = process.env['NEXT_PUBLIC_EXTERN_API_URL']
  afterEach(() => {
    if (alt === undefined) delete process.env['NEXT_PUBLIC_EXTERN_API_URL']
    else process.env['NEXT_PUBLIC_EXTERN_API_URL'] = alt
  })

  it('nimmt im Entwicklungsserver ohne Angabe die lokale VM', () => {
    delete process.env['NEXT_PUBLIC_EXTERN_API_URL']
    expect(config.apiUrl('phase-development-server')).toBe(
      'http://127.0.0.1:5010'
    )
    expect(
      config('phase-development-server').env.NEXT_PUBLIC_EXTERN_API_URL
    ).toBe('http://127.0.0.1:5010')
  })

  it.each([
    'phase-production-build',
    'phase-export',
    'phase-production-server',
  ])('baut ohne Angabe nie localhost ein (%s)', (phase) => {
    delete process.env['NEXT_PUBLIC_EXTERN_API_URL']
    const url = config(phase).env.NEXT_PUBLIC_EXTERN_API_URL
    expect(url).toBe('https://api.invalid')
    expect(url).not.toMatch(/localhost|127\.0\.0\.1/)
  })

  it('lässt eine gesetzte Adresse unberührt', () => {
    process.env['NEXT_PUBLIC_EXTERN_API_URL'] = 'https://api.example.test'
    expect(
      config('phase-production-build').env.NEXT_PUBLIC_EXTERN_API_URL
    ).toBe('https://api.example.test')
  })
})
