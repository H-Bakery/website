'use client'
import React from 'react'
import {
  Box,
  Drawer,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  AppBar,
  Toolbar,
  Typography,
  Divider,
  Paper,
  BottomNavigation,
  BottomNavigationAction,
  snackbarClasses,
  useMediaQuery,
} from '@mui/material'
import {
  Menu as MenuIcon,
  Today as TodayIcon,
  ShoppingCart as OrdersIcon,
  ListAlt as BakingListIcon,
  Category as ProductsIcon,
  TabletMac as ProductionIcon,
  Store as ShopIcon,
  PointOfSale as ReportsIcon,
  PhotoCamera as SocialMediaIcon,
  Settings as SettingsIcon,
  Kitchen as PartnersIcon,
  ExpandLess,
  ExpandMore,
  RemoveShoppingCart as UnsoldIcon,
  AccountBalance as FinanceIcon,
  ManageAccounts as UsersIcon,
  Checklist as PickupIcon,
  HelpOutline as HelpIcon,
  EventNote as DienstplanIcon,
  MenuBook as RecipesIcon,
  RequestQuote as InvoicesIcon,
  CompareArrows as AbgleichIcon,
} from '@mui/icons-material'
import { useTheme, type Theme } from '@mui/material/styles'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  MANAGEMENT_NAVIGATION,
  NAV_GROUPS,
  getNavigation,
  type NavItem,
  isNavItemActive,
} from './navigation'
import {
  ABGLEICH_TABS,
  FINANCE_TABS,
  KASSE_TABS,
  PREORDER_TABS,
} from './navigationTabs'
import { isPilotMode, isPilotPathAllowed } from '../../lib/pilotMode'
import PilotUnavailable from '../../components/pilot/PilotUnavailable'
import { useOptionalSession } from '../../lib/session'
import {
  BOTTOM_NAV,
  ROLE_LABELS,
  getNavigationForRole,
  isPathAllowedForRole,
  startPathForRole,
  STATION_NO_ACCESS_REASON,
} from '../../lib/roles'
import NoAccess from '../../components/auth/NoAccess'
import LogoutButton from '../../components/auth/LogoutButton'
import { formatDateLong, isIsoDate } from '../../lib/backzettelFormat'
import { formatMonth } from '../../lib/reportFormat'
import { useFocusNotObscured } from '../../components/layout/focusNotObscured'
import { FOCUS_RING_COLOR } from '../../lib/muiTheme'

/** Ziel des Sprunglinks „Zum Inhalt springen“ (`<main>`). */
const MAIN_CONTENT_ID = 'inhalt'
const MOBILE_NAV_ID = 'navigation-mobil'

const drawerWidth = 280
const bottomNavHeight = '64px'
const safeAreaBottom = 'env(safe-area-inset-bottom, 0px)'
const bottomSnackbarSelector = [
  snackbarClasses.anchorOriginBottomCenter,
  snackbarClasses.anchorOriginBottomLeft,
  snackbarClasses.anchorOriginBottomRight,
]
  .map((className) => `& .${className}`)
  .join(', ')
const bottomNavActionSx = {
  // Auf schmalen Handys bekommen lange Beschriftungen mehr Platz.
  flexBasis: { xs: 'auto', sm: 0 },
  minWidth: 48,
  px: 0.25,
  gap: 0.25,
  textAlign: 'center',
  '&:hover': { bgcolor: 'action.hover' },
  '&.Mui-selected': { bgcolor: 'action.selected', color: 'text.primary' },
  '&.Mui-focusVisible': { outlineOffset: -3 },
  '& .MuiBottomNavigationAction-label, & .MuiBottomNavigationAction-label.Mui-selected':
    {
      fontSize: 'clamp(0.625rem, 2.75vw, 0.8125rem)',
      lineHeight: 1.15,
      overflowWrap: 'anywhere',
      maxWidth: '100%',
    },
  '& .MuiBottomNavigationAction-label.Mui-selected': { fontWeight: 600 },
  '&&::after': { display: 'none' },
} as const

