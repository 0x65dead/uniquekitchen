import Link from 'next/link';

import { browseHref, hasActiveFilters, koboToNairaField } from '@/lib/browse';
import { PremiumSelect } from '@/components/PremiumSelect';
import type { CatalogueFacets } from '@/server/catalogue';
import type { SearchInput } from '@/lib/validation';

import styles from './FilterPanel.module.css';

interface FilterPanelProps {
  path: string;
  input: SearchInput;
  facets: CatalogueFacets;
  /** Fixed on a category page, where the category is the page, not a filter. */
  lockCategory?: boolean;
}

/**
 * Catalogue filters as one GET form.
 *
 * Submitting replaces the whole query string, so every field the visitor did
 * not touch has to be carried explicitly — that is what the hidden inputs are
 * for. The alternative, patching the URL with JavaScript, would leave the
 * filters dead until the bundle arrives.
 */
export function FilterPanel({ path, input, facets, lockCategory = false }: FilterPanelProps) {
  const active = hasActiveFilters(input);
  const selectedTags = new Set(input.tags ?? []);
  const showCategories = !lockCategory && facets.categories.length > 1;
  const showTags = facets.tags.length > 0;
  const showPrice = facets.maxPriceKobo > facets.minPriceKobo;

  if (!showCategories && !showTags && !showPrice) return null;

  return (
    <form className={styles.panel} action={path} method="get">
      {/* Carried, not displayed: the search term and sort order belong to the
          URL just as much as the filters, and a GET form discards anything it
          does not post. */}
      {input.q ? <input type="hidden" name="q" value={input.q} /> : null}
      {input.sort !== 'relevance' ? <input type="hidden" name="sort" value={input.sort} /> : null}
      {lockCategory && input.category ? (
        <input type="hidden" name="category" value={input.category} />
      ) : null}

      <div className={styles.head}>
        <h2 className={styles.title}>Filter</h2>
        {active ? (
          <Link className={styles.clear} href={path}>
            Clear all
          </Link>
        ) : null}
      </div>

      {showCategories ? (
        <fieldset className={styles.group}>
          <legend className={styles.legend}>Department</legend>
          {/* The select is nested inside its label, so it needs no id — which
              matters here because the shop page renders this panel twice (a
              mobile disclosure and a desktop rail) and duplicate ids would
              make one of them unreachable by label. */}
          <label className={styles.selectLabel}>
            <span className={styles.srOnly}>Department</span>
            <PremiumSelect
              name="category"
              value={input.category ?? ''}
              options={facets.categories.map((category) => ({
                value: category.slug,
                label: category.name,
                meta: `${category.count} items`,
              }))}
              placeholder="All departments"
              title="Choose a department"
              searchPlaceholder="Search departments…"
            />
          </label>
        </fieldset>
      ) : null}

      {showPrice ? (
        <fieldset className={styles.group}>
          <legend className={styles.legend}>Price (₦)</legend>
          <div className={styles.priceRow}>
            <label className={styles.priceField}>
              <span className={styles.fieldLabel}>Min</span>
              <input
                className={styles.input}
                type="number"
                name="minPrice"
                inputMode="numeric"
                min={0}
                step={1000}
                placeholder={koboToNairaField(facets.minPriceKobo)}
                defaultValue={koboToNairaField(input.minPrice)}
              />
            </label>
            <label className={styles.priceField}>
              <span className={styles.fieldLabel}>Max</span>
              <input
                className={styles.input}
                type="number"
                name="maxPrice"
                inputMode="numeric"
                min={0}
                step={1000}
                placeholder={koboToNairaField(facets.maxPriceKobo)}
                defaultValue={koboToNairaField(input.maxPrice)}
              />
            </label>
          </div>
        </fieldset>
      ) : null}

      <fieldset className={styles.group}>
        <legend className={styles.srOnly}>Availability</legend>
        <label className={styles.check}>
          <input type="checkbox" name="inStock" value="true" defaultChecked={input.inStock === true} />
          <span>In stock only</span>
        </label>
      </fieldset>

      {showTags ? (
        <fieldset className={styles.group}>
          <legend className={styles.legend}>Style &amp; material</legend>
          <div className={styles.tags}>
            {facets.tags.map((entry) => (
              <label key={entry.tag} className={styles.check}>
                <input
                  type="checkbox"
                  name="tags"
                  value={entry.tag}
                  defaultChecked={selectedTags.has(entry.tag)}
                />
                <span>
                  {entry.tag} <span className={styles.count}>{entry.count}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <button className="uk-button" type="submit">
        Apply filters
      </button>
    </form>
  );
}

interface SortBarProps {
  path: string;
  input: SearchInput;
  options: readonly { value: SearchInput['sort']; label: string }[];
  total: number;
}

/**
 * Sort as links rather than a `<select>`: each ordering is its own URL, the
 * control needs no JavaScript to work, and on a phone a scrolling row of chips
 * beats a native picker wheel for a five-item list.
 */
export function SortBar({ path, input, options, total }: SortBarProps) {
  return (
    <div className={styles.sortBar}>
      <p className={styles.countPill} role="status">
        {total === 1 ? '1 item' : `${total.toLocaleString('en-NG')} items`}
      </p>
      <nav className={styles.sorts} aria-label="Sort products">
        <ul>
          {options.map((option) => {
            const current = option.value === input.sort;
            return (
              <li key={option.value}>
                <Link
                  className={`${styles.sort} ${current ? styles.sortCurrent : ''}`}
                  href={browseHref(path, input, { sort: option.value })}
                  aria-current={current ? 'true' : undefined}
                >
                  {option.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
