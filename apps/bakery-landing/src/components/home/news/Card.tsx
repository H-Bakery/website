import Link from 'next/link'
import Image from 'next/image'
import ArrowForward from '@mui/icons-material/ArrowForward'
import type { NewsItem } from '../../../services/newsService'
import page from '../../subpage.module.css'
import styles from './news.module.css'

export default function Card({
  item,
  priority,
}: {
  item: NewsItem
  priority: boolean
}) {
  const { name, category, image, shortDescription, slug, published } = item
  return (
    <article>
      <Link href={`/news/${slug}`} className={styles.card}>
        <div className={styles.image}>
          <Image
            src={image}
            alt=""
            fill
            sizes="(max-width: 740px) 90vw, 32vw"
            priority={priority}
          />
        </div>
        <p className={page.kicker}>
          {published} · {category}
        </p>
        <h2>{name}</h2>
        <p>{shortDescription}</p>
        <span className={page.link}>
          Beitrag lesen <ArrowForward />
        </span>
      </Link>
    </article>
  )
}
