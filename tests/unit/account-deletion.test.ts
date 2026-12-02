import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  query: vi.fn(),
  queryMaybe: vi.fn(),
  withTransaction: vi.fn(),
}));
vi.mock('@/server/rate-limit', () => ({
  hitRateLimit: vi.fn(),
}));

const { queryMaybe, withTransaction } = await import('@/lib/db');
const { hitRateLimit } = await import('@/server/rate-limit');
const { hashPassword } = await import('@/server/auth');
const { anonymisedEmailFor, deleteAccount, scrubDeliveryAddress } = await import(
  '@/server/account-deletion'
);

/* ------------------------------------------------------------ fake store -- */

type UserRow = {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  password_hash: string | null;
  is_active: boolean;
  email_verified_at: Date | null;
};

type OrderRow = {
  id: string;
  user_id: string;
  contact_name: string;
  contact_phone: string;
  guest_email: string | null;
  delivery_address: Record<string, unknown>;
};

const USER_ID = '11111111-1111-4111-8111-111111111111';

let user: UserRow;
let orders: OrderRow[] = [];
let addresses: { user_id: string }[] = [];
let wishlist: { user_id: string }[] = [];
let authTokens: { user_id: string }[] = [];
let sessions: { user_id: string; revoked_at: Date | null }[] = [];
let statements: string[] = [];

function routeTxQuery(sql: string, params: readonly unknown[] = []): unknown[] {
  statements.push(sql);
  if (sql.includes('UPDATE users')) {
    user.full_name = 'Deleted customer';
    user.email = params[1] as string;
    user.phone = null;
    user.password_hash = null;
    user.email_verified_at = null;
    user.is_active = false;
    return [];
  }
  if (sql.includes('DELETE FROM addresses')) {
    addresses = addresses.filter((row) => row.user_id !== params[0]);
    return [];
  }
  if (sql.includes('DELETE FROM wishlist_items')) {
    wishlist = wishlist.filter((row) => row.user_id !== params[0]);
    return [];
  }
  if (sql.includes('DELETE FROM auth_tokens')) {
    authTokens = authTokens.filter((row) => row.user_id !== params[0]);
    return [];
  }
  if (sql.includes('SELECT id, delivery_address FROM orders')) {
    return orders
      .filter((row) => row.user_id === params[0])
      .map((row) => ({ id: row.id, delivery_address: row.delivery_address }));
  }
  if (sql.includes('UPDATE orders')) {
    const order = orders.find((row) => row.id === params[0]);
    if (order) {
      order.contact_name = 'Deleted customer';
      order.contact_phone = '';
      if (order.guest_email !== null) order.guest_email = params[1] as string;
      order.delivery_address = JSON.parse(params[2] as string) as Record<string, unknown>;
    }
    return [];
  }
  if (sql.includes('UPDATE sessions')) {
    sessions.forEach((row) => {
      if (row.user_id === params[0] && row.revoked_at === null) row.revoked_at = new Date();
    });
    return [];
  }
  throw new Error(`Unrouted SQL in account-deletion test: ${sql.slice(0, 80)}`);
}

beforeEach(async () => {
  vi.clearAllMocks();
  statements = [];
  user = {
    id: USER_ID,
    email: 'ada@example.com',
    full_name: 'Adaeze Okafor',
    phone: '+2348031234567',
    password_hash: await hashPassword('correct horse battery'),
    is_active: true,
    email_verified_at: new Date(),
  };
  orders = [
    {
      id: 'order-1',
      user_id: USER_ID,
      contact_name: 'Adaeze Okafor',
      contact_phone: '+2348031234567',
      guest_email: null,
      delivery_address: {
        fullName: 'Adaeze Okafor',
        phone: '+2348031234567',
        street: '12 Ahmadu Bello Way',
        city: 'Kano',
        state: 'Kano',
      },
    },
  ];
  addresses = [{ user_id: USER_ID }];
  wishlist = [{ user_id: USER_ID }];
  authTokens = [{ user_id: USER_ID }];
  sessions = [
    { user_id: USER_ID, revoked_at: null },
    { user_id: USER_ID, revoked_at: null },
  ];

  vi.mocked(hitRateLimit).mockResolvedValue({ allowed: true, count: 1, remaining: 4 });
  vi.mocked(queryMaybe).mockImplementation(async (sql: string) => {
    if (sql.includes('FROM users')) {
      return { password_hash: user.password_hash, is_active: user.is_active };
    }
    return null;
  });
  vi.mocked(withTransaction).mockImplementation(async (fn: (tx: never) => Promise<unknown>) =>
    fn({
      query: async (sql: string, params?: readonly unknown[]) => routeTxQuery(sql, params),
      queryMaybe: async () => null,
      queryOne: async () => ({}),
    } as never),
  );
});

