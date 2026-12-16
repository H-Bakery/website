'use client'

import React, { useState } from 'react'
import { Box, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import type { Beitrag, Medium } from '../../../lib/beitraegeApi'

type Format = 'whatsapp' | 'feed' | 'story'

const FORMAT_LABELS: Record<Format, string> = {
  whatsapp: 'WhatsApp',
  feed: 'Feed 4:5',
  story: 'Story 9:16',
}

function textFor(beitrag: Beitrag, format: Format): string {
  const t = beitrag.texte
  if (format === 'feed') return t.instagram ?? t.facebook ?? t.whatsapp ?? ''
  return t.whatsapp ?? t.instagram ?? t.facebook ?? ''
}

function MediaFill({
  medium,
  url,
  fit,
}: {
  medium: Medium | undefined
  url: string | null
  fit: 'cover' | 'contain'
}) {
  if (!medium || !url) {
    return (
      <Box
        sx={{ width: '100%', height: '100%', bgcolor: 'action.hover' }}
        aria-hidden
      />
    )
  }
  const sx = { width: '100%', height: '100%', objectFit: fit, display: 'block' }
  return medium.typ === 'video' ? (
    <Box component="video" src={url} controls playsInline sx={sx} />
  ) : (
    <Box component="img" src={url} alt="Vorschau des Beitragsbildes" sx={sx} />
  )
}

/** Vorschau je Kanal: WhatsApp, Feed 4:5, Story 9:16 (mit dem ersten Medium). */
export function BeitragVorschau({
  beitrag,
  mediaUrl,
}: {
  beitrag: Beitrag
  mediaUrl: string | null
}) {
  const [format, setFormat] = useState<Format>(
    beitrag.art === 'story' ? 'story' : 'whatsapp'
  )
  const medium = beitrag.medien[0]
  const text = textFor(beitrag, format)
  return (
    <Box data-testid={`beitrag-vorschau-${beitrag.id}`}>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={format}
        onChange={(_e, value: Format | null) => value && setFormat(value)}
        aria-label="Vorschau-Format"
        sx={{ mb: 1, flexWrap: 'wrap' }}
      >
        {(Object.keys(FORMAT_LABELS) as Format[]).map((f) => (
          <ToggleButton key={f} value={f} sx={{ minHeight: 40 }}>
            {FORMAT_LABELS[f]}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      {format === 'whatsapp' && (
        <Box
          sx={{
            maxWidth: 320,
            p: 1,
            borderRadius: 2,
            bgcolor: 'action.selected',
          }}
        >
          {medium && (
            <Box
              sx={{
                mb: 1,
                height: 200,
                borderRadius: 1,
                overflow: 'hidden',
              }}
            >
              <MediaFill medium={medium} url={mediaUrl} fit="cover" />
            </Box>
          )}
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
            {text}
          </Typography>
        </Box>
      )}
      {format === 'feed' && (
        <Box sx={{ maxWidth: 280 }}>
          <Box
            sx={{
              aspectRatio: '4 / 5',
              borderRadius: 1,
              overflow: 'hidden',
              border: 1,
              borderColor: 'divider',
            }}
          >
            <MediaFill medium={medium} url={mediaUrl} fit="cover" />
          </Box>
          <Typography variant="body2" sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>
            {text}
          </Typography>
        </Box>
      )}
      {format === 'story' && (
        <Box
          sx={{
            position: 'relative',
            maxWidth: 200,
            aspectRatio: '9 / 16',
            borderRadius: 2,
            overflow: 'hidden',
            border: 1,
            borderColor: 'divider',
          }}
        >
          <MediaFill medium={medium} url={mediaUrl} fit="cover" />
          <Box
            sx={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              p: 1,
              color: '#fff',
              background: 'linear-gradient(transparent, rgba(0,0,0,0.75) 40%)',
            }}
          >
            <Typography variant="caption" sx={{ whiteSpace: 'pre-wrap' }}>
              {text}
            </Typography>
          </Box>
        </Box>
      )}
    </Box>
  )
}
