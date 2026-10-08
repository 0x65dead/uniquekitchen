import { createHash } from 'node:crypto';
import { pinataConfig } from '@/lib/config';
import { queryOne, queryMaybe } from '@/lib/db';

const ALLOWED = new Set(['image/jpeg','image/png','image/webp','image/avif','image/gif','video/mp4','video/webm','application/pdf']);
const PUBLIC_ALLOWED = new Set(['image/jpeg','image/png','image/webp','image/avif','image/gif','video/mp4','video/webm']);

export function validateUpload(file: File, visibility: 'PUBLIC'|'PRIVATE') {
  const config = pinataConfig();
  if (!config.configured) throw new Error('MEDIA_NOT_CONFIGURED');
  if (!ALLOWED.has(file.type)) throw new Error('UNSUPPORTED_MEDIA_TYPE');
  if (visibility === 'PUBLIC' && !PUBLIC_ALLOWED.has(file.type)) throw new Error('UNSUPPORTED_PUBLIC_MEDIA_TYPE');
  if (file.size <= 0 || file.size > config.maxUploadBytes) throw new Error('MEDIA_TOO_LARGE');
}

/**
 * What the first bytes of a file say it is.
 *
 * `file.type` is whatever the browser guessed from the extension, and the
 * browser got the extension from the person uploading. Renaming `payload.svg`
 * to `photo.png` is enough to get `image/png` past a type check, and the file
 * then sits on a public gateway being served under a content type it is not —
 * which for anything the gateway will execute or render inline is a stored-XSS
 * delivery mechanism, not a cosmetic mislabel.
 *
 * So the bytes get a vote. These are the container signatures for exactly the
 * formats `ALLOWED` lists; anything whose head is unrecognised is refused
 * rather than guessed at.
 */
const SIGNATURES: { mime: string; test: (head: Uint8Array) => boolean }[] = [
  { mime: 'image/jpeg', test: (h) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff },
  {
    mime: 'image/png',
    test: (h) =>
      h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e && h[3] === 0x47 &&
      h[4] === 0x0d && h[5] === 0x0a && h[6] === 0x1a && h[7] === 0x0a,
  },
  { mime: 'image/gif', test: (h) => ascii(h, 0, 6) === 'GIF87a' || ascii(h, 0, 6) === 'GIF89a' },
  {
    mime: 'image/webp',
    test: (h) => ascii(h, 0, 4) === 'RIFF' && ascii(h, 8, 12) === 'WEBP',
  },
  {
    mime: 'image/avif',
    test: (h) => ascii(h, 4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(h, 8, 12)),
  },
  {
    mime: 'video/mp4',
    test: (h) =>
      ascii(h, 4, 8) === 'ftyp' &&
      ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V ', 'dash'].includes(ascii(h, 8, 12)),
  },
  { mime: 'video/webm', test: (h) => h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3 },
  { mime: 'application/pdf', test: (h) => ascii(h, 0, 4) === '%PDF' },
];

function ascii(head: Uint8Array, from: number, to: number): string {
  let out = '';
  for (let index = from; index < to; index += 1) out += String.fromCharCode(head[index] ?? 0);
  return out;
}

/** The format the bytes actually are, or null for anything unrecognised. */
export function sniffMediaType(head: Uint8Array): string | null {
  for (const signature of SIGNATURES) {
    if (signature.test(head)) return signature.mime;
  }
  return null;
}

/**
 * Refuses a file whose bytes disagree with its declared type.
 *
 * Deliberately stricter than "is it an image": the declared type is what the
 * gateway will later serve this as, so the two have to match, not merely both
 * be plausible.
 *
 * `image/jpg` is normalised to `image/jpeg`, the two being the same format under
 * two spellings. Note that `ALLOWED` lists only the canonical one, so an
 * `image/jpg` upload is refused by `validateUpload` before it reaches here;
 * browsers send `image/jpeg`, so this normalisation is for any other caller.
 *
 * The Matroska signature is shared by audio and video WebM, and it resolves to
 * `video/webm` — the only one of the two on the allow-list. An `audio/webm`
 * declaration is therefore refused, by `validateUpload` first and by the
 * comparison below in any case.
 */
const VIDEO_CODEC_SCAN_BYTES = 1024 * 1024;

