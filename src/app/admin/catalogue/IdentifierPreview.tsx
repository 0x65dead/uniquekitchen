'use client';

/**
 * The two identifiers an admin is never allowed to type.
 *
 * Both are read-only, and both are read-only for the same reason: they are
 * generated, and a text box would be an invitation to disagree with the
 * generator. The SKU's number comes from a counter row in the database and the
 * slug's suffix from a uniqueness check against the table, so neither can be
 * settled in a browser — what this shows is a faithful preview of what the
 * server will produce, labelled as a preview where it cannot be certain.
 *
 * The slug preview IS certain for a given name: `slugify` is the same pure
 * function the server calls, imported here rather than reimplemented, so the URL
 * shown is the URL created unless the name collides with an existing product —
 * in which case the server appends `-2` and says so.
 */

import { formatSku } from '@/lib/sku';
import { slugify } from '@/lib/slug';
import styles from './page.module.css';

type Props = {
  /** Department code for the chosen category, or null while none is chosen. */
  skuPrefix: string | null;
  /** Counter preview for that department, or null while none is chosen. */
  nextNumber: number | null;
  /** The name as typed, for the slug preview. */
  name: string;
  /** On the edit page the identifiers already exist; show those instead. */
  existing?: { sku: string; slug: string } | null;
};

export function IdentifierPreview({ skuPrefix, nextNumber, name, existing = null }: Props) {
  const slug = existing ? existing.slug : slugify(name);
  const sku = existing
    ? existing.sku
    : skuPrefix !== null && nextNumber !== null
      ? formatSku(skuPrefix, nextNumber)
      : '';

  return (
    <div className={styles.grid}>
      <div className={styles.field}>
        <label htmlFor="sku-preview">SKU</label>
        <input
          id="sku-preview"
          className={styles.readonly}
          value={sku}
          readOnly
          disabled
          placeholder="Choose a category"
          aria-describedby="sku-preview-hint"
          data-testid="sku-preview"
        />
        <p className={styles.hint} id="sku-preview-hint">
          {existing
            ? 'Permanent. Renaming the product or moving it between categories does not change its SKU.'
            : 'Generated from the category. The number is reserved when you save, so it moves up if another product is created first.'}
        </p>
      </div>

      <div className={styles.field}>
        <label htmlFor="slug-preview">Storefront URL</label>
        <input
          id="slug-preview"
          className={styles.readonly}
          value={slug === '' ? '' : `/p/${slug}`}
          readOnly
          disabled
          placeholder="/p/…"
          aria-describedby="slug-preview-hint"
          data-testid="slug-preview"
        />
        <p className={styles.hint} id="slug-preview-hint">
          {existing
            ? 'Kept stable once a product has been published, so links and search results do not break.'
            : slug === '' && name.trim() !== ''
              ? 'This name has no letters or digits that work in a URL, so the SKU will be used instead.'
              : 'Generated from the name. A number is added if another product already owns this URL.'}
        </p>
      </div>
    </div>
  );
}
