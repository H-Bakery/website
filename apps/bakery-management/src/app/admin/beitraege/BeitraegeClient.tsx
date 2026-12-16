'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Paper,
  Snackbar,
  Stack,
  Tab,
  Tabs,
  Typography,
} from '@mui/material'
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageLayout,
} from '../../../components/layout'
import {
  ART_LABELS,
  discardAnlass,
  getBeitraegeSettings,
  listAnlaesse,
  listBeitraege,
  type Anlass,
  type Beitrag,
  type BeitraegeSettings,
} from '../../../lib/beitraegeApi'
import { preorderErrorMessage } from '../../../lib/preordersApi'
import { useOptionalSession } from '../../../lib/session'
import { AusverkaufDialog } from './AusverkaufDialog'
import { BeitraegeSettingsPanel } from './BeitraegeSettingsPanel'
import { BeitragCard } from './BeitragCard'
import { UploadDialog } from './UploadDialog'

/** Wie oft die Liste von selbst nachlädt. */
export const BEITRAEGE_REFRESH_MS = 60_000

type Ansicht = 'heute' | 'geplant' | 'erledigt' | 'anlaesse' | 'einstellungen'

const EMPTY_TEXT: Record<'heute' | 'geplant' | 'erledigt', string> = {
  heute: 'Heute ist nichts zu tun.',
  geplant: 'Nichts für später geplant.',
  erledigt: 'Noch nichts veröffentlicht oder verworfen.',
}

function AnlassRow({
  anlass,
  onDiscard,
}: {
  anlass: Anlass
  onDiscard?: (anlass: Anlass) => void
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }} data-testid={`anlass-${anlass.id}`}>
      <Typography variant="subtitle2">
        {anlass.typ === 'upload'
          ? `${
              anlass.medium?.typ === 'video' ? 'Video' : 'Foto'
            } aus der Backstube (${ART_LABELS[anlass.art]})`
          : 'Ausverkauf gemeldet'}
      </Typography>
      {anlass.typ === 'upload' && anlass.notiz && (
        <Typography variant="body2">{anlass.notiz}</Typography>
      )}
      {anlass.ausverkauf && (
        <Typography variant="body2">
          {anlass.ausverkauf.produkte
            .map(
              (p) =>
                `${p.name} (${
                  p.menge === 'wenig' ? 'nur noch wenig' : 'ausverkauft'
                })`
            )
            .join(', ')}
          {anlass.ausverkauf.ab ? ` · ab ${anlass.ausverkauf.ab} Uhr` : ''}
          {anlass.ausverkauf.rabattProzent
            ? ` · ${anlass.ausverkauf.rabattProzent} % Rabatt`
            : ''}
        </Typography>
      )}
      <Typography variant="caption" color="text.secondary">
        Wartet auf den Entwurf des Marketing-Assistenten (verfällt nach 7
        Tagen).
      </Typography>
      {onDiscard && (
        <Box>
          <Button
            color="error"
            size="small"
            onClick={() => onDiscard(anlass)}
            sx={{ minHeight: 44 }}
          >
            Verwerfen
          </Button>
        </Box>
      )}
    </Paper>
  )
}