describe('deleteAccount', () => {
  it('rejects when there is no live account behind the session', async () => {
    vi.mocked(queryMaybe).mockResolvedValue(null);
    const result = await deleteAccount({ userId: USER_ID, password: 'whatever password' });
    expect(result.ok).toBe(false);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it('rejects a wrong password and changes nothing', async () => {
    const result = await deleteAccount({ userId: USER_ID, password: 'not the password' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('invalid');
    expect(withTransaction).not.toHaveBeenCalled();
    expect(user.is_active).toBe(true);
    expect(user.full_name).toBe('Adaeze Okafor');
    expect(sessions.every((row) => row.revoked_at === null)).toBe(true);
  });

  it('rejects a password account that supplies no password', async () => {
    const result = await deleteAccount({ userId: USER_ID, confirm: true });
    expect(result.ok).toBe(false);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it('deletes and anonymises a password account, revoking every session', async () => {
    const result = await deleteAccount({ userId: USER_ID, password: 'correct horse battery' });
    expect(result).toEqual({ ok: true });

    expect(user.is_active).toBe(false);
    expect(user.full_name).toBe('Deleted customer');
    expect(user.email).toBe(anonymisedEmailFor(USER_ID));
    expect(user.phone).toBeNull();
    expect(user.password_hash).toBeNull();
    expect(user.email_verified_at).toBeNull();

    expect(addresses).toHaveLength(0);
    expect(wishlist).toHaveLength(0);
    expect(authTokens).toHaveLength(0);
    expect(sessions.every((row) => row.revoked_at !== null)).toBe(true);
  });

  it('keeps orders as financial records, scrubbed of personal data', async () => {
    await deleteAccount({ userId: USER_ID, password: 'correct horse battery' });
    expect(orders).toHaveLength(1);
    const order = orders[0]!;
    expect(order.user_id).toBe(USER_ID);
    expect(order.contact_name).toBe('Deleted customer');
    expect(order.contact_phone).toBe('');
    expect(order.delivery_address.fullName).toBe('Deleted customer');
    expect(order.delivery_address.phone).toBe('');
    // The delivery record itself — street and city — survives.
    expect(order.delivery_address.street).toBe('12 Ahmadu Bello Way');
    expect(order.delivery_address.city).toBe('Kano');
  });

  it('requires the explicit confirm flag for a phone-only account', async () => {
    user.password_hash = null;
    const refused = await deleteAccount({ userId: USER_ID });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toBe('confirm-required');
    expect(user.is_active).toBe(true);

    const done = await deleteAccount({ userId: USER_ID, confirm: true });
    expect(done).toEqual({ ok: true });
    expect(user.is_active).toBe(false);
    expect(user.email).toBe(anonymisedEmailFor(USER_ID));
  });

  it('rate limits attempts in line with sign-in', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue({ allowed: false, count: 6, remaining: 0 });
    const result = await deleteAccount({ userId: USER_ID, password: 'correct horse battery' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('rate-limited');
    expect(queryMaybe).not.toHaveBeenCalled();
  });
});

describe('scrubDeliveryAddress', () => {
  it('replaces name, phone and email values at any depth and keeps the rest', () => {
    const scrubbed = scrubDeliveryAddress(
      {
        recipientName: 'Adaeze Okafor',
        contact: { phoneNumber: '0803', emailAddress: 'ada@example.com' },
        street: '12 Ahmadu Bello Way',
      },
      'deleted-x@deleted.uniquekitchen.invalid',
    ) as Record<string, unknown>;
    expect(scrubbed.recipientName).toBe('Deleted customer');
    expect((scrubbed.contact as Record<string, unknown>).phoneNumber).toBe('');
    expect((scrubbed.contact as Record<string, unknown>).emailAddress).toBe(
      'deleted-x@deleted.uniquekitchen.invalid',
    );
    expect(scrubbed.street).toBe('12 Ahmadu Bello Way');
  });
});
