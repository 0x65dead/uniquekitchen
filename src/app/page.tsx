import Link from 'next/link';
import { Suspense } from 'react';

import { CategoryChips } from '@/components/CategoryChips';
import { ArchMotif, KitchenHeroIllustration, SparkMark } from '@/components/BrandVisuals';
import { CategoryTile } from '@/components/CategoryTile';
import { MIN_RAIL_ITEMS, ProductRail } from '@/components/ProductRail';
import { SkeletonRail, SkeletonStatus } from '@/components/Skeleton';
import { CATEGORY_TAXONOMY } from '@/lib/taxonomy';
import {
  listCategories,
  listCurated,
  listNewestByDepartment,
  type CategorySummary,
  type ProductSummary,
} from '@/server/catalogue';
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
const NO_DEPARTMENTS = new Map<string, ProductSummary[]>();

/**
 * How many departments get a row of their own.
 *
 * Every department that has enough products would be eleven rows, which is a
 * catalogue dump rather than a front page. Three is enough to show the shape of
 * the shop and leave the department rail above as the way to the rest.
 */
const MAX_DEPARTMENT_RAILS = 3;

export default function HomePage() {
  /*
   * The hero and the department rail are deliberately outside the boundary
   * below: neither touches the database — the names come from the taxonomy
   * constant — so the first screen is in the first bytes of HTML and is complete
   * before any query returns. That is the whole point of splitting this page.
   */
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

          <CategoryChips />
          <PersonalizationCue />
        </div>

        <div className={styles.heroVisual} aria-hidden="false">
          <div className={styles.heroVisualFrame}>
            <span className={styles.heroVisualLabel}>The heart of the home</span>
            <KitchenHeroIllustration />
            <span className={styles.heroVisualStamp}>Designed · measured · fitted</span>
          </div>
        </div>

        {/*
         * Focusable because it scrolls.
         *
         * Unlike the department rail above, these panels contain no links, so a
         * keyboard user had no way to reach the ones off-screen — `axe` flags it
         * as `scrollable-region-focusable`, and it is right. `tabIndex` makes it
         * a stop that arrow keys can scroll, and the label is what a screen
         * reader announces on arrival; a tab stop that says nothing is its own
         * small cruelty.
         */}
        <ul className={styles.assurances} tabIndex={0} aria-label="How we work">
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

      {/*
       * An explicit boundary inside the page, not a `loading.tsx`.
       *
       * A route-level `loading.tsx` wraps the whole segment, and on a route that
       * hosts a server-action form that made the action hang about one time in
       * six — the finding written up in `docs/ui-overhaul/GATE-1-PROGRESS.md`.
       * The home page has no action form, but a boundary around below-the-fold
       * content only is the rule now regardless, because the next person to add
       * a form here should not have to rediscover that.
       */}
      <Suspense fallback={<BelowTheFoldSkeleton />}>
        <BelowTheFold />
      </Suspense>

      <section className={styles.band}>
        <div className={`uk-container uk-container--narrow ${styles.bandInner}`}>
          <p className="uk-eyebrow"><SparkMark className={styles.spark} /> Custom kitchens</p>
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
    </>
  );
}

/** Holds the space the rails will take, so their arrival moves nothing. */
function BelowTheFoldSkeleton() {
  return (
    <div className="uk-container">
      <SkeletonStatus label="Loading the catalogue" />
      <div className="uk-section">
        <SkeletonRail />
      </div>
      <div className="uk-section">
        <SkeletonRail />
      </div>
    </div>
  );
}

async function BelowTheFold() {
  // One round trip each, in parallel. A slow department query should not hold up
  // the featured rail.
  const [featured, arrivals, bestsellers, categories, newest] = await Promise.all([
    readCatalogue(NO_PRODUCTS, () => listCurated('featured', 8)),
    readCatalogue(NO_PRODUCTS, () => listCurated('new-arrival', 8)),
    readCatalogue(NO_PRODUCTS, () => listCurated('bestseller', 8)),
    readCatalogue(NO_CATEGORIES, () => listCategories()),
    readCatalogue(NO_DEPARTMENTS, () => listNewestByDepartment(8)),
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

  /*
   * Only departments that can fill a row get one.
   *
   * `ProductRail` would refuse to render fewer than `MIN_RAIL_ITEMS` anyway;
   * filtering here as well means the page does not emit a section wrapper and a
   * margin around something that is about to render nothing. No padding, no
   * "coming soon", and no rail built out of one product.
   */
  const departmentRails = CATEGORY_TAXONOMY.map((department) => ({
    slug: department.slug,
    name: department.name,
    products: newest.get(department.slug) ?? NO_PRODUCTS,
  }))
    .filter((department) => department.products.length >= MIN_RAIL_ITEMS)
    .slice(0, MAX_DEPARTMENT_RAILS);

  return (
    <div className="uk-container">
      <section className={`uk-section ${styles.departments} ${styles.visualSection}`}>
        <div className={styles.visualSectionHeader}>
          <div className={styles.sectionHead}>
            <h2>Shop by department</h2>
            <p className="uk-muted">Eleven departments, from fitted cabinetry to Atamfa.</p>
          </div>
          <ArchMotif className={styles.archMotif} />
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

      {/*
       * "New in <department>" is a statement about publish order, which is a
       * fact in the data — unlike a bestseller or a rating, which this shop has
       * no basis for. See DECISIONS D9.
       */}
      {departmentRails.map((department) => (
        <div className="uk-section" key={department.slug}>
          <ProductRail
            title={`New in ${department.name}`}
            products={department.products}
            href={`/c/${department.slug}`}
            hrefLabel="See the department"
          />
        </div>
      ))}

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
  );
}