/**
 * Navigationseinträge: ruhig statt leuchtend. Der gewählte Eintrag bekommt
 * `action.selected` als Fläche, einen Balken in `primary.main` und halbfette
 * Schrift - Text bleibt `text.primary` (Dunkelmodus-Regel: keine Schrift auf
 * `*.main`). Einzeilige Beschreibungen halten die scrollbare Seitenleiste
 * kompakt. Die volle Beschreibung steht im Tooltip (`title`).
 */
const navItemSx = {
  mx: 1,
  my: { xs: 0.25, md: 0 },
  borderRadius: 1,
  minHeight: 44,
  '&.Mui-selected, &.Mui-selected:hover': {
    backgroundColor: 'action.selected',
    boxShadow: (theme: Theme) => `inset 3px 0 0 ${theme.palette.primary.main}`,
  },
  '&.Mui-selected .MuiListItemIcon-root': { color: 'primary.main' },
  '&.Mui-selected .MuiListItemText-primary': { fontWeight: 600 },
} as const

const navTextProps = {
  primaryTypographyProps: { variant: 'body2' as const, fontWeight: 500 },
  secondaryTypographyProps: { variant: 'caption' as const, noWrap: true },
  sx: { my: { md: 0 } },
}

/**
 * Im Druck weg (Review r2): AppBar („Verwaltung · Pilotbetrieb · Name“),
 * Seitenleiste und ihr Platzhalter. Vorher kam das nur bei Seiten mit
 * eigener Druckansicht weg; der Kassentag druckte die blaue Leiste und die
 * leere Seitenleiste deckte die erste Karte halb zu.
 */
const PRINT_HIDDEN = { '@media print': { display: 'none' } } as const

/** Kennzeichen rechts in der AppBar: nie umbrechen, nie gequetscht. */
const statusLabelSx = { ml: 1, flexShrink: 0, whiteSpace: 'nowrap' } as const

interface AdminLayoutProps {
  children: React.ReactNode
}

const iconMap: Record<string, React.ReactElement> = {
  today: <TodayIcon />,
  orders: <OrdersIcon />,
  production: <ProductionIcon />,
  products: <ProductsIcon />,
  baking: <BakingListIcon />,
  reports: <ReportsIcon />,
  socialmedia: <SocialMediaIcon />,
  shop: <ShopIcon />,
  settings: <SettingsIcon />,
  partners: <PartnersIcon />,
  unsold: <UnsoldIcon />,
  finance: <FinanceIcon />,
  users: <UsersIcon />,
  pickup: <PickupIcon />,
  help: <HelpIcon />,
  abgleich: <AbgleichIcon />,
  dienstplan: <DienstplanIcon />,
  recipes: <RecipesIcon />,
  invoices: <InvoicesIcon />,
}

/**
 * Labels für Pfade mit dynamischem Segment, die so nicht in
 * MANAGEMENT_NAVIGATION stehen. Der Pfad wird vorher normalisiert, numerische
 * Segmente und Buchungsschlüssel werden zu `[id]`. `null` blendet das
 * Segment aus - eine nackte ID sagt im Pfad niemandem etwas.
 */
