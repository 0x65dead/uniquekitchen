import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionUser } from '@/server/session';

vi.mock('@/server/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/session')>()),
  currentUser: vi.fn(),
}));
vi.mock('@/server/rate-limit', () => ({ hitRateLimit: vi.fn() }));
vi.mock('@/lib/db', () => ({
  query: vi.fn(),
  queryMaybe: vi.fn(),
}));
vi.mock('@/lib/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/config')>()),
  pinataConfig: vi.fn(() => ({
    configured: true,
    jwt: 'server-only-test-token',
    gateway: 'gateway.test',
    maxUploadBytes: 25 * 1024 * 1024,
  })),
}));
vi.mock('@/server/presigned-media', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/presigned-media')>()),
  createSignedPinataUploadUrl: vi.fn(),
}));

const { POST } = await import('@/app/api/media/signed-url/route');
const { currentUser } = await import('@/server/session');
const { hitRateLimit } = await import('@/server/rate-limit');
const { query, queryMaybe } = await import('@/lib/db');
const { createSignedPinataUploadUrl } = await import('@/server/presigned-media');
const { pinataConfig } = await import('@/lib/config');

const PRODUCT_ID = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
const REQUEST_ID = 'c3d4e5f6-a7b8-4c9d-8e0f-2a3b4c5d6e7f';

const makeUser = (role: SessionUser['role'], id = `u-${role.toLowerCase()}`): SessionUser => ({
  id,
  email: `${role.toLowerCase()}@uniquekitchen.test`,
  fullName: `Test ${role}`,
  phone: null,
  role,
  emailVerifiedAt: new Date(),
});

const CUSTOMER = makeUser('CUSTOMER');
const STAFF = makeUser('STAFF');

function request(body: unknown): Request {
  return new Request('https://shop.test/api/media/signed-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const publicBody = (overrides: Record<string, unknown> = {}) => ({
  filename: 'front.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 2048,
  visibility: 'PUBLIC',
  entityType: 'product',
  entityId: PRODUCT_ID,
  altText: 'Product front',
  sortOrder: 0,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(currentUser).mockResolvedValue(STAFF);
  vi.mocked(hitRateLimit).mockResolvedValue({ allowed: true, count: 1, remaining: 19 });
  vi.mocked(query).mockResolvedValue([]);
  vi.mocked(queryMaybe).mockResolvedValue({ id: PRODUCT_ID });
  vi.mocked(createSignedPinataUploadUrl).mockResolvedValue(
    'https://uploads.pinata.cloud/v3/files/provider-id?X-Signature=signed-value',
  );
  vi.mocked(pinataConfig).mockReturnValue({
    configured: true,
    jwt: 'server-only-test-token',
    gateway: 'gateway.test',
    maxUploadBytes: 25 * 1024 * 1024,
  });
});

describe('POST /api/media/signed-url', () => {
  it('requires a session and stops before database writes', async () => {
    vi.mocked(currentUser).mockResolvedValue(null);

    const response = await POST(request(publicBody()));

    expect(response.status).toBe(401);
    expect(query).not.toHaveBeenCalled();
    expect(createSignedPinataUploadUrl).not.toHaveBeenCalled();
  });

  it('does not allow customers to request public catalogue uploads', async () => {
    vi.mocked(currentUser).mockResolvedValue(CUSTOMER);

    const response = await POST(request(publicBody()));

    expect(response.status).toBe(403);
    expect(createSignedPinataUploadUrl).not.toHaveBeenCalled();
  });

  it('rejects unsupported MIME types, oversize files and invalid size before signing', async () => {
    const cases = [
      { body: publicBody({ mimeType: 'image/svg+xml' }), status: 400 },
      { body: publicBody({ sizeBytes: 25 * 1024 * 1024 + 1 }), status: 413 },
      { body: publicBody({ sizeBytes: 0 }), status: 413 },
      { body: publicBody({ sizeBytes: 1.5 }), status: 413 },
    ] as const;

    for (const item of cases) {
      const response = await POST(request(item.body));
      expect(response.status).toBe(item.status);
    }
    expect(createSignedPinataUploadUrl).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('checks that a product exists before issuing the signed URL', async () => {
    vi.mocked(queryMaybe).mockResolvedValue(null);

    const response = await POST(request(publicBody()));

    expect(response.status).toBe(404);
    expect(createSignedPinataUploadUrl).not.toHaveBeenCalled();
  });

  it('records a bounded intent and returns only a short-lived signed URL', async () => {
    const response = await POST(request(publicBody({ filename: '../../front photo.jpg', altText: 'a'.repeat(500), sortOrder: 99999 })));

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({
      uploadUrl: 'https://uploads.pinata.cloud/v3/files/provider-id?X-Signature=signed-value',
      network: 'public',
    });
    expect(body.intentId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(JSON.stringify(body)).not.toContain('server-only-test-token');

    expect(hitRateLimit).toHaveBeenCalledWith('media-upload', STAFF.id, {
      limit: 20,
      windowSeconds: 3600,
    });
    const insert = vi.mocked(query).mock.calls.find(([sql]) =>
      typeof sql === 'string' && sql.includes('INSERT INTO media_upload_intents'),
    );
    expect(insert).toBeDefined();
    expect(insert?.[1]?.[0]).toBe(body.intentId);
    expect(insert?.[1]?.[5]).toBe('.._.._front_photo.jpg');
    expect(insert?.[1]?.[8]).toHaveLength(240);
    expect(insert?.[1]?.[9]).toBe(9999);
    expect(createSignedPinataUploadUrl).toHaveBeenCalledWith(expect.objectContaining({
      intentId: body.intentId,
      userId: STAFF.id,
      visibility: 'PUBLIC',
      filename: '.._.._front_photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 2048,
    }));
  });

  it('checks ownership before signing a private kitchen-request upload', async () => {
    vi.mocked(currentUser).mockResolvedValue(CUSTOMER);
    vi.mocked(queryMaybe).mockResolvedValue({ id: REQUEST_ID });

    const response = await POST(request(publicBody({
      visibility: 'PRIVATE',
      entityType: 'kitchen_request',
      entityId: REQUEST_ID,
      mimeType: 'application/pdf',
    })));

    expect(response.status).toBe(201);
    expect(queryMaybe).toHaveBeenCalledWith(
      expect.stringContaining('user_id = $2'),
      [REQUEST_ID, CUSTOMER.id],
    );
    expect(createSignedPinataUploadUrl).toHaveBeenCalledWith(expect.objectContaining({
      visibility: 'PRIVATE',
      userId: CUSTOMER.id,
      mimeType: 'application/pdf',
    }));
  });

  it('rejects a customer attempting to upload to a different request', async () => {
    vi.mocked(currentUser).mockResolvedValue(CUSTOMER);
    vi.mocked(queryMaybe).mockResolvedValue(null);

    const response = await POST(request(publicBody({
      visibility: 'PRIVATE',
      entityType: 'kitchen_request',
      entityId: REQUEST_ID,
      mimeType: 'application/pdf',
    })));

    expect(response.status).toBe(403);
    expect(createSignedPinataUploadUrl).not.toHaveBeenCalled();
  });
});
