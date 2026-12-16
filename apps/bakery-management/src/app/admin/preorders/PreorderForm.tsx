'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import {
  Add as PlusIcon,
  Close as RemoveIcon,
  Remove as MinusIcon,
  Search as SearchIcon,
} from '@mui/icons-material'
import QuantityPad, {
  nextQuantity,
} from '../../../components/preorders/QuantityPad'
import {
  LoadingState,
  PageSection,
  SECTION_GAP,
} from '../../../components/layout'
import {
  changePreorderStatus,
  createPreorder,
  fetchCatalogue,
  fetchPickupPointInfo,
  fetchPreorderVariants,
  isPreorderConflict,
  listPreorders,
  preorderErrorCode,
  preorderErrorMessage,
  requestFailureKind,
  requestIdChangedTarget,
  updatePreorder,
  type EarlierPreorderRef,
  type RequestFailureKind,
} from '../../../lib/preordersApi'
import {
  clearPreorderDraft,
  clearPreorderEditDraft,
  draftHasContent,
  draftMayHaveArrived,
  draftOutcomeAfter,
  newRequestId,
  readPreorderDraft,
  readPreorderEditDraft,
  savePreorderDraft,
  savePreorderEditDraft,
  type PreorderDraft,
  type PreorderDraftFields,
} from '../../../lib/preorderDraft'
import { useOptionalSession } from '../../../lib/session'
import { buildPrefill, type PrefillSource } from '../../../lib/eingangPrefill'
import { getInboxEntry, listInbox } from '../../../lib/eingangApi'
import { readOrderMessage } from '../../../lib/orderMessage'
import {
  CHANNEL_LABELS,
  ENTRY_CHANNELS,
  JS_WEEKDAY_LABELS,
  MAX_ITEMS,
  MAX_QTY_PER_ITEM,
  formatCurrency,
  formatDateWithWeekday,
  formatShortDate,
  closedPickupDay,
  formatClosedDay,
  isBusinessDate,
  jsWeekdayOf,
  nextProductionDate,
  nextProductionDates,
  pickupPointDates,
  skippedPickupDays,
  preorderPatch,
  shiftDate,
  toBusinessDate,
  variantLabel,
  type CatalogueProduct,
  type PickupDays,
  type PickupPoint,
  type Preorder,
  type PreorderChannel,
  type PreorderInput,
} from '../../../lib/preordersTypes'
import {
  frequentProducts,
  quickProducts,
  readRecentProducts,
  rememberRecentProducts,
  searchProducts,
} from '../../../lib/productSearch'

/** Zuletzt gewählter Bestellweg auf diesem Gerät (nur Bequemlichkeit). */
export const CHANNEL_STORAGE_KEY = 'bakery-management-preorder-channel'
const DEFAULT_CHANNEL: PreorderChannel = 'telefon'

/** Wie weit „häufig vorbestellt“ zurückschaut. */
const FREQUENT_DAYS = 28
/** Nachladen, solange Sortiment/Sammelstellen fehlen (W4-Verifikation r5). */
export const LOAD_RETRY_MS = 15_000

interface DraftLine {
  key: string
  productId: string
  name: string
  variant: string
  unit: string
  unitPrice: number
  quantity: number
}

interface Pending {
  product: CatalogueProduct
  variant: string
  qty: string
  /** Die erste Ziffer ersetzt die vorbelegte 1. */
  fresh: boolean
}

function lineKey(productId: string, variant: string): string {
  return `${productId}|${variant}`
}

function roundCents(value: number): number {
  return Math.round(value * 100) / 100
}