const DYNAMIC_BREADCRUMB_LABELS: Record<string, string | null> = {
  // Review r1: der Pfad endet überall mit der aktuellen Seite - der Name des
  // Partners / der Code der Vorbestellung steht als h1 darunter.
  '/admin/partners/[id]': 'Partner',
  '/admin/partners/[id]/visit': null,
  '/admin/partners/[id]/visit/new': 'Besuch erfassen',
  '/admin/partners/[id]/templates': 'Standard-Bestückung',
  '/admin/partners/[id]/report': 'Besuchsauswertung',
  // Vorbestellungen an der Sammelstelle: die nackte ID sagt niemandem etwas,
  // die Referenz (MO-…) steht auf der Seite selbst.
  // `/admin/delivery` selbst ist keine Seite mehr (B12, Weiterleitung).
  '/admin/delivery': null,
  '/admin/delivery/preorders/[id]': 'Vorbestellung',
  '/admin/delivery/preorders/new': 'Neue Vorbestellung',
  '/admin/delivery/preorders/backliste': 'Backliste',
  '/admin/delivery/preorders/lieferstelle': 'Lieferstelle',
  '/admin/backzettel/grundmengen': 'Grundmengen',
  // Vorbestellungen (P1/P3): der Code steht auf der Seite selbst.
  '/admin/preorders/[id]': 'Vorbestellung',
  '/admin/preorders/neu': 'Neue Vorbestellung',
  '/admin/products/new': 'Neues Produkt',
  '/admin/finance/buchungen/[id]': 'Buchung',
  '/admin/finance/belege/[id]': 'Beleg',
  '/admin/nicht-verfuegbar': 'Nicht verfügbar',
  '/admin/sitzung-pruefen': 'Anmeldung prüfen',
  // Dienstplan (TASK-042): der Name steht auf der Profilseite selbst.
  '/admin/dienstplan/mitarbeiter': 'Mitarbeiter',
  '/admin/dienstplan/mitarbeiter/[id]': null,
  // Rezepte: der Name steht als h1 auf der Seite; Kategorie und Kennung
  // (`breads/musterkruste`) sagen im Pfad niemandem etwas - siehe
  // `recipeBreadcrumbLabel`.
  // Rechnungen: die Nummer steht als h1 auf der Seite.
  '/admin/rechnungen/[id]': 'Rechnung',
  '/admin/rezepte/neu': 'Neues Rezept',
  '/admin/rezepte/bearbeiten': null,
}

/**
 * Rezepte liegen unter `/admin/rezepte/<kategorie>/<kennung>` (Ansicht) und
 * `/admin/rezepte/bearbeiten/<kategorie>/<kennung>` (Formular): im Pfad steht
 * dafür „Rezept“ bzw. „Bearbeiten“, die Kategorie fällt weg. `undefined` =
 * kein Rezept-Pfad.
 */
function recipeBreadcrumbLabel(href: string): string | null | undefined {
  const match = /^\/admin\/rezepte\/(bearbeiten\/)?[^/]+(\/[^/]+)?$/.exec(href)
  if (!match || href === '/admin/rezepte/neu') return undefined
  if (href === '/admin/rezepte/bearbeiten') return undefined
  if (!match[2]) return null
  return match[1] ? 'Bearbeiten' : 'Rezept'
}

/**
 * Human readable breadcrumb segments for the current path. Ohne
 * `includeRoot` fällt „Heute“ weg - für Rollen, die die Startseite nicht
 * öffnen dürfen (Fahrer), wäre es ein toter Anfang.
 */
