import page from '../../components/subpage.module.css'
import News from '../../components/home/news'
import Hero from '../../components/Hero'
import { getAllNews } from '../../services/newsService'
import { Metadata } from 'next'

export const metadata: Metadata = {
  alternates: { canonical: '/news' },
  title: 'Neuigkeiten - Bäckerei Heusser',
  description:
    'Aktuelle Neuigkeiten und Angebote aus der Bäckerei Heusser. Erfahren Sie mehr über unsere neuesten Produkte und Aktionen.',
  keywords: 'Neuigkeiten, Angebote, Aktionen, News, Bäckerei',
}

export default function NewsPage() {
  const news = getAllNews()

  return (
    <div className={page.page}>
      <Hero title="Neuigkeiten" />
      <div className={`${page.width} ${page.block}`}>
        <News news={news} />
      </div>
    </div>
  )
}
