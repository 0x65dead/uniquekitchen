/**
 * Who may upload a file, and what the uploader is told when they may not.
 *
 * `POST /api/media` is the one endpoint in the catalogue that spends money: a
 * pinned object lands on a billed IPFS account and cannot be un-billed. So the
 * order of operations in the handler is the thing under test here — every
 * refusal has to happen *before* the pin, and no refusal may explain itself
 * with a provider name, a table name or a credential.
 *
 * The storage module is mocked, deliberately. What the bytes are is decided by
 * `validateUpload` and `assertDeclaredTypeMatchesBytes`, which have their own
 * tests against real file signatures in media-signature.test.ts. What is decided
 * here is narrower and cannot be reached from there: who is asking, whether the
 * thing they are attaching to exists, and which of the storage module's error
 * codes becomes which HTTP status and which sentence.
 *
 * `isStaff` is the real one. Mocking the predicate that decides authorisation
 * would leave the test asserting its own opinion of who is staff.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionUser } from '@/server/session';

vi.mock('@/server/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/session')>()),
  currentUser: vi.fn(),
}));
vi.mock('@/lib/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/config')>()),
  pinataConfig: vi.fn(() => ({
    configured: true,
    jwt: 'test-pinata-token',
    gateway: 'gateway.test',
    maxUploadBytes: 25 * 1024 * 1024,
  })),
}));
vi.mock('@/server/rate-limit', () => ({ hitRateLimit: vi.fn() }));
vi.mock('@/server/media-storage', () => ({
  uploadToPinata: vi.fn(),
  insertMedia: vi.fn(),
  checksum: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ queryMaybe: vi.fn(), query: vi.fn() }));

const { POST } = await import('@/app/api/media/route');
const { currentUser } = await import('@/server/session');
const { hitRateLimit } = await import('@/server/rate-limit');
const { checksum, insertMedia, uploadToPinata } = await import('@/server/media-storage');
const { query, queryMaybe } = await import('@/lib/db');

const user = (role: SessionUser['role'], id = `u-${role.toLowerCase()}`): SessionUser => ({
  id,
  email: `${role.toLowerCase()}@uniquekitchen.test`,
  fullName: `Test ${role}`,
  phone: null,
  role,
  emailVerifiedAt: new Date(),
});

const CUSTOMER = user('CUSTOMER');
const STAFF = user('STAFF');
const ADMIN = user('ADMIN');

const PRODUCT_ID = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
const REQUEST_ID = 'c3d4e5f6-a7b8-4c9d-8e0f-2a3b4c5d6e7f';

function image(name = 'front.jpg', bytes = 2048): File {
  return new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' });
}

function upload(fields: Record<string, string | File>): Request {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return new Request('https://shop.test/api/media', { method: 'POST', body: form });
}

beforeEach(() => {
  // `restoreMocks` clears these between tests, so the happy path is set up
  // fresh each time and every test states only its own departure from it.
  vi.mocked(currentUser).mockResolvedValue(STAFF);
  vi.mocked(hitRateLimit).mockResolvedValue({ allowed: true, count: 1, remaining: 19 });
  vi.mocked(uploadToPinata).mockResolvedValue({
    cid: 'bafkreiexamplecid',
    id: 'provider-file-1',
    size: 2048,
  } as Awaited<ReturnType<typeof uploadToPinata>>);
  vi.mocked(insertMedia).mockResolvedValue({ id: 'media-1', cid: 'bafkreiexamplecid' });
  vi.mocked(checksum).mockResolvedValue('0'.repeat(64));
  vi.mocked(queryMaybe).mockResolvedValue(null);
  vi.mocked(query).mockResolvedValue([]);
});

/* --------------------------------------------------------- request body -- */

