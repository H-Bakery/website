/**
 * Bilder für Instagram und Facebook ableiten (TASK-102). Das Original bleibt
 * unverändert; je Kanal entsteht (und wird gemerkt) eine abgeleitete Datei
 * unter `<MEDIEN_DIR>/abgeleitet/`:
 *
 * - immer sRGB-JPEG, Drehung nach EXIF angewendet, Transparenz auf die
 *   Markenfarbe gesetzt;
 * - Instagram-Feed und Karussell: höchstens 1440 px breit, Seitenverhältnis
 *   zwischen 4:5 und 1,91:1 - was darüber oder darunter liegt, wird **mit der
 *   Markenfarbe aufgefüllt, nicht beschnitten** (so bleibt das Produkt
 *   vollständig im Bild); höchstens 8 MB;
 * - Instagram-Story: 1080 x 1920 (9:16), das Bild wird eingepasst und
 *   aufgefüllt; höchstens 8 MB;
 * - Facebook: längste Kante höchstens 2048 px, Seitenverhältnis bleibt;
 *   höchstens 4 MB.
 *
 * Was nicht geht (nicht lesbar, zu klein, trotz Kompression zu groß), wirft
 * einen `ChannelError` mit deutschem Text - vor jeder Anfrage an Meta.
 */
import * as fs from 'fs'
import * as path from 'path'

import { ChannelError } from './meta/graph'

export type BildProfil = 'instagram-feed' | 'instagram-story' | 'facebook'

/** Markenfarbe zum Auffüllen (helles Mehl-/Brotbeige). */
export const BRAND_BG = '#f6efe6'
const MB = 1024 * 1024
const IG_MIN_RATIO = 4 / 5
const IG_MAX_RATIO = 1.91
const QUALITIES = [90, 82, 74, 66, 58]

const LIMITS: Record<BildProfil, number> = {
  'instagram-feed': 8 * MB,
  'instagram-story': 8 * MB,
  facebook: 4 * MB,
}

export interface AbgeleitetesBild {
  path: string
  mime: 'image/jpeg'
  size: number
}

/** Zielmaße nach dem Auffüllen (`canvas`) und Skalierung (`width`). */
export function planBild(
  profil: BildProfil,
  w: number,
  h: number
): { canvasW: number; canvasH: number; outW: number; outH: number } {
  if (profil === 'instagram-story') {
    return { canvasW: w, canvasH: h, outW: 1080, outH: 1920 }
  }
  if (profil === 'facebook') {
    const scale = Math.min(1, 2048 / Math.max(w, h))
    return {
      canvasW: w,
      canvasH: h,
      outW: Math.max(1, Math.round(w * scale)),
      outH: Math.max(1, Math.round(h * scale)),
    }
  }
  let cw = w
  let ch = h
  const ratio = w / h
  if (ratio < IG_MIN_RATIO) cw = Math.ceil(h * IG_MIN_RATIO)
  else if (ratio > IG_MAX_RATIO) ch = Math.ceil(w / IG_MAX_RATIO)
  const scale = Math.min(1, 1440 / cw)
  return {
    canvasW: cw,
    canvasH: ch,
    outW: Math.max(1, Math.round(cw * scale)),
    outH: Math.max(1, Math.round(ch * scale)),
  }
}

export async function bildAbleiten(
  source: string,
  dir: string,
  profil: BildProfil
): Promise<AbgeleitetesBild> {
  const target = path.join(dir, `${path.basename(source)}.${profil}.jpg`)
  try {
    const have = fs.statSync(target)
    if (have.mtimeMs >= fs.statSync(source).mtimeMs && have.size > 0) {
      return { path: target, mime: 'image/jpeg', size: have.size }
    }
  } catch {
    // noch nicht abgeleitet
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const sharp = require('sharp')
  let base: Buffer
  let w: number
  let h: number
  try {
    const out = await sharp(source, {
      failOn: 'error',
      limitInputPixels: 80_000_000,
    })
      .rotate()
      .flatten({ background: BRAND_BG })
      .toColourspace('srgb')
      .png()
      .toBuffer({ resolveWithObject: true })
    base = out.data
    w = out.info.width
    h = out.info.height
  } catch {
    throw new ChannelError(
      'Das Bild lässt sich nicht lesen - bitte ein anderes Foto hochladen.',
      'medium'
    )
  }
  if (Math.min(w, h) < 200 || (profil !== 'facebook' && w < 320)) {
    throw new ChannelError(
      'Das Bild ist für diesen Kanal zu klein (mindestens 320 Pixel Breite).',
      'medium'
    )
  }
  const plan = planBild(profil, w, h)
  let pipeline = sharp(base)
  if (profil === 'instagram-story') {
    pipeline = pipeline.resize(1080, 1920, {
      fit: 'contain',
      background: BRAND_BG,
    })
  } else {
    const padW = plan.canvasW - w
    const padH = plan.canvasH - h
    if (padW > 0 || padH > 0) {
      pipeline = pipeline.extend({
        left: Math.floor(padW / 2),
        right: Math.ceil(padW / 2),
        top: Math.floor(padH / 2),
        bottom: Math.ceil(padH / 2),
        background: BRAND_BG,
      })
    }
    pipeline = pipeline.resize(plan.outW, plan.outH, { fit: 'fill' })
  }
  pipeline = pipeline.toColourspace('srgb')
  fs.mkdirSync(dir, { recursive: true })
  for (const quality of QUALITIES) {
    const data: Buffer = await pipeline.clone().jpeg({ quality }).toBuffer()
    if (data.length <= LIMITS[profil]) {
      const tmp = `${target}.${process.pid}.tmp`
      fs.writeFileSync(tmp, data, { mode: 0o640 })
      fs.renameSync(tmp, target)
      return { path: target, mime: 'image/jpeg', size: data.length }
    }
  }
  throw new ChannelError(
    `Das Bild ist auch nach dem Verkleinern größer als ${
      LIMITS[profil] / MB
    } MB - bitte ein kleineres Foto nehmen.`,
    'medium'
  )
}
