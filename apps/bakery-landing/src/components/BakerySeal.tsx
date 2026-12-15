import { useId } from 'react'
import styles from './seal.module.css'

export const WAPPEN_SRC = '/assets/images/brand/wappen.svg'

/** Der geprägte Rand und die Ähren rahmen das unveränderte Ofenwappen ein. */
export default function BakerySeal({ eager = false }: { eager?: boolean }) {
  const id = useId()
  return (
    <span className={styles.seal} aria-hidden="true">
      <svg viewBox="0 0 224 224" fill="currentColor">
        <defs>
          <path id={`${id}-top`} d="M34 112a78 78 0 0 1 156 0" />
          <path id={`${id}-bottom`} d="M19 112a93 93 0 0 0 186 0" />
          <path
            id={`${id}-wheat`}
            d="M31 117q3 27 26 48Q36 142 31 117M31 126q-9-8-4-20 8 8 4 20m2 10q-11-3-13-15 11 4 13 15m1-1q-2-12 8-18 1 11-8 18m4 12q-12-2-15-13 11 2 15 13m1-1q-5-10 4-19 4 10-4 19m6 11q-12 1-17-10 11 1 17 10m1-1q-7-9-1-19 6 8 1 19m8 10q-11 3-19-6 10-2 19 6m1-1q-9-7-5-19 8 8 5 19m8 8q-8 5-18-2 9-4 18 2"
          />
        </defs>
        <circle
          cx="112"
          cy="112"
          r="101"
          stroke="currentColor"
          strokeWidth="21"
          strokeLinecap="round"
          strokeDasharray="0 1"
          pathLength="36"
        />
        <circle cx="112" cy="112" r="105" fill="#502319" />
        <circle
          cx="112"
          cy="112"
          r="100"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M47 89a69 69 0 0 1 130 0M73 169a69 69 0 0 0 78 0"
          fill="none"
          stroke="currentColor"
        />
        <use href={`#${id}-wheat`} />
        <use href={`#${id}-wheat`} transform="translate(224) scale(-1 1)" />
        <text textAnchor="middle">
          <textPath href={`#${id}-top`} startOffset="50%">
            BÄCKERHANDWERK
          </textPath>
          <textPath href={`#${id}-bottom`} startOffset="50%">
            SEIT 1933
          </textPath>
        </text>
      </svg>
      {/* eslint-disable-next-line @next/next/no-img-element -- dieselbe cachebare SVG-Datei auf jeder Seite */}
      <img
        src={WAPPEN_SRC}
        alt=""
        aria-hidden="true"
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        width="407"
        height="308"
      />
    </span>
  )
}
