'use client'
import React from 'react'
import {
  Box,
  BoxProps,
  Button,
  Typography,
  Pagination,
  Divider,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import ClearIcon from '@mui/icons-material/Clear'
import SearchIcon from '@mui/icons-material/Search'
import SortIcon from '@mui/icons-material/Sort'
import Leaf from '../../icons/Leaf'
import controls from './controls.module.css'
import EnhancedProductCard from './EnhancedProductCard'
import pageStyles from '../../subpage.module.css'
import Filter from '../../products/Filter'
import { ALL_CATEGORIES, CATEGORIES } from '../../products/CategoryArt'
import { HEADER_SPACE } from '../../header'
import { Product } from '../../../types/product'

// ---------------------------------------------------------------------------
// Suche
// ---------------------------------------------------------------------------

/**
 * Kleinbuchstaben, Umlaute ausgeschrieben (ä → ae, ö → oe, ü → ue, ß → ss),
 * andere Akzente weg (é → e). Damit finden „Brötchen“, „BRÖTCHEN“ und
 * „broetchen“ dasselbe, „weissbrot“ findet „Weißbrot“.
 */
function spellOut(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

/** Toleranter: der blanke Vokal statt Umlaut („brotchen“ → Brötchen). */
function bareVowels(spelled: string): string {
  return spelled.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
}

/**
 * Suchbegriff → die Wörter, die alle vorkommen müssen: getrimmt, klein,
 * Umlaute und ß ausgeschrieben, an Leerzeichen und Bindestrichen getrennt.
 * Leer = keine Einschränkung.
 */
export function normalizeSearch(query: string): string[] {
  return spellOut(query)
    .split(/[\s-]+/)
    .filter(Boolean)
}

/**
 * Die Produkte, bei denen jedes Wort des Suchbegriffs im Namen oder in der
 * Kategorie steht (Bindestriche zählen nicht: „kirschtorte“ findet
 * „Schwarzwälder-Kirsch-Torte“). Findet das nichts, gilt der blanke Vokal
 * für den Umlaut („brotchen“, „kase“). Nur dann - sonst brächte „Brot“ alle
 * Brötchen mit.
 */
export function searchProducts<
  T extends Pick<Product, 'name' | 'category' | 'isVegan'>
>(items: T[], query: string): T[] {
  const terms = normalizeSearch(query)
  // „vegan“ ist eine geprüfte Eigenschaft, auch bei Treffern im Artikelnamen.
  const vegan = /^vegan(e|er|es|en|em)?$/
  const words = terms.filter((word) => !vegan.test(word))
  if (terms.length !== words.length)
    items = items.filter((item) => item.isVegan === true)
  if (words.length === 0) return items

  const fields = items.map((item) =>
    [item.name, item.category].map((f) => spellOut(f).replace(/-/g, ''))
  )
  const matching = (ws: string[], fold: (s: string) => string) =>
    items.filter((_, i) =>
      ws.every((w) => fields[i].some((f) => fold(f).includes(w)))
    )

  const exact = matching(words, (f) => f)
  return exact.length > 0 ? exact : matching(words.map(bareVowels), bareVowels)
}

// ---------------------------------------------------------------------------
// Adresse (?kategorie=…&search=…&seite=…)
// ---------------------------------------------------------------------------

/** Was die Sortiment-Seite in der Adresse festhält. */
export interface SortimentView {
  category: string
  search: string
  page: number
  vegan: boolean
  sortBy: string
}

// `search` ist auch der Parameter der SearchAction in app/layout.tsx.
const PARAM = {
  category: 'kategorie',
  search: 'search',
  page: 'seite',
  vegan: 'vegan',
  sortBy: 'sortierung',
}

/**
 * Liest Kategorie, Suche und Seite aus einem Query-String. Unbekannte
 * Kategorien und ungültige Seiten fallen weg; die Kategorie darf auch
 * ausgeschrieben kommen (`broetchen`).
 */
export function readViewFromUrl(query: string): Partial<SortimentView> {
  const params = new URLSearchParams(query)
  const view: Partial<SortimentView> = {}

  const category = params.get(PARAM.category)?.trim()
  const known =
    category &&
    CATEGORIES.find((label) => spellOut(label) === spellOut(category))
  if (known) view.category = known

  const search = params.get(PARAM.search)
  if (search?.trim()) view.search = search

  if (params.get(PARAM.vegan) === '1') view.vegan = true
  const sortBy = params.get(PARAM.sortBy)
  if (sortBy && Object.hasOwn(SORT_LABELS, sortBy)) view.sortBy = sortBy

  const page = Number(params.get(PARAM.page))
  if (Number.isInteger(page) && page > 1) view.page = page

  return view
}

/**
 * Der Query-String für eine Ansicht. Standardwerte (Alle, keine Suche,
 * Seite 1) fallen weg, fremde Parameter bleiben stehen.
 */
export function writeViewToUrl(query: string, view: SortimentView): string {
  const params = new URLSearchParams(query)
  const set = (key: string, value: string | null) =>
    value ? params.set(key, value) : params.delete(key)

  set(PARAM.category, view.category === ALL_CATEGORIES ? null : view.category)
  set(PARAM.search, view.search.trim() ? view.search : null)
  set(PARAM.vegan, view.vegan ? '1' : null)
  set(PARAM.sortBy, view.sortBy)
  set(PARAM.page, view.page > 1 ? String(view.page) : null)

  const next = params.toString()
  return next ? `?${next}` : ''
}

// ---------------------------------------------------------------------------
// Seitennavigation
// ---------------------------------------------------------------------------

/** Deutsche Namen für die Buttons der Seitennavigation. */
export function paginationLabel(
  type:
    | 'page'
    | 'first'
    | 'last'
    | 'next'
    | 'previous'
    | 'start-ellipsis'
    | 'end-ellipsis',
  page: number | null,
  selected: boolean
): string {
  switch (type) {
    case 'first':
      return 'Zur ersten Seite'
    case 'last':
      return 'Zur letzten Seite'
    case 'previous':
      return 'Vorherige Seite'
    case 'next':
      return 'Nächste Seite'
    default:
      return selected ? `Seite ${page}, aktuelle Seite` : `Seite ${page}`
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    Boolean(window.matchMedia('(prefers-reduced-motion: reduce)')?.matches)
  )
}

function countLabel(count: number): string {
  return count === 1 ? '1 Produkt' : `${count} Produkte`
}

const SORT_LABELS: Record<string, string> = {
  '': 'Standardsortierung',
  'price-asc': 'Preis aufsteigend',
  'price-desc': 'Preis absteigend',
  name: 'Name A–Z',
}

// ---------------------------------------------------------------------------
// Produktliste
// ---------------------------------------------------------------------------

interface Props extends BoxProps {
  header?: React.ReactNode
  items: Product[]
  showControls?: boolean
  /** Kategorie-Kacheln über Suche und Liste (Sortiment-Seite). */
  showCategoryFilter?: boolean
  /**
   * Kategorie, Suche und Seite in der Adresse spiegeln und nach dem Laden
   * daraus übernehmen - so stellt „Zurück“ von einer Produktseite die
   * Ansicht wieder her, und `/products?search=…` sucht gleich.
   */
  syncUrl?: boolean
  title?: string
}

const ITEMS_PER_PAGE = 8

const Products: React.FC<Props> = (props) => {
  const {
    items,
    header,
    showControls = false,
    showCategoryFilter = false,
    syncUrl = false,
    title,
    sx,
  } = props
  const [category, setCategory] = React.useState(ALL_CATEGORIES)
  const [searchTerm, setSearchTerm] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [sortBy, setSortBy] = React.useState('')
  const [vegan, setVegan] = React.useState(false)
  const hasVegan = items.some((item) => item.isVegan === true)
  const searchInputRef = React.useRef<HTMLInputElement>(null)
  const resultsHeadingRef = React.useRef<HTMLHeadingElement>(null)

  // Auf dem Handy passen erste/letzte Seite und Nachbarseiten nicht in eine
  // Zeile; Seite 1 und die letzte Seite stehen ohnehin als Zahl da.
  const theme = useTheme()
  const compactPagination = useMediaQuery(theme.breakpoints.down('sm'))

  // Eine neue Produktliste beginnt auf Seite 1.
  const [prevItems, setPrevItems] = React.useState(items)
  if (items !== prevItems) {
    setPrevItems(items)
    setPage(1)
  }

  const changeCategory = (next: string) => {
    setCategory(next)
    setPage(1)
  }
  const changeSearch = (next: string) => {
    setSearchTerm(next)
    setPage(1)
  }
  const toggleVegan = () => {
    setVegan(!vegan)
    setPage(1)
  }
  const changeSort = (next: string) => {
    setSortBy(next)
    setPage(1)
  }

  // Beide Löschen-Buttons verschwinden mit dem Begriff; der Fokus soll dann
  // im Suchfeld landen und nicht auf dem Body.
  const clearSearch = () => {
    changeSearch('')
    searchInputRef.current?.focus()
  }

  // Suche über alle Kategorien; die Kategorie grenzt danach ein. So weiß die
  // Liste, ob es außerhalb der gewählten Kategorie Treffer gäbe.
  const searchHits = React.useMemo(
    () =>
      searchProducts(
        vegan ? items.filter((item) => item.isVegan === true) : items,
        searchTerm
      ),
    [items, searchTerm, vegan]
  )

  const filteredItems = React.useMemo(() => {
    const result =
      category === ALL_CATEGORIES
        ? [...searchHits]
        : searchHits.filter((item) => item.category === category)

    if (sortBy === 'price-asc' || sortBy === 'price-desc') {
      const direction = sortBy === 'price-asc' ? 1 : -1
      result.sort((a, b) => {
        if (a.price === b.price) return 0
        if (a.price === null) return 1
        if (b.price === null) return -1
        return (a.price - b.price) * direction
      })
    } else if (sortBy === 'name') {
      result.sort((a, b) => a.name.localeCompare(b.name, 'de'))
    }
    return result
  }, [searchHits, category, sortBy])

  const hasSearch = searchTerm.trim().length > 0
  const hitsElsewhere =
    (hasSearch || vegan) &&
    category !== ALL_CATEGORIES &&
    filteredItems.length === 0
      ? searchHits.length
      : 0

  // Seite auf den gültigen Bereich klemmen: eine alte Seitenzahl (Seite 5,
  // dann Wechsel in eine Kategorie mit einer Seite, oder `?seite=99`) darf
  // nie ein leeres Raster zeigen.
  const totalPages = Math.ceil(filteredItems.length / ITEMS_PER_PAGE)
  const safePage = Math.min(page, Math.max(totalPages, 1))
  const displayedItems = filteredItems.slice(
    (safePage - 1) * ITEMS_PER_PAGE,
    safePage * ITEMS_PER_PAGE
  )

  // Nach einem Seitenwechsel steht der Kunde sonst unten an der
  // Seitennavigation, die neuen Karten liegen weit darüber.
  const goToPage = (next: number) => {
    setPage(next)
    const heading = resultsHeadingRef.current
    if (!heading) return
    heading.focus({ preventScroll: true })
    // Beim Austausch der Karten kann WebKit eine laufende Scrollbewegung
    // abbrechen. Erst mit dem neuen Raster zur Überschrift scrollen.
    requestAnimationFrame(() => {
      if (document.activeElement !== heading) return
      heading.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      })
    })
  }

  // Adresse -> Ansicht, erst nach der Hydrierung: Der statische Export
  // rendert Seite 1 von „Alle“ ins HTML (useSearchParams mit Suspense würde
  // die Karten daraus entfernen).
  const [restored, setRestored] = React.useState(false)
  React.useEffect(() => {
    if (!syncUrl) return
    const view = readViewFromUrl(window.location.search)
    if (view.category) setCategory(view.category)
    if (view.search) setSearchTerm(view.search)
    if (view.page) setPage(view.page)
    if (view.vegan) setVegan(true)
    if (view.sortBy) setSortBy(view.sortBy)
    setRestored(true)
  }, [syncUrl])

  // Ansicht -> Adresse, ohne neuen Verlaufseintrag.
  React.useEffect(() => {
    if (!syncUrl || !restored) return
    const { pathname, search, hash } = window.location
    const next = writeViewToUrl(search, {
      category,
      search: searchTerm,
      page: safePage,
      vegan,
      sortBy,
    })
    if (next === search) return
    try {
      // `null`, nicht `history.state`: Next.js übernimmt seinen Zustand dann
      // selbst und führt seine Adresse nach. Mit dem alten Zustand (`__NA`)
      // hielte der Router die alte Adresse und schriebe sie beim nächsten
      // Update zurück.
      window.history.replaceState(null, '', `${pathname}${next}${hash}`)
    } catch {
      // Safari wirft bei sehr vielen Aufrufen in kurzer Zeit; die Adresse
      // ist Komfort, die Liste stimmt trotzdem.
    }
  }, [syncUrl, restored, category, searchTerm, safePage, vegan, sortBy])

  const statusText =
    filteredItems.length === 0
      ? 'Kein Produkt gefunden'
      : `${countLabel(filteredItems.length)} gefunden`

  return (
    <Box
      sx={{
        pt: showCategoryFilter ? 0 : { xs: 2.5, md: 4 },
        pb: { xs: 5, md: 9 },
        ...sx,
      }}
      component="section"
      aria-label="Produkt Liste"
    >
      <div className={pageStyles.width}>
        {header ||
          (title && (
            <Box sx={{ mb: 3 }}>
              <Typography
                variant="h4"
                component="h2"
                fontWeight="bold"
                gutterBottom
              >
                {title}
              </Typography>
              <Divider sx={{ mb: 2 }} />
            </Box>
          ))}

        {showCategoryFilter && (
          <Filter value={category} onChange={changeCategory} />
        )}

        {showControls && (
          <div className={controls.bar}>
            <div className={controls.search}>
              <SearchIcon />
              <input
                aria-label="Produkte suchen"
                placeholder="Suchen"
                enterKeyHint="search"
                value={searchTerm}
                ref={searchInputRef}
                onChange={(e) => changeSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') clearSearch()
                  if (
                    e.key === 'Enter' &&
                    !e.nativeEvent.isComposing &&
                    displayedItems.length
                  )
                    goToPage(1)
                }}
              />
              {searchTerm && (
                <button
                  type="button"
                  aria-label="Suche löschen"
                  onClick={clearSearch}
                >
                  <ClearIcon fontSize="small" />
                </button>
              )}
            </div>
            {(hasVegan || vegan) && (
              <button
                type="button"
                className={controls.vegan}
                aria-pressed={vegan}
                onClick={toggleVegan}
              >
                <Leaf fontSize="small" /> Vegan
              </button>
            )}
            <div
              className={controls.sort}
              data-active={!!sortBy}
              title={sortBy ? SORT_LABELS[sortBy] : 'Sortieren nach'}
            >
              <SortIcon />
              <span aria-hidden="true">{SORT_LABELS[sortBy]}</span>
              <select
                aria-label="Sortieren nach"
                value={sortBy}
                onChange={(e) => changeSort(e.target.value)}
              >
                {Object.entries(SORT_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Für Screenreader: meldet jede Änderung der Trefferzahl. Ersetzt
            aria-live auf dem Raster, das jede Karte einzeln vorlas. */}
        <Box component="p" role="status" className={pageStyles.visuallyHidden}>
          {statusText}
        </Box>

        {/* Product Grid */}
        {displayedItems.length > 0 ? (
          <>
            <Box sx={styles.resultsBar}>
              <Typography
                ref={resultsHeadingRef}
                component="h2"
                variant="inherit"
                tabIndex={-1}
                sx={styles.resultsHeading}
              >
                {category === ALL_CATEGORIES
                  ? vegan
                    ? 'Vegane Auswahl'
                    : 'Alle Produkte'
                  : category}
                {totalPages > 1 && (
                  <Box component="span" className={pageStyles.visuallyHidden}>
                    {`, Seite ${safePage} von ${totalPages}`}
                  </Box>
                )}
              </Typography>
              <Typography
                variant="body2"
                color="text.secondary"
                aria-hidden="true"
                sx={{
                  font: {
                    xs: '.88rem var(--bakery-sans)',
                    sm: '1rem var(--bakery-sans)',
                  },
                }}
              >
                {countLabel(filteredItems.length)}
                {totalPages > 1 && ` · Seite ${safePage} von ${totalPages}`}
              </Typography>
            </Box>
            <ul className={pageStyles.productGrid} aria-label="Produkte">
              {displayedItems.map((item) => (
                <li key={item.id}>
                  <EnhancedProductCard {...item} />
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Box
            sx={{
              textAlign: 'center',
              py: 8,
            }}
          >
            {hitsElsewhere > 0 ? (
              <>
                <Typography variant="h6" component="p" color="text.secondary">
                  {hasSearch
                    ? `In „${category}“ nichts zu „${searchTerm.trim()}“ gefunden`
                    : `In „${category}“ ist kein Produkt als vegan gekennzeichnet.`}
                </Typography>
                <Typography color="text.secondary" sx={{ mt: 1 }}>
                  In anderen Kategorien gibt es {hitsElsewhere} Treffer.
                </Typography>
                <Box sx={styles.emptyActions}>
                  <Button
                    variant="contained"
                    startIcon={<SearchIcon />}
                    onClick={() => changeCategory(ALL_CATEGORIES)}
                  >
                    In allen Kategorien suchen
                  </Button>
                  {hasSearch && (
                    <Button
                      variant="outlined"
                      startIcon={<ClearIcon />}
                      onClick={clearSearch}
                    >
                      Suche zurücksetzen
                    </Button>
                  )}
                </Box>
              </>
            ) : (
              <>
                <Typography variant="h6" color="text.secondary">
                  {vegan && !hasVegan
                    ? 'Zurzeit ist kein Produkt als vegan gekennzeichnet.'
                    : 'Keine Produkte gefunden'}
                </Typography>
                {hasSearch && (
                  <>
                    <Typography color="text.secondary" sx={{ mt: 1 }}>
                      Zu „{searchTerm.trim()}“ passt kein Produkt.
                    </Typography>
                    <Box sx={styles.emptyActions}>
                      <Button
                        variant="outlined"
                        startIcon={<ClearIcon />}
                        onClick={clearSearch}
                      >
                        Suche zurücksetzen
                      </Button>
                    </Box>
                  </>
                )}
              </>
            )}
            {vegan && (
              <Button variant="outlined" sx={{ mt: 2 }} onClick={toggleVegan}>
                Vegan-Filter entfernen
              </Button>
            )}
          </Box>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'center',
              mt: 4,
            }}
          >
            <Pagination
              count={totalPages}
              page={safePage}
              onChange={(_, newPage) => goToPage(newPage)}
              color="primary"
              size="large"
              siblingCount={compactPagination ? 0 : 1}
              showFirstButton={!compactPagination}
              showLastButton={!compactPagination}
              getItemAriaLabel={paginationLabel}
              aria-label="Produkt-Seitennavigation"
              sx={styles.pagination}
            />
          </Box>
        )}
      </div>
    </Box>
  )
}

const styles = {
  resultsBar: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: 1,
    '&::after': {
      content: '""',
      height: '1px',
      flex: 1,
      bgcolor: '#dfcbb1',
      mx: 1,
      display: { xs: 'none', sm: 'block' },
    },
    '& > p': { order: 1 },
    mb: 2,
  },
  resultsHeading: {
    font: 'normal clamp(1.55rem, 3vw, 2.55rem)/1.15 var(--bakery-display)',
    letterSpacing: '-.035em',
    // Ziel nach einem Seitenwechsel (Scrollen und Fokus, tabIndex -1). Der
    // Header ist fixiert: beim Hochscrollen nicht darunter verschwinden.
    scrollMarginTop: {
      xs: `${HEADER_SPACE.xs + 16}px`,
      sm: `${HEADER_SPACE.sm + 16}px`,
    },
    '&:focus': { outline: 'none' },
    '&:focus-visible': {
      outline: '3px solid',
      outlineColor: 'primary.main',
      outlineOffset: '4px',
      borderRadius: '4px',
    },
  },
  emptyActions: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 2,
    mt: 2,
  },
  pagination: {
    // Mindestens 44px Trefferfläche (WCAG 2.5.5).
    '& .MuiPaginationItem-root': {
      minWidth: 44,
      height: 44,
      // Die schmale Variante hat immer 7 Buttons: mit MUIs 3px Außenabstand
      // (7 × 50px) bräche sie auf 360/375px breiten Handys in zwei Zeilen
      // um, ohne (7 × 44px) bleibt sie in einer.
      mx: { xs: 0, sm: '3px' },
    },
  },
}

export default Products
