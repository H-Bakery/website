/**
 * TASK-102 (B1/B2): Bilder für Instagram/Facebook ableiten - Maße,
 * Seitenverhältnis (auffüllen statt beschneiden), sRGB-JPEG, Größe, Meldungen.
 */
import * as fs from 'fs'
import * as path from 'path'

import sharp from 'sharp'

import { bildAbleiten, planBild } from '../../src/services/beitraege-bild'
import { removeTempDirs, tempDir } from '../helpers/hqProducts'

afterAll(() => removeTempDirs())

async function source(
  dir: string,
  name: string,
  w: number,
  h: number,
  extra: Record<string, unknown> = {}
) {
  const file = path.join(dir, name)
  await sharp({
    create: { width: w, height: h, channels: 3, background: '#a63' },
    ...extra,
  })
    .jpeg()
    .toFile(file)
  return file
}

describe('planBild', () => {
  it('Instagram-Feed: 4:5 bis 1,91:1, höchstens 1440 px breit', () => {
    expect(planBild('instagram-feed', 1000, 1000)).toMatchObject({
      outW: 1000,
      outH: 1000,
    })
    // zu breit (6:1) → Höhe wird aufgefüllt
    const wide = planBild('instagram-feed', 2400, 400)
    expect(wide.outW).toBe(1440)
    expect(wide.outW / wide.outH).toBeLessThanOrEqual(1.91 + 0.01)
    // zu hoch (1:3) → Breite wird aufgefüllt
    const tall = planBild('instagram-feed', 600, 1800)
    expect(tall.outW / tall.outH).toBeGreaterThanOrEqual(0.8 - 0.01)
  })
  it('Story 9:16 (1080x1920), Facebook behält das Verhältnis', () => {
    expect(planBild('instagram-story', 500, 500)).toMatchObject({
      outW: 1080,
      outH: 1920,
    })
    const fb = planBild('facebook', 4000, 3000)
    expect(Math.max(fb.outW, fb.outH)).toBe(2048)
    expect(fb.outW / fb.outH).toBeCloseTo(4 / 3, 2)
  })
})

describe('bildAbleiten', () => {
  it('wandelt um, merkt die Datei und lässt das Original unverändert', async () => {
    const dir = tempDir('bild-')
    const src = await source(dir, 'a.jpg', 3000, 2000)
    const before = fs.readFileSync(src)
    const out = await bildAbleiten(
      src,
      path.join(dir, 'abgeleitet'),
      'facebook'
    )
    const meta = await sharp(out.path).metadata()
    expect(meta.format).toBe('jpeg')
    expect(meta.width).toBe(2048)
    expect(meta.space).toBe('srgb')
    expect(out.size).toBeLessThanOrEqual(4 * 1024 * 1024)
    expect(fs.readFileSync(src).equals(before)).toBe(true)
    const again = await bildAbleiten(
      src,
      path.join(dir, 'abgeleitet'),
      'facebook'
    )
    expect(again.path).toBe(out.path)
  })

  it('füllt mit der Markenfarbe auf, statt zu beschneiden (Ecke ist Markenfarbe, Mitte das Bild)', async () => {
    const dir = tempDir('bild-')
    const src = await source(dir, 'b.jpg', 1600, 400)
    const out = await bildAbleiten(src, path.join(dir, 'x'), 'instagram-feed')
    const meta = await sharp(out.path).metadata()
    expect(
      (meta.width as number) / (meta.height as number)
    ).toBeLessThanOrEqual(1.92)
    const { data, info } = await sharp(out.path)
      .raw()
      .toBuffer({ resolveWithObject: true })
    const px = (x: number, y: number) => [
      ...data.subarray(
        (y * info.width + x) * info.channels,
        (y * info.width + x) * info.channels + 3
      ),
    ]
    const corner = px(2, 2)
    expect(corner[0]).toBeGreaterThan(230) // helles Beige
    const middle = px(Math.floor(info.width / 2), Math.floor(info.height / 2))
    expect(middle[0]).toBeLessThan(200) // das (braune) Bild
  })

  it('Story: 1080x1920', async () => {
    const dir = tempDir('bild-')
    const src = await source(dir, 'c.jpg', 800, 800)
    const out = await bildAbleiten(src, path.join(dir, 'x'), 'instagram-story')
    const meta = await sharp(out.path).metadata()
    expect([meta.width, meta.height]).toEqual([1080, 1920])
  })

  it('klare deutsche Meldung: nicht lesbar, zu klein', async () => {
    const dir = tempDir('bild-')
    const broken = path.join(dir, 'd.jpg')
    fs.writeFileSync(broken, 'kein bild')
    await expect(
      bildAbleiten(broken, path.join(dir, 'x'), 'facebook')
    ).rejects.toMatchObject({
      kind: 'medium',
      userMessage: expect.stringMatching(/nicht lesen/),
    })
    const tiny = await source(dir, 'e.jpg', 100, 100)
    await expect(
      bildAbleiten(tiny, path.join(dir, 'x'), 'instagram-feed')
    ).rejects.toMatchObject({
      userMessage: expect.stringMatching(/zu klein/),
    })
  })
})