function getBreadcrumb(pathname: string, includeRoot = true): string[] {
  const segments = pathname.split('/').filter(Boolean)
  const flat = MANAGEMENT_NAVIGATION.flatMap((item) => [
    item,
    ...(item.submenu ?? []),
  ])
  // Reiter mit eigener Adresse stehen im Pfad unter ihrem Menüeintrag.
  const section = flat.find(({ activePaths }) =>
    activePaths?.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    )
  )
  const tabs = [
    ...FINANCE_TABS,
    ...PREORDER_TABS,
    ...KASSE_TABS,
    ...ABGLEICH_TABS,
  ]
  const labels = segments
    .map((segment, index) => {
      const href = '/' + segments.slice(0, index + 1).join('/')
      const tab = tabs.find((item) => item.href === href)
      if (section && index === 1)
        return href === pathname ? tab?.label ?? null : null
      const match = flat.find((item) => item.href === href)
      if (match) return match.label
      if (tab) return tab.label
      // Submenu parents ("Bäckerei") carry no href of their own, so match them by
      // the path their children share — otherwise the raw segment leaks through.
      const parent = MANAGEMENT_NAVIGATION.find((item) =>
        item.submenu?.some((sub) => sub.href?.startsWith(`${href}/`))
      )
      if (parent) return parent.label
      const pattern = href
        .replace(/\/\d+(?=\/|$)/g, '/[id]')
        .replace(/^(\/admin\/finance\/buchungen)\/[^/]+$/, '$1/[id]')
      if (pattern in DYNAMIC_BREADCRUMB_LABELS) {
        return DYNAMIC_BREADCRUMB_LABELS[pattern]
      }
      const recipeLabel = recipeBreadcrumbLabel(href)
      if (recipeLabel !== undefined) return recipeLabel
      // W4-verify r2: Produkt-ID (Slug) und Backzettel-Datum nicht roh zeigen
      if (href === '/admin/products/preisliste') return 'Preisliste'
      if (/^\/admin\/products\/[^/]+$/.test(href)) return 'Bearbeiten'
      // Tage (Backzettel, Kassenbericht …) als „Donnerstag, 05.11.2026“
      if (isIsoDate(segment)) return formatDateLong(segment)
      // Monate (Monatsanalyse) als „Oktober 2026“
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(segment)) return formatMonth(segment)
      return segment
    })
    .filter((label): label is string => label !== null)
  if (section) labels.splice(1, 0, section.label)
  if (pathname === ABGLEICH_TABS[0].href) labels.push(ABGLEICH_TABS[0].label)
  return includeRoot ? labels : labels.slice(1)
}

export default function AdminLayout({ children }: AdminLayoutProps) {
  const pathname = usePathname()
  // Die Anmeldeseite steht ohne Seitenleiste und Navigation da.
  if (pathname === '/admin/login') {
    return (
      <Box
        component="main"
        sx={{
          minHeight: '100vh',
          display: 'flex',
          justifyContent: 'center',
          alignItems: { xs: 'flex-start', sm: 'center' },
          p: { xs: 2, sm: 3 },
          bgcolor: 'background.default',
        }}
      >
        {children}
      </Box>
    )
  }
  return <AdminShell pathname={pathname}>{children}</AdminShell>
}

