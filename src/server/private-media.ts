/**
 * Private media access — server only.
 *
 * Customer kitchen photos and private documents are pinned to Pinata privately
 * and are never addressable from a public gateway. The browser receives a URL
 * pointing at our own route carrying a short-lived signature.
 *
 * The signature is not the authorisation. It stops URL guessing and bounds how
 * long a leaked link is useful; the route still re-checks, server-side, that the
 * caller owns the enquiry or is staff. Both layers are required.
 */

import { mediaSigningSecret } from '@/lib/config';
import { signResource, verifySignedResource } from '@/lib/verification';

/** Default link lifetime. Long enough to load an image, short enough that a
 *  screenshot of the URL in a support chat stops working quickly. */
export const PRIVATE_MEDIA_TTL_SECONDS = 300;

function resourceName(mediaId: string): string {
  return `media:${mediaId}`;
}

export function privateMediaUrl(mediaId: string, ttlSeconds = PRIVATE_MEDIA_TTL_SECONDS): string {
  const signed = signResource(resourceName(mediaId), ttlSeconds, mediaSigningSecret());
  const params = new URLSearchParams({
    expires: String(signed.expiresAt),
    sig: signed.signature,
  });
  return `/api/media/${encodeURIComponent(mediaId)}?${params.toString()}`;
}

/** Absolute variant, for use in email where a relative URL is meaningless. */
export function absolutePrivateMediaUrl(
  baseUrl: string,
  mediaId: string,
  ttlSeconds = PRIVATE_MEDIA_TTL_SECONDS,
): string {
  return new URL(privateMediaUrl(mediaId, ttlSeconds), baseUrl).toString();
}

export function verifyPrivateMediaSignature(
  mediaId: string,
  expires: string | null,
  signature: string | null,
): boolean {
  if (!expires || !signature) return false;
  const expiresAt = Number(expires);
  if (!Number.isInteger(expiresAt)) return false;
  return verifySignedResource(resourceName(mediaId), expiresAt, signature, mediaSigningSecret());
}
