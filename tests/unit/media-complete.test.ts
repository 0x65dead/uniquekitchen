import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionUser } from '@/server/session';
import type { Tx } from '@/lib/db';

vi.mock('@/server/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/session')>()),
  currentUser: vi.fn(),
}));
vi.mock('@/server/rate-limit', () => ({ hitRateLimit: vi.fn() }));
vi.mock('@/lib/db', () => ({
  query: vi.fn(),
  queryMaybe: vi.fn(),
  withTransaction: vi.fn(),
}));
vi.mock('@/server/presigned-media', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/presigned-media')>()),
  deletePinataUpload: vi.fn(),
  getPinataFileInfo: vi.fn(),
  validatePinnedMediaBytes: vi.fn(),
}));

const { POST } = await import('@/app/api/media/complete/route');
const { currentUser } = await import('@/server/session');
const { hitRateLimit } = await import('@/server/rate-limit');
const { queryMaybe, withTransaction } = await import('@/lib/db');
const {
  deletePinataUpload,
  getPinataFileInfo,
  validatePinnedMediaBytes,
} = await import('@/server/presigned-media');

const USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PRODUCT_ID = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
const INTENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PROVIDER_FILE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CID = 'bafkreicnu2aqjkoglrlrd65giwo4l64pdajxffk6jtq2vb7yaiopc3yu7m';
const KITCHEN_ID = 'd3e4f5a6-b7c8-4d9e-8f0a-1b2c3d4e5f6a';

const STAFF: SessionUser = {
  id: USER_ID,
  email: 'staff@uniquekitchen.test',
  fullName: 'Test Staff',
  phone: null,
  role: 'STAFF',
  emailVerifiedAt: new Date(),
};

function request(body: unknown): Request {
  return new Request('https://shop.test/api/media/complete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function intent(overrides: Record<string, unknown> = {}) {
  return {
    id: INTENT_ID,
    user_id: USER_ID,
    visibility: 'PUBLIC',
    entity_type: 'product',
    entity_id: PRODUCT_ID,
    filename: 'front.jpg',
    mime_type: 'image/jpeg',
    size_bytes: 2048,
    alt_text: 'Front',
    sort_order: 0,
    expires_at: new Date(Date.now() + 30 * 60 * 1000),
    provider_file_id: null,
    media_id: null,
    completed_at: null,
    ...overrides,
  };
}

function media(overrides: Record<string, unknown> = {}) {
  return {
    id: 'media-id',
    cid: CID,
    visibility: 'PUBLIC',
    size_bytes: 2048,
    mime_type: 'image/jpeg',
    ...overrides,
  };
}

const txMock = {
  client: {} as never,
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMaybe: vi.fn(),
};
const tx = txMock as unknown as Tx;

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks keeps mockResolvedValueOnce queues; reset this shared DB stub
  // so an early-return case cannot leak its unused one-shot value into another test.
  vi.mocked(queryMaybe).mockReset();
  vi.mocked(currentUser).mockResolvedValue(STAFF);
  vi.mocked(hitRateLimit).mockResolvedValue({ allowed: true, count: 1, remaining: 39 });
  vi.mocked(queryMaybe).mockResolvedValue(null);
  vi.mocked(deletePinataUpload).mockResolvedValue(undefined);
  vi.mocked(getPinataFileInfo).mockResolvedValue({
    id: PROVIDER_FILE_ID,
    cid: CID,
    name: 'front.jpg',
    size: 2048,
    mime_type: 'image/jpeg',
    network: 'public',
    keyvalues: {
      uk_upload_intent: INTENT_ID,
      uk_uploaded_by: USER_ID,
    },
  });
  vi.mocked(validatePinnedMediaBytes).mockResolvedValue(undefined);
  txMock.query.mockReset().mockResolvedValue([]);
  txMock.queryMaybe.mockReset().mockResolvedValue(intent());
  txMock.queryOne.mockReset().mockResolvedValue(media());
  vi.mocked(withTransaction).mockImplementation(async (callback) => callback(tx));
});

