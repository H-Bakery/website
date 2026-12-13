/** Filter, wie sie in der Adresse stehen (deutsche Namen). */
export interface BuchungenQuery {
  monat?: string
  kategorie?: string
  konto?: string
  richtung?: 'ein' | 'aus'
  suche?: string
}

/** Adresse der Liste mit Filtern; leere Werte fallen weg. */
export function buchungenHref(query: BuchungenQuery): string {
  const params = new URLSearchParams()
  if (query.monat) params.set('monat', query.monat)
  if (query.kategorie) params.set('kategorie', query.kategorie)
  if (query.konto) params.set('konto', query.konto)
  if (query.richtung) params.set('richtung', query.richtung)
  if (query.suche) params.set('suche', query.suche)
  const text = params.toString()
  return text ? `/admin/finance/buchungen?${text}` : '/admin/finance/buchungen'
}

export function buchungHref(id: string): string {
  return `/admin/finance/buchungen/${id}`
}
