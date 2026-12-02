import { createHash } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/config')>()),
  smsConfig: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  query: vi.fn(),
  queryMaybe: vi.fn(),
  withTransaction: vi.fn(),
}));
vi.mock('@/server/session', () => ({
  clientContext: vi.fn(),
  startSession: vi.fn(),
}));
vi.mock('@/server/rate-limit', () => ({
  hitRateLimit: vi.fn(),
}));
vi.mock('@/server/cart', () => ({
  mergeGuestCart: vi.fn(),
}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

const { smsConfig } = await import('@/lib/config');
const { query, withTransaction } = await import('@/lib/db');
const { clientContext, startSession } = await import('@/server/session');
const { hitRateLimit } = await import('@/server/rate-limit');
const { mergeGuestCart } = await import('@/server/cart');
const {
  TermiiLoginCodeProvider,
  generateLoginCode,
  hashLoginCode,
  loginCodeMessage,
  normaliseNigerianPhone,
  phonePlaceholderEmail,
  requestLoginCode,
  verifyLoginCode,
} = await import('@/server/phone-otp');
const { phoneLoginRequestSchema, phoneLoginVerifySchema } = await import('@/lib/validation');

/* ------------------------------------------------------------ fake store -- */

const PHONE = '+2348031234567';
const IP = '203.0.113.7';
const SESSION_EXPIRY = new Date('2027-01-01T00:00:00.000Z');

type CodeRow = {
  id: string;
  phone: string;
  code_hash: string;
  channel: string;
  attempts: number;
  delivery_status: string;
  provider_message_id: string | null;
  expires_at: Date;
  consumed_at: Date | null;
  created_at: Date;
};

type UserRow = {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: string;
  is_active: boolean;
  email_verified_at: Date | null;
};

let codes: CodeRow[] = [];
let users: UserRow[] = [];
let notifications: { channel: string; recipient: string; payload: string }[] = [];
let userSeq = 0;

function routeQuery(sql: string, params: readonly unknown[]): unknown[] {
  if (sql.includes('INSERT INTO phone_login_codes')) {
    codes.push({
      id: params[0] as string,
      phone: params[1] as string,
      code_hash: params[2] as string,
      channel: params[3] as string,
      attempts: 0,
      delivery_status: 'QUEUED',
      provider_message_id: null,
      expires_at: params[4] as Date,
      consumed_at: null,
      created_at: new Date(),
    });
    return [];
  }
  if (sql.includes('INSERT INTO notifications')) {
    notifications.push({
      channel: params[0] as string,
      recipient: params[1] as string,
      payload: params[2] as string,
    });
    return [];
  }
  if (sql.includes("SET delivery_status = 'NOT_CONFIGURED'")) {
    const row = codes.find((c) => c.id === params[0]);
    if (row) row.delivery_status = 'NOT_CONFIGURED';
    return [];
  }
  if (sql.includes('provider_message_id')) {
    const row = codes.find((c) => c.id === params[0]);
    if (row) {
      row.delivery_status = params[1] as string;
      row.provider_message_id = params[2] as string | null;
    }
    return [];
  }
  if (sql.includes('SET attempts')) {
    const row = codes.find((c) => c.id === params[0]);
    if (row) {
      row.attempts = params[1] as number;
      if (row.attempts >= (params[2] as number)) row.consumed_at = new Date();
    }
    return [];
  }
  if (sql.includes('SET consumed_at = now()') && sql.includes('WHERE phone')) {
    for (const row of codes) {
      if (row.phone === params[0] && row.consumed_at === null) row.consumed_at = new Date();
    }
    return [];
  }
  if (sql.includes('SET consumed_at = now()') && sql.includes('WHERE id')) {
    const row = codes.find((c) => c.id === params[0]);
    if (row) row.consumed_at = new Date();
    return [];
  }
  if (sql.includes('DELETE FROM phone_login_codes')) return [];
  throw new Error(`unrouted query: ${sql.slice(0, 80)}`);
}

const fakeTx = {
  query: async (sql: string, params: readonly unknown[] = []) => routeQuery(sql, params),
  queryMaybe: async (sql: string, params: readonly unknown[]) => {
    if (sql.includes('FROM phone_login_codes')) {
      const live = codes
        .filter((c) => c.phone === params[0] && c.consumed_at === null)
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
      return live[0] ?? null;
    }
    if (sql.includes('FROM users')) {
      return users.find((u) => u.phone === params[0] && u.role === 'CUSTOMER') ?? null;
    }
    throw new Error(`unrouted tx queryMaybe: ${sql.slice(0, 80)}`);
  },
  queryOne: async (sql: string, params: readonly unknown[]) => {
    if (sql.includes('INSERT INTO users')) {
      const user: UserRow = {
        id: `user-${++userSeq}`,
        email: params[0] as string,
        phone: params[1] as string,
        full_name: params[2] as string,
        role: 'CUSTOMER',
        is_active: true,
        email_verified_at: null,
      };
      users.push(user);
      return user;
    }
    throw new Error(`unrouted tx queryOne: ${sql.slice(0, 80)}`);
  },
};

function seedCode(code: string, overrides: Partial<CodeRow> = {}): CodeRow {
  const row: CodeRow = {
    id: `code-${codes.length + 1}`,
    phone: PHONE,
    code_hash: hashLoginCode(PHONE, code),
    channel: 'sms',
    attempts: 0,
    delivery_status: 'SENT',
    provider_message_id: null,
    expires_at: new Date(Date.now() + 10 * 60_000),
    consumed_at: null,
    created_at: new Date(),
    ...overrides,
  };
  codes.push(row);
  return row;
}

function seedUser(overrides: Partial<UserRow> = {}): UserRow {
  const user: UserRow = {
    id: 'user-existing',
    email: 'ada@example.com',
    full_name: 'Ada Lovelace',
    phone: PHONE,
    role: 'CUSTOMER',
    is_active: true,
    email_verified_at: null,
    ...overrides,
  };
  users.push(user);
  return user;
}

const sendingProvider = {
  configured: true,
  send: vi.fn(async () => ({ sent: true, messageId: 'termii-msg-1', failure: null })),
};

beforeEach(() => {
  vi.clearAllMocks();
  codes = [];
  users = [];
  notifications = [];
  userSeq = 0;
  vi.mocked(query).mockImplementation(async (sql: string, params: readonly unknown[] = []) =>
    routeQuery(sql, params) as never,
  );
  vi.mocked(withTransaction).mockImplementation(async (fn: (tx: never) => Promise<unknown>) =>
    fn(fakeTx as never),
  );
  vi.mocked(clientContext).mockResolvedValue({ ipAddress: IP, userAgent: 'unit-test' });
  vi.mocked(hitRateLimit).mockResolvedValue({ allowed: true, count: 1, remaining: 4 });
  vi.mocked(startSession).mockResolvedValue(SESSION_EXPIRY);
  vi.mocked(mergeGuestCart).mockResolvedValue(undefined);
  vi.mocked(smsConfig).mockReturnValue({ configured: false, apiKey: null, senderId: null });
  sendingProvider.send.mockClear();
  sendingProvider.send.mockResolvedValue({ sent: true, messageId: 'termii-msg-1', failure: null });
});

/* --------------------------------------------------------------- tests -- */

describe('normaliseNigerianPhone', () => {
  it('normalises every form people type to E.164', () => {
    expect(normaliseNigerianPhone('0803 123 4567')).toBe(PHONE);
    expect(normaliseNigerianPhone('08031234567')).toBe(PHONE);
    expect(normaliseNigerianPhone('8031234567')).toBe(PHONE);
    expect(normaliseNigerianPhone('2348031234567')).toBe(PHONE);
    expect(normaliseNigerianPhone('+234 803 123 4567')).toBe(PHONE);
  });

  it('rejects numbers that are not Nigerian mobiles', () => {
    expect(normaliseNigerianPhone('12345')).toBeNull();
    expect(normaliseNigerianPhone('+2341234567890')).toBeNull();
    expect(normaliseNigerianPhone('+447911123456')).toBeNull();
    expect(normaliseNigerianPhone('')).toBeNull();
  });
});

describe('login code primitives', () => {
  it('hashes as sha256(phone:code), bound to the phone', () => {
    const expected = createHash('sha256').update(`${PHONE}:123456`).digest('hex');
    expect(hashLoginCode(PHONE, '123456')).toBe(expected);
    expect(hashLoginCode('+2349055555555', '123456')).not.toBe(expected);
    expect(hashLoginCode(PHONE, '123456')).not.toContain('123456');
  });

  it('generates six-digit codes, zero-padded', () => {
    for (let i = 0; i < 50; i += 1) expect(generateLoginCode()).toMatch(/^\d{6}$/);
  });

  it('uses the agreed message copy', () => {
    expect(loginCodeMessage('123456')).toBe(
      'Your Unique Kitchen login code is 123456. It expires in 10 minutes. Do not share it.',
    );
  });

  it('builds a clearly synthetic placeholder email on the .invalid TLD', () => {
    expect(phonePlaceholderEmail(PHONE)).toBe(
      'phone-2348031234567@phone-login.uniquekitchen.invalid',
    );
  });

  it('schemas normalise the phone and default the channel to sms', () => {
    expect(phoneLoginRequestSchema.parse({ phone: '0803 123 4567' })).toEqual({
      phone: PHONE,
      channel: 'sms',
    });
    expect(
      phoneLoginVerifySchema.parse({ phone: '08031234567', code: '123456' }).code,
    ).toBe('123456');
    expect(
      phoneLoginVerifySchema.safeParse({ phone: '08031234567', code: '12345' }).success,
    ).toBe(false);
  });
});

describe('requestLoginCode', () => {
  it('stores only the hash, supersedes older codes and records delivery', async () => {
    const old = seedCode('111111');
    const result = await requestLoginCode({ phone: PHONE, channel: 'sms', provider: sendingProvider });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.delivery).toBe('sent');
    expect(old.consumed_at).not.toBeNull();

    expect(sendingProvider.send).toHaveBeenCalledTimes(1);
    const sent = (sendingProvider.send.mock.calls[0] as unknown as [
      { phone: string; channel: string; message: string },
    ])[0];
    const code = /code is (\d{6})/.exec(sent.message)?.[1];
    expect(code).toBeTruthy();
    expect(sent.message).toBe(loginCodeMessage(code!));
    expect(sent.phone).toBe(PHONE);
    expect(sent.channel).toBe('sms');

    const row = codes.find((c) => c.consumed_at === null);
    expect(row).toBeTruthy();
    expect(row!.code_hash).toBe(hashLoginCode(PHONE, code!));
    // The plaintext code appears nowhere in the stored row.
    expect(JSON.stringify(row)).not.toContain(code!);
    expect(row!.delivery_status).toBe('SENT');
    expect(row!.provider_message_id).toBe('termii-msg-1');
    expect(row!.expires_at.getTime()).toBeGreaterThan(Date.now() + 9 * 60_000);
  });

  it('rate limits per phone and per IP at the sign-in ceiling', async () => {
    await requestLoginCode({ phone: PHONE, channel: 'whatsapp', provider: sendingProvider });

    expect(hitRateLimit).toHaveBeenCalledWith('phone-login', PHONE, {
      limit: 5,
      windowSeconds: 900,
    });
    expect(hitRateLimit).toHaveBeenCalledWith('phone-login-ip', IP, {
      limit: 30,
      windowSeconds: 900,
    });
  });

  it('sends nothing and stores nothing when rate limited', async () => {
    vi.mocked(hitRateLimit).mockImplementation(async (bucket: string) =>
      bucket === 'phone-login'
        ? { allowed: false, count: 6, remaining: 0 }
        : { allowed: true, count: 1, remaining: 29 },
    );

    const result = await requestLoginCode({ phone: PHONE, channel: 'sms', provider: sendingProvider });

    expect(result).toEqual({
      ok: false,
      reason: 'rate-limited',
      message: 'Too many attempts. Wait fifteen minutes and try again.',
    });
    expect(sendingProvider.send).not.toHaveBeenCalled();
    expect(codes).toHaveLength(0);
  });

  it('records NOT_CONFIGURED and an owed-message row when no provider is configured', async () => {
    const unconfigured = {
      configured: false,
      send: vi.fn(async () => ({ sent: false, messageId: null, failure: 'not-configured' })),
    };
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await requestLoginCode({ phone: PHONE, channel: 'whatsapp', provider: unconfigured });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.delivery).toBe('not-configured');
    expect(unconfigured.send).not.toHaveBeenCalled();
    expect(codes).toHaveLength(1);
    expect(codes[0]!.delivery_status).toBe('NOT_CONFIGURED');
    // The owed-message record carries no code and no hash: nothing replayable.
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toEqual({
      channel: 'WHATSAPP',
      recipient: PHONE,
      payload: JSON.stringify({ channel: 'whatsapp', expiresInMinutes: 10 }),
    });
    expect(notifications[0]!.payload).not.toContain(codes[0]!.code_hash);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('not configured'));
    errorSpy.mockRestore();
  });
});