function containsAscii(head: Uint8Array, token: string): boolean {
  const bytes = new TextEncoder().encode(token);
  outer: for (let offset = 0; offset <= head.length - bytes.length; offset += 1) {
    for (let index = 0; index < bytes.length; index += 1) {
      if (head[offset + index] !== bytes[index]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Reject the two MP4 codec families that are a frequent cross-browser trap.
 *
 * The container alone is not enough: MP4 can carry H.264, HEVC or MPEG-4
 * Part 2, and the latter two are not reliable targets for the browsers this
 * storefront serves. H.264/AVC in MP4 is the broad-compatibility baseline.
 * We deliberately do not reject unknown codec markers here because the codec
 * atom can sit beyond the scan window in a valid file.
 */
export async function assertSupportedVideoCodec(file: File): Promise<void> {
  if (file.type !== 'video/mp4') return;
  const head = new Uint8Array(await file.slice(0, VIDEO_CODEC_SCAN_BYTES).arrayBuffer());
  if (containsAscii(head, 'hvc1') || containsAscii(head, 'hev1')) {
    throw new Error('UNSUPPORTED_VIDEO_CODEC');
  }
  if (containsAscii(head, 'mp4v')) {
    throw new Error('UNSUPPORTED_VIDEO_CODEC');
  }
}

export async function assertDeclaredTypeMatchesBytes(file: File): Promise<void> {
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const sniffed = sniffMediaType(head);
  if (sniffed === null) throw new Error('UNSUPPORTED_MEDIA_CONTENT');
  const declared = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
  if (sniffed !== declared) throw new Error('UNSUPPORTED_MEDIA_MISMATCH');
}

export async function uploadToPinata(file: File, visibility: 'PUBLIC'|'PRIVATE', metadata: Record<string,string>) {
  validateUpload(file, visibility);
  // Bytes before billing: this runs before the pin, so a disguised file costs
  // a 400 rather than a permanent object on a paid account.
  await assertDeclaredTypeMatchesBytes(file);
  await assertSupportedVideoCodec(file);
  const config = pinataConfig();
  const body = new FormData();
  body.append('network', visibility.toLowerCase());
  body.append('file', file, file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 160));
  body.append('name', file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 160));
  body.append('keyvalues', JSON.stringify(metadata));
  body.append('cid_version', 'v1');

  const response = await fetch('https://uploads.pinata.cloud/v3/files', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.jwt}` },
    body,
    signal: AbortSignal.timeout(60_000),
  });
  const json = await response.json().catch(() => null) as { data?: { id?:string; cid?:string; size?:number; mime_type?:string } } | null;
  if (!response.ok || !json?.data?.cid) throw new Error('PINATA_UPLOAD_FAILED');
  return json.data;
}

export async function createPrivateDownloadUrl(cid: string) {
  const config = pinataConfig();
  if (!config.configured || !config.gateway) throw new Error('MEDIA_NOT_CONFIGURED');
  const date = Math.floor(Date.now()/1000);
  const expires = 300;
  const url = `https://${config.gateway}/files/${cid}`;
  const response = await fetch('https://api.pinata.cloud/v3/files/private/download_link', {
    method:'POST', headers:{Authorization:`Bearer ${config.jwt}`,'Content-Type':'application/json'},
    body: JSON.stringify({url, expires, date, method:'GET'}), signal: AbortSignal.timeout(10_000),
  });
  const json = await response.json().catch(() => null) as {data?:string}|null;
  if (!response.ok || !json?.data) throw new Error('PINATA_DOWNLOAD_LINK_FAILED');
  return json.data;
}

export async function insertMedia(params: {cid:string; providerFileId?:string|null; filename:string; mimeType:string; sizeBytes:number; visibility:'PUBLIC'|'PRIVATE'; uploadedBy:string; entityType?:string|null; entityId?:string|null; altText?:string|null; sortOrder?:number; checksum?:string|null; providerSizeBytes?:number|null}) {
  return queryOne<{id:string;cid:string}>(
    `INSERT INTO media_assets (cid, filename, mime_type, size_bytes, visibility, uploaded_by, entity_type, entity_id, alt_text, sort_order, status, provider_size_bytes, provider_file_id, checksum_sha256)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'READY',$11,$12,$13)
     ON CONFLICT (cid, visibility) DO UPDATE SET entity_type=COALESCE(media_assets.entity_type, EXCLUDED.entity_type), entity_id=COALESCE(media_assets.entity_id, EXCLUDED.entity_id)
     RETURNING id,cid`,
    [params.cid,params.filename,params.mimeType,params.sizeBytes,params.visibility,params.uploadedBy,params.entityType??null,params.entityId??null,params.altText??null,params.sortOrder??0,params.providerSizeBytes??null,params.providerFileId??null,params.checksum??null],
  );
}

export async function checksum(file: File) { return createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex'); }

export async function getMedia(id: string) {
  return queryMaybe<{id:string;cid:string;mime_type:string;visibility:'PUBLIC'|'PRIVATE';uploaded_by:string|null;entity_type:string|null;entity_id:string|null}>(
    `SELECT id,cid,mime_type,visibility,uploaded_by,entity_type,entity_id FROM media_assets WHERE id=$1`, [id]);
}
