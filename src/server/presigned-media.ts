import { pinataConfig } from '@/lib/config';
import { isLikelyCid } from '@/lib/media';
import { createPrivateDownloadUrl, sniffMediaType } from '@/server/media-storage';

export type MediaVisibility = 'PUBLIC' | 'PRIVATE';

const MAX_HEADER_BYTES = 1024 * 1024;

export interface PinataFileInfo {
  id: string;
  cid: string;
  name?: string;
  size: number;
  mime_type: string;
  network?: string;
  keyvalues?: Record<string, string> | null;
}

export const PUBLIC_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'video/mp4',
  'video/webm',
] as const;

export const PRIVATE_MEDIA_TYPES = [...PUBLIC_MEDIA_TYPES, 'application/pdf'] as const;

export function mediaTypeAllowed(mimeType: string, visibility: MediaVisibility): boolean {
  return visibility === 'PUBLIC'
    ? (PUBLIC_MEDIA_TYPES as readonly string[]).includes(mimeType)
    : (PRIVATE_MEDIA_TYPES as readonly string[]).includes(mimeType);
}

export function safeMediaFilename(value: string): string {
  return value
    .replace(/[\\/]/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 160) || 'upload';
}

/** Create a short-lived, network/size/MIME-restricted upload URL. */
export async function createSignedPinataUploadUrl(params: {
  visibility: MediaVisibility;
  intentId: string;
  userId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}): Promise<string> {
  const config = pinataConfig();
  if (!config.configured || !config.jwt) throw new Error('MEDIA_NOT_CONFIGURED');

  const response = await fetch('https://uploads.pinata.cloud/v3/files/sign', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + config.jwt,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      date: Math.floor(Date.now() / 1000),
      expires: 600,
      network: params.visibility.toLowerCase(),
      filename: params.filename,
      max_file_size: params.sizeBytes,
      allow_mime_types: [params.mimeType],
      keyvalues: {
        uk_upload_intent: params.intentId,
        uk_uploaded_by: params.userId,
      },
      cid_version: 'v1',
    }),
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  });
  const json = await response.json().catch(() => null) as { data?: unknown } | null;
  if (!response.ok || typeof json?.data !== 'string') throw new Error('PINATA_SIGNED_UPLOAD_FAILED');

  let url: URL;
  try {
    url = new URL(json.data);
  } catch {
    throw new Error('PINATA_SIGNED_UPLOAD_FAILED');
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'uploads.pinata.cloud' ||
    !url.pathname.startsWith('/v3/files/')
  ) {
    throw new Error('PINATA_SIGNED_UPLOAD_FAILED');
  }
  return url.toString();
}

/** Read trusted upload metadata through Pinata's authenticated API. */
export async function getPinataFileInfo(
  visibility: MediaVisibility,
  providerFileId: string,
): Promise<PinataFileInfo> {
  const config = pinataConfig();
  if (!config.configured || !config.jwt) throw new Error('MEDIA_NOT_CONFIGURED');
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(providerFileId)) {
    throw new Error('PINATA_FILE_NOT_FOUND');
  }

  const response = await fetch(
    'https://api.pinata.cloud/v3/files/' +
      visibility.toLowerCase() + '/' + encodeURIComponent(providerFileId),
    {
      headers: { Authorization: 'Bearer ' + config.jwt },
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    },
  );
  const json = await response.json().catch(() => null) as { data?: PinataFileInfo } | null;
  if (!response.ok || !json?.data || json.data.id !== providerFileId) {
    throw new Error('PINATA_FILE_NOT_FOUND');
  }
  return json.data;
}

function containsAscii(bytes: Uint8Array, token: string): boolean {
  const needle = new TextEncoder().encode(token);
  outer: for (let start = 0; start <= bytes.length - needle.length; start += 1) {
    for (let index = 0; index < needle.length; index += 1) {
      if (bytes[start + index] !== needle[index]) continue outer;
    }
    return true;
  }
  return false;
}

function validateHeader(bytes: Uint8Array, mimeType: string): void {
  const sniffed = sniffMediaType(bytes.subarray(0, 32));
  if (sniffed === null) throw new Error('UNSUPPORTED_MEDIA_CONTENT');
  if (sniffed !== mimeType) throw new Error('UNSUPPORTED_MEDIA_MISMATCH');
  if (
    mimeType === 'video/mp4' &&
    (containsAscii(bytes, 'hvc1') || containsAscii(bytes, 'hev1') || containsAscii(bytes, 'mp4v'))
  ) {
    throw new Error('UNSUPPORTED_VIDEO_CODEC');
  }
}

/**
 * Verify content after the direct upload without relaying the whole object
 * through the app. Only the first MiB is consumed for signature and codec
 * validation; the request body from the browser never touches the function.
 */
export async function validatePinnedMediaBytes(
  cid: string,
  visibility: MediaVisibility,
  mimeType: string,
): Promise<void> {
  const config = pinataConfig();
  if (!config.configured || !config.gateway) throw new Error('MEDIA_NOT_CONFIGURED');
  if (!isLikelyCid(cid)) throw new Error('MEDIA_VERIFY_FAILED');

  let url: string;
  if (visibility === 'PUBLIC') {
    if (!/^[-a-zA-Z0-9.]+$/.test(config.gateway)) throw new Error('MEDIA_NOT_CONFIGURED');
    url = 'https://' + config.gateway + '/ipfs/' + cid;
  } else {
    url = await createPrivateDownloadUrl(cid);
  }

  const response = await fetch(url, {
    headers: { Range: 'bytes=0-' + (MAX_HEADER_BYTES - 1) },
    redirect: 'follow',
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok && response.status !== 206) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('MEDIA_VERIFY_FAILED');
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('MEDIA_VERIFY_FAILED');

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < MAX_HEADER_BYTES) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value?.byteLength) continue;
      const take = Math.min(part.value.byteLength, MAX_HEADER_BYTES - total);
      chunks.push(part.value.subarray(0, take));
      total += take;
      if (take < part.value.byteLength) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }

  const head = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    head.set(chunk, offset);
    offset += chunk.byteLength;
  }
  validateHeader(head, mimeType);
}

/** Remove a provider object only after its signed intent metadata was verified. */
export async function deletePinataUpload(
  visibility: MediaVisibility,
  providerFileId: string,
): Promise<void> {
  const config = pinataConfig();
  if (!config.configured || !config.jwt) return;
  const response = await fetch(
    'https://api.pinata.cloud/v3/files/' +
      visibility.toLowerCase() + '/' + encodeURIComponent(providerFileId),
    {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + config.jwt },
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    },
  );
  if (!response.ok && response.status !== 404) throw new Error('PINATA_DELETE_FAILED');
}
