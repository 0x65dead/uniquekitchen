import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/server/media-storage', () => ({
  getMedia: vi.fn(),
}));

vi.mock('@/lib/media', () => ({
  publicMediaUrl: vi.fn((cid: string | null) => (cid ? `https://gateway.test/ipfs/${cid}` : null)),
}));

const { GET, HEAD } = await import('@/app/api/media/[id]/public/route');
const { getMedia } = await import('@/server/media-storage');

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getMedia).mockResolvedValue({
    id: 'media-1',
    cid: 'bafy-video-cid',
    mime_type: 'video/mp4',
    visibility: 'PUBLIC',
    uploaded_by: 'staff-1',
    entity_type: 'product',
    entity_id: 'product-1',
  });
});

describe('public media streaming', () => {
  it('preserves byte ranges for HTML video buffering and seeking', async () => {
    const upstream = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([0, 1, 2]), {
        status: 206,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Length': '3',
          'Content-Range': 'bytes 0-2/10',
          'Accept-Ranges': 'bytes',
          ETag: '"video-1"',
        },
      }),
    );

    const response = await GET(
      new Request('https://shop.test/api/media/media-1/public', {
        headers: { Range: 'bytes=0-2' },
      }),
      { params: Promise.resolve({ id: 'media-1' }) },
    );

    expect(response.status).toBe(206);
    expect(response.headers.get('content-type')).toBe('video/mp4');
    expect(response.headers.get('content-range')).toBe('bytes 0-2/10');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(response.headers.get('content-disposition')).toBe('inline');

    const [, init] = upstream.mock.calls[0] ?? [];
    expect(init).toMatchObject({
      method: 'GET',
      headers: expect.any(Headers),
    });
    expect((init?.headers as Headers).get('Range')).toBe('bytes=0-2');
  });

  it('supports HEAD without downloading the video body', async () => {
    const upstream = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Length': '10',
        },
      }),
    );

    const response = await HEAD(
      new Request('https://shop.test/api/media/media-1/public', { method: 'HEAD' }),
      { params: Promise.resolve({ id: 'media-1' }) },
    );

    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    expect(response.headers.get('content-length')).toBe('10');
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('does not expose private media through the public route', async () => {
    vi.mocked(getMedia).mockResolvedValue({
      id: 'media-private',
      cid: 'bafy-private',
      mime_type: 'video/mp4',
      visibility: 'PRIVATE',
      uploaded_by: 'staff-1',
      entity_type: 'kitchen_request',
      entity_id: 'request-1',
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await GET(
      new Request('https://shop.test/api/media/media-private/public'),
      { params: Promise.resolve({ id: 'media-private' }) },
    );

    expect(response.status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
