/**
 * Admin → Catalogue → Add product.
 *
 * A page of its own rather than a panel above the table, because the form has
 * five sections and one of them uploads files. The table stays scannable and
 * the form gets room.
 */

import Link from 'next/link';

import { listCategoryOptions } from '@/server/catalogue-admin';
import { requireStaff } from '@/server/session';
import { CreateProductForm } from '../CreateProductForm';
import styles from '../page.module.css';

export const dynamic = 'force-dynamic';

export default async function NewProductPage() {
  await requireStaff();
  const categories = await listCategoryOptions();

  return (
    <div className="uk-container">
      <div className={styles.header}>
        <div>
          <p className="uk-eyebrow">
            <Link href="/admin/catalogue">Catalogue</Link>
          </p>
          <h1>Add product</h1>
        </div>
      </div>

      {categories.length === 0 ? (
        <p className={styles.noticeBad} role="alert">
          There are no active categories, so a product cannot be filed anywhere yet. Add a category
          first.
        </p>
      ) : (
        <CreateProductForm categories={categories} />
      )}
    </div>
  );
}
