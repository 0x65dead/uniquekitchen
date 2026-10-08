import Link from 'next/link';
import { Suspense } from 'react';

import { CategoryChips } from '@/components/CategoryChips';
import { ArchMotif, KitchenHeroIllustration, SparkMark } from '@/components/BrandVisuals';
import { CategoryTile } from '@/components/CategoryTile';
import { MIN_RAIL_ITEMS, ProductRail } from '@/components/ProductRail';
import { PersonalizationCue } from '@/components/PersonalizationCue';
import { SkeletonRail, SkeletonStatus } from '@/components/Skeleton';
import { SpatialShowcase } from '@/components/SpatialShowcase';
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

export const dynamic = 'force-dynamic';

const NO_PRODUCTS: ProductSummary[] = [];
const NO_CATEGORIES: CategorySummary[] = [];
const NO_DEPARTMENTS = new Map<string, ProductSummary[]>();
const MAX_DEPARTMENT_RAILS = 3;

export default function HomePage() {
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
  const [featured, arrivals, bestsellers, categories, newest] = await Promise.all([
    readCatalogue(NO_PRODUCTS, () => listCurated('featured', 8)),
    readCatalogue(NO_PRODUCTS, () => listCurated('new-arrival', 8)),
    readCatalogue(NO_PRODUCTS, () => listCurated('bestseller', 8)),
    readCatalogue(NO_CATEGORIES, () => listCategories()),
    readCatalogue(NO_DEPARTMENTS, () => listNewestByDepartment(8)),
  ]);

  const byslug = new Map(categories.map((category) => [category.slug, category]));
  const departments = CATEGORY_TAXONOMY.map((seed) => ({
    slug: seed.slug,
    name: seed.name,
    blurb: seed.description,
    imageCid: byslug.get(seed.slug)?.imageCid ?? null,
  }));

  const departmentRails = CATEGORY_TAXONOMY.map((department) => ({
    slug: department.slug,
    name: department.name,
    products: newest.get(department.slug) ?? NO_PRODUCTS,
  }))
    .filter((department) => department.products.length >= MIN_RAIL_ITEMS)
    .slice(0, MAX_DEPARTMENT_RAILS);

  const showcaseProduct = featured[0] ?? arrivals[0] ?? null;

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

      {showcaseProduct ? <SpatialShowcase product={showcaseProduct} /> : null}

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
