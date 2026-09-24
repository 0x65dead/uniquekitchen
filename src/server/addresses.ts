/**
 * The customer's saved delivery addresses.
 *
 * Only signed-in customers have any. A guest checkout has no account to hang
 * an address on, and writing one with a null `user_id` would create a row
 * nobody could ever read back — so the "save this address" option is not
 * offered to guests and is ignored if one posts it anyway.
 *
 * The address written onto an order is a *copy*, taken at the moment it was
 * placed and stored on `orders.delivery_address`. Editing a saved address
 * later must not silently change where a past order was sent.
 */

import { query, queryMaybe } from '@/lib/db';
import type { AddressInput } from '@/lib/validation';

export interface SavedAddress extends AddressInput {
  id: string;
  isDefault: boolean;
}

interface AddressRow {
  id: string;
  full_name: string;
  phone: string;
  street: string;
  area: string | null;
  city: string;
  state: string;
  postal_code: string | null;
  country: string;
  is_default: boolean;
}

function toAddress(row: AddressRow): SavedAddress {
  return {
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    street: row.street,
    area: row.area ?? '',
    city: row.city,
    state: row.state,
    postalCode: row.postal_code ?? '',
    // `country` is `character(2)` in the schema, so it comes back padded-free
    // but as a plain string; the type narrows it back to the only value the
    // address schema accepts.
    country: 'NG',
    isDefault: row.is_default,
  };
}

const ADDRESS_COLUMNS =
  'id, full_name, phone, street, area, city, state, postal_code, country, is_default';

/** Every saved address, default first, then newest. */
export async function listAddresses(userId: string): Promise<SavedAddress[]> {
  const rows = await query<AddressRow>(
    `SELECT ${ADDRESS_COLUMNS} FROM addresses WHERE user_id = $1
      ORDER BY is_default DESC, created_at DESC`,
    [userId],
  );
  return rows.map(toAddress);
}

/** The address checkout prefills with, or null when there is none. */
export async function defaultAddress(userId: string): Promise<SavedAddress | null> {
  const row = await queryMaybe<AddressRow>(
    `SELECT ${ADDRESS_COLUMNS} FROM addresses WHERE user_id = $1
      ORDER BY is_default DESC, created_at DESC LIMIT 1`,
    [userId],
  );
  return row === null ? null : toAddress(row);
}

/**
 * Save an address from checkout, unless the customer already has it.
 *
 * The duplicate check is on the fields a courier would use. Without it, three
 * orders to the same flat would leave three identical rows in the address
 * book, and the customer would have to work out which is which — the feature
 * would make the next checkout worse rather than faster.
 *
 * The first address saved becomes the default, decided in SQL so two
 * concurrent saves cannot both read "no default yet" and both claim it.
 */
export async function saveAddress(userId: string, address: AddressInput): Promise<void> {
  await query(
    `INSERT INTO addresses (user_id, full_name, phone, street, area, city, state, postal_code, country, is_default)
     SELECT $1, $2, $3, $4, NULLIF($5, ''), $6, $7, NULLIF($8, ''), 'NG',
            NOT EXISTS (SELECT 1 FROM addresses WHERE user_id = $1)
      WHERE NOT EXISTS (
        SELECT 1 FROM addresses
         WHERE user_id = $1
           AND street = $4
           AND city = $6
           AND state = $7
           AND coalesce(area, '') = $5
      )`,
    [
      userId,
      address.fullName,
      address.phone,
      address.street,
      address.area ?? '',
      address.city,
      address.state,
      address.postalCode ?? '',
    ],
  );
}
