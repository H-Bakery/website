import fs from 'fs'
import path from 'path'
import matter from 'gray-matter'

export interface NewsItem {
  id: number
  slug: string
  name: string
  published: string
  archived?: boolean
  brotplan?: boolean
  category: string
  image: string
  shortDescription: string
  text: string
  content?: string
}

// Try multiple possible paths for the news directory
// This handles both running from workspace root and from app directory
function getNewsDirectory(): string {
  const possiblePaths = [
    path.join(process.cwd(), '../../content/news'), // Running from app directory to workspace root
    path.join(process.cwd(), 'content/news'), // Running from workspace root
    path.join(process.cwd(), '../content/news'), // Alternative path
  ]

  for (const possiblePath of possiblePaths) {
    if (fs.existsSync(possiblePath)) {
      console.log('Using news directory:', possiblePath)
      return possiblePath
    }
  }

  // Fallback to first option
  console.warn('Could not find news directory, using default path')
  return possiblePaths[0]
}

const newsDirectory = getNewsDirectory()

/**
 * Parse a published date. Content files use the German format 'DD.MM.YYYY';
 * ISO strings are accepted as a fallback.
 */
export function parsePublishedDate(published: string): Date {
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(published)
  if (isoDate)
    return new Date(
      Number(isoDate[1]),
      Number(isoDate[2]) - 1,
      Number(isoDate[3])
    )
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(published.trim())
  if (match) {
    const [, day, month, year] = match
    return new Date(Number(year), Number(month) - 1, Number(day))
  }
  return new Date(published)
}

export function getAllNews(): NewsItem[] {
  try {
    return getAllSlugs()
      .map(getNewsBySlug)
      .filter((item): item is NewsItem => item !== null)
      .sort(
        (a, b) =>
          parsePublishedDate(b.published).getTime() -
            parsePublishedDate(a.published).getTime() || b.id - a.id
      )
  } catch (error) {
    console.error('Error reading news files:', error)
    return []
  }
}

export function getNewsBySlug(slug: string): NewsItem | null {
  try {
    const filePath = path.join(newsDirectory, `${slug}.md`)
    const fileContents = fs.readFileSync(filePath, 'utf8')
    const { data, content } = matter(fileContents)

    return {
      id: data.id,
      slug: data.slug || slug,
      archived: data.archived === true,
      brotplan: data.brotplan === true,
      name: data.name,
      published:
        data.published instanceof Date
          ? data.published.toISOString().slice(0, 10)
          : String(data.published || ''),
      category: data.category,
      image: data.image,
      shortDescription: data.shortDescription || '',
      text: content,
      content,
    }
  } catch (error) {
    console.error(`Error reading news file for slug ${slug}:`, error)
    return null
  }
}

export function getAllSlugs(): string[] {
  try {
    const filenames = fs.readdirSync(newsDirectory)
    return filenames
      .filter((filename) => filename.endsWith('.md'))
      .map((filename) => filename.replace('.md', ''))
  } catch (error) {
    console.error('Error reading news directory:', error)
    return []
  }
}
