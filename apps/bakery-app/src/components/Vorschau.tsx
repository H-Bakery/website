/**
 * Hinweis „noch nicht in Betrieb“ ganz oben auf jeder Seite.
 *
 * Die App liegt schon öffentlich unter /app, hat aber noch keinen Server:
 * Kundinnen und Kunden sollen nicht glauben, sie könnten schon bestellen
 * oder Stempel sammeln. Der Hinweis verschwindet erst, wenn die Seite mit
 * der Repository-Variable `KUNDENAPP_START=an` gebaut wird
 * (`NEXT_PUBLIC_KUNDENAPP_START`, siehe `next.config.js`).
 */
export function istVorschau(
  start = process.env['NEXT_PUBLIC_KUNDENAPP_START']
) {
  return (start || '').trim() !== 'an'
}

export function Vorschau({ aktiv = istVorschau() }: { aktiv?: boolean }) {
  if (!aktiv) return null
  return (
    <div className="vorschau" role="note" aria-label="Hinweis">
      <strong>Vorschau – die App ist noch nicht in Betrieb.</strong>
      <span>
        Stempel, Gutscheine und Vorbestellungen funktionieren hier noch nicht.
        Bitte bestellen Sie bis zum Start wie gewohnt bei uns im Laden.
      </span>
    </div>
  )
}
