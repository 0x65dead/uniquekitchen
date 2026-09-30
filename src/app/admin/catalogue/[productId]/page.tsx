/**
 * Admin → Catalogue → one product.
 *
 * Four panels with four different save paths, which is deliberate. The product
 * fields save as a set, because name, price and status are one editorial
 * decision. Stock, each delivery rule and each image save on their own, because
 * they are not: correcting the Kano fee should not require re-submitting the
 * description, and it should not be lost if the description has meanwhile become
 * invalid.
 */

import Link from 'next/link';
import { notFound } from 'next/navigation';

import { formatNaira } from '@/lib/money';
import { getAdminProduct, listCategoryOptions } from '@/server/catalogue-admin';
import {
  displayDuration,
  formatDeliveryWindow,
  listProductDeliveryRules,
} from '@/server/product-delivery';
import { listProductMedia } from '@/server/product-media';
import { requireStaff } from '@/server/session';
import { DeliveryRuleTable, type DeliveryRuleView } from '../DeliveryRuleTable';
import { EditProductForm } from '../EditProductForm';
import { InventoryForm } from '../InventoryForm';
import { ProductMediaManager } from '../ProductMediaManager';
import { RowActions } from '../RowActions';
import styles from '../page.module.css';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<string, string> = {
  PUBLISHED: 'Published',
  DRAFT: 'Draft',
  ARCHIVED: 'Disabled',
};

export default async function EditProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ productId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaff();

  const [{ productId }, query] = await Promise.all([params, searchParams]);
  const product = await getAdminProduct(productId);
  if (!product) notFound();

  const [categories, rules, media] = await Promise.all([
    listCategoryOptions(),
    listProductDeliveryRules(productId),
    listProductMedia(productId),
  ]);

  const deliveryViews: DeliveryRuleView[] = rules.map((rule) => {
    const shown = displayDuration(rule.minMinutes, rule.maxMinutes);
    return {
      state: rule.state,
      feeNaira: (rule.feeKobo / 100).toFixed(2).replace(/\.00$/, ''),
      unit: shown.unit,
      min: shown.min,
      max: shown.max,
      window: formatDeliveryWindow(rule.minMinutes, rule.maxMinutes),
    };
  });

  return (
    <div className="uk-container">
      <div className={styles.header}>
        <div>
          <p className="uk-eyebrow">
            <Link href="/admin/catalogue">Catalogue</Link>
          </p>
          <h1>{product.name}</h1>
          <p className={styles.muted}>
            <span className={styles.sku}>{product.sku}</span> ·{' '}
            <span className={`${styles.badge} ${styles[`badge${product.status}`]}`}>
              {STATUS_LABEL[product.status] ?? product.status}
            </span>{' '}
            · {formatNaira(Number(product.price_kobo))} ·{' '}
            {product.status === 'PUBLISHED' ? (
              <Link href={`/shop/${product.slug}`}>View on the shop</Link>
            ) : (
              <span>/shop/{product.slug}</span>
            )}
          </p>
        </div>
      </div>

      {query.created ? (
        <p className={styles.notice} role="status">
          Created as {product.sku}. Add images and delivery rules below, then publish when it is
          ready.
        </p>
      ) : null}

      <EditProductForm product={product} categories={categories} />

      <section className={styles.section} id="inventory">
        <h2>Inventory</h2>
        <p className={styles.sectionLede}>
          Stock is what is in the building. Reserved is what open orders have already claimed.
          Available is the difference, and it is what a customer can buy.
        </p>

        <div className={styles.stockFigures}>
          <div>
            <span className={styles.figureLabel}>Stock</span>
            <span className={styles.figure}>{product.quantity}</span>
          </div>
          <div>
            <span className={styles.figureLabel}>Reserved</span>
            <span className={`${styles.figure} ${styles.reserved}`}>{product.reserved}</span>
          </div>
          <div>
            <span className={styles.figureLabel}>Available</span>
            <span className={styles.figure}>{product.available}</span>
          </div>
        </div>

        <InventoryForm
          productId={product.id}
          quantity={Number(product.quantity)}
          compact={false}
        />
      </section>

      <section className={styles.section} id="delivery">
        <h2>Delivery</h2>
        <p className={styles.sectionLede}>
          Per-state rules for this product only. A state with no rule here uses the standard zone
          rates. Times are stored in minutes, so a two-to-three-hour run to a neighbouring state is
          expressible exactly.
        </p>

        <DeliveryRuleTable productId={product.id} rules={deliveryViews} />
      </section>

      <section className={styles.section} id="media">
        <h2>Media</h2>
        <p className={styles.sectionLede}>
          The primary image is the one shown on listings, in the basket and on the order
          confirmation.
        </p>

        <ProductMediaManager productId={product.id} items={media} />
      </section>

      <section className={`${styles.section} ${styles.dangerSection}`}>
        <h2>Availability</h2>
        <p className={styles.sectionLede}>
          Disabling is reversible and keeps every existing order intact. Permanent deletion is only
          possible while nothing points at the product at all.
        </p>

        <RowActions
          productId={product.id}
          name={product.name}
          sku={product.sku}
          status={product.status}
          deletable={product.deletable}
          showEditLink={false}
        />
      </section>
    </div>
  );
}
