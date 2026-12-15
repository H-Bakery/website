import page from '../../components/subpage.module.css'
import News from '../../components/home/news'
import { Breadcrumbs } from '../../components/Hero'
import Wheat from '../../components/icons/Wheat'
import { getAllNews } from '../../services/newsService'
import { Metadata } from 'next'
import styles from '../../components/home/news/news.module.css'

export const metadata: Metadata = {
  alternates: { canonical: '/news' },
  title: 'Neuigkeiten aus der Backstube – Bäckerei Heusser',
  description:
    'Meldungen und Beiträge aus der Bäckerei Heusser in Homburg-Kirrberg. Hier finden Sie auch das Archiv unserer Backstube.',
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