describe('POST /api/media/complete', () => {
  it('requires a signed-in caller before looking up the upload', async () => {
    vi.mocked(currentUser).mockResolvedValue(null);

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    expect(response.status).toBe(401);
    expect(queryMaybe).not.toHaveBeenCalled();
    expect(getPinataFileInfo).not.toHaveBeenCalled();
  });

  it('does not allow a different account to complete an intent', async () => {
    vi.mocked(queryMaybe).mockResolvedValue(null);

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    expect(response.status).toBe(404);
    expect(getPinataFileInfo).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  /*
   * Duplicates.
   *
   * Pinata is content-addressed: uploading bytes it already holds returns the
   * ORIGINAL object, carrying the first upload's id, name and keyvalues. A
   * check reading "these keyvalues must name this request" therefore rejects
   * every re-upload of an image the shop already has, permanently — which is
   * exactly what it did, until no image on the account could be uploaded
   * again. These cases pin the rule that replaced it: public content may be
   * re-used, private content only by the customer it already belongs to, and
   * a rejected duplicate never takes the first upload's object with it.
   */

  it('accepts a public duplicate that Pinata resolved to an earlier upload', async () => {
    vi.mocked(queryMaybe).mockResolvedValueOnce(intent()).mockResolvedValueOnce({ id: PRODUCT_ID });
    vi.mocked(getPinataFileInfo).mockResolvedValue({
      id: PROVIDER_FILE_ID,
      cid: CID,
      // The stored name is whichever name reached Pinata first, so it
      // legitimately differs from the one this caller chose.
      name: 'an-earlier-name.jpg',
      size: 2048,
      mime_type: 'image/jpeg',
      network: 'public',
      keyvalues: {
        uk_upload_intent: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        uk_uploaded_by: USER_ID,
      },
    });

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    expect(response.status).toBe(201);
    expect(deletePinataUpload).not.toHaveBeenCalled();
  });

  it('accepts a public duplicate of a file stored before the intent system existed', async () => {
    vi.mocked(queryMaybe).mockResolvedValueOnce(intent()).mockResolvedValueOnce({ id: PRODUCT_ID });
    vi.mocked(getPinataFileInfo).mockResolvedValue({
      id: PROVIDER_FILE_ID,
      cid: CID,
      name: 'front.jpg',
      size: 2048,
      mime_type: 'image/jpeg',
      network: 'public',
      // An earlier generation of this code wrote a different keyvalue shape,
      // and the generation before that wrote none at all. Those images are
      // still on the account and must not be unusable forever.
      keyvalues: { entity_type: 'product', entity_id: '', uploaded_by: USER_ID },
    });

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    expect(response.status).toBe(201);
    expect(deletePinataUpload).not.toHaveBeenCalled();
  });

  it('accepts a private duplicate the same customer uploaded before', async () => {
    const own = intent({ visibility: 'PRIVATE', entity_type: 'kitchen_request', entity_id: KITCHEN_ID });
    vi.mocked(queryMaybe).mockResolvedValueOnce(own).mockResolvedValueOnce({ id: KITCHEN_ID });
    txMock.queryMaybe.mockReset()
      .mockResolvedValueOnce(own)
      .mockResolvedValueOnce({ id: KITCHEN_ID });
    txMock.queryOne.mockResolvedValue(media({ visibility: 'PRIVATE' }));
    vi.mocked(getPinataFileInfo).mockResolvedValue({
      id: PROVIDER_FILE_ID,
      cid: CID,
      name: 'front.jpg',
      size: 2048,
      mime_type: 'image/jpeg',
      network: 'private',
      keyvalues: {
        uk_upload_intent: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        uk_uploaded_by: USER_ID,
      },
    });

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    expect(response.status).toBe(201);
    expect(deletePinataUpload).not.toHaveBeenCalled();
  });

  it('refuses a private duplicate that belongs to another customer, and keeps their file', async () => {
    vi.mocked(queryMaybe).mockResolvedValueOnce(
      intent({ visibility: 'PRIVATE', entity_type: 'kitchen_request', entity_id: KITCHEN_ID }),
    );
    vi.mocked(getPinataFileInfo).mockResolvedValue({
      id: PROVIDER_FILE_ID,
      cid: CID,
      name: 'front.jpg',
      size: 2048,
      mime_type: 'image/jpeg',
      network: 'private',
      keyvalues: {
        uk_upload_intent: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        uk_uploaded_by: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      },
    });

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    // This is the case the ownership check exists for: presenting somebody
    // else's private file id must not attach their photograph to your request.
    expect(response.status).toBe(403);
    expect(validatePinnedMediaBytes).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
    // And refusing must not delete it — it is still their file.
    expect(deletePinataUpload).not.toHaveBeenCalled();
  });

  it('never deletes the shared object when a duplicate fails content verification', async () => {
    vi.mocked(queryMaybe).mockResolvedValueOnce(intent()).mockResolvedValueOnce({ id: PRODUCT_ID });
    vi.mocked(getPinataFileInfo).mockResolvedValue({
      id: PROVIDER_FILE_ID,
      cid: CID,
      name: 'front.jpg',
      size: 2048,
      mime_type: 'image/jpeg',
      network: 'public',
      keyvalues: {
        uk_upload_intent: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        uk_uploaded_by: USER_ID,
      },
    });
    vi.mocked(validatePinnedMediaBytes).mockRejectedValue(new Error('UNSUPPORTED_MEDIA_MISMATCH'));

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    expect(response.status).toBe(400);
    // There is only ever one object behind a duplicate, and the first upload —
    // with its media_assets row and live product images — still depends on it.
    expect(deletePinataUpload).not.toHaveBeenCalled();
  });

  it('rejects mismatched bytes and removes the invalid provider object', async () => {
    vi.mocked(queryMaybe).mockResolvedValueOnce(intent()).mockResolvedValueOnce({ id: PRODUCT_ID });
    vi.mocked(validatePinnedMediaBytes).mockRejectedValue(new Error('UNSUPPORTED_MEDIA_MISMATCH'));

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    expect(response.status).toBe(400);
    expect(deletePinataUpload).toHaveBeenCalledWith('PUBLIC', PROVIDER_FILE_ID);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it('registers only verified uploads and links public product media in the same transaction', async () => {
    vi.mocked(queryMaybe).mockResolvedValueOnce(intent()).mockResolvedValueOnce({ id: PRODUCT_ID });

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      id: 'media-id',
      cid: CID,
      visibility: 'PUBLIC',
      sizeBytes: 2048,
      mimeType: 'image/jpeg',
    });
    expect(validatePinnedMediaBytes).toHaveBeenCalledWith(CID, 'PUBLIC', 'image/jpeg');
    expect(txMock.queryOne).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO media_assets'),
      expect.arrayContaining([CID, 'front.jpg', 'image/jpeg', 2048, 'PUBLIC', USER_ID, PROVIDER_FILE_ID]),
    );
    expect(txMock.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO product_media'),
      [PRODUCT_ID, 'media-id', 'Front'],
    );
    expect(tx.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE media_upload_intents'),
      [INTENT_ID, PROVIDER_FILE_ID, 'media-id'],
    );
  });

  it('returns the already-registered media on a safe same-file retry', async () => {
    vi.mocked(queryMaybe).mockResolvedValueOnce(intent({
      completed_at: new Date(),
      provider_file_id: PROVIDER_FILE_ID,
      media_id: 'media-id',
    })).mockResolvedValueOnce(media());

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: 'media-id', cid: CID });
    expect(getPinataFileInfo).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it('refuses an expired intent without querying Pinata', async () => {
    vi.mocked(queryMaybe).mockResolvedValueOnce(intent({ expires_at: new Date(Date.now() - 1_000) }));

    const response = await POST(request({
      intentId: INTENT_ID,
      providerFileId: PROVIDER_FILE_ID,
    }));

    expect(response.status).toBe(410);
    expect(getPinataFileInfo).not.toHaveBeenCalled();
  });
});
