import { describe, expect, it } from 'vitest';

import { assertSupportedVideoCodec, sniffMediaType } from '@/server/media-storage';

function mp4With(marker: string): File {
  const bytes = new Uint8Array(64);
  bytes.set(new TextEncoder().encode('....ftypisom....'));
  bytes.set(new TextEncoder().encode(marker), 24);
  return new File([bytes], 'clip.mp4', { type: 'video/mp4' });
}

describe('uploaded video compatibility', () => {
  it('accepts a normal MP4 container when no incompatible codec marker is present', async () => {
    await expect(assertSupportedVideoCodec(mp4With('avc1'))).resolves.toBeUndefined();
  });

  it('rejects HEVC MP4 before it reaches Pinata', async () => {
    await expect(assertSupportedVideoCodec(mp4With('hvc1'))).rejects.toThrow(
      'UNSUPPORTED_VIDEO_CODEC',
    );
    await expect(assertSupportedVideoCodec(mp4With('hev1'))).rejects.toThrow(
      'UNSUPPORTED_VIDEO_CODEC',
    );
  });

  it('rejects MPEG-4 Part 2 MP4 for Chromium compatibility', async () => {
    await expect(assertSupportedVideoCodec(mp4With('mp4v'))).rejects.toThrow(
      'UNSUPPORTED_VIDEO_CODEC',
    );
  });

  it('does not apply the MP4 codec gate to WebM', async () => {
    const webm = new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], 'clip.webm', {
      type: 'video/webm',
    });
    await expect(assertSupportedVideoCodec(webm)).resolves.toBeUndefined();
  });

  it('still recognises the supported public video containers by signature', () => {
    const mp4 = new Uint8Array(16);
    mp4.set(new TextEncoder().encode('....ftypisom'));
    expect(sniffMediaType(mp4)).toBe('video/mp4');

    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]);
    expect(sniffMediaType(webm)).toBe('video/webm');
  });
});
