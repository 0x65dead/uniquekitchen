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
  // Quality is applied to every transformed image, not only where a caller
  // remembers to ask. See DEFAULT_IMAGE_QUALITY for the measurements.
  if (transform.width || transform.height || transform.quality) {
    params.set('img-quality', String(Math.round(transform.quality ?? DEFAULT_IMAGE_QUALITY)));
  }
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
/**
 * Re-encode quality for gateway transforms.
 *
 * Measured against a real product photograph on the configured Pinata gateway,
 * at every rung of the ladder below. 76 saves 21–28% over the gateway's default
 * at identical dimensions — 291 KB to 208 KB at full width — with no visible
 * difference on a phone.
 *
 * Two things were tried and rejected on the same evidence:
 *
 *   - `img-format=auto` is a **no-op** here. It returns `image/jpeg` and
 *     exactly the same byte count as omitting it, so the AVIF/WebP intent the
 *     srcSet used to express bought nothing at all.
 *   - `img-format=webp` is **worse**. At every width it produced a larger file
 *     than the JPEG at the same quality (53.0 KB vs 44.3 KB at 320px, 225 KB vs
 *     208 KB at 1000px) — the sources are already-compressed JPEGs, and
 *     re-encoding them to WebP costs more than it saves.
 */
export const DEFAULT_IMAGE_QUALITY = 76;

/**
 * The responsive ladder, capped at the source.
 *
 * The widest useful request is the source width. Beyond it the gateway returns
 * the original untouched — measured: 1000px, 1200px and 1600px all return the
 * identical 291 KB object — so the old 1440 and 1920 rungs were an instruction
 * to send the full file, dressed up as a responsive ladder.
 *
 * 1200 is the cap rather than 1000 so that a sharper source uploaded later is
 * still served at a sensible size, and a phone at 412 CSS px and 3× DPR is not
 * under-resolved. The 828 rung becomes 800 and 1000: a 412px screen at 2× asks
 * for 824, which used to land on 828 and now lands on 1000, and because the
 * source is 1000 those are the same pixels for 83 KB less.
 */
export const IMAGE_WIDTHS = [320, 480, 640, 800, 1000, 1200] as const;

/**
 * A shorter ladder for grid and rail thumbnails.
 *
 * A card is never more than half a phone's width, so the upper rungs only
 * exist to be chosen by mistake — by a `sizes` attribute that is wrong, or by a
 * browser being cautious on a fast connection. Capping it is cheaper than
 * relying on every call site getting `sizes` exactly right.
 */
export const CARD_IMAGE_WIDTHS = [320, 480, 640, 800] as const;

export function publicImageSrcSet(
  cid: string | null | undefined,
  widths: readonly number[] = IMAGE_WIDTHS,
): string | null {
  if (!publicMediaUrl(cid)) return null;
  // No `format`: `auto` does nothing on this gateway and `webp` is bigger.
  return widths.map((width) => `${publicImageUrl(cid, { width })} ${width}w`).join(', ');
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
