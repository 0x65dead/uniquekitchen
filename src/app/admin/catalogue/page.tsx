/**
 * Admin → Catalogue.
 *
 * One table, eleven columns, and no editing in place beyond the stock box.
 * Everything that needs a form of its own — the five sections of a new product,
 * the delivery rules, the gallery — has a page, because a row that expands into
 * a form is a row you cannot scan past.
 *
 * Stock, reserved and available are three columns rather than one number. They
 * are different facts: available is what a customer can buy right now, reserved
 * is what open orders have already claimed, and stock is what is physically in
 * the building. The previous version of this page showed `quantity - reserved`
 * in a column headed "Stock" next to a box that set `quantity`, so an admin
 * reading 3 and typing 3 silently wrote off the two units held for an order.
 */

import Link from 'next/link';

import { formatNaira } from '@/lib/money';
import { listAdminProducts } from '@/server/catalogue-admin';
import { requireStaff } from '@/server/session';
import { InventoryForm } from './InventoryForm';
import { RowActions } from './RowActions';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<string, string> = {
  PUBLISHED: 'Published',
  DRAFT: 'Draft',
  ARCHIVED: 'Disabled',
};

export default async function CatalogueAdmin({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaff();

  const [products, params] = await Promise.all([listAdminProducts(), searchParams]);

  const published = products.filter((row) => row.status === 'PUBLISHED').length;
  const drafts = products.filter((row) => row.status === 'DRAFT').length;
  const disabled = products.filter((row) => row.status === 'ARCHIVED').length;

  return (
    <div className="uk-container uk-container--wide">
      <div className={styles.header}>
        <div>
          <p className="uk-eyebrow">Admin</p>
          <h1>Catalogue</h1>
          <p className={styles.muted}>
            {products.length} products — {published} published, {drafts} draft, {disabled} disabled.
          </p>
        </div>

        <Link className="uk-button uk-button--brass" href="/admin/catalogue/new">
          Add product
        </Link>
      </div>

      {params.deleted ? (
        <p className={styles.notice} role="status">
          Product permanently deleted. Its SKU will not be reissued.
        </p>
      ) : null}

      <section className="uk-card" style={{ padding: '1rem' }}>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">SKU</th>
                <th scope="col">Category</th>
                <th scope="col">Price</th>
                <th scope="col">Stock</th>
                <th scope="col">Reserved</th>
                <th scope="col">Available</th>
                <th scope="col">Status</th>
                <th scope="col">Delivery</th>
                <th scope="col">Media</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>

            <tbody>
              {products.length === 0 ? (
                <tr>
                  <td colSpan={11}>
                    Nothing in the catalogue yet. <Link href="/admin/catalogue/new">Add the first product</Link>.
                  </td>
                </tr>
              ) : null}

              {products.map((product) => {
                const deliveryStates = Number(product.delivery_states);
                const media = Number(product.media_count);
                return (
                  <tr key={product.id} data-sku={product.sku}>
                    <td className={styles.name} data-label="Name">
                      <Link href={`/admin/catalogue/${product.id}`}>{product.name}</Link>
                      <br />
                      <small className={styles.muted}>/shop/{product.slug}</small>
                    </td>

                    <td data-label="SKU">
                      <span className={styles.sku}>{product.sku}</span>
                    </td>

                    <td data-label="Category">{product.category_name}</td>

                    <td className={styles.numeric} data-label="Price">
                      {formatNaira(Number(product.price_kobo))}
                    </td>

                    <td className={styles.numeric} data-label="Stock">
                      <InventoryForm productId={product.id} quantity={Number(product.quantity)} />
                    </td>

                    <td className={`${styles.numeric} ${styles.reserved}`} data-label="Reserved">
                      {product.reserved}
                    </td>

                    <td className={styles.numeric} data-label="Available">
                      {product.available}
                    </td>

                    <td data-label="Status">
                      <span className={`${styles.badge} ${styles[`badge${product.status}`]}`}>
                        {STATUS_LABEL[product.status] ?? product.status}
                      </span>
                    </td>

                    <td data-label="Delivery">
                      {deliveryStates === 0 ? (
                        <span className={styles.muted}>Zone rates</span>
                      ) : (
                        <Link href={`/admin/catalogue/${product.id}#delivery`}>
                          {deliveryStates} {deliveryStates === 1 ? 'state' : 'states'}
                        </Link>
                      )}
                    </td>

                    <td data-label="Media">
                      {media === 0 ? (
                        <span className={styles.muted}>None</span>
                      ) : (
                        <Link href={`/admin/catalogue/${product.id}#media`}>
                          {media} {media === 1 ? 'image' : 'images'}
                        </Link>
                      )}
                    </td>

                    <td data-label="Actions">
                      <RowActions
                        productId={product.id}
                        name={product.name}
                        sku={product.sku}
                        status={product.status}
                        deletable={product.deletable}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
