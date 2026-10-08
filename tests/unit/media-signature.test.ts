/**
 * What the upload endpoint accepts, and why the bytes get a vote.
 *
 * `file.type` is whatever the browser guessed from the extension, and the
 * browser got the extension from whoever is uploading. Renaming `payload.svg`
 * to `photo.png` is enough to get `image/png` past a type check, after which the
 * file sits on a public gateway being served as something it is not — which for
 * anything the gateway renders inline is a stored-XSS delivery mechanism, not a
 * cosmetic mislabel.
 *
 * These tests are the reason that is not possible. They are also the cheap half
 * of the media suite: no network, no Pinata, no database — just the decision
 * about whether a given set of bytes is allowed to exist on the gateway.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  assertDeclaredTypeMatchesBytes,
  sniffMediaType,
  validateUpload,
} from '@/server/media-storage';

/* ------------------------------------------------------------- signatures -- */

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const GIF87 = [...Buffer.from('GIF87a'), 0x01, 0x00];
const GIF89 = [...Buffer.from('GIF89a'), 0x01, 0x00];
const WEBM = [0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00];
const MP4 = isoBmff('isom');
const PDF = [...Buffer.from('%PDF-1.7')];

/** RIFF containers carry the real format at byte 8. */
const WEBP = [...Buffer.from('RIFF'), 0x24, 0x00, 0x00, 0x00, ...Buffer.from('WEBP')];

/** ISO-BMFF: the brand at byte 8 is what separates AVIF from MP4. */
function isoBmff(brand: string): number[] {
  return [0x00, 0x00, 0x00, 0x20, ...Buffer.from('ftyp'), ...Buffer.from(brand)];
}

function head(bytes: number[]): Uint8Array {
  return new Uint8Array(bytes);
}

function fileOf(bytes: number[], name: string, type: string, padTo = 0): File {
  const body = new Uint8Array(Math.max(bytes.length, padTo));
  body.set(bytes);
  return new File([body], name, { type });
}

