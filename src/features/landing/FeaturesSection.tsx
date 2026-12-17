import styles from './FeaturesSection.module.css';

const MEDIUM_PILLARS = [
  {
    numeral: '01',
    status: 'Mouse & Touch',
    title: 'Living Surface Physics',
    body: 'Continuous fingertip trails part dense condensation and displace fine moisture droplets, revealing crisp imagery beneath without jagged masks or ink artifacts.',
  },
  {
    numeral: '02',
    status: 'In-Browser Vision',
    title: 'Real-Time Hand Gesture',
    body: 'Local MediaPipe tracking turns an extended index finger into a contactless pen, thumb-index pinch into pen-up repositioning, and two-hand pinch or open palm into intuitive size and mist control.',
  },
  {
    numeral: '03',
    status: 'Material Profiles',
    title: 'Five Glass Atmospheres',
    body: 'Multi-scale FBM vapor fields, three-tier droplets with coalescence and gravity trails across Morning Mist, Winter Frost, Rainy Window, Heavy Fog, and Clear Glass.',
  },
  {
    numeral: '04',
    status: 'Studio Craft',
    title: 'Compare, Tune & Export',
    body: 'Inspect before-and-after reveal splits, step cleanly through tiled mask Undo/Redo history, save custom Atmosphere Lab presets, and capture high-DPI PNG snapshots locally.',
  },
];

export function FeaturesSection() {
  return (
    <section
      id="medium"
      className={styles.section}
      aria-labelledby="medium-heading"
    >
      <div className="container">
        <div className={styles.header}>
          <div>
            <span className={styles.kicker}>The Medium</span>
            <h2 id="medium-heading" className={styles.heading}>
              Atmosphere, optics, and quiet precision.
            </h2>
          </div>
          <p className={styles.subheading}>
            Every element of FuFu 2.0 is tuned to keep the glass pane central—no
            neon distractions, no external frame uploads, no decorative clutter.
          </p>
        </div>

        <div className={styles.indexGrid}>
          {MEDIUM_PILLARS.map((item) => (
            <article key={item.numeral} className={styles.indexItem}>
              <div className={styles.itemTop}>
                <span className={styles.numeral}>{item.numeral}</span>
                <span className={styles.status}>{item.status}</span>
              </div>
              <div>
                <h3 className={styles.itemTitle}>{item.title}</h3>
                <p className={styles.itemBody}>{item.body}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
