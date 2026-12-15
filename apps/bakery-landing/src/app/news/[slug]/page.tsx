import Link from 'next/link'
import Image from 'next/image'
import History from '@mui/icons-material/History'
import ArrowBack from '@mui/icons-material/ArrowBack'
import { Breadcrumbs } from '../../../components/Hero'
import page from '../../../components/subpage.module.css'
import styles from './article.module.css'
import Publication from '../../../components/home/news/Publication'
import News from '../../../components/home/news'
import Brotplan from '../../../components/home/wochenanfebote'
import {
  getNewsBySlug,
  getAllSlugs,
  getAllNews,
} from '../../../services/newsService'
import { notFound } from 'next/navigation'
import MarkdownDisplay from '../../../components/MarkdownDisplay'
import { Metadata } from 'next'
import { SITE_URL } from '../../../config/legal'

interface NewsArticlePageProps {
  params: Promise<{
    slug: string
  }>
}

export async function generateMetadata({
  params,
}: NewsArticlePageProps): Promise<Metadata> {
  const { slug } = await params
  const news = getNewsBySlug(slug)

  if (!news) {
    return {
      title: 'Artikel nicht gefunden - Bäckerei Heusser',
    }
  }

  const title = `${news.name}${
    news.archived ? ' (Archiv)' : ''
  } – Bäckerei Heusser`
  const description = news.shortDescription
  const url = `${SITE_URL}/news/${slug}`
  const image = news.image?.startsWith('/')
    ? `${SITE_URL}${news.image}`
    : news.image || `${SITE_URL}/og-image.jpg`

  return {
    title,
    description,
    alternates: {
      canonical: `/news/${slug}`,
    },
    openGraph: {
      title,
      description,
      url,
      siteName: 'Bäckerei Heusser',
      type: 'article',
      locale: 'de_DE',
      images: [{ url: image, alt: news.name }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image],
    },
  }
}

/** Strip a leading markdown h1 ("# Title") – the article already renders the title. */
function stripLeadingH1(markdown: string): string {
  return markdown.replace(/^\s*#(?!#)[^\n]*\n+/, '')
}

export default async function NewsArticlePage({
  params,
}: NewsArticlePageProps) {
  const { slug } = await params

  const news = getNewsBySlug(slug)

  if (!news) {
    notFound()
  }

  const more = getAllNews()
    .filter((item) => item.slug !== news.slug)
    .slice(0, 2)

  return (
    <div className={page.page}>
      <div className={page.width}>
        <Breadcrumbs
          current={news.name}
          parent={{ label: 'Neuigkeiten', href: '/news' }}
        />
        <article className={styles.article}>
          <div className={styles.cover}>
            {news.image && (
              <Image
                src={news.image}
                alt=""
                fill
                sizes="(max-width: 1400px) 90vw, 1250px"
                priority
              />
            )}
            <div className={styles.heading}>
              <Publication item={news} />
              <h1 className={page.title}>{news.name}</h1>
            </div>
          </div>
          <div className={styles.text}>
            {news.archived && (
              <aside className={styles.notice}>
                <History />
                <span>
                  Dieser Beitrag stammt aus dem Archiv. Die Angaben können
                  veraltet sein.
                </span>
              </aside>
            )}
            <MarkdownDisplay
              content={stripLeadingH1(news.content || news.text)}
            />
            {news.brotplan && !news.archived && <Brotplan compact />}
            <div className={`${page.actions} ${styles.links}`}>
              <Link className={page.link} href="/news">
                <ArrowBack />
                Alle Neuigkeiten
              </Link>
              <Link className={page.secondary} href="/contact">
                Kontakt aufnehmen
              </Link>
            </div>
          </div>
        </article>
        <News news={more} more />
      </div>
    </div>
  )
}

export async function generateStaticParams() {
  const slugs = getAllSlugs()
  return slugs.map((slug) => ({
    slug,
  }))
}