describe('verifyLoginCode', () => {
  it('starts the one session for an existing customer and spends the code', async () => {
    const user = seedUser();
    const row = seedCode('123456');

    const result = await verifyLoginCode({ phone: PHONE, code: '123456', secure: false });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.user.id).toBe(user.id);
      expect(result.user.email).toBe('ada@example.com');
      expect(result.expiresAt).toBe(SESSION_EXPIRY);
    }
    expect(startSession).toHaveBeenCalledWith(user.id, 'CUSTOMER', {
      ipAddress: IP,
      userAgent: 'unit-test',
    }, false);
    expect(mergeGuestCart).toHaveBeenCalledWith(user.id, null);
    expect(row.consumed_at).not.toBeNull();
    expect(users).toHaveLength(1);
  });

  it('creates a phone-only customer on first login, then starts the session', async () => {
    seedCode('654321');

    const result = await verifyLoginCode({ phone: PHONE, code: '654321', secure: true });

    expect(result.ok).toBe(true);
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({
      email: 'phone-2348031234567@phone-login.uniquekitchen.invalid',
      full_name: 'Unique Kitchen customer',
      phone: PHONE,
      role: 'CUSTOMER',
    });
    if (result.ok) expect(result.user.email).toBe(users[0]!.email);
    expect(startSession).toHaveBeenCalledWith(users[0]!.id, 'CUSTOMER', expect.anything(), true);
  });

  it('counts a wrong guess as an attempt and starts no session', async () => {
    seedUser();
    const row = seedCode('123456');

    const result = await verifyLoginCode({ phone: PHONE, code: '999999', secure: false });

    expect(result).toEqual({
      ok: false,
      reason: 'invalid',
      message: 'That code is not valid. Request a new code and try again.',
    });
    expect(row.attempts).toBe(1);
    expect(row.consumed_at).toBeNull();
    expect(startSession).not.toHaveBeenCalled();
  });

  it('kills the code at five attempts — the right code afterwards still fails', async () => {
    seedUser();
    const row = seedCode('123456', { attempts: 4 });

    const wrong = await verifyLoginCode({ phone: PHONE, code: '999999', secure: false });
    expect(wrong.ok).toBe(false);
    expect(row.attempts).toBe(5);
    expect(row.consumed_at).not.toBeNull();

    const right = await verifyLoginCode({ phone: PHONE, code: '123456', secure: false });
    expect(right.ok).toBe(false);
    expect(startSession).not.toHaveBeenCalled();
  });

  it('rejects an expired code with the same answer as a wrong one', async () => {
    seedUser();
    seedCode('123456', { expires_at: new Date(Date.now() - 1000) });

    const expired = await verifyLoginCode({ phone: PHONE, code: '123456', secure: false });
    const wrong = await verifyLoginCode({ phone: PHONE, code: '000000', secure: false });

    expect(expired).toEqual(wrong);
    expect(expired.ok).toBe(false);
    expect(startSession).not.toHaveBeenCalled();
  });

  it('rejects a deactivated customer with the same generic answer', async () => {
    seedUser({ is_active: false });
    seedCode('123456');

    const result = await verifyLoginCode({ phone: PHONE, code: '123456', secure: false });

    expect(result.ok).toBe(false);
    expect(startSession).not.toHaveBeenCalled();
  });
});

