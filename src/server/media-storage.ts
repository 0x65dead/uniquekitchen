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

export async function uploadToPinata(file: File, visibility: 'PUBLIC'|'PRIVATE', metadata: Record<string,string>) {
  validateUpload(file, visibility);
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
