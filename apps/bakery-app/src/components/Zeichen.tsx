/** Linienzeichen für Navigation und Aktionen. Die Beschriftung steht am Bedienelement. */
const zeichen = {
  karte: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="3" />
      <path d="M6 10h6m-6 4h3m8-3v4m-2-2h4" />
    </>
  ),
  gutscheine: (
    <>
      <path d="M2 5h20v4a3 3 0 0 0 0 6v4H2v-4a3 3 0 0 0 0-6Z" />
      <path d="m9 15 6-6m-6 .1h.1m5.9 5.8h.1" strokeWidth="2.2" />
    </>
  ),
  bestellen: (
    <path d="M4 8h16l1 11q0 2-2 2H5q-2 0-2-2ZM8 10V7a4 4 0 1 1 8 0v3" />
  ),
  bestellungen: (
    <>
      <path d="M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21Z" />
      <path d="M9 8h6m-6 4h4" />
    </>
  ),
  mehr: <path d="M4 12h.2m7.7 0h.2m7.7 0h.2" strokeWidth="3.6" />,
  qr: (
    <path d="M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zm11-1h2v3h-2zm7 0v2m-7 5h2m4-2v2h1" />
  ),
  weiter: <path d="M4 12h16m-7-7 7 7-7 7" />,
  links: <path d="m14 6-6 6 6 6" />,
  rechts: <path d="m10 6 6 6-6 6" />,
  zu: <path d="M5 5l14 14m0-14L5 19" />,
  uhr: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  kalender: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5" />
    </>
  ),
  geschenk: (
    <path d="M4 11h16v10H4zm-1-4h18v4H3zm9 0v14m0-14c-1-7-8-6-6-2 1 2 4 2 6 2 1-7 8-6 6-2-1 2-4 2-6 2Z" />
  ),
  aehre: (
    <path
      transform="rotate(36 12 12)"
      strokeWidth="1.55"
      d="M12 23v-6c-4-1-5-3-5-6 3 1 5 3 5 6 0-3 2-5 5-6 0 3-1 5-5 6Zm0-5C8 11 7 9 7 6c3 1 5 3 5 6 0-3 2-5 5-6 0 3-1 5-5 6Zm0-4c-2-2-2-4 0-7 2 3 2 5 0 7Z"
    />
  ),
  check: <path d="m4 12 5 5L20 6" />,
  plus: <path d="M5 12h14M12 5v14" />,
  minus: <path d="M5 12h14" />,
  suchen: (
    <>
      <circle cx="10.5" cy="10.5" r="7" />
      <path d="m16 16 5 5" />
    </>
  ),
  offline: (
    <path d="M3 3l18 18M2 9a15 15 0 0 1 4-2.5M10 5a16 16 0 0 1 12 4M5 13a11 11 0 0 1 5-2.7M15 10a11 11 0 0 1 4 3m-11 4a6 6 0 0 1 8 0m-4 3h.1" />
  ),
  handy: (
    <>
      <rect x="6" y="2" width="12" height="20" rx="3" />
      <path d="M10 5h4m-3 14h2" />
    </>
  ),
  teilen: <path d="m8 7 4-4 4 4m-4-4v12M6 10H4v11h16V10h-2" />,
  schloss: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M7 10V8a5 5 0 0 1 10 0v2m-5 4v3" />
    </>
  ),
  frage: (
    <path d="M5 18a3 3 0 0 1-2-3V6q0-3 3-3h12q3 0 3 3v9q0 3-3 3h-7l-6 4Zm4-9a3 3 0 1 1 4 2l-1 1m0 3h.1" />
  ),
}

export type ZeichenName = keyof typeof zeichen

export function Zeichen({ name }: { name: ZeichenName }) {
  return (
    <svg
      className="zeichen"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {zeichen[name]}
    </svg>
  )
}

/** Der Schriftzug von der Webseite als lokale Maske. */
export function Marke() {
  return <span className="marke" role="img" aria-label="Bäckerei Heusser" />
}

export function Leer({
  zeichen,
  titel,
  children,
}: {
  zeichen: ZeichenName
  titel: string
  children: React.ReactNode
}) {
  return (
    <section className="leerstand">
      <div className="siegel">
        <Zeichen name={zeichen} />
      </div>
      <h2>{titel}</h2>
      {children}
    </section>
  )
}
