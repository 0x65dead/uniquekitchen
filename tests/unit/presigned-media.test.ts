import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createSignedPinataUploadUrl,
  mediaTypeAllowed,
  safeMediaFilename,
  validatePinnedMediaBytes,
} from '@/server/presigned-media';

vi.mock('@/lib/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/config')>()),
  pinataConfig: vi.fn(() => ({
    configured: true,
    jwt: 'server-only-test-token',
    gateway: 'gateway.test',
    maxUploadBytes: 25 * 1024 * 1024,
  })),
}));

const originalFetch = globalThis.fetch;

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.stubGlobal('fetch', originalFetch);
  vi.restoreAllMocks();
});

describe('direct upload metadata', () => {
  it('allows only supported image/video types for public media and PDF only for private media', () => {
    expect(mediaTypeAllowed('image/jpeg', 'PUBLIC')).toBe(true);
    expect(mediaTypeAllowed('video/webm', 'PUBLIC')).toBe(true);
    expect(mediaTypeAllowed('application/pdf', 'PUBLIC')).toBe(false);
    expect(mediaTypeAllowed('application/pdf', 'PRIVATE')).toBe(true);
    expect(mediaTypeAllowed('image/svg+xml', 'PRIVATE')).toBe(false);
  });

  it('sanitizes filenames before they are stored or signed', () => {
    expect(safeMediaFilename('../../front photo.jpg')).toBe('.._.._front_photo.jpg');
    expect(safeMediaFilename(String.fromCharCode(0))).toBe('_');
    expect(safeMediaFilename('')).toBe('upload');
    expect(safeMediaFilename('A'.repeat(200))).toHaveLength(160);
  });

  it('signs the network, exact size, MIME and owner-bound intent into the URL request', async () => {
    const fetchMock = vi.mocked(globalThis.fetch);
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      data: 'https://uploads.pinata.cloud/v3/files/provider-id?X-Signature=example',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const signed = await createSignedPinataUploadUrl({
      visibility: 'PUBLIC',
      intentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      filename: 'front.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 2048,
    });

    expect(signed).toContain('https://uploads.pinata.cloud/v3/files/');
    const request = fetchMock.mock.calls[0]?.[1];
    expect(request?.method).toBe('POST');
    const payload = JSON.parse(String(request?.body));
    expect(payload).toMatchObject({
      network: 'public',
      filename: 'front.jpg',
      max_file_size: 2048,
      allow_mime_types: ['image/jpeg'],
      keyvalues: {
        uk_upload_intent: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        uk_uploaded_by: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      },
    });
    expect(JSON.stringify(payload)).not.toContain('server-only-test-token');
    expect(request?.headers).toMatchObject({
      Authorization: 'Bearer server-only-test-token',
    });
  });

  it('refuses a returned URL that is not hosted by Pinata uploads', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      data: 'https://evil.example/steal',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    await expect(createSignedPinataUploadUrl({
      visibility: 'PUBLIC',
      intentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      filename: 'front.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 2048,
    })).rejects.toThrow('PINATA_SIGNED_UPLOAD_FAILED');
  });
});

describe('directly uploaded content inspection', () => {
  it('accepts bytes whose signature matches the signed MIME type', async () => {
    const bytes = new Uint8Array(64);
    bytes.set([0xff, 0xd8, 0xff, 0xe0]);
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response(bytes, {
      status: 206,
      headers: { 'Content-Range': 'bytes 0-63/64' },
    }));

    await expect(validatePinnedMediaBytes(
      'bafkreiexamplecidaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'PUBLIC',
      'image/jpeg',
    )).resolves.toBeUndefined();
  });

  it('rejects mismatched bytes and incompatible MP4 codecs', async () => {
    const png = new Uint8Array(64);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response(png, { status: 206 }));
    await expect(validatePinnedMediaBytes(
      'bafkreiexamplecidaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'PUBLIC',
      'image/jpeg',
    )).rejects.toThrow('UNSUPPORTED_MEDIA_MISMATCH');

    const mp4 = new Uint8Array(64);
    mp4.set(new TextEncoder().encode('....ftypisom....'));
    mp4.set(new TextEncoder().encode('hvc1'), 24);
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response(mp4, { status: 206 }));
    await expect(validatePinnedMediaBytes(
      'bafkreiexamplecidaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'PUBLIC',
      'video/mp4',
    )).rejects.toThrow('UNSUPPORTED_VIDEO_CODEC');
  });
});
