import page from '../../components/subpage.module.css'
import News from '../../components/home/news'
import { Breadcrumbs } from '../../components/Hero'
import Wheat from '../../components/icons/Wheat'
import { getAllNews } from '../../services/newsService'
import { SITE_URL } from '../../config/legal'
import { pageOpenGraph } from '../../lib/seo/pageMetadata'
import { Metadata } from 'next'
import styles from '../../components/home/news/news.module.css'

const title = 'Neuigkeiten aus der Backstube – Bäckerei Heusser'
const description =
  'Neues aus der Bäckerei Heusser in Homburg-Kirrberg. Entdecken Sie unsere Backstube auf Instagram und stöbern Sie in früheren Meldungen im Archiv.'

export const metadata: Metadata = {
  alternates: { canonical: '/news' },
  title,
  description,
  openGraph: pageOpenGraph({ url: `${SITE_URL}/news`, title, description }),
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: ['/og-image.jpg'],
  },
}

export default function NewsPage() {
  const news = getAllNews()
  return (
    <div className={page.page}>
      <div className={page.width}>
        <Breadcrumbs current="Neuigkeiten" />
        <div className={styles.masthead}>
          <Wheat className={styles.wheat} />
          <h1 className={page.title}>
            Neuigkeiten <em>aus der Backstube</em>
          </h1>
          <Wheat className={styles.wheat} />
        </div>
        <News news={news} />
      </div>
    </div>
  )
}
