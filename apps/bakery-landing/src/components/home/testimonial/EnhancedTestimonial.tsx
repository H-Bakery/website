import Rating from '@mui/material/Rating'
import { TESTIMONIALS } from '../../../mocks/testimonials'
import styles from '../home.module.css'

export default function EnhancedTestimonial() {
  if (!TESTIMONIALS.length) return null

  return (
    <section className={styles.reviews} aria-labelledby="reviews-title">
      <h2 id="reviews-title">Was unsere Kunden sagen</h2>
      <div>
        {TESTIMONIALS.slice(0, 3).map(({ name, stars, text }, index) => (
          <figure key={index}>
            <Rating
              value={stars}
              readOnly
              size="small"
              sx={{ color: '#955d1d' }}
            />
            <blockquote>„{text}“</blockquote>
            <figcaption>{name} · Google-Rezension</figcaption>
          </figure>
        ))}
      </div>
      <a
        href="https://share.google/99F0UfUOhLCB8waq1"
        target="_blank"
        rel="noopener noreferrer"
      >
        Alle Bewertungen bei Google ansehen
      </a>
    </section>
  )
}
