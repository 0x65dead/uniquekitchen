'use client';

/**
 * "Add product", in five sections.
 *
 * The sections are the order the information actually arrives in: what the thing
 * is, what it costs and how many there are, how it gets to the customer, what it
 * looks like, and whether anyone can see it yet. Nothing in section one can be
 * filled in wrongly enough to matter, which is the point of putting it first.
 *
 * Two fields are missing on purpose. There is no SKU box and no URL box: both
 * are generated, both are shown read-only beside the fields they derive from,
 * and neither is posted — `productCreateSchema` has no property to receive one,
 * so an admin cannot type an identifier any more than a customer can type an
 * order total.
 *
 * The buttons are the status. "Save draft" posts `DRAFT` and "Create product"
 * posts `PUBLISHED`, because a submit button's own name and value are what get
 * serialised, so there is no third place where the two could disagree. Nothing
 * publishes by accident: the draft button is the primary one.
 *
 * Client-side checks here are a courtesy — they stop the round trip and put the
 * complaint next to the field. Every one of them is repeated server-side in
 * `lib/validation.ts`, which is the one that counts.
 */

import { useActionState, useMemo, useState } from 'react';

import { createProductAction } from '@/app/_actions/admin-catalogue';
import { PremiumSelect } from '@/components/PremiumSelect';
import { IDLE_ACTION_STATE } from '@/lib/action-state';
import type { CategoryOption } from '@/server/catalogue-admin';
import { DeliveryRowsField, isCompleteRow, type DraftDeliveryRow } from './DeliveryRowsField';
import { IdentifierPreview } from './IdentifierPreview';
import { MediaUploadField } from './MediaUploadField';
import styles from './page.module.css';

const PRICE_SHAPE = /^\d{1,10}(\.\d{1,2})?$/;

export function CreateProductForm({ categories }: { categories: CategoryOption[] }) {
  const [state, action, pending] = useActionState(createProductAction, IDLE_ACTION_STATE);

  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('0');
  const [delivery, setDelivery] = useState<DraftDeliveryRow[]>([]);

  const grouped = useMemo(() => {
    const groups = new Map<string, CategoryOption[]>();
    for (const option of categories) {
      const bucket = groups.get(option.group);
      if (bucket) bucket.push(option);
      else groups.set(option.group, [option]);
    }
    return [...groups];
  }, [categories]);

  const chosen = categories.find((option) => option.id === categoryId) ?? null;

  const priceOk = PRICE_SHAPE.test(price) && Number(price) > 0;
  const quantityOk = /^\d{1,7}$/.test(quantity);
  const deliveryOk = delivery.every(isCompleteRow);
  const ready = name.trim().length >= 2 && categoryId !== '' && priceOk && quantityOk && deliveryOk;

  return (
    <form action={action} className={styles.form} noValidate>
      <section className={styles.section}>
        <h2>1. Product information</h2>
        <p className={styles.sectionLede}>
          The name is the only thing here a customer sees. The SKU and the web address are worked out
          from it and from the category.
        </p>

        <div className={styles.grid}>
          <div className={`${styles.field} ${styles.wide}`}>
            <label htmlFor="name">Product name</label>
            <input
              id="name"
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={200}
              autoComplete="off"
              required
            />
            {name !== '' && name.trim().length < 2 ? (
              <p className={styles.error}>Give the product a name of at least two characters.</p>
            ) : null}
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
            <p className={styles.hint}>
              Sets the department code in the SKU. A product can be moved later; its SKU will not
              change.
            </p>
          </div>
        </div>

        <IdentifierPreview
          skuPrefix={chosen?.skuPrefix ?? null}
          nextNumber={chosen?.nextNumber ?? null}
          name={name}
        />

        <div className={`${styles.field} ${styles.wide}`}>
          <label htmlFor="description">Description</label>
          <textarea id="description" name="description" rows={5} maxLength={5000} />
        </div>
      </section>

      <section className={styles.section}>
        <h2>2. Pricing and inventory</h2>
        <p className={styles.sectionLede}>
          Prices are held in kobo as whole numbers, so ₦450,000 is stored exactly. Enter naira; two
          decimal places at most.
        </p>

        <div className={styles.grid}>
          <div className={styles.field}>
            <label htmlFor="priceNaira">Price (₦)</label>
            <input
              id="priceNaira"
              name="priceNaira"
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder="450000"
              required
            />
            {price !== '' && !priceOk ? (
              <p className={styles.error}>
                Enter an amount in naira, digits only, e.g. 450000 or 450000.50.
              </p>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="quantity">Opening stock</label>
            <input
              id="quantity"
              name="quantity"
              type="number"
              min="0"
              step="1"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              required
            />
            {quantity !== '' && !quantityOk ? (
              <p className={styles.error}>Enter a whole number of units, 0 or more.</p>
            ) : null}
            <p className={styles.hint}>
              Units on the shelf now. Reserved units are tracked separately as orders come in.
            </p>
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <h2>3. Delivery</h2>
        <p className={styles.sectionLede}>
          Optional. Add a state only where this product differs from the standard zone rates — a
          two-hour run to a neighbouring state, say, or a surcharge for something bulky.
        </p>

        <DeliveryRowsField rows={delivery} onChange={setDelivery} />
      </section>

      <section className={styles.section}>
        <h2>4. Media</h2>
        <p className={styles.sectionLede}>
          Images upload as you choose them and are attached when the product is saved. You can add
          more, reorder them and pick the main one afterwards.
        </p>

        <MediaUploadField />
      </section>

      <section className={styles.section}>
        <h2>5. Publishing</h2>
        <p className={styles.sectionLede}>
          Save as a draft to keep it off the storefront while you add images and check the details.
          Publishing makes it findable, purchasable and priceable straight away.
        </p>

        <div className={styles.actions}>
          <button
            type="submit"
            name="status"
            value="DRAFT"
            className="uk-button uk-button--brass"
            disabled={pending || !ready}
          >
            {pending ? 'Saving…' : 'Save draft'}
          </button>

          <button
            type="submit"
            name="status"
            value="PUBLISHED"
            className="uk-button"
            disabled={pending || !ready}
          >
            {pending ? 'Saving…' : 'Create product'}
          </button>
        </div>

        {!ready ? (
          <p className={styles.hint}>
            Fill in a name, a category, a price and a stock figure — and finish any delivery row you
            have started — and both buttons become available.
          </p>
        ) : null}

        {state.at !== null ? (
          <p role={state.ok ? 'status' : 'alert'} className={state.ok ? styles.success : styles.error}>
            {state.message}
          </p>
        ) : null}
      </section>
    </form>
  );
}
