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
        <div className={styles.heroGlow} aria-hidden="true" />
        <div className={`uk-container ${styles.heroInner}`}>
          <div className={styles.heroCopy}>
            <div className={styles.heroMeta}>
              <span>01 / Unique Kitchen</span>
              <span>Home, made personal</span>
            </div>
            <p className={styles.heroEyebrow}>A Nigerian home, beautifully considered</p>
            <h1 className={styles.heroTitle}>
              Your home
              <em> deserves more</em>
              than ordinary.
            </h1>
            <p className={styles.heroLede}>
              Bespoke kitchens, considered furniture, fabrics, lighting and the pieces that make a
              room feel like yours.
            </p>
            <div className={styles.heroActions}>
              <Link className="uk-button uk-button--brass uk-button--lg" href="/kitchen-design">
                Design your kitchen <span aria-hidden="true">↗</span>
              </Link>
              <Link className={styles.heroTextLink} href="/shop">
                Explore the collection <span aria-hidden="true">→</span>
              </Link>
            </div>
            <CategoryChips />
            <PersonalizationCue />
          </div>

          <div className={styles.heroVisual}>
            <div className={styles.heroVisualTop}>
              <span>Collection / 2026</span>
              <span>Measured · made · delivered</span>
            </div>
            <div className={styles.heroVisualFrame}>
              <div className={styles.heroVisualHalo} aria-hidden="true" />
              <div className={styles.heroVisualArch} aria-hidden="true" />
              <KitchenHeroIllustration />
              <div className={styles.heroVisualNote}>
                <span>01</span>
                <strong>The kitchen as a room, not a product.</strong>
              </div>
            </div>
            <div className={styles.heroVisualBottom}>
              <span>Made in Nigeria</span>
              <span>Scroll to explore ↓</span>
            </div>
          </div>
        </div>

        <ul className={styles.assurances} aria-label="Why shop with Unique Kitchen">
          <li><span>01</span><strong>Measured & fitted</strong><small>Built around your room</small></li>
          <li><span>02</span><strong>Curated catalogue</strong><small>For every room at home</small></li>
          <li><span>03</span><strong>₦ pricing</strong><small>Clear before checkout</small></li>
          <li><span>04</span><strong>Nationwide delivery</strong><small>Quoted by your state</small></li>
        </ul>
      </section>

      <Suspense fallback={<BelowTheFoldSkeleton />}>
        <BelowTheFold />
      </Suspense>

      <section className={styles.quoteBand}>
        <div className={`uk-container ${styles.quoteBandInner}`}>
          <div>
            <p className="uk-eyebrow"><SparkMark className={styles.spark} /> The Unique Kitchen service</p>
            <h2>Start with the room.<br /><em>We will handle the rest.</em></h2>
          </div>
          <div>
            <p>
              Tell us about your space, taste and budget. We will turn eight short answers into a
              measured kitchen concept and written quote.
            </p>
            <Link className="uk-button uk-button--brass uk-button--lg" href="/kitchen-design">
              Start your kitchen journey
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

function BelowTheFoldSkeleton() {
  return (
    <div className="uk-container">
      <SkeletonStatus label="Curating the collection" />
      <div className="uk-section"><SkeletonRail /></div>
      <div className="uk-section"><SkeletonRail /></div>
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
    <div className={styles.collection}>
      <div className="uk-container">
        <section className={`uk-section ${styles.departments}`}>
          <div className={styles.sectionIntro}>
            <div>
              <p className="uk-eyebrow">Explore the home</p>
              <h2>Shop by room, mood<br /><em>or material.</em></h2>
            </div>
            <div className={styles.sectionIntroSide}>
              <p>From the kitchen at the centre of the home to the details that finish a room.</p>
              <Link href="/shop">View all products <span aria-hidden="true">↗</span></Link>
            </div>
          </div>
          <div className={styles.departmentGrid}>
            {departments.map((department, index) => (
              <CategoryTile
                key={department.slug}
                name={department.name}
                slug={department.slug}
                blurb={department.blurb}
                imageCid={department.imageCid}
                size={index === 0 ? 'lg' : 'sm'}
              />
            ))}
          </div>
        </section>

        {showcaseProduct ? <SpatialShowcase product={showcaseProduct} /> : null}

        <section className={styles.editorialRail}>
          <div className={styles.railLead}>
            <span>02</span>
            <p className="uk-eyebrow">The collection</p>
            <h2>Pieces that make the room.</h2>
            <p>Selected for Nigerian homes. Chosen for how they live together.</p>
          </div>
          <div>
            <ProductRail title="Featured this month" description="Chosen by our showroom team." products={featured} href="/shop?sort=relevance" priority />
          </div>
        </section>

        <div className={styles.railSection}>
          <ProductRail title="New arrivals" description="Fresh pieces across the collection." products={arrivals} href="/shop?sort=newest" />
        </div>

        {departmentRails.map((department) => (
          <div className={styles.railSection} key={department.slug}>
            <ProductRail title={`New in ${department.name}`} products={department.products} href={`/c/${department.slug}`} hrefLabel="Explore department" />
          </div>
        ))}

        <div className={styles.railSection}>
          <ProductRail title="Showroom picks" description="The pieces our showroom team keeps coming back to." products={bestsellers} href="/shop?sort=relevance" />
        </div>
      </div>
    </div>
  );
}
