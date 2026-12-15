import { existsSync } from 'fs'
import { join } from 'path'
import { getAllNews, getAllSlugs, parsePublishedDate } from './newsService'

describe('newsService', () => {
  describe('parsePublishedDate', () => {
    it('parses German DD.MM.YYYY dates', () => {
      const d = parsePublishedDate('15.06.2022')
      expect(d.getFullYear()).toBe(2022)
      expect(d.getMonth()).toBe(5)
      expect(d.getDate()).toBe(15)
    })

    it('falls back to ISO parsing', () => {
      expect(parsePublishedDate('2024-01-02').getFullYear()).toBe(2024)
    })
  })

  it('behält bei ISO-Kalendertagen das Datum in der lokalen Zeitzone bei', () => {
    expect(parsePublishedDate('2025-03-01')).toEqual(new Date(2025, 2, 1))
  })

  describe('getAllNews', () => {
    it('sortiert nach Datum und am selben Tag nach absteigender ID', () => {
      const news = getAllNews()
      expect(news.map((item) => item.slug)).toEqual(
        expect.arrayContaining([
          'brotplan-kirrberg',
          'laden-in-3d',
          'veganes-gebaeck',
        ])
      )
      expect(
        news.filter((item) => item.archived).map((item) => item.slug)
      ).toEqual(
        expect.arrayContaining([
          'verkaufspartner-gesucht',
          'neue-abholstation',
          'aushilfe-gesucht',
        ])
      )
      for (let i = 1; i < news.length; i++) {
        const previous = parsePublishedDate(news[i - 1].published).getTime()
        const next = parsePublishedDate(news[i].published).getTime()
        expect(previous).toBeGreaterThanOrEqual(next)
        if (previous === next)
          expect(news[i - 1].id).toBeGreaterThan(news[i].id)
      }
    })

    it('liest jede Datei unter ihrem eigenen Slug mit eindeutigem Eintrag und lokalem Titelbild', () => {
      const news = getAllNews()
      expect(news.map((item) => item.slug).sort()).toEqual(getAllSlugs().sort())
      expect(new Set(news.map((item) => item.id)).size).toBe(news.length)
      for (const item of news) {
        expect(item.shortDescription.trim()).not.toBe('')
        expect(item.text.trim()).not.toBe('')
        expect(item.image).toMatch(/^\/assets\/images\/.+\.(jpg|webp)$/)
        expect(existsSync(join(__dirname, '../../public', item.image))).toBe(
          true
        )
      }
    })
  })
})
