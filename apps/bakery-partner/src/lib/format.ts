const EURO = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
})

export function euro(value: number): string {
  return EURO.format(value)
}

/** `2026-03-05` → `05.03.2026` (ohne Zeitzonen-Umweg). */
export function germanDate(iso: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return match ? `${match[3]}.${match[2]}.${match[1]}` : ''
}

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']

/** `Fr, 06.03.2026` */
export function germanDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  return `${WEEKDAYS[d.getUTCDay()]}, ${germanDate(iso)}`
}

export function percent(rate: number | null): string {
  return rate === null ? '–' : `${Math.round(rate * 100)} %`
}
