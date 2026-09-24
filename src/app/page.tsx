import Link from 'next/link';

import { CategoryTile } from '@/components/CategoryTile';
import { ProductRail } from '@/components/ProductRail';
import { CATEGORY_TAXONOMY } from '@/lib/taxonomy';
import { listCategories, listCurated, type CategorySummary, type ProductSummary } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';

import styles from './page.module.css';

/**
 * Prices, stock and curation change under the shop's feet, and the header reads
 * the visitor's cart cookie, so there is nothing here worth freezing at build
 * time. Rendering per request also means `next build` never needs a database.
 */
export const dynamic = 'force-dynamic';

const NO_PRODUCTS: ProductSummary[] = [];
const NO_CATEGORIES: CategorySummary[] = [];

export default async function HomePage() {
  // One round trip each, in parallel. A slow bestsellers query should not hold
  // up the featured rail.
  const [featured, arrivals, bestsellers, categories] = await Promise.all([
    readCatalogue(NO_PRODUCTS, () => listCurated('featured', 8)),
    readCatalogue(NO_PRODUCTS, () => listCurated('new-arrival', 8)),
    readCatalogue(NO_PRODUCTS, () => listCurated('bestseller', 8)),
    readCatalogue(NO_CATEGORIES, () => listCategories()),
  ]);

  // The taxonomy is the canonical department list and always renders; the
  // database supplies artwork and counts when it has them. Driving the grid
  // from the database alone would leave a brand-new shop with no navigation.
  const byslug = new Map(categories.map((category) => [category.slug, category]));
  const departments = CATEGORY_TAXONOMY.map((seed) => ({
    slug: seed.slug,
    name: seed.name,
    blurb: seed.description,
    imageCid: byslug.get(seed.slug)?.imageCid ?? null,
  }));

  return (
    <>
      <section className={styles.hero}>
        <div className={`uk-container ${styles.heroInner}`}>
          <p className={styles.heroEyebrow}>Made in Nigeria</p>
          <h1 className={styles.heroTitle}>
            Kitchens built to your room.
            <span> Everything else, ready to deliver.</span>
          </h1>
          <p className={styles.heroLede}>
            Fitted cabinetry measured and installed by our own team — alongside beds, décor,
            fabrics, appliances and lighting you can order today.
          </p>
          <div className={styles.heroActions}>
            <Link className="uk-button uk-button--brass uk-button--lg" href="/kitchen-design">
              Design your kitchen
            </Link>
            <Link className={`uk-button uk-button--lg ${styles.heroGhost}`} href="/shop">
              Shop the catalogue
            </Link>
          </div>
        </div>

        <ul className={styles.assurances}>
          <li>
            <strong>Measured and fitted</strong>
            <span>We survey your room, quote it, build it and install it.</span>
          </li>
          <li>
            <strong>Priced in naira</strong>
            <span>Every figure on the site is ₦, inclusive of what it says it includes.</span>
          </li>
          <li>
            <strong>Delivered nationwide</strong>
            <span>Delivery is quoted by state at checkout before you pay.</span>
          </li>
          <li>
            <strong>Tracked end to end</strong>
            <span>Every order gets a reference and a receipt you can verify.</span>
          </li>
        </ul>
      </section>

      <div className="uk-container">
        <section className={`uk-section ${styles.departments}`}>
          <div className={styles.sectionHead}>
            <h2>Shop by department</h2>
            <p className="uk-muted">Eleven departments, from fitted cabinetry to Atamfa.</p>
          </div>
          <div className={styles.departmentGrid}>
            {departments.map((department) => (
              <CategoryTile
                key={department.slug}
                name={department.name}
                slug={department.slug}
                blurb={department.blurb}
                imageCid={department.imageCid}
              />
            ))}
          </div>
        </section>

        <div className="uk-section">
          <ProductRail
            title="Featured this month"
            description="Chosen by our showroom team."
            products={featured}
            href="/shop?sort=relevance"
            priority
          />
        </div>

        <div className="uk-section">
          <ProductRail
            title="New arrivals"
            description="The most recent additions across every department."
            products={arrivals}
            href="/shop?sort=newest"
          />
        </div>
      </div>

      <section className={styles.band}>
        <div className={`uk-container uk-container--narrow ${styles.bandInner}`}>
          <p className="uk-eyebrow">Custom kitchens</p>
          <h2>Tell us about your kitchen and we will quote it</h2>
          <p>
            Answer eight short questions about your space, your style and your budget. We come back
            with a measured design and a written quote — no obligation, and nothing to pay to start.
          </p>
          <Link className="uk-button uk-button--brass uk-button--lg" href="/kitchen-design">
            Start your enquiry
          </Link>
        </div>
      </section>

      <div className="uk-container">
        <div className="uk-section">
          {/* Was "Bestsellers — What Nigerian homes are buying most", linking
              to ?sort=rating. Both claims were unsupported: no order has ever
              been paid, and no product has a review, so there is neither a
              sales ranking nor a rating to stand behind. The rail keeps its
              merchandising job — these are the products the showroom flags —
              and says so. See DECISIONS D9. */}
          <ProductRail
            title="Showroom picks"
            description="The pieces our showroom team keeps coming back to."
            products={bestsellers}
            href="/shop?sort=relevance"
          />
        </div>
      </div>
    </>
  );
}