function formatClock(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`
}

function readChannel(): PreorderChannel {
  try {
    const stored = window.localStorage.getItem(CHANNEL_STORAGE_KEY)
    return ENTRY_CHANNELS.includes(stored as PreorderChannel)
      ? (stored as PreorderChannel)
      : DEFAULT_CHANNEL
  } catch {
    return DEFAULT_CHANNEL
  }
}

function rememberChannel(channel: PreorderChannel): void {
  if (!ENTRY_CHANNELS.includes(channel)) return
  try {
    window.localStorage.setItem(CHANNEL_STORAGE_KEY, channel)
  } catch {
    // nur Bequemlichkeit
  }
}

/** Touch-Chip: mindestens 44 px hoch. */
/**
 * Eine Chip-Gruppe (`role="radiogroup"`) ist **ein** Tab-Halt: nur die
 * gewählte Chip (sonst die erste) ist per Tab erreichbar, die Pfeiltasten
 * wählen die nächste bzw. vorige - wie bei echten Radio-Knöpfen. Vorher war
 * jede Chip ein eigener Halt, 12 Halte bis zum Abholtag (UI-Runde 2).
 */
export function radioTabIndex(
  checked: boolean,
  isFirst: boolean,
  anyChecked: boolean
): number {
  return checked || (!anyChecked && isFirst) ? 0 : -1
}

const RADIO_STEPS: Record<string, number> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
}

function radioGroupKeyDown(event: React.KeyboardEvent<HTMLElement>): void {
  const step = RADIO_STEPS[event.key]
  if (!step) return
  const radios = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')
  )
  const index = radios.indexOf(document.activeElement as HTMLElement)
  if (index < 0) return
  event.preventDefault()
  const next = radios[(index + step + radios.length) % radios.length]
  next.focus()
  next.click()
}

const chipSx = {
  minHeight: 44,
  fontSize: '0.95rem',
  borderRadius: 22,
  '& .MuiChip-label': { px: 1.75 },
} as const

/**
 * Sorten-Chips: Fokus als abgesetzter Ring, nicht als Flächenfarbe. MUI
 * färbt einen fokussierten Outlined-Chip grau ein - im Dunkelmodus sah die
 * erste Sorte (die nach der Produktwahl den Fokus bekommt) dann schon
 * gewählt aus, obwohl „Hinzufügen“ noch gesperrt war.
 */
const variantChipSx = {
  ...chipSx,
  '&.Mui-focusVisible, &:focus-visible': {
    outline: '3px solid',
    outlineColor: 'secondary.main',
    outlineOffset: '2px',
  },
  '&.MuiChip-outlined.Mui-focusVisible': { backgroundColor: 'transparent' },
} as const

/** Ein Block der Maske - derselbe Abschnitt wie auf jeder Seite (Layout-Kit). */
function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return <PageSection title={title}>{children}</PageSection>
}

export interface PreorderFormProps {
  /** Gesetzt: Bearbeiten (PATCH), sonst Erfassen (POST). */
  preorder?: Preorder
  onSaved: (preorder: Preorder) => void
  onCancel?: () => void
  /**
   * Beim Bearbeiten: der Server lehnt ab, weil die Bestellung seit dem Laden
   * an anderer Stelle geändert wurde (409 `stale_preorder`). Die Seite lädt
   * dann neu; ohne Handler steht die Meldung in der Maske.
   */
  onConflict?: (message: string, lost?: Partial<PreorderInput>) => void
  /** Vorbelegter Abholtag (z. B. aus der Tagesübersicht). */
  initialDate?: string
  /** Vorbelegte Sammelstelle. */
  initialPickupPointId?: string
  /**
   * TASK-093: eine gelesene WhatsApp-Bestellung (aus dem Eingang). Die Maske
   * wird damit vorbelegt; gespeichert wird erst mit „Speichern“.
   */
  source?: PrefillSource
}

/** Die Maskenfelder einer gespeicherten Bestellung (Ausgangsstand beim Bearbeiten). */
function fieldsOf(preorder: Preorder): PreorderDraftFields {
  return {
    customerName: preorder.customerName ?? '',
    customerPhone: preorder.customerPhone ?? '',
    channel: preorder.channel,
    pickupPointId: preorder.pickupPointId ?? '',
    pickupDate: preorder.pickupDate,
    pickupTime: preorder.pickupTime ?? '',
    paid: preorder.paid,
    externalPayment: preorder.externalPayment ?? false,
    note: preorder.note ?? '',
    lines: preorder.items.map((item) => ({
      key: lineKey(item.productId, item.variant),
      productId: item.productId,
      name: item.name,
      variant: item.variant,
      unit: item.unit,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
    })),
  }
}

/**
 * Die Vorbestell-Maske (P1): schnell, per Touch und per Tastatur.
 *
 * Ablauf am Telefon: Name ↵ Telefon ↵ Produkt tippen ↵ Menge ↵ … Strg+↵.
 * Auf dem Tablet: Schnellknöpfe, Sorten-Chips, Ziffernblock. Preise sind eine
 * Vorschau aus dem Sortiment; festgehalten (Snapshot) wird beim Speichern auf
 * dem Server. Geprüft wird dort ebenfalls (`delivery-preorders.core.js`) -
 * die Maske prüft nur vor, damit niemand auf eine Fehlermeldung warten muss.
 */
export default function PreorderForm({
  preorder,
  onSaved,
  onCancel,
  onConflict,
  initialDate,
  initialPickupPointId,
  source,
}: PreorderFormProps) {
  const editing = Boolean(preorder)
  const sessionUserId = useOptionalSession()?.user?.id ?? null

  const [catalogue, setCatalogue] = useState<CatalogueProduct[]>([])
  const [points, setPoints] = useState<PickupPoint[]>([])
  // Gesperrte Abholtage vom Server (Z14); `null` = nur der Ruhetag.
  const [pickupDays, setPickupDays] = useState<PickupDays | null>(null)
  const [variants, setVariants] = useState<Record<string, string[]>>({})
  const [frequent, setFrequent] = useState<CatalogueProduct[]>([])
  const [recentIds, setRecentIds] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  // Erst im Browser aus der Uhr - sonst bricht die Hydration.
  const [today, setToday] = useState('')

  const [customerName, setCustomerName] = useState(preorder?.customerName ?? '')
  const [customerPhone, setCustomerPhone] = useState(
    preorder?.customerPhone ?? ''
  )
  const [channel, setChannel] = useState<PreorderChannel>(
    preorder?.channel ?? DEFAULT_CHANNEL
  )
  const [pickupPointId, setPickupPointId] = useState(
    preorder ? preorder.pickupPointId ?? '' : initialPickupPointId ?? ''
  )
  const [pickupDate, setPickupDate] = useState(
    preorder?.pickupDate ?? (isBusinessDate(initialDate) ? initialDate : '')
  )
  const [pickupTime, setPickupTime] = useState(preorder?.pickupTime ?? '')
  const [paid, setPaid] = useState(preorder?.paid ?? false)
  const [externalPayment, setExternalPayment] = useState(
    preorder?.externalPayment ?? false
  )
  const [note, setNote] = useState(preorder?.note ?? '')
  const [lines, setLines] = useState<DraftLine[]>(
    () =>
      preorder?.items.map((item) => ({
        key: lineKey(item.productId, item.variant),
        productId: item.productId,
        name: item.name,
        variant: item.variant,
        unit: item.unit,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
      })) ?? []
  )

  // TASK-093: Herkunft der Vorbelegung (Eingang oder eingefügter Text).
  const [inboxId, setInboxId] = useState<number | null>(source?.inboxId ?? null)
  const [hints, setHints] = useState<string[]>([])
  const [rawText, setRawText] = useState('')
  // TASK-095: Vorschlag der KI - Originaltext und Verlauf bleiben sichtbar
  const [kiSource, setKiSource] = useState<{
    kontext: Array<{ text: string; receivedAt: string }>
  } | null>(null)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [pasteError, setPasteError] = useState<string | null>(null)
  const sourceAppliedRef = useRef(false)
  // Bestell-Nr. des verknüpften Eintrags (erkennt dieselbe Bestellung beim Einfügen).
  const [inboxReference, setInboxReference] = useState<string | null>(
    source?.reference || null
  )
  // Ein angefangener Entwurf würde ersetzt: erst fragen (Eingang öffnen oder
  // Text einfügen). `source`: der Eingang wartet, `paste`: der Text wartet.
  const [replaceAsk, setReplaceAsk] = useState<'source' | 'paste' | null>(null)
  const heldDraftRef = useRef<PreorderDraft | null>(null)
  const pastedRef = useRef<PrefillSource | null>(null)
  const [keptNotice, setKeptNotice] = useState(false)
  // Der verknüpfte Eintrag ist schon erledigt (anderswo übernommen/verworfen).
  const [inboxGone, setInboxGone] = useState(false)
  const [linkNotice, setLinkNotice] = useState<string | null>(null)
  const dropInboxRef = useRef(false)

  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(0)
  const [pending, setPending] = useState<Pending | null>(null)
  // Das Suchfeld steht erst nach dem Rendern wieder da (statt der Menge) -
  // Fokus deshalb per Effekt, nicht direkt nach `setPending(null)`.
  const [focusSearch, setFocusSearch] = useState(0)
  useEffect(() => {
    if (focusSearch > 0) searchRef.current?.focus()
  }, [focusSearch])

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // W4-Verifikation Runde 5: der erste, unklare Versuch hat die Bestellung
  // schon angelegt, die Maske wurde danach geändert - nichts ist gespeichert,
  // die Verkäuferin entscheidet: in die Bestellung übernehmen oder neu.
  const [earlier, setEarlier] = useState<EarlierPreorderRef | null>(null)
  const [showErrors, setShowErrors] = useState(false)

  // W4-Verifikation Runde 4: Entwurf (nur Erfassen) und Kennung des
  // Speicherns - siehe `lib/preorderDraft.ts`. Dazu der Ausgang der Versuche
  // mit dieser Kennung (`refused` = sicher nicht angelegt).
  const requestIdRef = useRef<string | null>(null)
  const outcomeRef = useRef<RequestFailureKind | null>(null)
  // W4-Verifikation Runde 6: auch Änderungen an einer gespeicherten
  // Bestellung überstehen das Ende der Sitzung - mit der Version, auf der
  // sie beruhen (`baseVersionRef`), damit nichts still überschrieben wird.
  const baseVersionRef = useRef<string | null>(preorder?.updatedAt ?? null)
  const [draftReady, setDraftReady] = useState(false)
  const [restoredAt, setRestoredAt] = useState<string | null>(null)
  // Was der wiederhergestellte Entwurf über das Speichern weiß: nichts
  // versucht, Versuch abgelehnt (sicher nicht angelegt) oder unklar.
  const [restoredAttempt, setRestoredAttempt] = useState<
    'none' | 'refused' | 'unclear'
  >('none')
  const draftFields: PreorderDraftFields = {
    customerName,
    customerPhone,
    channel,
    pickupPointId,
    pickupDate,
    pickupTime,
    paid,
    externalPayment,
    note,
    lines,
    ...(inboxId ? { inboxId, inboxReference } : {}),
  }
  const draftFieldsRef = useRef(draftFields)
  draftFieldsRef.current = draftFields

  const nameRef = useRef<HTMLInputElement>(null)
  const phoneRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const dateRef = useRef<HTMLInputElement>(null)
  const qtyRef = useRef<HTMLInputElement>(null)
  const firstVariantRef = useRef<HTMLDivElement>(null)

  /* ---------------------------------------------------------------- *
   * Laden: Sortiment, Sammelstellen, Sorten; „häufig“ nebenher
   * ---------------------------------------------------------------- */
  const activeRef = useRef(true)
  const loadingDataRef = useRef(false)
  const loadData = useCallback(() => {
    // Erst „aktiv“, dann die Sperre: ein zweites Einhängen (Strict Mode)
    // übernimmt so das noch laufende Laden.
    activeRef.current = true
    if (loadingDataRef.current) return
    loadingDataRef.current = true
    Promise.all([
      fetchCatalogue(),
      fetchPickupPointInfo(),
      fetchPreorderVariants(),
    ])
      .then(([products, pointInfo, variantInfo]) => {
        if (!activeRef.current) return
        setCatalogue(products)
        setPoints(pointInfo.points)
        setPickupDays(pointInfo.pickupDays)
        setVariants(variantInfo.products)
        setLoadError(null)
        // „Häufig“ ist Beiwerk: scheitert es, fehlen nur die Knöpfe.
        if (!preorder) {
          listPreorders({
            from: shiftDate(toBusinessDate(new Date()), -FREQUENT_DAYS),
          })
            .then((list) => {
              if (activeRef.current) {
                setFrequent(frequentProducts(list, products))
              }
            })
            .catch(() => undefined)
        }
      })
      .catch((err) => {
        if (activeRef.current) {
          setLoadError(
            preorderErrorMessage(
              err,
              'Sortiment und Sammelstellen konnten nicht geladen werden.'
            )
          )
        }
      })
      .finally(() => {
        loadingDataRef.current = false
        if (activeRef.current) setLoading(false)
      })
  }, [preorder])

  /** Einen gespeicherten Entwurf in die Maske legen. */
  const restoreDraft = (draft: PreorderDraft) => {
    setCustomerName(draft.customerName)
    setCustomerPhone(draft.customerPhone)
    setChannel(draft.channel)
    setPickupPointId(draft.pickupPointId)
    setPickupDate(draft.pickupDate)
    setPickupTime(draft.pickupTime)
    setPaid(draft.paid)
    setExternalPayment(draft.externalPayment ?? false)
    setNote(draft.note)
    setLines(draft.lines)
    setInboxId(draft.inboxId ?? null)
    setInboxReference(draft.inboxReference ?? null)
    requestIdRef.current = draft.requestId
    outcomeRef.current = draft.outcome ?? null
    setRestoredAt(draft.savedAt)
    setRestoredAttempt(
      !draft.requestId
        ? 'none'
        : draftMayHaveArrived(draft)
        ? 'unclear'
        : 'refused'
    )
    // Ein Eintrag, der inzwischen erledigt ist, verwaist den Entwurf: die
    // Verknüpfung fällt weg, statt beim Speichern für immer zu scheitern.
    if (draft.inboxId) {
      const id = draft.inboxId
      void getInboxEntry(id)
        .then((entry) => {
          if (!activeRef.current || entry.status === 'neu') return
          setInboxId((current) => (current === id ? null : current))
          setLinkNotice(
            'Die WhatsApp-Bestellung ist im Eingang schon erledigt (übernommen oder verworfen). Die Verknüpfung ist gelöst - gespeichert wird nur diese Vorbestellung.'
          )
        })
        .catch(() => undefined)
    }
  }

  useEffect(() => {
    const now = toBusinessDate(new Date())
    setToday(now)
    setRecentIds(readRecentProducts())
    if (!preorder) {
      setChannel(initialPickupPointId ? 'sammelstelle' : readChannel())
      // Ein nicht gespeicherter Entwurf desselben Benutzers (Sitzung
      // abgelaufen, Seite neu geladen) kommt zurück.
      // Mit einer Vorbelegung (Eingang) gilt sie, nicht der alte Entwurf.
      const draft = readPreorderDraft(sessionUserId)
      if (source && draft && draftHasContent(draft)) {
        // Der Eingang würde den angefangenen Entwurf ersetzen: erst fragen.
        // Bis dahin speichert die Maske nichts (draftReady bleibt aus).
        heldDraftRef.current = draft
        setReplaceAsk('source')
      } else {
        if (draft && !source) restoreDraft(draft)
        setDraftReady(true)
      }
    } else {
      const draft = readPreorderEditDraft(sessionUserId, preorder.id)
      if (draft) {
        const f = draft.fields
        setCustomerName(f.customerName)
        setCustomerPhone(f.customerPhone)
        setChannel(f.channel)
        setPickupPointId(f.pickupPointId)
        setPickupDate(f.pickupDate)
        setPickupTime(f.pickupTime)
        setPaid(f.paid)
        setExternalPayment(
          f.externalPayment ?? preorder.externalPayment ?? false
        )
        setNote(f.note)
        setLines(f.lines)
        baseVersionRef.current = draft.baseUpdatedAt
        setRestoredAt(draft.savedAt)
        setRestoredAttempt('none')
      }
      setDraftReady(true)
    }

    loadData()
    return () => {
      activeRef.current = false
    }
    // Einmal beim Öffnen - die Maske bleibt bis „Nächste Bestellung“ stehen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // War der Server beim Öffnen kurz weg (Neustart, Deploy, WLAN), lädt die
  // Maske nach - von selbst alle LOAD_RETRY_MS, sobald das WLAN zurück ist,
  // und mit „Erneut laden“. Die installierte App hat keinen Neu-laden-Knopf
  // (W4-Verifikation Runde 5). Die Eingaben bleiben dabei stehen.
  useEffect(() => {
    if (!loadError) return
    const retry = () => loadData()
    const timer = window.setInterval(retry, LOAD_RETRY_MS)
    window.addEventListener('online', retry)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', retry)
    }
  }, [loadError, loadData])

  // Jede Änderung landet im Entwurf - erst nach dem Wiederherstellen, sonst
  // überschriebe die leere Maske ihn.
  useEffect(() => {
    if (!draftReady) return
    if (preorder) {
      if (JSON.stringify(draftFields) === JSON.stringify(fieldsOf(preorder))) {
        clearPreorderEditDraft(sessionUserId, preorder.id)
      } else {
        savePreorderEditDraft(
          sessionUserId,
          preorder.id,
          baseVersionRef.current,
          draftFields
        )
      }
      return
    }
    savePreorderDraft(
      sessionUserId,
      draftFields,
      requestIdRef.current,
      outcomeRef.current
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    editing,
    draftReady,
    sessionUserId,
    customerName,
    customerPhone,
    channel,
    pickupPointId,
    pickupDate,
    pickupTime,
    paid,
    externalPayment,
    note,
    lines,
    inboxId,
  ])

  /**
   * Eine gelesene WhatsApp-Bestellung in die Maske legen: Kanal WhatsApp,
   * Name, Telefon, Abholung, zugeordnete Positionen. Der Rest steht als
   * Hinweis mit dem Originaltext darüber. Ersetzt die bisherigen Angaben.
   */
  const applySource = (src: PrefillSource) => {
    const fill = buildPrefill(src, catalogue, points)
    setCustomerName(fill.customerName)
    setCustomerPhone(fill.customerPhone)
    channelChosenRef.current = true
    // TASK-105: App-Bestellungen laufen unter „Online-Shop“ (kein neuer Kanal)
    setChannel(src.app ? 'shop' : 'whatsapp')
    setPickupPointId(fill.pickupPointId)
    setPickupDate(fill.pickupDate)
    setPickupTime(fill.pickupTime)
    setPaid(false)
    setExternalPayment(false)
    setNote(fill.note)
    setLines(fill.lines)
    setPending(null)
    setError(null)
    setEarlier(null)
    setShowErrors(false)
    setRestoredAt(null)
    setInboxId(src.inboxId ?? null)
    setInboxReference(src.inboxId ? src.reference || null : null)
    setInboxGone(false)
    setLinkNotice(null)
    setKeptNotice(false)
    setHints(fill.hints)
    setRawText(src.rawText)
    setKiSource(src.ki ? { kontext: src.kontext ?? [] } : null)
    // eine neue Bestellung: neue Kennung beim Speichern
    requestIdRef.current = null
    outcomeRef.current = null
  }

  // Einmal nach dem Laden (Sortiment und Sammelstellen werden gebraucht).
  useEffect(() => {
    if (!source || preorder || loading || sourceAppliedRef.current) return
    if (replaceAsk === 'source') return // erst die Rückfrage
    sourceAppliedRef.current = true
    applySource(source)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, replaceAsk])

  /** Rückfrage „Entwurf ersetzen?“ beantwortet. */
  const answerReplace = (replace: boolean) => {
    const kind = replaceAsk
    setReplaceAsk(null)
    if (kind === 'source') {
      const draft = heldDraftRef.current
      heldDraftRef.current = null
      if (!replace && draft) {
        // Der Entwurf bleibt; der Eintrag bleibt offen im Eingang.
        sourceAppliedRef.current = true
        restoreDraft(draft)
        setKeptNotice(true)
      }
      // Beim Ersetzen wendet der Effekt oben die Vorbelegung an.
      setDraftReady(true)
      return
    }
    const pasted = pastedRef.current
    pastedRef.current = null
    if (replace && pasted) {
      applySource(pasted)
      setPasteText('')
      setPasteOpen(false)
    }
  }

  const applyPaste = async () => {
    const order = readOrderMessage(pasteText, catalogue, variants)
    if (!order) {
      setPasteError(
        'Das ist keine Warenkorb-Nachricht der Website (es fehlen die Kopfzeile „Hallo, ich möchte vorbestellen“ und die Bestell-Nr.). Bitte die ganze Nachricht einfügen oder von Hand erfassen.'
      )
      return
    }
    setPasteError(null)
    const reference = order.reference ?? ''
    let linked: { inboxId?: number; phone: string | null } = { phone: null }
    let extra: string | null = null
    if (inboxId && inboxReference && inboxReference === reference) {
      // Dieselbe Bestellung wie der geöffnete Eintrag: die Verknüpfung bleibt.
      linked = { inboxId, phone: customerPhone.trim() || null }
    } else {
      // Liegt die Bestellung auch im Eingang? Dann verknüpfen, sonst entstünde
      // sie später ein zweites Mal (einfügen + speichern, dann „Übernehmen“).
      let open: Awaited<ReturnType<typeof listInbox>> = []
      try {
        open = await listInbox('neu')
      } catch {
        open = []
      }
      const hits = open.filter((entry) => entry.reference === reference)
      if (hits.length === 1) {
        linked = { inboxId: hits[0].id, phone: hits[0].phone }
        extra =
          'Diese Bestellung liegt auch im WhatsApp-Eingang - sie wird dort beim Speichern als übernommen markiert.'
      } else if (hits.length > 1) {
        extra =
          'Diese Bestell-Nr. liegt mehrfach im WhatsApp-Eingang (verschiedene Absender) - nicht verknüpft. Bitte im Eingang über „Übernehmen“ öffnen.'
      }
      if (inboxId && inboxReference && inboxReference !== reference) {
        extra = `${
          extra ? `${extra} ` : ''
        }Die Verknüpfung mit ${inboxReference} im WhatsApp-Eingang wurde gelöst: die eingefügte Nachricht ist eine andere Bestellung.`
      }
    }
    const next: PrefillSource = {
      ...(linked.inboxId ? { inboxId: linked.inboxId } : {}),
      order,
      reference,
      phone: linked.phone,
      rawText: pasteText,
    }
    const hasWork = draftHasContent(draftFieldsRef.current)
    if (hasWork) {
      pastedRef.current = withExtra(next, extra)
      setReplaceAsk('paste')
      return
    }
    applySource(withExtra(next, extra))
    setPasteText('')
    setPasteOpen(false)
  }

  /** Den Hinweis zum Eingang (verknüpft/gelöst) mit in die Hinweisliste legen. */
  const withExtra = (src: PrefillSource, extra: string | null): PrefillSource =>
    extra ? { ...src, notice: extra } : src

  const discardDraft = () => {
    if (preorder) {
      // Bearbeiten: zurück auf den gespeicherten Stand.
      clearPreorderEditDraft(sessionUserId, preorder.id)
      baseVersionRef.current = preorder.updatedAt
      const f = fieldsOf(preorder)
      setRestoredAt(null)
      setCustomerName(f.customerName)
      setCustomerPhone(f.customerPhone)
      setChannel(f.channel)
      setPickupPointId(f.pickupPointId)
      setPickupDate(f.pickupDate)
      setPickupTime(f.pickupTime)
      setPaid(f.paid)
      setExternalPayment(f.externalPayment ?? false)
      setNote(f.note)
      setLines(f.lines)
      setPending(null)
      setError(null)
      setShowErrors(false)
      return
    }
    clearPreorderDraft(sessionUserId)
    requestIdRef.current = null
    outcomeRef.current = null
    setInboxId(null)
    setHints([])
    setRawText('')
    setRestoredAt(null)
    setEarlier(null)
    setCustomerName('')
    setCustomerPhone('')
    setPickupPointId(initialPickupPointId ?? '')
    setChannel(initialPickupPointId ? 'sammelstelle' : readChannel())
    setPickupDate(
      openInitialDate(points.find((p) => p.id === initialPickupPointId) ?? null)
    )
    setPickupTime('')
    setPaid(false)
    setExternalPayment(false)
    setNote('')
    setLines([])
    setPending(null)
    setError(null)
    setShowErrors(false)
  }

  const point = useMemo(
    () => points.find((p) => p.id === pickupPointId) ?? null,
    [points, pickupPointId]
  )
  const activePoints = useMemo(
    () => points.filter((p) => p.active !== false || p.id === pickupPointId),
    [points, pickupPointId]
  )

  // „Sammelstelle“ ohne gefundene Stelle (veralteter Link) gibt es nicht.
  useEffect(() => {
    if (!loading && !point && channel === 'sammelstelle') {
      setChannel(readChannel())
    }
  }, [loading, point, channel])

  // Vorgabe-Abholtag, sobald Uhr und Sammelstellen bekannt sind.
  useEffect(() => {
    if (!today || pickupDate || loading) return
    // Eine Vorbelegung (WhatsApp) bestimmt den Tag selbst - ist er unlesbar,
    // bleibt er leer und die Maske fragt danach.
    if (sourceAppliedRef.current) return
    if (point) {
      const [first] = pickupPointDates(point, today, 1, pickupDays)
      if (first) setPickupDate(first)
    } else {
      const first = nextProductionDate(today, pickupDays)
      if (first) setPickupDate(first)
    }
  }, [today, pickupDate, point, loading, pickupDays])

  // Fokus: Name zuerst (Telefon: „Wer spricht?“).
  useEffect(() => {
    if (!editing && !loading) nameRef.current?.focus()
  }, [editing, loading])

  // Neues Produkt gewählt: Sorte zuerst, sonst gleich die Menge.
  const pendingId = pending?.product.productId
  useEffect(() => {
    if (!pendingId) return
    if ((variants[pendingId] ?? []).length > 0) firstVariantRef.current?.focus()
    else qtyRef.current?.focus()
  }, [pendingId, variants])

  /* ---------------------------------------------------------------- *
   * Abholung
   * ---------------------------------------------------------------- */
  const dateChoices = useMemo(() => {
    if (!today) return []
    return point
      ? pickupPointDates(point, today, 4, pickupDays)
      : nextProductionDates(today, 6, pickupDays)
  }, [today, point, pickupDays])
  // Schließtage, die in den Vorschlägen fehlen - der Hinweis sagt, warum.
  const skippedDays = useMemo(
    () =>
      skippedPickupDays(
        pickupDays,
        today,
        dateChoices[dateChoices.length - 1] ?? '',
        point
      ),
    [pickupDays, today, dateChoices, point]
  )

  /**
   * Warum der Abholtag am Ort `atPoint` nicht geht (Ruhetag, Schließtag laut
   * Kalender - Z14). Der schon gespeicherte Tag einer Bestellung ist am
   * gespeicherten Ort nie gesperrt: die API prüft nur einen neuen Tag, und
   * ein inzwischen geschlossener Tag darf beim Bearbeiten nicht still
   * verschwinden. Wechselt die Bestellung zwischen Sammelstelle und Laden,
   * ist der Tag dort neu und wird geprüft (Montag: im Laden Ruhetag).
   */
  const closedFor = (date: string, atPoint: boolean) =>
    preorder &&
    date === preorder.pickupDate &&
    atPoint === Boolean(preorder.pickupPointId)
      ? null
      : closedPickupDay(pickupDays, date, atPoint)

  /**
   * Der Tag aus dem Link (`?date=`, von Tagesübersicht oder Abholliste) ist
   * ein Vorschlag: ist er gesperrt, gilt der nächste freie Tag danach (bei
   * einer Sammelstelle ihr nächster Liefertag) - nicht vor morgen.
   */
  const openInitialDate = (atPoint: PickupPoint | null): string => {
    if (!isBusinessDate(initialDate)) return ''
    if (!today || !closedPickupDay(pickupDays, initialDate, Boolean(atPoint))) {
      return initialDate
    }
    const base = initialDate > today ? initialDate : today
    return (
      (atPoint
        ? pickupPointDates(atPoint, base, 1, pickupDays)[0]
        : nextProductionDate(base, pickupDays)) || initialDate
    )
  }
  // Einmal nach dem Laden: ein gesperrter Tag aus dem Link weicht aus. Ein
  // wiederhergestellter Entwurf mit anderem Tag bleibt, wie er ist.
  const initialDateCheckedRef = useRef(false)
  useEffect(() => {
    if (initialDateCheckedRef.current || preorder || !today || loading) return
    initialDateCheckedRef.current = true
    if (!isBusinessDate(initialDate) || pickupDate !== initialDate) return
    const open = openInitialDate(point)
    if (open !== pickupDate) setPickupDate(open)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, loading, pickupDate, point, pickupDays])

  // W4-verify r6: hat die Verkäuferin den Bestellweg schon angetippt
  // (Telefon, WhatsApp, Laden - so die Reihenfolge der Kurzanleitung), bleibt
  // er beim Wählen der Sammelstelle stehen; sonst stimmen die Zahlen je
  // Bestellweg nicht. Nur ohne eigene Wahl wird „Sammelstelle“ vorbelegt.
  const channelChosenRef = useRef(false)
  const chooseChannel = (value: PreorderChannel) => {
    channelChosenRef.current = true
    setChannel(value)
  }

  const choosePickup = (id: string) => {
    if (id === pickupPointId) return
    const next = points.find((p) => p.id === id) ?? null
    setPickupPointId(id)
    if (next) {
      if (!channelChosenRef.current || channel === 'shop') {
        setChannel('sammelstelle')
      }
      setPickupTime('')
      if (
        (jsWeekdayOf(pickupDate) !== next.weekday ||
          closedFor(pickupDate, true)) &&
        today
      ) {
        setPickupDate(pickupPointDates(next, today, 1, pickupDays)[0] ?? '')
      }
    } else {
      if (channel === 'sammelstelle') setChannel(readChannel())
      if (closedFor(pickupDate, false) && today) {
        setPickupDate(nextProductionDate(today, pickupDays))
      }
    }
  }

  const dateError = (() => {
    if (!isBusinessDate(pickupDate)) return 'Bitte einen Abholtag wählen.'
    if (point) {
      if (jsWeekdayOf(pickupDate) !== point.weekday) {
        return `${point.name} wird nur ${
          JS_WEEKDAY_LABELS[point.weekday] ?? 'am Liefertag'
        }s beliefert.`
      }
    }
    return closedFor(pickupDate, Boolean(point))?.message ?? null
  })()
  // Bearbeiten: der gespeicherte Tag ist inzwischen gesperrt - er bleibt
  // stehen, aber die Maske sagt es.
  const keptClosedDay =
    preorder && pickupDate === preorder.pickupDate && !dateError
      ? closedPickupDay(pickupDays, pickupDate, Boolean(point))
      : null
  const keptClosedHint = keptClosedDay
    ? `${
        keptClosedDay.code === 'ruhetag'
          ? 'Dieser Tag ist ein Ruhetag'
          : `An diesem Tag ist die Bäckerei geschlossen${
              keptClosedDay.reason ? ` (${keptClosedDay.reason})` : ''
            }`
      } - der Abholtag bleibt stehen, bis er geändert wird.`
    : null
  const datePast = Boolean(
    today && isBusinessDate(pickupDate) && pickupDate < today
  )
  /** Abholtag in der Vergangenheit, für den die Rückfrage bestätigt ist. */
  const [pastAck, setPastAck] = useState<string | null>(null)

  /* ---------------------------------------------------------------- *
   * Produkte, Sorten, Menge
   * ---------------------------------------------------------------- */
  const results = useMemo(
    () => (query.trim() ? searchProducts(catalogue, query, 8) : []),
    [catalogue, query]
  )
  const quick = useMemo(
    () => quickProducts(recentIds, frequent, catalogue, 8),
    [recentIds, frequent, catalogue]
  )

  const selectProduct = (product: CatalogueProduct) => {
    setPending({ product, variant: '', qty: '1', fresh: true })
    setQuery('')
    setHighlight(0)
    setError(null)
  }

  const pendingVariants = pending
    ? variants[pending.product.productId] ?? []
    : []
  const pendingQty = pending ? Number(pending.qty) : 0
  const needsVariant =
    pending !== null && pendingVariants.length > 0 && pending.variant === ''
  const canAdd =
    pending !== null &&
    Number.isInteger(pendingQty) &&
    pendingQty >= 1 &&
    !needsVariant

  const pressKey = useCallback((key: string) => {
    setPending((current) =>
      current
        ? {
            ...current,
            qty: nextQuantity(current.qty, key, current.fresh),
            fresh: false,
          }
        : current
    )
  }, [])

  const addPending = () => {
    if (!pending || !canAdd) return
    const key = lineKey(pending.product.productId, pending.variant)
    const existing = lines.find((line) => line.key === key)
    if (!existing && lines.length >= MAX_ITEMS) {
      setError(`Höchstens ${MAX_ITEMS} verschiedene Artikel je Bestellung.`)
      return
    }
    if (existing && existing.quantity + pendingQty > MAX_QTY_PER_ITEM) {
      setError(
        `Höchstens ${MAX_QTY_PER_ITEM} Stück je Artikel und Sorte - bitte die Menge prüfen.`
      )
      return
    }
    setLines((current) =>
      existing
        ? current.map((line) =>
            line.key === key
              ? { ...line, quantity: line.quantity + pendingQty }
              : line
          )
        : [
            ...current,
            {
              key,
              productId: pending.product.productId,
              name: pending.product.name,
              variant: pending.variant,
              unit: pending.product.unit,
              unitPrice: pending.product.price,
              quantity: pendingQty,
            },
          ]
    )
    setPending(null)
    setError(null)
    setFocusSearch((n) => n + 1)
  }

  const changeLine = (key: string, delta: number) => {
    setLines((current) =>
      current.map((line) =>
        line.key === key
          ? {
              ...line,
              quantity: Math.min(
                MAX_QTY_PER_ITEM,
                Math.max(1, line.quantity + delta)
              ),
            }
          : line
      )
    )
  }

  const removeLine = (key: string) =>
    setLines((current) => current.filter((line) => line.key !== key))

  // Bereits bezahlter Betrag einer bezahlten Bestellung (W4-Verifikation
  // Runde 2): ändert sich die Summe, sagt das Formular, was zu kassieren oder
  // zu erstatten ist - „bezahlt“ bleibt stehen, der Betrag nicht.
  const paidBefore = preorder?.paid
    ? preorder.paidAmount ?? preorder.total
    : null
  const total = roundCents(
    lines.reduce(
      (sum, line) => sum + roundCents(line.quantity * line.unitPrice),
      0
    )
  )

  /* ---------------------------------------------------------------- *
   * Speichern
   * ---------------------------------------------------------------- */
  const nameError = customerName.trim() ? null : 'Bitte den Namen eintragen.'
  const linesError =
    lines.length === 0 ? 'Bitte mindestens einen Artikel hinzufügen.' : null
  const valid = !nameError && !linesError && !dateError
  // Was zuerst fehlt, in der Reihenfolge der Maske: Name → Abholtag →
  // Artikel. Nach einem Speicherversuch steht es unten neben dem Knopf
  // (`role="alert"`) - am Handy lag der Hinweis bei den Artikeln außer Sicht.
  const firstInvalid = nameError ?? dateError ?? linesError
  const footerError = error ?? (showErrors ? firstInvalid : null)

  /** Fokus (und Blick) auf das erste ungültige Feld. */
  const focusFirstInvalid = () => {
    const target = nameError
      ? nameRef.current
      : dateError
      ? dateRef.current
      : pending
      ? firstVariantRef.current ?? qtyRef.current
      : searchRef.current
    if (!target) return
    // Mitte statt Rand: unten verdeckt sonst die Speicherleiste das Feld.
    target.scrollIntoView({ block: 'center', behavior: 'smooth' })
    target.focus({ preventScroll: true })
  }

  const submit = async () => {
    setShowErrors(true)
    // Eine alte Server-Meldung gilt nicht mehr, sobald neu gespeichert wird -
    // sonst stünde „Telefonnummer ungültig“ neben einem leeren Feld
    // (W4-Verifikation Runde 2).
    if (!saving) setError(null)
    if (saving) return
    if (!valid) {
      focusFirstInvalid()
      return
    }
    // Abholtag in der Vergangenheit (meist ein Tippfehler, 01.11. statt
    // 11.11.): die Bestellung fiele aus jeder Liste „ab heute“, aus
    // Abholliste und Backzettel. Deshalb erst nach Rückfrage speichern.
    if (
      datePast &&
      pastAck !== pickupDate &&
      (!preorder || preorder.pickupDate !== pickupDate)
    ) {
      setPastAck(pickupDate)
      setError(
        `Der Abholtag ${formatDateWithWeekday(
          pickupDate
        )} liegt in der Vergangenheit - die Bestellung erscheint dann in keiner Liste ab heute und auf keinem Backzettel. Bitte den Tag prüfen. Nur zum Nachtragen noch einmal „${
          preorder ? 'Änderungen speichern' : 'Vorbestellung speichern'
        }“ tippen.`
      )
      return
    }
    const input = currentInput()
    dropInboxRef.current = false
    let outcomeBefore: RequestFailureKind | null = null
    if (!preorder) {
      // Eine Kennung je Bestellung, über Wiederholungen gleich: kam die
      // Antwort des ersten Versuchs nicht an, liefert der zweite dieselbe
      // Bestellung statt einer zweiten (W4-Verifikation Runde 4). Wurde die
      // Maske inzwischen geändert, lehnt der Server ab (`request_id_changed`,
      // Runde 5) statt die alte Fassung als „gespeichert“ zu melden.
      if (!requestIdRef.current) {
        requestIdRef.current = newRequestId()
        // zu einer neuen Kennung gibt es sicher noch nichts
        outcomeRef.current = 'refused'
      }
      // Solange die Antwort aussteht, ist der Ausgang unklar.
      outcomeBefore = outcomeRef.current
      outcomeRef.current = null
      savePreorderDraft(
        sessionUserId,
        draftFieldsRef.current,
        requestIdRef.current,
        null
      )
      input.requestId = requestIdRef.current
    }
    setSaving(true)
    setError(null)
    setEarlier(null)
    let attemptedPatch: Partial<PreorderInput> | null = null
    try {
      // Beim Bearbeiten nur Geändertes, mit der geladenen Version - so
      // überschreibt eine offene Maske nie, was ein anderes Gerät inzwischen
      // gesetzt hat (übergeben, bezahlt, storniert).
      const patch = preorder ? preorderPatch(preorder, input) : null
      attemptedPatch = patch
      const saved =
        preorder && patch
          ? await updatePreorder(
              preorder.id,
              patch,
              baseVersionRef.current ?? preorder.updatedAt
            )
          : await createPreorder(input)
      finishSaved(saved)
    } catch (err) {
      if (preorder && onConflict && isPreorderConflict(err)) {
        // Was getippt wurde, geht mit - die Seite sagt, dass es NICHT
        // gespeichert ist, und zeigt es (W4-verify r4). Der Entwurf beruht
        // auf der überholten Fassung und gilt nicht mehr.
        clearPreorderEditDraft(sessionUserId, preorder.id)
        onConflict(
          preorderErrorMessage(
            err,
            'Diese Vorbestellung wurde inzwischen an anderer Stelle geändert.'
          ),
          attemptedPatch ?? undefined
        )
        return
      }
      const text = preorderErrorMessage(
        err,
        'Die Vorbestellung konnte nicht gespeichert werden.'
      )
      const target = preorder ? null : requestIdChangedTarget(err)
      if (target) setEarlier(target)
      const inboxCode = preorderErrorCode(err)
      const inboxHandled =
        !preorder &&
        Boolean(inboxId) &&
        (inboxCode === 'inbox_already_handled' ||
          inboxCode === 'inbox_not_found')
      const kind = requestFailureKind(err)
      if (!preorder) {
        // Im Entwurf, damit er nach Abmelden/Neuladen das Richtige sagt:
        // abgelehnt (401, 4xx) heißt „noch nicht gespeichert“, nicht
        // „vielleicht schon angekommen“.
        outcomeRef.current = draftOutcomeAfter(
          outcomeBefore,
          kind,
          Boolean(target)
        )
        savePreorderDraft(
          sessionUserId,
          draftFieldsRef.current,
          requestIdRef.current,
          outcomeRef.current
        )
      }
      if (inboxHandled) {
        // Der Eintrag ist anderswo erledigt: nichts wurde gespeichert; die
        // Maske bietet an, ohne die Verknüpfung zu speichern.
        setInboxGone(true)
        setError(null)
        return
      }
      setError(
        !preorder && kind !== 'refused'
          ? `${text} Ob die Bestellung schon angekommen ist, ist unklar - einfach noch einmal „Vorbestellung speichern“ tippen: sie wird dabei nicht doppelt angelegt. Die Eingaben bleiben erhalten.`
          : text
      )
    } finally {
      setSaving(false)
    }
  }

  const finishSaved = (saved: Preorder) => {
    rememberRecentProducts(lines.map((line) => line.productId))
    if (!point) rememberChannel(channel)
    if (!preorder) {
      clearPreorderDraft(sessionUserId)
      requestIdRef.current = null
      outcomeRef.current = null
    } else {
      clearPreorderEditDraft(sessionUserId, preorder.id)
    }
    setEarlier(null)
    onSaved(saved)
  }

  /** Die jetzige Maske in die schon angelegte Bestellung übernehmen. */
  const applyToEarlier = async () => {
    if (!earlier || saving) return
    const { requestId: _unused, ...fields } = currentInput()
    void _unused
    setSaving(true)
    setError(null)
    try {
      let saved = await updatePreorder(earlier.id, fields, earlier.updatedAt)
      // W4-verify r6: „Bezahlt“ in der neuen Maske heißt, die ganze Summe
      // der Maske ist kassiert. Ein PATCH mit `paid: true` auf eine schon
      // bezahlte Bestellung behält aber deren alten Betrag (richtig beim
      // Bearbeiten, wo das Formular den Rest nennt) - sonst verlangte die
      // Abholliste den Rest ein zweites Mal. Also die Zahlung ausdrücklich
      // auf den jetzigen Betrag setzen.
      if (
        fields.paid &&
        saved.paid &&
        Math.round((saved.paymentBalance ?? 0) * 100) !== 0
      ) {
        try {
          saved = await changePreorderStatus(
            saved.id,
            { paid: true },
            saved.updatedAt
          )
        } catch (err) {
          setError(
            `Die Änderungen sind in ${
              saved.code
            } übernommen, aber als bezahlt gelten nur ${formatCurrency(
              saved.paidAmount ?? 0
            )} von ${formatCurrency(saved.total)}. ${preorderErrorMessage(
              err,
              'Die Zahlung konnte nicht gespeichert werden.'
            )} Bitte die Bestellung unter „Alle Vorbestellungen“ öffnen und die Zahlung prüfen.`
          )
          return
        }
      }
      finishSaved(saved)
    } catch (err) {
      setError(
        isPreorderConflict(err)
          ? `${earlier.code} wurde inzwischen an anderer Stelle geändert - nichts überschrieben. Bitte unter „Alle Vorbestellungen“ öffnen und dort ändern.`
          : preorderErrorMessage(
              err,
              `Die Änderungen konnten nicht in ${earlier.code} übernommen werden.`
            )
      )
    } finally {
      setSaving(false)
    }
  }

  /** Der Eintrag ist erledigt: ohne WhatsApp-Verknüpfung speichern (alles andere bleibt). */
  const saveWithoutInbox = () => {
    dropInboxRef.current = true
    setInboxId(null)
    setInboxReference(null)
    setInboxGone(false)
    setLinkNotice(null)
    requestIdRef.current = null
    setError(null)
    void submit()
  }

  /** Die Maske ist eine andere Bestellung (nächste Kundin): neu anlegen. */
  const saveAsNew = () => {
    // Neue Kennung (beim Speichern vergeben): zu ihr gibt es noch nichts.
    requestIdRef.current = null
    setEarlier(null)
    setError(null)
    void submit()
  }

  function currentInput(): PreorderInput {
    return {
      channel,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim() || null,
      pickupDate,
      pickupPointId: point ? point.id : null,
      pickupTime: point ? null : pickupTime || null,
      items: lines.map((line) => ({
        productId: line.productId,
        variant: line.variant,
        quantity: line.quantity,
      })),
      paid,
      ...(externalPayment || preorder?.externalPayment
        ? { externalPayment }
        : {}),
      note: note.trim() || null,
      ...(inboxId && !preorder && !dropInboxRef.current ? { inboxId } : {}),
    }
  }

  // Strg/Cmd+Enter speichert von überall in der Maske.
  const onFormKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      submit()
    }
  }

  const onSearchKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' && results.length > 0) {
      event.preventDefault()
      setHighlight((h) => Math.min(results.length - 1, h + 1))
    } else if (event.key === 'ArrowUp' && results.length > 0) {
      event.preventDefault()
      setHighlight((h) => Math.max(0, h - 1))
    } else if (
      event.key === 'Enter' &&
      !event.ctrlKey &&
      !event.metaKey &&
      results.length > 0
    ) {
      event.preventDefault()
      selectProduct(results[Math.min(highlight, results.length - 1)])
    } else if (event.key === 'Escape') {
      setQuery('')
    }
  }

  const onQtyKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey) return
    if (/^[0-9]$/.test(event.key) || event.key === 'Backspace') {
      event.preventDefault()
      pressKey(event.key)
    } else if (event.key === 'Delete') {
      event.preventDefault()
      pressKey('Clear')
    } else if (event.key === 'Enter') {
      event.preventDefault()
      addPending()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setPending(null)
      setFocusSearch((n) => n + 1)
    }
  }

  const nextOnEnter =
    (target: React.RefObject<HTMLInputElement>) =>
    (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        target.current?.focus()
      }
    }

  if (loading) {
    return <LoadingState label="Maske wird geladen …" />
  }

  const channelChoices: PreorderChannel[] = point
    ? [...ENTRY_CHANNELS, 'sammelstelle']
    : channel === 'shop'
    ? [...ENTRY_CHANNELS, 'shop']
    : ENTRY_CHANNELS

  return (
    // Kein <form>: Enter in einem Feld soll nie versehentlich speichern -
    // gespeichert wird mit dem Knopf oder Strg+Enter.
    <Box
      role="form"
      onKeyDown={onFormKeyDown}
      aria-label={editing ? 'Vorbestellung bearbeiten' : 'Neue Vorbestellung'}
    >
      {loadError && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          data-testid="preorder-load-error"
          action={
            <Button
              color="inherit"
              onClick={() => loadData()}
              sx={{ minHeight: 44 }}
            >
              Erneut laden
            </Button>
          }
        >
          {loadError} Ohne Sortiment lässt sich nichts erfassen - die Maske
          versucht es von selbst weiter; die Eingaben bleiben stehen.
        </Alert>
      )}
      {restoredAt && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          data-testid="preorder-draft-restored"
          action={
            <Button
              color="inherit"
              onClick={discardDraft}
              sx={{ minHeight: 44 }}
            >
              Verwerfen
            </Button>
          }
        >
          {restoredAttempt === 'unclear' ? (
            <>
              Eingaben von {formatClock(restoredAt)} Uhr wiederhergestellt. Ein
              Speicherversuch blieb ohne Antwort - die Bestellung ist vielleicht
              schon angekommen. Beim Speichern wird das geprüft; nichts wird
              doppelt angelegt.
            </>
          ) : restoredAttempt === 'refused' ? (
            <>
              Eingaben von {formatClock(restoredAt)} Uhr wiederhergestellt. Noch
              nicht gespeichert – bitte prüfen und speichern.
            </>
          ) : (
            <>
              Nicht gespeicherte Eingaben von {formatClock(restoredAt)} Uhr
              wiederhergestellt - bitte prüfen und speichern.
            </>
          )}
        </Alert>
      )}

      {keptNotice && (
        <Alert severity="info" sx={{ mb: 2 }} data-testid="preorder-inbox-kept">
          Der angefangene Entwurf bleibt. Der Eintrag im WhatsApp-Eingang bleibt
          offen - über „Übernehmen“ lässt er sich später öffnen.
        </Alert>
      )}
      {linkNotice && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          data-testid="preorder-inbox-unlinked"
        >
          {linkNotice}
        </Alert>
      )}
      {inboxGone && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          data-testid="preorder-inbox-gone"
          action={
            <Button
              color="inherit"
              onClick={saveWithoutInbox}
              disabled={saving}
              sx={{ minHeight: 44 }}
            >
              Ohne Verknüpfung speichern
            </Button>
          }
        >
          Diese WhatsApp-Bestellung ist im Eingang schon erledigt (anderswo
          übernommen oder verworfen). Es wurde nichts gespeichert. Wenn es
          wirklich eine neue Vorbestellung sein soll, lässt sie sich ohne die
          Verknüpfung speichern - alle Eingaben bleiben.
        </Alert>
      )}
      <Dialog
        open={replaceAsk !== null}
        onClose={() => answerReplace(false)}
        aria-labelledby="replace-draft-title"
      >
        <DialogTitle id="replace-draft-title">Entwurf ersetzen?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Der angefangene Entwurf wird ersetzt. Fortfahren?
            {replaceAsk === 'source'
              ? ' Mit „Entwurf behalten“ bleibt der Entwurf und der Eintrag im WhatsApp-Eingang offen.'
              : ' Mit „Abbrechen“ bleibt die Maske, wie sie ist.'}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => answerReplace(false)} sx={{ minHeight: 44 }}>
            {replaceAsk === 'source' ? 'Entwurf behalten' : 'Abbrechen'}
          </Button>
          <Button
            variant="contained"
            onClick={() => answerReplace(true)}
            sx={{ minHeight: 44 }}
          >
            Ersetzen
          </Button>
        </DialogActions>
      </Dialog>

      {!editing && (
        <Box sx={{ mb: 2 }}>
          <Button
            variant="outlined"
            onClick={() => setPasteOpen((open) => !open)}
            aria-expanded={pasteOpen}
            sx={{ minHeight: 48 }}
          >
            Aus WhatsApp einfügen
          </Button>
          {pasteOpen && (
            <Paper variant="outlined" sx={{ p: 2, mt: 1.5 }}>
              <Stack spacing={1.5}>
                <Typography variant="body2" color="text.secondary">
                  Die kopierte Nachricht der Website hier einfügen (die mit
                  „Hallo, ich möchte vorbestellen“ und der Bestell-Nr.). Die
                  Maske wird damit vorbelegt und ersetzt die bisherigen Angaben.
                  Gespeichert wird erst mit „Vorbestellung speichern“.
                </Typography>
                <TextField
                  label="WhatsApp-Nachricht"
                  value={pasteText}
                  onChange={(event) => {
                    setPasteText(event.target.value)
                    setPasteError(null)
                  }}
                  multiline
                  minRows={5}
                  maxRows={14}
                  fullWidth
                  error={Boolean(pasteError)}
                  helperText={pasteError ?? ' '}
                  inputProps={{ maxLength: 8192 }}
                />
                <Box>
                  <Button
                    variant="contained"
                    onClick={applyPaste}
                    disabled={!pasteText.trim()}
                    sx={{ minHeight: 48 }}
                  >
                    Maske ausfüllen
                  </Button>
                </Box>
              </Stack>
            </Paper>
          )}
        </Box>
      )}
      {!editing && (inboxId || hints.length > 0 || rawText) && (
        <Alert
          severity={hints.length > 0 || kiSource ? 'warning' : 'info'}
          sx={{ mb: 2 }}
          data-testid="preorder-whatsapp-hints"
        >
          <Typography sx={{ fontWeight: 600 }}>
            {kiSource
              ? 'KI-Vorschlag aus einer Freitext-Nachricht - bitte genau mit dem Originaltext prüfen.'
              : 'Aus einer WhatsApp-Bestellung vorbelegt - bitte prüfen.'}
          </Typography>
          {hints.length > 0 && (
            <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
              {hints.map((hint) => (
                <li key={hint}>{hint}</li>
              ))}
            </Box>
          )}
          {kiSource && kiSource.kontext.length > 0 && (
            <Box sx={{ mt: 1 }} data-testid="preorder-ki-kontext">
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Vorherige Nachrichten im Chat
              </Typography>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {kiSource.kontext.map((message, index) => (
                  <li key={`${message.receivedAt}-${index}`}>
                    <Typography
                      variant="body2"
                      sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                    >
                      {message.text}
                    </Typography>
                  </li>
                ))}
              </Box>
            </Box>
          )}
          {rawText && (
            <Box component="details" open={Boolean(kiSource)} sx={{ mt: 1 }}>
              <summary style={{ cursor: 'pointer', minHeight: 32 }}>
                Originaltext der Nachricht
              </summary>
              <Typography
                component="pre"
                variant="body2"
                sx={{
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontFamily: 'inherit',
                  m: 0,
                  mt: 0.5,
                }}
              >
                {rawText}
              </Typography>
            </Box>
          )}
        </Alert>
      )}

      <Grid container spacing={SECTION_GAP}>
        {/* ---------------- links: Kunde, Weg, Abholung ---------------- */}
        <Grid item xs={12} md={5}>
          <Stack spacing={SECTION_GAP}>
            <Section title="Kunde">
              <Stack spacing={1.5}>
                <TextField
                  label="Name"
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  onKeyDown={nextOnEnter(phoneRef)}
                  inputRef={nameRef}
                  required
                  fullWidth
                  autoComplete="off"
                  error={showErrors && Boolean(nameError)}
                  helperText={showErrors ? nameError ?? ' ' : ' '}
                  inputProps={{ maxLength: 500 }}
                />
                <TextField
                  label="Telefon (optional)"
                  value={customerPhone}
                  onChange={(event) => setCustomerPhone(event.target.value)}
                  onKeyDown={nextOnEnter(searchRef)}
                  inputRef={phoneRef}
                  fullWidth
                  type="tel"
                  autoComplete="off"
                  inputProps={{ maxLength: 40, inputMode: 'tel' }}
                />
              </Stack>
            </Section>

            <Section title="Bestellweg">
              <Box
                role="radiogroup"
                aria-label="Bestellweg"
                onKeyDown={radioGroupKeyDown}
                sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}
              >
                {channelChoices.map((value, index) => (
                  <Chip
                    key={value}
                    role="radio"
                    aria-checked={channel === value}
                    tabIndex={radioTabIndex(
                      channel === value,
                      index === 0,
                      channelChoices.includes(channel)
                    )}
                    label={CHANNEL_LABELS[value]}
                    color={channel === value ? 'primary' : 'default'}
                    variant={channel === value ? 'filled' : 'outlined'}
                    onClick={() => chooseChannel(value)}
                    sx={chipSx}
                  />
                ))}
              </Box>
            </Section>

            <Section title="Abholung">
              <Box
                role="radiogroup"
                aria-label="Abholort"
                onKeyDown={radioGroupKeyDown}
                sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1.5 }}
              >
                <Chip
                  role="radio"
                  aria-checked={!point}
                  tabIndex={!point ? 0 : -1}
                  label="Im Laden"
                  color={!point ? 'primary' : 'default'}
                  variant={!point ? 'filled' : 'outlined'}
                  onClick={() => choosePickup('')}
                  sx={chipSx}
                />
                {activePoints.map((p) => (
                  <Chip
                    key={p.id}
                    role="radio"
                    aria-checked={pickupPointId === p.id}
                    tabIndex={pickupPointId === p.id ? 0 : -1}
                    label={p.name}
                    color={pickupPointId === p.id ? 'primary' : 'default'}
                    variant={pickupPointId === p.id ? 'filled' : 'outlined'}
                    onClick={() => choosePickup(p.id)}
                    sx={chipSx}
                  />
                ))}
              </Box>

              <Box
                role="radiogroup"
                aria-label="Abholtag schnell wählen"
                onKeyDown={radioGroupKeyDown}
                sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1.5 }}
              >
                {dateChoices.map((date, index) => (
                  <Chip
                    key={date}
                    role="radio"
                    aria-checked={pickupDate === date}
                    tabIndex={radioTabIndex(
                      pickupDate === date,
                      index === 0,
                      dateChoices.includes(pickupDate)
                    )}
                    label={formatShortDate(date)}
                    color={pickupDate === date ? 'primary' : 'default'}
                    variant={pickupDate === date ? 'filled' : 'outlined'}
                    onClick={() => setPickupDate(date)}
                    sx={chipSx}
                  />
                ))}
              </Box>
              {skippedDays.length > 0 && (
                <Typography
                  variant="body2"
                  color="text.secondary"
                  data-testid="closed-days-hint"
                  sx={{ mt: -0.5, mb: 1.5 }}
                >
                  Geschlossen, deshalb nicht wählbar:{' '}
                  {skippedDays.map(formatClosedDay).join(', ')}
                </Typography>
              )}

              {/* Nebeneinander nur, wo die Spalte breit genug ist: ab md
                  steht die Maske zweispaltig, und bis xl ist die linke
                  Spalte schmal - bei 1024 px stand dort „18.11.2“ und
                  „Uhrzeit (opti…“. */}
              <Stack
                direction={{ xs: 'column', sm: 'row', md: 'column', xl: 'row' }}
                spacing={1.5}
              >
                <TextField
                  label="Abholtag"
                  type="date"
                  value={pickupDate}
                  onChange={(event) => setPickupDate(event.target.value)}
                  inputRef={dateRef}
                  InputLabelProps={{ shrink: true }}
                  error={
                    Boolean(dateError) &&
                    (showErrors || isBusinessDate(pickupDate))
                  }
                  helperText={
                    dateError && (showErrors || isBusinessDate(pickupDate))
                      ? dateError
                      : keptClosedHint
                      ? keptClosedHint
                      : datePast
                      ? 'Liegt in der Vergangenheit - nur zum Nachtragen.'
                      : ' '
                  }
                  inputProps={
                    pickupDays
                      ? { min: pickupDays.from, max: pickupDays.to }
                      : undefined
                  }
                  sx={{ flex: 1 }}
                />
                {point ? (
                  <Box sx={{ flex: 1, pt: { sm: 1 } }}>
                    <Typography variant="body2" color="text.secondary">
                      Übergabe{' '}
                      {point.window
                        ? `${point.window} Uhr`
                        : 'im Fenster der Stelle'}
                    </Typography>
                    {[
                      point.street,
                      [point.zip, point.city].filter(Boolean).join(' '),
                    ].filter(Boolean).length > 0 && (
                      <Typography variant="body2" color="text.secondary">
                        {[
                          point.street,
                          [point.zip, point.city].filter(Boolean).join(' '),
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </Typography>
                    )}
                  </Box>
                ) : (
                  <TextField
                    label="Uhrzeit"
                    type="time"
                    value={pickupTime}
                    onChange={(event) => setPickupTime(event.target.value)}
                    InputLabelProps={{ shrink: true }}
                    inputProps={{ step: 300 }}
                    helperText="optional"
                    sx={{ flex: 1 }}
                  />
                )}
              </Stack>
            </Section>
          </Stack>
        </Grid>

        {/* ------- rechts: Artikel, Bestellung, Zahlung (am Telefon darunter) ------- */}
        <Grid item xs={12} md={7}>
          <Stack spacing={SECTION_GAP}>
            <Section title="Artikel">
              {!pending && (
                <>
                  <TextField
                    label="Produkt suchen"
                    placeholder="z. B. Zopf, Kornbrot …"
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value)
                      setHighlight(0)
                    }}
                    onKeyDown={onSearchKeyDown}
                    inputRef={searchRef}
                    fullWidth
                    autoComplete="off"
                    InputProps={{
                      startAdornment: (
                        <SearchIcon sx={{ mr: 1, color: 'text.secondary' }} />
                      ),
                    }}
                    inputProps={{
                      // Nur, solange die Liste wirklich da ist - ein Verweis
                      // auf eine fehlende ID ist für Screenreader ungültig.
                      'aria-controls':
                        query.trim() && results.length > 0
                          ? 'preorder-product-results'
                          : undefined,
                      'aria-autocomplete': 'list',
                    }}
                  />
                  {query.trim() ? (
                    results.length > 0 ? (
                      <List
                        id="preorder-product-results"
                        aria-label="Suchergebnisse"
                        dense
                        sx={{ mt: 1, maxHeight: 360, overflowY: 'auto' }}
                      >
                        {results.map((product, index) => (
                          <ListItemButton
                            key={product.productId}
                            selected={index === highlight}
                            onClick={() => selectProduct(product)}
                            sx={{ minHeight: 48, borderRadius: 1 }}
                          >
                            <ListItemText
                              primary={product.name}
                              secondary={
                                (variants[product.productId] ?? []).length > 0
                                  ? `${formatCurrency(
                                      product.price
                                    )} · Sorten: ${(
                                      variants[product.productId] ?? []
                                    )
                                      .map(variantLabel)
                                      .join(', ')}`
                                  : formatCurrency(product.price)
                              }
                              primaryTypographyProps={{ fontWeight: 500 }}
                            />
                          </ListItemButton>
                        ))}
                      </List>
                    ) : (
                      <Typography color="text.secondary" sx={{ mt: 1.5 }}>
                        Kein Produkt gefunden.
                      </Typography>
                    )
                  ) : (
                    quick.length > 0 && (
                      <Box sx={{ mt: 1.5 }}>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          display="block"
                          sx={{ mb: 0.75 }}
                        >
                          Häufig vorbestellt
                        </Typography>
                        <Box
                          role="group"
                          aria-label="Häufig vorbestellt"
                          sx={{
                            display: 'grid',
                            // Nach der Breite des Felds, nicht des Bildschirms:
                            // quer am Tablet steht es in der halben Spalte, und
                            // 4 Spalten trennten jeden Namen (UI-Runde 1).
                            gridTemplateColumns:
                              'repeat(auto-fill, minmax(136px, 1fr))',
                            gap: 1,
                          }}
                        >
                          {quick.map((product) => (
                            <Button
                              key={product.productId}
                              variant="outlined"
                              onClick={() => selectProduct(product)}
                              sx={{
                                minHeight: 52,
                                minWidth: 0,
                                px: 1,
                                textTransform: 'none',
                                justifyContent: 'flex-start',
                                textAlign: 'left',
                                lineHeight: 1.2,
                                // W4-verify r3: lange Namen („Laugenbrötchen“)
                                // trennen statt über den Rand zu laufen.
                                hyphens: 'auto',
                                overflowWrap: 'anywhere',
                              }}
                              lang="de"
                            >
                              {product.name}
                            </Button>
                          ))}
                        </Box>
                      </Box>
                    )
                  )}
                </>
              )}

              {pending && (
                <Box
                  data-testid="pending-line"
                  sx={{
                    p: { xs: 1, sm: 1.5 },
                    borderRadius: 1,
                    bgcolor: 'action.hover',
                  }}
                >
                  <Stack
                    direction="row"
                    justifyContent="space-between"
                    alignItems="baseline"
                    spacing={1}
                    sx={{ mb: 1 }}
                  >
                    <Typography
                      variant="h6"
                      component="p"
                      sx={{ fontSize: '1.15rem' }}
                    >
                      {pending.product.name}
                    </Typography>
                    <Typography
                      color="text.secondary"
                      sx={{ whiteSpace: 'nowrap' }}
                    >
                      {formatCurrency(pending.product.price)} /{' '}
                      {pending.product.unit}
                    </Typography>
                  </Stack>

                  {pendingVariants.length > 0 && (
                    <Box sx={{ mb: 1.5 }}>
                      <Typography
                        variant="body2"
                        color={needsVariant ? 'text.primary' : 'text.secondary'}
                        sx={{ mb: 0.75, fontWeight: needsVariant ? 600 : 400 }}
                      >
                        {needsVariant ? 'Sorte wählen (Pflicht)' : 'Sorte'}
                      </Typography>
                      <Box
                        role="radiogroup"
                        aria-label="Sorte"
                        sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}
                      >
                        {pendingVariants.map((variant, index) => (
                          <Chip
                            key={variant}
                            ref={index === 0 ? firstVariantRef : undefined}
                            role="radio"
                            aria-checked={pending.variant === variant}
                            label={variantLabel(variant)}
                            color={
                              pending.variant === variant
                                ? 'primary'
                                : 'default'
                            }
                            variant={
                              pending.variant === variant
                                ? 'filled'
                                : 'outlined'
                            }
                            onClick={() => {
                              setPending({ ...pending, variant })
                              qtyRef.current?.focus()
                            }}
                            sx={variantChipSx}
                          />
                        ))}
                      </Box>
                    </Box>
                  )}

                  <Grid container spacing={1.5} alignItems="stretch">
                    <Grid item xs={12} sm={5}>
                      <TextField
                        label="Menge"
                        value={pending.qty}
                        onKeyDown={onQtyKeyDown}
                        inputRef={qtyRef}
                        fullWidth
                        inputProps={{
                          readOnly: true,
                          inputMode: 'none',
                          'aria-describedby': 'preorder-qty-hint',
                          style: {
                            fontSize: '2rem',
                            fontWeight: 600,
                            textAlign: 'center',
                          },
                        }}
                      />
                      <Typography
                        id="preorder-qty-hint"
                        variant="caption"
                        color="text.secondary"
                        sx={{ display: { xs: 'none', md: 'block' }, mt: 0.5 }}
                      >
                        Ziffern tippen, ↵ fügt hinzu, Esc bricht ab.
                      </Typography>
                      <Stack
                        direction={{ xs: 'row', sm: 'column' }}
                        spacing={1}
                        sx={{ mt: 1 }}
                      >
                        <Button
                          variant="contained"
                          size="large"
                          onClick={addPending}
                          disabled={!canAdd}
                          sx={{ minHeight: 52, flex: 1 }}
                        >
                          {/* Grund direkt am gesperrten Knopf - der Hinweis
                              unter dem Ziffernblock liegt am Handy außer Sicht */}
                          {needsVariant ? 'Erst Sorte wählen' : 'Hinzufügen'}
                        </Button>
                        <Button
                          variant="text"
                          onClick={() => {
                            setPending(null)
                            setFocusSearch((n) => n + 1)
                          }}
                          sx={{ minHeight: 44, flex: 1 }}
                        >
                          Abbrechen
                        </Button>
                      </Stack>
                    </Grid>
                    <Grid item xs={12} sm={7}>
                      <QuantityPad onKey={pressKey} />
                    </Grid>
                  </Grid>
                  {pendingVariants.length > 0 && pending.variant === '' && (
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{ mt: 1 }}
                    >
                      Für dieses Produkt muss eine Sorte gewählt werden.
                    </Typography>
                  )}
                </Box>
              )}
            </Section>

            <Section title={`Bestellung (${lines.length})`}>
              {lines.length === 0 ? (
                <Typography color={showErrors ? 'error' : 'text.secondary'}>
                  {showErrors ? linesError : 'Noch keine Artikel.'}
                </Typography>
              ) : (
                <Box
                  component="ul"
                  aria-label="Positionen"
                  sx={{ listStyle: 'none', p: 0, m: 0 }}
                >
                  {lines.map((line) => (
                    <Box
                      component="li"
                      key={line.key}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 1,
                        py: 0.75,
                        borderBottom: 1,
                        borderColor: 'divider',
                      }}
                    >
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        {/* Umbrechen statt kürzen: am Handy standen sonst
                            „Probebrötchen …“ zweimal untereinander, und man
                            sah nicht, welche Zeile welche ist (UI-Runde 2). */}
                        <Typography
                          data-testid="preorder-line-name"
                          sx={{
                            fontWeight: 500,
                            overflowWrap: 'break-word',
                            hyphens: 'auto',
                          }}
                        >
                          {line.name}
                          {line.variant
                            ? ` (${variantLabel(line.variant)})`
                            : ''}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {line.quantity} × {formatCurrency(line.unitPrice)} ={' '}
                          {formatCurrency(
                            roundCents(line.quantity * line.unitPrice)
                          )}
                        </Typography>
                      </Box>
                      <IconButton
                        aria-label={`${line.name} eins weniger`}
                        onClick={() => changeLine(line.key, -1)}
                        disabled={line.quantity <= 1}
                        sx={{ width: 44, height: 44 }}
                      >
                        <MinusIcon />
                      </IconButton>
                      <Typography
                        sx={{
                          minWidth: 28,
                          textAlign: 'center',
                          fontWeight: 600,
                        }}
                        aria-label={`Menge ${line.name}`}
                      >
                        {line.quantity}
                      </Typography>
                      <IconButton
                        aria-label={`${line.name} eins mehr`}
                        onClick={() => changeLine(line.key, 1)}
                        disabled={line.quantity >= MAX_QTY_PER_ITEM}
                        sx={{ width: 44, height: 44 }}
                      >
                        <PlusIcon />
                      </IconButton>
                      <IconButton
                        aria-label={`${line.name} entfernen`}
                        onClick={() => removeLine(line.key)}
                        sx={{ width: 44, height: 44 }}
                      >
                        <RemoveIcon />
                      </IconButton>
                    </Box>
                  ))}
                </Box>
              )}
              <Divider sx={{ my: 1 }} />
              <Stack
                direction="row"
                justifyContent="space-between"
                alignItems="baseline"
              >
                <Typography color="text.secondary">Summe (Vorschau)</Typography>
                <Typography
                  variant="h6"
                  component="p"
                  data-testid="preorder-total"
                >
                  {formatCurrency(total)}
                </Typography>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                {editing
                  ? 'Vorhandene Positionen behalten ihren Preis von damals.'
                  : 'Der Preis wird beim Speichern festgehalten.'}
              </Typography>
            </Section>

            <Section title="Zahlung & Notiz">
              <FormControlLabel
                control={
                  <Switch
                    checked={paid}
                    onChange={(event) => setPaid(event.target.checked)}
                  />
                }
                label={paid ? 'Bezahlt' : 'Noch nicht bezahlt'}
                sx={{ mb: 1, minHeight: 44 }}
              />
              <FormControlLabel
                control={
                  <Switch
                    checked={externalPayment}
                    onChange={(event) =>
                      setExternalPayment(event.target.checked)
                    }
                  />
                }
                label="Zahlung per Überweisung oder Rechnung"
                sx={{ mb: 1, minHeight: 44 }}
              />
              {paidBefore != null &&
                paid &&
                roundCents(total - paidBefore) !== 0 && (
                  <Alert
                    severity="warning"
                    sx={{ mb: 1 }}
                    data-testid="paid-difference"
                  >
                    Bereits bezahlt: {formatCurrency(paidBefore)}.{' '}
                    {total > paidBefore
                      ? `Differenz ${formatCurrency(
                          roundCents(total - paidBefore)
                        )} ${
                          externalPayment
                            ? 'noch offen.'
                            : 'bei der Abholung kassieren.'
                        }`
                      : `${formatCurrency(
                          roundCents(paidBefore - total)
                        )} an die Kundschaft zurückgeben.`}
                  </Alert>
                )}
              <TextField
                label="Notiz (optional)"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                fullWidth
                multiline
                minRows={2}
                inputProps={{ maxLength: 500 }}
                helperText="Wird 90 Tage nach der Abholung gelöscht, wie Name und Telefon."
              />
            </Section>
          </Stack>
        </Grid>
      </Grid>

      {/* Speichern - auf dem Handy immer in Reichweite */}
      <Paper
        elevation={3}
        sx={{
          position: 'sticky',
          bottom: 'var(--admin-bottom-nav-offset, 0px)',
          mt: 2,
          p: 1.5,
          zIndex: 2,
          display: 'flex',
          flexDirection: { xs: 'column', sm: 'row' },
          alignItems: { xs: 'stretch', sm: 'center' },
          gap: 1.5,
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {footerError ? (
            <Alert
              severity="error"
              sx={{ py: 0 }}
              data-testid={
                earlier && error ? 'preorder-earlier' : 'preorder-error'
              }
            >
              {footerError}
              {earlier && error && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
                  <Button
                    variant="contained"
                    color="error"
                    onClick={applyToEarlier}
                    disabled={saving}
                    sx={{ minHeight: 44 }}
                  >
                    Änderungen in {earlier.code} übernehmen
                  </Button>
                  <Button
                    variant="outlined"
                    color="inherit"
                    onClick={saveAsNew}
                    disabled={saving}
                    sx={{ minHeight: 44 }}
                  >
                    Als neue Vorbestellung speichern
                  </Button>
                </Box>
              )}
            </Alert>
          ) : (
            <Typography color="text.secondary">
              {lines.length} Artikel · {formatCurrency(total)}
              {paid ? ' · bezahlt' : ''}
            </Typography>
          )}
        </Box>
        {onCancel && (
          <Button
            onClick={() => {
              // „Abbrechen“ verwirft die Änderungen bewusst.
              if (preorder) clearPreorderEditDraft(sessionUserId, preorder.id)
              onCancel()
            }}
            sx={{ minHeight: 48 }}
            disabled={saving}
          >
            Abbrechen
          </Button>
        )}
        <Button
          onClick={submit}
          variant="contained"
          size="large"
          disabled={saving}
          sx={{ minHeight: 52, px: 3 }}
          title="Strg + Enter"
        >
          {saving
            ? 'Speichert …'
            : editing
            ? 'Änderungen speichern'
            : 'Vorbestellung speichern'}
        </Button>
      </Paper>
    </Box>
  )
}