describe('request body limits', () => {
  it('rejects an oversized declared multipart body before parsing or pinning', async () => {
    const requestLimit = 25 * 1024 * 1024 + 256 * 1024;
    const request = new Request('https://shop.test/api/media', {
      method: 'POST',
      headers: {
        'content-type': 'multipart/form-data; boundary=limit-check',
        'content-length': String(requestLimit + 1),
      },
      body: '--limit-check--\\r\\n',
    });

    const response = await POST(request);

    expect(response.status).toBe(413);
    expect((await response.json()).error).toContain('too large');
    expect(uploadToPinata).not.toHaveBeenCalled();
    expect(insertMedia).not.toHaveBeenCalled();
  });

  it('returns a client error for malformed multipart instead of a server error', async () => {
    const request = new Request('https://shop.test/api/media', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=broken' },
      body: 'this is not multipart data',
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Invalid multipart upload.');
    expect(uploadToPinata).not.toHaveBeenCalled();
  });
});

/* ---------------------------------------------------------- who is asking -- */

describe('authorization', () => {
  it('turns away a caller with no session before anything is pinned', async () => {
    vi.mocked(currentUser).mockResolvedValue(null);
    const response = await POST(upload({ file: image() }));

    expect(response.status).toBe(401);
    expect(uploadToPinata).not.toHaveBeenCalled();
    expect(insertMedia).not.toHaveBeenCalled();
  });

  it('turns away a signed-in customer asking to publish catalogue media', async () => {
    // The admin UI does not show this control to a customer, but the UI is not
    // on the code path when someone posts the multipart body by hand.
    vi.mocked(currentUser).mockResolvedValue(CUSTOMER);
    const response = await POST(upload({ file: image(), visibility: 'PUBLIC' }));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Staff access required for public media' });
    expect(uploadToPinata).not.toHaveBeenCalled();
  });

  it('treats a missing visibility field as public, and so still requires staff', async () => {
    // The default has to be the guarded one. If an absent field meant private,
    // omitting it would be the way around the check above.
    vi.mocked(currentUser).mockResolvedValue(CUSTOMER);
    expect((await POST(upload({ file: image() }))).status).toBe(403);
    expect(uploadToPinata).not.toHaveBeenCalled();
  });

  it('accepts staff and admin alike', async () => {
    for (const actor of [STAFF, ADMIN]) {
      vi.mocked(currentUser).mockResolvedValue(actor);
      const response = await POST(upload({ file: image(), visibility: 'PUBLIC' }));
      expect(response.status, actor.role).toBe(201);
    }
  });

  it('stops at the rate limit without spending anything', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue({ allowed: false, count: 21, remaining: 0 });
    const response = await POST(upload({ file: image() }));

    expect(response.status).toBe(429);
    expect(uploadToPinata).not.toHaveBeenCalled();
    // Counted against the person, not the address, so one admin on a shared
    // office connection cannot lock out the others.
    expect(hitRateLimit).toHaveBeenCalledWith('media-upload', STAFF.id, {
      limit: 20,
      windowSeconds: 3600,
    });
  });
});