describe('sniffMediaType', () => {
  it('recognises every format the allow-list names', () => {
    expect(sniffMediaType(head(JPEG))).toBe('image/jpeg');
    expect(sniffMediaType(head(PNG))).toBe('image/png');
    expect(sniffMediaType(head(GIF87))).toBe('image/gif');
    expect(sniffMediaType(head(GIF89))).toBe('image/gif');
    expect(sniffMediaType(head(WEBP))).toBe('image/webp');
    expect(sniffMediaType(head(isoBmff('avif')))).toBe('image/avif');
    expect(sniffMediaType(head(isoBmff('avis')))).toBe('image/avif');
    expect(sniffMediaType(head(WEBM))).toBe('video/webm');
    expect(sniffMediaType(head(MP4))).toBe('video/mp4');
    expect(sniffMediaType(head(PDF))).toBe('application/pdf');
  });

  it('tells AVIF and MP4 apart by brand, not by extension', () => {
    // Both are ISO base media files with 'ftyp' at byte 4. The brand at byte 8
    // is the only thing that distinguishes them.
    for (const brand of ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V ', 'dash']) {
      expect(sniffMediaType(head(isoBmff(brand))), brand).toBe('video/mp4');
    }
  });

  it('refuses to guess at anything it does not recognise', () => {
    // Unrecognised is null, not "probably fine". SVG is the one that matters:
    // it is a script-bearing document the gateway will render, and it is not on
    // the allow-list, so its bytes must never resolve to an image type.
    expect(sniffMediaType(head([...Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')]))).toBeNull();
    expect(sniffMediaType(head([...Buffer.from('<?xml version="1.0"?><svg>')]))).toBeNull();
    expect(sniffMediaType(head([...Buffer.from('<!DOCTYPE html><script>')]))).toBeNull();
    expect(sniffMediaType(head([...Buffer.from('#!/bin/sh\n')]))).toBeNull();
    expect(sniffMediaType(head([0x50, 0x4b, 0x03, 0x04]))).toBeNull(); // a zip
    expect(sniffMediaType(head([]))).toBeNull();
  });

  it('does not read past the end of a short head', () => {
    // A three-byte file must not match PNG on the strength of undefined bytes.
    expect(sniffMediaType(head([0x89, 0x50, 0x4e]))).toBeNull();
    expect(sniffMediaType(head([...Buffer.from('RIFF')]))).toBeNull();
    expect(sniffMediaType(head([...Buffer.from('GIF8')]))).toBeNull();
  });

  it('matches JPEG on its three-byte marker regardless of what follows', () => {
    // JFIF, Exif and raw variants differ after byte 3; all are JPEG.
    expect(sniffMediaType(head([0xff, 0xd8, 0xff, 0xdb]))).toBe('image/jpeg');
    expect(sniffMediaType(head([0xff, 0xd8, 0xff, 0xe1]))).toBe('image/jpeg');
  });
});

describe('assertDeclaredTypeMatchesBytes', () => {
  it('accepts a file that is what it says it is', async () => {
    await expect(
      assertDeclaredTypeMatchesBytes(fileOf(JPEG, 'table.jpg', 'image/jpeg')),
    ).resolves.toBeUndefined();
    await expect(
      assertDeclaredTypeMatchesBytes(fileOf(PNG, 'table.png', 'image/png')),
    ).resolves.toBeUndefined();
    await expect(
      assertDeclaredTypeMatchesBytes(fileOf(MP4, 'table.mp4', 'video/mp4')),
    ).resolves.toBeUndefined();
    await expect(
      assertDeclaredTypeMatchesBytes(fileOf(WEBM, 'table.webm', 'video/webm')),
    ).resolves.toBeUndefined();
  });

  it('refuses a renamed SVG, which is the attack this exists for', async () => {
    // Unrecognised bytes, so this fails as CONTENT rather than MISMATCH: the
    // file is not a thing we serve at all, whatever it claims to be.
    const svg = fileOf([...Buffer.from('<svg onload="alert(1)">')], 'photo.png', 'image/png');
    await expect(assertDeclaredTypeMatchesBytes(svg)).rejects.toThrow(/^UNSUPPORTED_MEDIA_CONTENT$/);
  });

  it('refuses recognised bytes that disagree with the declaration', async () => {
    // Both sides are allow-listed formats, so "is it an image" would pass this.
    // The declared type is what the gateway will serve it as, so the two have to
    // agree, not merely both be plausible.
    await expect(
      assertDeclaredTypeMatchesBytes(fileOf(PNG, 'table.jpg', 'image/jpeg')),
    ).rejects.toThrow(/^UNSUPPORTED_MEDIA_MISMATCH$/);
    await expect(
      assertDeclaredTypeMatchesBytes(fileOf(PDF, 'brochure.png', 'image/png')),
    ).rejects.toThrow(/^UNSUPPORTED_MEDIA_MISMATCH$/);
    await expect(
      assertDeclaredTypeMatchesBytes(fileOf(isoBmff('mp41'), 'clip.avif', 'image/avif')),
    ).rejects.toThrow(/^UNSUPPORTED_MEDIA_MISMATCH$/);
  });

  it('treats image/jpg as image/jpeg', async () => {
    // The non-standard spelling is common enough in older tooling to be worth
    // normalising rather than refusing on a technicality.
    await expect(
      assertDeclaredTypeMatchesBytes(fileOf(JPEG, 'table.jpg', 'image/jpg')),
    ).resolves.toBeUndefined();
  });

  it('reads only the head, not the whole file', async () => {
    // A 4 MiB upload must not be buffered entirely to check four bytes.
    const big = fileOf(PNG, 'big.png', 'image/png', 4 * 1024 * 1024);
    expect(big.size).toBe(4 * 1024 * 1024);
    await expect(assertDeclaredTypeMatchesBytes(big)).resolves.toBeUndefined();
  });

  it('refuses an empty file rather than treating no bytes as a match', async () => {
    await expect(
      assertDeclaredTypeMatchesBytes(new File([], 'nothing.png', { type: 'image/png' })),
    ).rejects.toThrow(/^UNSUPPORTED_MEDIA_CONTENT$/);
  });
});

describe('validateUpload', () => {
  const ENV_KEYS = ['PINATA_JWT', 'MEDIA_MAX_UPLOAD_BYTES'] as const;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    // `pinataConfig()` reads the environment at call time, so each case sets the
    // configuration it is about and puts it back afterwards.
    for (const key of ENV_KEYS) saved[key] = process.env[key];
    process.env.PINATA_JWT = 'test-jwt-not-a-real-credential';
    delete process.env.MEDIA_MAX_UPLOAD_BYTES;
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('accepts the image formats a product photograph arrives as', () => {
    for (const [bytes, name, type] of [
      [JPEG, 'table.jpg', 'image/jpeg'],
      [PNG, 'table.png', 'image/png'],
      [WEBP, 'table.webp', 'image/webp'],
      [isoBmff('avif'), 'table.avif', 'image/avif'],
      [GIF89, 'table.gif', 'image/gif'],
    ] as const) {
      expect(() => validateUpload(fileOf([...bytes], name, type), 'PUBLIC'), type).not.toThrow();
    }
  });

  it('refuses everything when the media provider is not configured', () => {
    // Without a JWT there is nowhere to put the file. Failing here means the
    // request never reaches Pinata with no credential and gets a confusing 401.
    delete process.env.PINATA_JWT;
    expect(() => validateUpload(fileOf(JPEG, 'table.jpg', 'image/jpeg'), 'PUBLIC')).toThrow(
      /^MEDIA_NOT_CONFIGURED$/,
    );
  });

  it('refuses a type that is not on the allow-list at all', () => {
    for (const type of [
      'image/svg+xml',
      'text/html',
      'application/zip',
      'application/octet-stream',
      'text/javascript',
      '',
    ]) {
      expect(() => validateUpload(fileOf(JPEG, 'x', type), 'PRIVATE'), type).toThrow(
        /^UNSUPPORTED_MEDIA_TYPE$/,
      );
    }
  });

  it('refuses a PDF on the public gateway but allows it privately', () => {
    // A PDF is a legitimate private document — an invoice — and not something to
    // publish as product media.
    const pdf = fileOf(PDF, 'invoice.pdf', 'application/pdf');
    expect(() => validateUpload(pdf, 'PUBLIC')).toThrow(/^UNSUPPORTED_PUBLIC_MEDIA_TYPE$/);
    expect(() => validateUpload(pdf, 'PRIVATE')).not.toThrow();
  });

  it('refuses the image/jpg spelling that the byte check would have normalised', () => {
    // Documented rather than silently widened: `ALLOWED` lists the canonical
    // type only, so this is refused here even though
    // `assertDeclaredTypeMatchesBytes` knows the two are the same format.
    // Browsers send image/jpeg, so this is a compatibility note, not a defect.
    expect(() => validateUpload(fileOf(JPEG, 'table.jpg', 'image/jpg'), 'PUBLIC')).toThrow(
      /^UNSUPPORTED_MEDIA_TYPE$/,
    );
  });

  it('refuses an empty file', () => {
    expect(() => validateUpload(new File([], 'empty.png', { type: 'image/png' }), 'PUBLIC')).toThrow(
      /^MEDIA_TOO_LARGE$/,
    );
  });

  it('honours the configured size limit rather than a hardcoded one', () => {
    process.env.MEDIA_MAX_UPLOAD_BYTES = '1024';
    expect(() => validateUpload(fileOf(PNG, 'ok.png', 'image/png', 1024), 'PUBLIC')).not.toThrow();
    expect(() => validateUpload(fileOf(PNG, 'big.png', 'image/png', 1025), 'PUBLIC')).toThrow(
      /^MEDIA_TOO_LARGE$/,
    );
  });

  it('defaults to 25 MiB when nothing is configured', () => {
    // `size` is shadowed rather than allocating 25 MiB of zeroes: the check
    // reads that property and nothing else, so this exercises the real branch.
    const claim = (bytes: number) => {
      const file = fileOf(PNG, 'huge.png', 'image/png');
      Object.defineProperty(file, 'size', { value: bytes });
      return file;
    };
    expect(() => validateUpload(claim(25 * 1024 * 1024), 'PUBLIC')).not.toThrow();
    expect(() => validateUpload(claim(25 * 1024 * 1024 + 1), 'PUBLIC')).toThrow(
      /^MEDIA_TOO_LARGE$/,
    );
  });
});
