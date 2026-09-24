/**
 * Public media URL construction.
 *
 * The database stores an IPFS CID and metadata; it never stores a URL. URLs are
 * derived here so that changing gateway or access strategy is a one-file change.
 *
 * This module is client-safe: it reads only NEXT_PUBLIC_MEDIA_GATEWAY, which is
 * public by nature — the gateway host appears in every image URL anyway. Private
 * media signing lives in src/server/private-media.ts, which is server-only,
 * because it needs a signing secret.
 *
 * The public gateway pattern (https://{gateway}/ipfs/{cid}) is the IPFS path
 * gateway convention a Pinata dedicated gateway serves; it is recorded, with its
 * source, in docs/PINATA-VERIFIED.md. If that reference contradicts this, this
 * file is the single place that changes.
 */

import { publicConfig } from './config';

/**
 * CIDv0 is base58btc and always starts Qm; CIDv1 in base32 starts with b (lower)
 * or B (upper). Validating before building a URL means a corrupted or hostile
 * stored value cannot smuggle a path segment, a query, or a scheme into an
 * <img src>.
 */
const CID_V0 = /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/;
const CID_V1_BASE32 = /^[bB][A-Za-z2-7]{58,110}$/;

export function isLikelyCid(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length < 46 || value.length > 128) return false;
  return CID_V0.test(value) || CID_V1_BASE32.test(value);
}

/**
 * Browser-usable URL for a PUBLIC object.
 *
 * Returns null rather than a broken URL when no gateway is configured, or when
 * the stored value is not a plausible CID. Callers render a placeholder; nothing
 * pretends an image exists when the media layer is unconfigured.
 */
export function publicMediaUrl(cid: string | null | undefined): string | null {
  if (!cid) return null;
  const gateway = publicConfig.mediaGateway;
  if (!gateway) return null;
  if (!isLikelyCid(cid)) return null;
  return `https://${gateway}/ipfs/${cid}`;
}

/**
 * Public URL with gateway image transforms.
 *
 * A Pinata dedicated gateway accepts optimisation query parameters. They are
 * additive: a gateway that ignores them still returns the original object, so
 * this degrades to a correct full-size image rather than a 404.
 */
export interface ImageTransform {
  width?: number;
  height?: number;
  quality?: number;
  format?: 'auto' | 'webp';
  fit?: 'cover' | 'contain' | 'scale-down';
}

export function publicImageUrl(
  cid: string | null | undefined,
  transform: ImageTransform = {},
): string | null {
  const base = publicMediaUrl(cid);
  if (!base) return null;

  const params = new URLSearchParams();
  if (transform.width) params.set('img-width', String(Math.round(transform.width)));
  if (transform.height) params.set('img-height', String(Math.round(transform.height)));
  if (transform.quality) params.set('img-quality', String(Math.round(transform.quality)));
  if (transform.format) params.set('img-format', transform.format);
  if (transform.fit) params.set('img-fit', transform.fit);

  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

/**
 * A responsive srcSet for a public image.
 *
 * Nigerian mobile traffic is frequently metered and slow. Serving a 2000px hero
 * to a 360px screen is the most expensive mistake a storefront can make, so
 * every product image ships a width ladder and the browser picks.
 */
export const IMAGE_WIDTHS = [320, 480, 640, 828, 1080, 1440, 1920] as const;

export function publicImageSrcSet(
  cid: string | null | undefined,
  widths: readonly number[] = IMAGE_WIDTHS,
): string | null {
  if (!publicMediaUrl(cid)) return null;
  return widths
    .map((width) => `${publicImageUrl(cid, { width, format: 'auto' })} ${width}w`)
    .join(', ');
}

/** Whether the media layer can serve public images at all. */
export function isPublicMediaConfigured(): boolean {
  return Boolean(publicConfig.mediaGateway);
}

/**
 * Deterministic placeholder tint for a product with no imagery yet.
 *
 * An empty grey box reads as broken; a tinted panel carrying the product initial
 * reads as deliberate. Derived from the id so it is stable across renders and
 * does not flicker between server and client.
 */
export function placeholderTint(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 360;
  }
  // Constrained to the brand's warm/green arc rather than the full wheel, so
  // placeholders never clash with the palette.
  const hue = 120 + (hash % 60);
  return `hsl(${hue} 14% 88%)`;
}