export default function BeitraegeClient() {
  const session = useOptionalSession()
  const role = session?.user?.role ?? null
  const isOwner = role === 'inhaber'
  const canSoldOut = role === 'verkauf' || isOwner

  const [tab, setTab] = useState<Ansicht>('heute')
  const [items, setItems] = useState<Beitrag[] | null>(null)
  const [anlaesse, setAnlaesse] = useState<Anlass[]>([])
  const [settings, setSettings] = useState<BeitraegeSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [upload, setUpload] = useState<File | null>(null)
  const [soldOut, setSoldOut] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const [config, open] = await Promise.all([
        getBeitraegeSettings(),
        listAnlaesse(),
      ])
      setSettings(config)
      setAnlaesse(open)
      if (tab === 'heute' || tab === 'geplant' || tab === 'erledigt') {
        setItems(await listBeitraege(tab))
      }
      setError(null)
    } catch (err) {
      setError(
        preorderErrorMessage(err, 'Die Beiträge konnten nicht geladen werden.')
      )
    }
  }, [tab])

  useEffect(() => {
    setItems(null)
    void load()
    const timer = setInterval(() => void load(), BEITRAEGE_REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  const replace = (updated: Beitrag) => {
    // Ein Beitrag kann durch die Aktion in eine andere Ansicht wandern: neu laden.
    setItems((prev) =>
      prev ? prev.map((b) => (b.id === updated.id ? updated : b)) : prev
    )
    void load()
  }

  return (
    <PageLayout
      title="Beiträge"
      subtitle="Entwürfe prüfen und freigeben"
      width="default"
      actions={
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Button
            variant="contained"
            onClick={() => fileInput.current?.click()}
            sx={{ minHeight: 44 }}
          >
            Foto/Video aus der Backstube
          </Button>
          {canSoldOut && (
            <Button
              variant="outlined"
              onClick={() => setSoldOut(true)}
              sx={{ minHeight: 44 }}
            >
              Ausverkauf melden
            </Button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
            hidden
            data-testid="beitraege-datei"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) setUpload(file)
            }}
          />
        </Stack>
      }
    >
      <Tabs
        value={tab}
        onChange={(_e, v: Ansicht) => setTab(v)}
        variant="scrollable"
        scrollButtons="auto"
        aria-label="Beiträge-Ansichten"
        sx={{ mb: 2 }}
      >
        <Tab value="heute" label="Heute" />
        <Tab value="geplant" label="Geplant" />
        <Tab value="erledigt" label="Erledigt" />
        <Tab
          value="anlaesse"
          label={`Anlässe${anlaesse.length ? ` (${anlaesse.length})` : ''}`}
        />
        {isOwner && <Tab value="einstellungen" label="Einstellungen" />}
      </Tabs>

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      {settings && !settings.darfFreigeben && tab !== 'anlaesse' && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Diese Rolle sieht die Beiträge, darf sie aber nicht freigeben.
        </Alert>
      )}

      {(tab === 'heute' || tab === 'geplant' || tab === 'erledigt') && (
        <Stack spacing={2}>
          {!items && !error && (
            <LoadingState label="Beiträge werden geladen …" />
          )}
          {items && items.length === 0 && (
            <EmptyState title={EMPTY_TEXT[tab]} />
          )}
          {items?.map((b) => (
            <BeitragCard
              key={b.id}
              beitrag={b}
              canApprove={Boolean(settings?.darfFreigeben)}
              canApprovePublic={Boolean(
                settings?.darfFreigeben &&
                  (isOwner ||
                    (
                      settings.freigabeRollenOeffentlich ?? ['inhaber']
                    ).includes(
                      role === 'backstubenleiter'
                        ? 'backstube'
                        : (role as 'backstube' | 'verkauf')
                    ))
              )}
              onChanged={replace}
            />
          ))}
        </Stack>
      )}

      {tab === 'anlaesse' && (
        <Stack spacing={2}>
          {anlaesse.length === 0 ? (
            <EmptyState title="Keine offenen Anlässe." />
          ) : (
            anlaesse.map((a) => (
              <AnlassRow
                key={a.id}
                anlass={a}
                onDiscard={
                  settings?.darfFreigeben
                    ? async (anlass) => {
                        try {
                          await discardAnlass(anlass.id)
                          void load()
                        } catch (err) {
                          setError(
                            preorderErrorMessage(
                              err,
                              'Das Verwerfen hat nicht geklappt.'
                            )
                          )
                        }
                      }
                    : undefined
                }
              />
            ))
          )}
        </Stack>
      )}

      {tab === 'einstellungen' && isOwner && settings && (
        <Box>
          <BeitraegeSettingsPanel
            settings={settings}
            onSaved={(s) => setSettings({ ...s, darfFreigeben: true })}
          />
        </Box>
      )}

      {upload && (
        <UploadDialog
          file={upload}
          onClose={() => setUpload(null)}
          onDone={() => {
            setUpload(null)
            setToast(
              'Hochgeladen. Der Marketing-Assistent schreibt den Entwurf.'
            )
            void load()
          }}
        />
      )}
      {soldOut && (
        <AusverkaufDialog
          onClose={() => setSoldOut(false)}
          onDone={() => {
            setSoldOut(false)
            setToast('Ausverkauf gemeldet. Der Assistent schreibt den Entwurf.')
            void load()
          }}
        />
      )}
      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={6000}
        onClose={() => setToast(null)}
        message={toast ?? ''}
      />
    </PageLayout>
  )
}