describe('TermiiLoginCodeProvider', () => {
  function fetchReturning(body: unknown, ok = true, status = 200) {
    return vi.fn(async () => ({
      ok,
      status,
      json: async () => body,
    })) as unknown as typeof fetch;
  }

  it('posts the documented shape, SMS on the dnd route, number without +', async () => {
    vi.mocked(smsConfig).mockReturnValue({
      configured: true,
      apiKey: 'termii-key',
      senderId: 'UniqueKtchn',
    });
    const fetchImpl = fetchReturning({ code: 'ok', message_id_str: 'msgid-9' });
    const provider = new TermiiLoginCodeProvider(fetchImpl);

    const delivery = await provider.send({
      phone: PHONE,
      channel: 'sms',
      message: loginCodeMessage('123456'),
    });

    expect(delivery).toEqual({ sent: true, messageId: 'msgid-9', failure: null });
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      { method: string; body: string },
    ];
    expect(url).toBe('https://api.ng.termii.com/api/sms/send');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      api_key: 'termii-key',
      to: '2348031234567',
      from: 'UniqueKtchn',
      sms: loginCodeMessage('123456'),
      type: 'plain',
      channel: 'dnd',
    });
  });

  it('uses the whatsapp channel for WhatsApp codes', async () => {
    vi.mocked(smsConfig).mockReturnValue({
      configured: true,
      apiKey: 'termii-key',
      senderId: 'UniqueKtchn',
    });
    const fetchImpl = fetchReturning({ code: 'ok' });
    const provider = new TermiiLoginCodeProvider(fetchImpl);

    await provider.send({ phone: PHONE, channel: 'whatsapp', message: 'code' });

    const [, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      { body: string },
    ];
    expect(JSON.parse(init.body).channel).toBe('whatsapp');
  });

  it('reports failure, and never throws, when Termii rejects the send', async () => {
    vi.mocked(smsConfig).mockReturnValue({
      configured: true,
      apiKey: 'termii-key',
      senderId: 'UniqueKtchn',
    });
    const fetchImpl = fetchReturning({ code: 'error', message: 'Insufficient balance' }, false, 400);
    const provider = new TermiiLoginCodeProvider(fetchImpl);

    const delivery = await provider.send({ phone: PHONE, channel: 'sms', message: 'code' });
    expect(delivery.sent).toBe(false);
    expect(delivery.failure).toContain('termii-400');
  });

  it('does not call Termii at all when unconfigured', async () => {
    const fetchImpl = fetchReturning({ code: 'ok' });
    const provider = new TermiiLoginCodeProvider(fetchImpl);
    expect(provider.configured).toBe(false);

    const delivery = await provider.send({ phone: PHONE, channel: 'sms', message: 'code' });
    expect(delivery).toEqual({ sent: false, messageId: null, failure: 'not-configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
