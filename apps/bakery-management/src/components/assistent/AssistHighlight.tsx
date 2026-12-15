'use client'
import React from 'react'
import { Box, GlobalStyles } from '@mui/material'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ASSIST_PARAM, knownAnchor } from '../../lib/assistentZiele'

/** Wie lange die Markierung bleibt (ms). */
export const HIGHLIGHT_MS = 3000
/** Wie lange auf das Element gewartet wird (Seiten laden Daten asynchron). */
export const WAIT_MS = 5000
/**
 * Ein Attribut statt einer Klasse: React schreibt `className` bei jedem
 * Neuzeichnen neu und würde eine nachträglich gesetzte Klasse wieder löschen.
 */
export const HIGHLIGHT_ATTR = 'data-assist-hervorgehoben'

/**
 * Hebt nach einem Sprung des Assistenten die Stelle hervor (TASK-096): liest
 * `?assist=<anker>`, wartet bis zu 5 s auf `[data-assist-anker="<anker>"]`,
 * scrollt dorthin (ohne Animation bei „weniger Bewegung“), setzt für ~3 s eine
 * Markierung und meldet es per `aria-live`. Danach verschwindet `assist` aus
 * der Adresse. Fehlt das Element: kein Fehler. Unbekannte Anker werden
 * ignoriert (nur Namen aus der Zieltabelle).
 */
export default function AssistHighlight() {
  const search = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const anchor = knownAnchor(search?.get(ASSIST_PARAM))
  const [message, setMessage] = React.useState('')

  React.useEffect(() => {
    if (!anchor) return
    let done = false
    let observer: MutationObserver | null = null
    // Nur das Warten auf das Element wird beim Aufräumen abgebrochen. Die
    // Markierung läuft selbst aus: `clearUrl()` entfernt `?assist=`, der Anker
    // wird dadurch `null` und der Effekt räumt sofort auf - die Markierung
    // würde sonst im selben Moment wieder verschwinden, in dem sie erscheint.
    let waitTimer: number | null = null

    const clearUrl = () => {
      const next = new URLSearchParams(window.location.search)
      next.delete(ASSIST_PARAM)
      const query = next.toString()
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      })
    }

    const apply = (element: HTMLElement) => {
      done = true
      observer?.disconnect()
      const reduced = window.matchMedia?.(
        '(prefers-reduced-motion: reduce)'
      ).matches
      element.scrollIntoView({
        block: 'center',
        behavior: reduced ? 'auto' : 'smooth',
      })
      element.setAttribute(HIGHLIGHT_ATTR, '')
      const hadTabIndex = element.hasAttribute('tabindex')
      if (!hadTabIndex) element.setAttribute('tabindex', '-1')
      element.focus({ preventScroll: true })
      setMessage('Hervorgehoben: diese Stelle der Seite.')
      window.setTimeout(() => {
        element.removeAttribute(HIGHLIGHT_ATTR)
        if (!hadTabIndex) element.removeAttribute('tabindex')
        setMessage('')
      }, HIGHLIGHT_MS)
      clearUrl()
    }

    const find = () =>
      document.querySelector<HTMLElement>(
        `[data-assist-anker="${CSS.escape(anchor)}"]`
      )

    const first = find()
    if (first) apply(first)
    else {
      observer = new MutationObserver(() => {
        const found = find()
        if (found && !done) apply(found)
      })
      observer.observe(document.body, { childList: true, subtree: true })
      waitTimer = window.setTimeout(() => {
        if (done) return
        done = true
        observer?.disconnect()
        clearUrl()
      }, WAIT_MS)
    }

    return () => {
      observer?.disconnect()
      if (waitTimer !== null) window.clearTimeout(waitTimer)
    }
    // `router` und `pathname` wechseln mit der Seite; der Anker löst den Lauf aus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, pathname])

  return (
    <>
      <GlobalStyles
        styles={(theme) => ({
          [`[${HIGHLIGHT_ATTR}]`]: {
            outline: `3px solid ${theme.palette.primary.main}`,
            outlineOffset: 4,
            borderRadius: 4,
            backgroundColor: theme.palette.action.selected,
            transition: 'outline-color 0.3s, background-color 0.3s',
            '@media print': { outline: 'none', backgroundColor: 'transparent' },
          },
        })}
      />
      <Box
        aria-live="polite"
        role="status"
        sx={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          overflow: 'hidden',
          clip: 'rect(0 0 0 0)',
          whiteSpace: 'nowrap',
        }}
      >
        {message}
      </Box>
    </>
  )
}