describe('private kitchen media', () => {
  it('lets the customer who owns the enquiry upload to it', async () => {
    vi.mocked(currentUser).mockResolvedValue(CUSTOMER);
    vi.mocked(queryMaybe).mockResolvedValue({ id: REQUEST_ID });

    const response = await POST(
      upload({
        file: image(),
        visibility: 'PRIVATE',
        entityType: 'kitchen_request',
        entityId: REQUEST_ID,
      }),
    );

    expect(response.status).toBe(201);
    expect(vi.mocked(queryMaybe).mock.calls[0]?.[1]).toEqual([REQUEST_ID, CUSTOMER.id]);
  });

  it('refuses a customer pointing at somebody else’s enquiry', async () => {
    vi.mocked(currentUser).mockResolvedValue(CUSTOMER);
    vi.mocked(queryMaybe).mockResolvedValue(null); // the ownership query found nothing

    const response = await POST(
      upload({
        file: image(),
        visibility: 'PRIVATE',
        entityType: 'kitchen_request',
        entityId: REQUEST_ID,
      }),
    );

    expect(response.status).toBe(403);
    expect(uploadToPinata).not.toHaveBeenCalled();
  });

  it('refuses private media that belongs to nothing', async () => {
    vi.mocked(currentUser).mockResolvedValue(CUSTOMER);
    const cases: Record<string, string>[] = [
      { visibility: 'PRIVATE' },
      { visibility: 'PRIVATE', entityType: 'product', entityId: PRODUCT_ID },
      { visibility: 'PRIVATE', entityType: 'kitchen_request' },
    ];
    for (const fields of cases) {
      const response = await POST(upload({ file: image(), ...fields }));
      expect(response.status, JSON.stringify(fields)).toBe(400);
    }
    expect(uploadToPinata).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------- the payload -- */

describe('the posted form', () => {
  it('requires an actual file', async () => {
    expect((await POST(upload({}))).status).toBe(400);
    // A text field named `file` is not a file, and must not be read as one.
    expect((await POST(upload({ file: 'front.jpg' }))).status).toBe(400);
    expect(uploadToPinata).not.toHaveBeenCalled();
  });

  it('bounds the fields it stores rather than trusting their length', async () => {
    await POST(
      upload({
        file: image(),
        visibility: 'PUBLIC',
        altText: 'A'.repeat(500),
        sortOrder: '99999',
      }),
    );
    const params = vi.mocked(insertMedia).mock.calls[0]?.[0];
    expect(params?.altText).toHaveLength(240);
    expect(params?.sortOrder).toBe(9999);
  });

  it('reads a negative or nonsense sort order as zero', async () => {
    for (const [sortOrder, expected] of [
      ['-5', 0],
      ['not a number', 0],
      ['3', 3],
    ] as const) {
      vi.mocked(insertMedia).mockClear();
      await POST(upload({ file: image(), visibility: 'PUBLIC', sortOrder }));
      expect(vi.mocked(insertMedia).mock.calls[0]?.[0].sortOrder, sortOrder).toBe(expected);
    }
  });

  it('records the uploader from the session, never from the form', async () => {
    await POST(
      upload({ file: image(), visibility: 'PUBLIC', uploadedBy: 'u-somebody-else' }),
    );
    expect(vi.mocked(insertMedia).mock.calls[0]?.[0].uploadedBy).toBe(STAFF.id);
  });
});

/* ------------------------------------------------------- attaching to a product -- */

describe('attaching to a product', () => {
  it('checks the product exists before spending money on the pin', async () => {
    vi.mocked(queryMaybe).mockResolvedValue(null);
    const response = await POST(
      upload({ file: image(), visibility: 'PUBLIC', entityType: 'product', entityId: PRODUCT_ID }),
    );

    expect(response.status).toBe(404);
    // The point of the ordering: a stale product id costs a round trip rather
    // than an orphaned object on a billed account that nothing can find again.
    expect(uploadToPinata).not.toHaveBeenCalled();
    expect(insertMedia).not.toHaveBeenCalled();
  });

  it('passes the id as a parameter, so a crafted one is never SQL', async () => {
    const injection = "' OR 1=1 --";
    vi.mocked(currentUser).mockResolvedValue(STAFF);
    await POST(
      upload({ file: image(), visibility: 'PUBLIC', entityType: 'product', entityId: injection }),
    );

    const [sql, params] = vi.mocked(queryMaybe).mock.calls[0] ?? [];
    expect(sql).toContain('$1');
    expect(sql).not.toContain(injection);
    expect(params).toEqual([injection]);
  });

  it('links the image to the product once the pin has succeeded', async () => {
    vi.mocked(queryMaybe).mockResolvedValue({ id: PRODUCT_ID });
    const response = await POST(
      upload({
        file: image(),
        visibility: 'PUBLIC',
        entityType: 'product',
        entityId: PRODUCT_ID,
        altText: 'Oak dining table, front',
      }),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      id: 'media-1',
      cid: 'bafkreiexamplecid',
      visibility: 'PUBLIC',
    });

    const [sql, params] = vi.mocked(query).mock.calls[0] ?? [];
    expect(sql).toContain('INSERT INTO product_media');
    expect(params).toEqual([PRODUCT_ID, 'media-1', 'Oak dining table, front', 0]);
  });

  it('does not touch product_media for an upload that is not about a product', async () => {
    await POST(upload({ file: image(), visibility: 'PUBLIC' }));
    expect(query).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------- failures -- */

describe('what the uploader is told when it fails', () => {
  const failure = (code: string) => {
    vi.mocked(uploadToPinata).mockRejectedValue(new Error(code));
    return POST(upload({ file: image(), visibility: 'PUBLIC' }));
  };

  it('gives each refusal its own status and its own sentence', async () => {
    const cases: [string, number, string][] = [
      ['MEDIA_NOT_CONFIGURED', 503, 'not configured'],
      ['MEDIA_TOO_LARGE', 400, 'too large'],
      ['UNSUPPORTED_MEDIA_TYPE', 400, 'cannot be used here'],
      ['UNSUPPORTED_PUBLIC_MEDIA_TYPE', 400, 'cannot be used here'],
      ['UNSUPPORTED_MEDIA_CONTENT', 400, 'not a readable image'],
      ['UNSUPPORTED_MEDIA_MISMATCH', 400, 'do not match its name'],
      ['PINATA_UPLOAD_FAILED', 502, 'media service rejected'],
    ];

    for (const [code, status, fragment] of cases) {
      vi.mocked(insertMedia).mockClear();
      const response = await failure(code);
      expect(response.status, code).toBe(status);
      expect((await response.json()).error, code).toContain(fragment);
      // A failed upload writes no row, so there is never a media_assets
      // record pointing at a CID that was never pinned.
      expect(insertMedia, code).not.toHaveBeenCalled();
    }
  });

  it('says nothing about the code it is running when something unexpected breaks', async () => {
    // The realistic leak is a driver message. An admin cannot act on it, and it
    // names a table, a column and sometimes a value.
    const response = await failure(
      'insert or update on table "media_assets" violates foreign key constraint "media_assets_uploaded_by_fkey"',
    );

    expect(response.status).toBe(502);
    const { error } = await response.json();
    expect(error).toBe('Could not upload that file. Try again in a moment.');
    for (const leak of ['media_assets', 'constraint', 'pinata', 'jwt', 'token', 'Bearer']) {
      expect(error.toLowerCase()).not.toContain(leak.toLowerCase());
    }
  });

  it('keeps the credential out of the response even when the provider names it', async () => {
    vi.mocked(uploadToPinata).mockRejectedValue(
      new Error('401 Unauthorized: Bearer eyJhbGciOiJIUzI1NiJ9.fake.signature rejected'),
    );
    const response = await POST(upload({ file: image(), visibility: 'PUBLIC' }));
    const { error } = await response.json();
    expect(error).toBe('Could not upload that file. Try again in a moment.');
    expect(JSON.stringify(await Promise.resolve(error))).not.toContain('eyJ');
  });
});
