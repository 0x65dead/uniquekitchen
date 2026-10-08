'use client';

/**
 * The editable half of a product.
 *
 * Same fields as the create form, minus the two that are not editable and plus
 * the ones that only make sense once a product exists — specifications, tags,
 * and the four merchandising flags.
 *
 * The SKU is not here. Not read-only-and-posted: absent from the form body
 * entirely, and `updateProduct` has no statement that writes `sku` on an
 * existing row. Renaming "Dining Table" to "Dining Set" is a label change; the
 * number is printed on packing lists and quoted back by customers over the
 * phone, and renumbering it would make those references point at nothing.
 *
 * The URL is not here either, and the reason is different. A published slug is a
 * link someone may have shared and a result a search engine may have indexed, so
 * it survives a rename. A product still in DRAFT has no public URL yet, so its
 * slug follows the name — which is why the preview below says which of the two
 * situations this product is in.
 */

import { useActionState, useMemo, useState } from 'react';

import { updateProductAction } from '@/app/_actions/admin-catalogue';
import { PremiumSelect } from '@/components/PremiumSelect';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import type { AdminProductDetail, CategoryOption } from '@/server/catalogue-admin';
import { IdentifierPreview } from './IdentifierPreview';
import styles from './page.module.css';

const PRICE_SHAPE = /^\d{1,10}(\.\d{1,2})?$/;

/** `{Material: 'Oak'}` → `Material: Oak`, one per line, as the schema reads it. */
function toSpecLines(specifications: Record<string, string>): string {
  return Object.entries(specifications)
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n');
}

export function EditProductForm({
  product,
  categories,
}: {
  product: AdminProductDetail;
  categories: CategoryOption[];
}) {
  const [state, action, pending] = useActionState(updateProductAction, IDLE_ACTION_STATE);

  const [name, setName] = useState(product.name);
  const [categoryId, setCategoryId] = useState(product.category_id);
  const [price, setPrice] = useState((Number(product.price_kobo) / 100).toFixed(2).replace(/\.00$/, ''));

  const grouped = useMemo(() => {
    const groups = new Map<string, CategoryOption[]>();
    for (const option of categories) {
      const bucket = groups.get(option.group);
      if (bucket) bucket.push(option);
      else groups.set(option.group, [option]);
    }
    return [...groups];
  }, [categories]);

  const priceOk = PRICE_SHAPE.test(price) && Number(price) > 0;
  const ready = name.trim().length >= 2 && categoryId !== '' && priceOk;

  return (
    <form action={action} className={styles.form} noValidate>
      <input type="hidden" name="productId" value={product.id} />

      <section className={styles.section}>
        <h2>Product information</h2>

        <div className={styles.grid}>
          <div className={`${styles.field} ${styles.wide}`}>
            <label htmlFor="name">Product name</label>
            <input
              id="name"
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={200}
              required
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="categoryId">Category</label>
            <PremiumSelect
              id="categoryId"
              name="categoryId"
              value={categoryId}
              options={grouped.flatMap(([group, options]) =>
                options.map((option) => ({
                  value: option.id,
                  label: option.name,
                  meta: group,
                })),
              )}
              placeholder="Select a category"
              title="Choose a product category"
              searchPlaceholder="Search categories…"
              required
              onChange={setCategoryId}
            />
          </div>
        </div>

        <IdentifierPreview
          skuPrefix={null}
          nextNumber={null}
          name={name}
          existing={{ sku: product.sku, slug: product.slug }}
        />

        <div className={`${styles.field} ${styles.wide}`}>
          <label htmlFor="description">Description</label>
          <textarea
            id="description"
            name="description"
            rows={6}
            maxLength={5000}
            defaultValue={product.description ?? ''}
          />
        </div>
      </section>

      <section className={styles.section}>
        <h2>Pricing</h2>

        <div className={styles.grid}>
          <div className={styles.field}>
            <label htmlFor="priceNaira">Price (₦)</label>
            <input
              id="priceNaira"
              name="priceNaira"
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              required
            />
            {price !== '' && !priceOk ? (
              <p className={styles.error}>Enter an amount in naira, e.g. 450000.</p>
            ) : null}
            <p className={styles.hint}>
              Changing this does not change what any existing order was charged — order lines keep
              the price they were placed at.
            </p>
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <h2>Details</h2>
        <p className={styles.sectionLede}>
          Specifications appear as a table on the product page. One per line, as{' '}
          <code>Label: value</code>.
        </p>

        <div className={`${styles.field} ${styles.wide}`}>
          <label htmlFor="specifications">Specifications</label>
          <textarea
            id="specifications"
            name="specifications"
            rows={5}
            maxLength={4000}
            placeholder={'Material: Solid oak\nSeats: 6\nDimensions: 180 × 90 × 75 cm'}
            defaultValue={toSpecLines(product.specifications)}
          />
        </div>

        <div className={`${styles.field} ${styles.wide}`}>
          <label htmlFor="tags">Tags</label>
          <input
            id="tags"
            name="tags"
            maxLength={600}
            defaultValue={product.tags.join(', ')}
            placeholder="dining, oak, six-seater"
          />
          <p className={styles.hint}>Comma-separated. Used for search and related products.</p>
        </div>
      </section>

      <section className={styles.section}>
        <h2>Publishing</h2>

        <div className={styles.grid}>
          <div className={styles.field}>
            <label htmlFor="status">Status</label>
            <PremiumSelect
              id="status"
              name="status"
              defaultValue={product.status}
              options={[
                { value: 'DRAFT', label: 'Draft', meta: 'Not on the storefront' },
                { value: 'PUBLISHED', label: 'Published', meta: 'Findable and purchasable' },
                { value: 'ARCHIVED', label: 'Disabled', meta: 'Cannot be bought; history kept' },
              ]}
              placeholder="Select status"
              title="Choose publishing status"
            />
            <p className={styles.hint}>
              Disabling blocks new purchases and removes it from the shop. Orders that already
              contain it are untouched.
            </p>
          </div>
        </div>

        <div className={styles.checks}>
          <label className={styles.check}>
            <input type="checkbox" name="isFeatured" value="on" defaultChecked={product.is_featured} />
            Featured
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              name="isBestseller"
              value="on"
              defaultChecked={product.is_bestseller}
            />
            Bestseller
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              name="isNewArrival"
              value="on"
              defaultChecked={product.is_new_arrival}
            />
            New arrival
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              name="requiresQuote"
              value="on"
              defaultChecked={product.requires_quote}
            />
            Quote required — cannot be bought directly
          </label>
        </div>

        <div className={styles.actions}>
          <button
            type="submit"
            className="uk-button uk-button--brass"
            disabled={pending || !ready}
            data-testid="save-product"
          >
            {pending ? 'Saving…' : 'Save changes'}
          </button>
        </div>

        {state.at !== null ? (
          <p role={state.ok ? 'status' : 'alert'} className={state.ok ? styles.success : styles.error}>
            {state.message}
          </p>
        ) : null}
      </section>
    </form>
  );
}