function AdminShell({
  children,
  pathname,
}: AdminLayoutProps & { pathname: string }) {
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const theme = useTheme()
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'))
  // Klebende Speichern-Leisten und die AppBar decken ein Feld beim Tabben
  // nicht mehr zu (Layout-Kit, Review r2).
  useFocusNotObscured()
  // Rolle (F1): Navigation und Seiten-Sperre nach ROLE_ACCESS
  // (src/lib/roles.ts). Ohne SessionProvider (Layout-Tests) gilt die volle
  // Navigation - in der App rendert der RouteGuard das Layout nur mit
  // gültiger Sitzung.
  const session = useOptionalSession()
  const user = session?.user ?? null
  const role = user?.role ?? null
  const sessionKind = session?.sessionKind ?? null
  // Pilotbetrieb (F2): gefilterte Navigation und Sperre der Demo-Seiten - die
  // erlaubten Routen stehen genau einmal in src/lib/pilotMode.ts.
  // Die Sperre hier ist Bedienführung im Browser. Durchgesetzt wird der
  // Zugriff serverseitig von src/proxy.ts (Pilot-Sperre + Sitzungs-Cookie mit
  // Rollenprüfung, F1) und von den Rollen-Guards der API.
  const pilot = isPilotMode()
  const navigation = React.useMemo(
    () =>
      role
        ? getNavigationForRole(role, pilot, sessionKind)
        : getNavigation(pilot),
    [pilot, role, sessionKind]
  )
  const bottomItems = role
    ? BOTTOM_NAV[role].flatMap((href) => {
        const item = navigation.find((entry) => entry.href === href)
        return item ? [{ ...item, href }] : []
      })
    : []
  const activeBottomHref = bottomItems.find(({ href }) =>
    isNavItemActive(pathname, href, navigation)
  )?.href
  const blocked = !isPilotPathAllowed(pathname, pilot)
  const forbidden =
    role !== null && !isPathAllowedForRole(pathname, role, sessionKind)
  const isStation = session?.sessionKind === 'station'
  // Auf der Startseite genügt die Überschrift „Heute“. Der Pfad auf
  // Unterseiten beginnt nur für berechtigte Rollen mit „Heute“.
  const breadcrumb =
    pathname === '/admin'
      ? []
      : getBreadcrumb(
          pathname,
          isPilotPathAllowed('/admin', pilot) &&
            (role === null || isPathAllowedForRole('/admin', role, sessionKind))
        )
  const [openSubmenus, setOpenSubmenus] = React.useState<
    Record<string, boolean>
  >(() =>
    Object.fromEntries(
      getNavigation(pilot)
        .filter((item) =>
          item.submenu?.some((sub) =>
            isNavItemActive(pathname, sub.href, navigation)
          )
        )
        .map((item) => [item.label, true])
    )
  )

  // Auch beim Drehen ins Querformat die modale Schublade schließen.
  React.useEffect(() => {
    setMobileOpen(false)
  }, [pathname, isDesktop])

  const handleSubmenuToggle = (label: string) => {
    setOpenSubmenus((prev) => ({
      ...prev,
      [label]: !prev[label],
    }))
  }

  const renderNavItem = (item: NavItem, closeDrawer?: () => void) => {
    const icon = item.icon ? iconMap[item.icon] : <TodayIcon />

    // Handle items with submenus
    if (item.submenu) {
      const isSubmenuOpen = openSubmenus[item.label] || false
      const hasActiveChild = item.submenu.some((subItem) =>
        isNavItemActive(pathname, subItem.href, navigation)
      )

      return (
        <React.Fragment key={item.label}>
          <ListItem disablePadding>
            <ListItemButton
              dense
              onClick={() => handleSubmenuToggle(item.label)}
              aria-expanded={isSubmenuOpen}
              sx={{
                ...navItemSx,
                backgroundColor: hasActiveChild
                  ? 'action.selected'
                  : 'transparent',
              }}
            >
              <ListItemIcon>{icon}</ListItemIcon>
              <ListItemText
                primary={item.label}
                secondary={item.description}
                {...navTextProps}
              />
              {isSubmenuOpen ? <ExpandLess /> : <ExpandMore />}
            </ListItemButton>
          </ListItem>
          <List
            component="div"
            disablePadding
            sx={{ display: isSubmenuOpen ? 'block' : 'none' }}
          >
            {item.submenu.map((subItem) => {
              if (!subItem.href) return null
              const isActive = isNavItemActive(
                pathname,
                subItem.href,
                navigation
              )
              const subIcon = subItem.icon ? iconMap[subItem.icon] : null

              return (
                <ListItem key={subItem.href} disablePadding>
                  <ListItemButton
                    dense
                    component={Link}
                    href={subItem.href}
                    onClick={closeDrawer}
                    selected={isActive}
                    aria-current={isActive ? 'page' : undefined}
                    title={subItem.description}
                    sx={{ ...navItemSx, pl: 4 }}
                  >
                    {subIcon && <ListItemIcon>{subIcon}</ListItemIcon>}
                    <ListItemText
                      primary={subItem.label}
                      secondary={subItem.description}
                      {...navTextProps}
                    />
                  </ListItemButton>
                </ListItem>
              )
            })}
          </List>
        </React.Fragment>
      )
    }

    // Handle external links
    if (item.external) {
      return (
        <ListItem key={item.href} disablePadding>
          <ListItemButton
            dense
            component="a"
            href={item.href}
            onClick={closeDrawer}
            target="_blank"
            rel="noopener noreferrer"
            title={item.description}
            sx={navItemSx}
          >
            <ListItemIcon>{icon}</ListItemIcon>
            <ListItemText
              primary={item.label}
              secondary={item.description}
              {...navTextProps}
            />
          </ListItemButton>
        </ListItem>
      )
    }

    // Handle regular items
    if (!item.href) return null
    const isActive = isNavItemActive(pathname, item.href, navigation)
    return (
      <ListItem key={item.href} disablePadding>
        <ListItemButton
          dense
          component={Link}
          href={item.href}
          onClick={closeDrawer}
          selected={isActive}
          aria-current={isActive ? 'page' : undefined}
          title={item.description}
          sx={navItemSx}
        >
          <ListItemIcon>{icon}</ListItemIcon>
          <ListItemText
            primary={item.label}
            secondary={item.description}
            {...navTextProps}
          />
        </ListItemButton>
      </ListItem>
    )
  }

  const renderDrawer = (surface: 'mobil' | 'desktop') => (
    <Box component="nav" aria-label="Hauptnavigation">
      <Toolbar>
        <Typography variant="h6" noWrap component="div">
          Bäckerei Heusser
        </Typography>
      </Toolbar>
      <Divider />
      <Box sx={{ py: 0.5 }}>
        {NAV_GROUPS.map(({ id, heading }) => {
          const items = navigation.filter((item) => item.group === id)
          if (items.length === 0) {
            return id === 'buero' && role === 'inhaber' && isStation ? (
              <Typography
                key={id}
                component="p"
                variant="caption"
                color="text.secondary"
                sx={{ mx: 1.5, my: 0.5, fontSize: '0.6875rem' }}
              >
                Büro sowie Benutzer & Stationen sind nur mit persönlicher
                Anmeldung verfügbar.
              </Typography>
            ) : null
          }

          const headingId = `navigation-${surface}-${id}`
          return (
            <React.Fragment key={id}>
              {id === 'konto' && <Divider sx={{ my: 0.5 }} />}
              {heading && (
                <ListSubheader
                  component="div"
                  id={headingId}
                  disableSticky
                  sx={{
                    typography: 'overline',
                    lineHeight: '22px',
                    px: 3,
                    color: 'text.secondary',
                  }}
                >
                  {heading}
                </ListSubheader>
              )}
              <List
                disablePadding
                aria-labelledby={heading ? headingId : undefined}
              >
                {items.map((item) =>
                  renderNavItem(
                    item,
                    surface === 'mobil' ? () => setMobileOpen(false) : undefined
                  )
                )}
              </List>
            </React.Fragment>
          )
        })}
      </Box>
    </Box>
  )

  return (
    <Box
      sx={{
        display: 'flex',
        // Gemeinsamer Abstand für Seiteninhalt, Speichern-Leisten, Meldungen und Mikrofon.
        '--admin-bottom-nav-offset': {
          xs: role ? `calc(${bottomNavHeight} + ${safeAreaBottom})` : '0px',
          md: '0px',
        },
        '@media print': { '--admin-bottom-nav-offset': '0px' },
        [bottomSnackbarSelector]: {
          // Zum unteren Standardabstand von MUI kommt die Schnellnavigation.
          bottom: {
            xs: 'calc(8px + var(--admin-bottom-nav-offset))',
            sm: 'calc(24px + var(--admin-bottom-nav-offset))',
          },
        },
      }}
    >
      {/* Sprunglink (Review r2): sonst führt Tab am PC erst durch Abmelden
          und 15 Navigationseinträge, bevor die Seite kommt. Unsichtbar, bis
          er den Fokus hat. */}
      <Box
        component="a"
        href={`#${MAIN_CONTENT_ID}`}
        data-testid="skip-link"
        sx={{
          position: 'fixed',
          top: 8,
          left: 8,
          zIndex: (theme: Theme) => theme.zIndex.tooltip + 1,
          px: 2,
          py: 1.5,
          borderRadius: 1,
          bgcolor: 'background.paper',
          color: 'text.primary',
          boxShadow: 8,
          fontWeight: 600,
          transform: 'translateY(-200%)',
          // ohne Übergang (global.css blendet `transform` bei :focus über
          // 0,2 s): der Link stünde sonst kurz halb unter der AppBar
          transition: 'none',
          '&:focus': {
            transform: 'none',
            transition: 'none',
            // derselbe Ring wie an Knöpfen (lib/muiTheme.ts), nicht das
            // Magenta aus global.css
            outline: '2px solid',
            outlineColor: (theme: Theme) =>
              FOCUS_RING_COLOR[theme.palette.mode],
            outlineOffset: 2,
          },
          '&::after': { display: 'none' },
          '@media print': { display: 'none' },
        }}
      >
        Zum Inhalt springen
      </Box>
      {/* App Bar */}
      <AppBar
        position="fixed"
        sx={{
          width: { md: `calc(100% - ${drawerWidth}px)` },
          ml: { md: `${drawerWidth}px` },
          ...PRINT_HIDDEN,
        }}
      >
        <Toolbar>
          <Typography variant="h6" noWrap component="div" sx={{ flexGrow: 1 }}>
            Verwaltung
          </Typography>
          {/* Auf Handys ist das Kennzeichen ausgeblendet. Titel und Name
              können sich den Platz neben „Abmelden“ teilen. */}
          {pilot ? (
            <Typography
              variant="body2"
              color="inherit"
              sx={{ ...statusLabelSx, display: { xs: 'none', sm: 'block' } }}
            >
              Pilotbetrieb
            </Typography>
          ) : (
            process.env.NODE_ENV !== 'production' && (
              <Typography
                variant="body2"
                color="inherit"
                sx={{ ...statusLabelSx, display: { xs: 'none', sm: 'block' } }}
              >
                Entwicklung
              </Typography>
            )
          )}
          {user && (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: { xs: 0.5, sm: 1.5 },
                ml: { xs: 1, sm: 2 },
                minWidth: 0,
                maxWidth: { xs: '65%', sm: '50%' },
              }}
            >
              <Box
                sx={{
                  textAlign: 'right',
                  minWidth: 0,
                }}
              >
                <Typography
                  variant="body2"
                  color="inherit"
                  noWrap
                  data-testid="session-user"
                >
                  {user.displayName}
                </Typography>
                <Typography
                  variant="caption"
                  color="inherit"
                  noWrap
                  sx={{ display: 'block' }}
                >
                  {ROLE_LABELS[user.role]}
                  {isStation ? ' · Station' : ''}
                </Typography>
              </Box>
              {/* Auf einer Station groß und gefüllt: wer fertig ist, tippt
                  hier und das Tablet steht wieder bei den Namenskacheln. */}
              <LogoutButton
                color="inherit"
                variant={isStation ? 'outlined' : 'text'}
                size={isStation ? 'large' : 'medium'}
                sx={{ flexShrink: 0 }}
              />
            </Box>
          )}
        </Toolbar>
      </AppBar>

      {/* Navigation Drawer */}
      <Box
        sx={{
          width: { md: drawerWidth },
          flexShrink: { md: 0 },
          ...PRINT_HIDDEN,
        }}
      >
        {/* Mobile drawer */}
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          ModalProps={{
            keepMounted: true, // Better open performance on mobile
          }}
          PaperProps={{ id: MOBILE_NAV_ID }}
          sx={{
            display: { xs: 'block', md: 'none' },
            ...PRINT_HIDDEN,
            '& .MuiDrawer-paper': {
              boxSizing: 'border-box',
              width: drawerWidth,
            },
          }}
        >
          {renderDrawer('mobil')}
        </Drawer>

        {/* Desktop drawer */}
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: 'none', md: 'block' },
            '& .MuiDrawer-paper': {
              boxSizing: 'border-box',
              width: drawerWidth,
            },
          }}
          open
        >
          {renderDrawer('desktop')}
        </Drawer>
      </Box>

      {/* Main content */}
      <Box
        component="main"
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
        sx={(theme) => ({
          // Ziel des Sprunglinks: kein Fokusrahmen um die ganze Seite
          '&:focus': { outline: 'none' },
          flexGrow: 1,
          // Der einzige Seitenrand (Gutter) der App: 16 px am Handy, 24 px ab
          // Tablet. Seiten (PageLayout) geben keinen eigenen dazu.
          px: { xs: 2, sm: 3 },
          pt: { xs: 2, sm: 3 },
          pb: {
            xs: `calc(${theme.spacing(2)} + var(--admin-bottom-nav-offset))`,
            sm: `calc(${theme.spacing(3)} + var(--admin-bottom-nav-offset))`,
          },
          minWidth: 0,
          width: { xs: '100%', md: `calc(100% - ${drawerWidth}px)` },
          // `clip`, nicht `hidden`: `overflow-x: hidden` macht <main> zum
          // Scroll-Container (overflow-y wird `auto`), ohne dass <main> selbst
          // scrollt - jedes `position: sticky` darunter (Speichern-Leisten,
          // Tabellenköpfe) klebte dann nie. `clip` schneidet nur ab.
          overflowX: 'clip',
          // Druck jeder Seite (Review r2): ohne AppBar und Seitenleiste
          // steht der Inhalt ab dem oberen Rand über die ganze Breite.
          // Seiten mit eigener Druckansicht setzen dasselbe noch einmal.
          '@media print': {
            p: 0,
            width: '100%',
            overflow: 'visible',
          },
        })}
      >
        <Toolbar sx={PRINT_HIDDEN} />

        {/* Pfad - leise über dem Seitentitel, im Druck ausgeblendet. Am
            Handy weg: dort stehen Rücklink und h1 schon untereinander, der
            Pfad schob den Inhalt nur weiter nach unten (Review r1). */}
        {breadcrumb.length > 0 && (
          <Box
            data-testid="breadcrumb"
            sx={{
              mb: 1,
              display: { xs: 'none', sm: 'block' },
              '@media print': { display: 'none' },
            }}
          >
            <Typography
              variant="body2"
              color="text.secondary"
              noWrap
              aria-label="Pfad"
              sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}
            >
              {breadcrumb.join(' › ')}
            </Typography>
          </Box>
        )}

        {blocked ? (
          <PilotUnavailable />
        ) : forbidden && role ? (
          <NoAccess
            roleLabel={ROLE_LABELS[role]}
            startPath={startPathForRole(role)}
            reason={
              sessionKind === 'station' && isPathAllowedForRole(pathname, role)
                ? STATION_NO_ACCESS_REASON
                : undefined
            }
          />
        ) : (
          children
        )}
      </Box>

      {role && (
        <Paper
          elevation={8}
          square
          sx={{
            display: { xs: 'block', md: 'none' },
            position: 'fixed',
            inset: 'auto 0 0',
            pb: safeAreaBottom,
            zIndex: (theme) => theme.zIndex.appBar,
            ...PRINT_HIDDEN,
          }}
        >
          <BottomNavigation
            component="nav"
            aria-label="Schnellnavigation"
            showLabels
            value={activeBottomHref ?? false}
            sx={{ height: bottomNavHeight, bgcolor: 'transparent' }}
          >
            {bottomItems.map(({ href, label, icon }) => (
              <BottomNavigationAction
                key={href}
                component={Link}
                href={href}
                value={href}
                label={label}
                icon={icon ? iconMap[icon] : undefined}
                aria-current={href === activeBottomHref ? 'page' : undefined}
                sx={bottomNavActionSx}
              />
            ))}
            <BottomNavigationAction
              value="menue"
              label="Menü"
              icon={<MenuIcon />}
              onClick={() => setMobileOpen(true)}
              aria-controls={MOBILE_NAV_ID}
              aria-expanded={mobileOpen}
              sx={bottomNavActionSx}
            />
          </BottomNavigation>
        </Paper>
      )}
    </Box>
  )
}
