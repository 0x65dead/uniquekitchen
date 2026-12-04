import { NextResponse } from 'next/server';

import { pinataConfig } from '@/lib/config';
import { queryMaybe } from '@/lib/db';
import { isStaff, currentUser } from '@/server/session';
import { hitRateLimit } from '@/server/rate-limit';
import { checksum, insertMedia, uploadToPinata } from '@/server/media-storage';
import {
  InvalidContentLengthError,
  RequestBodyTooLargeError,
  readBodyAtMost,
} from '@/server/request-body';

export const runtime = 'nodejs';

// Multipart boundaries and the small metadata fields need room beyond the
// configured file limit, but the HTTP body itself must still be bounded.
const MAX_MULTIPART_OVERHEAD_BYTES = 256 * 1024;

/**
 * What to tell the person holding the file.
 *
 * "Could not upload that file" is true of every one of these and useful for
 * none of them: an admin whose photo is 14 MB needs to hear the size, and one
 * whose `.png` is really an SVG needs to hear that too, because the second is a
 * sign somebody handed them a file that is not what it claims. None of these
 * strings names a table, a provider or a credential.
 */
function describeUploadFailure(code: string): { status: number; text: string } {
  switch (code) {
    case 'MEDIA_NOT_CONFIGURED':
      return { status: 503, text: 'Media storage is not configured. Ask an administrator to set it up.' };
    case 'MEDIA_TOO_LARGE':
      return { status: 400, text: 'That file is too large. Resize it and try again.' };
    case 'UNSUPPORTED_MEDIA_TYPE':
    case 'UNSUPPORTED_PUBLIC_MEDIA_TYPE':
      return { status: 400, text: 'That file type cannot be used here. Use a JPEG, PNG, WebP, AVIF or GIF image, or an MP4/WebM video.' };
    case 'UNSUPPORTED_MEDIA_CONTENT':
      return { status: 400, text: 'That file is not a readable image or video. It may be damaged.' };
    case 'UNSUPPORTED_VIDEO_CODEC':
      return { status: 400, text: 'That MP4 uses a video codec that is not reliable across browsers. Export it as H.264/AVC MP4 or VP8/VP9 WebM and try again.' };
    case 'UNSUPPORTED_MEDIA_MISMATCH':
      return { status: 400, text: 'That file’s contents do not match its name — a renamed file, most likely. Re-export it and try again.' };
    case 'PINATA_UPLOAD_FAILED':
      return { status: 502, text: 'The media service rejected the upload. Try again in a moment.' };
    default:
      return { status: 502, text: 'Could not upload that file. Try again in a moment.' };
  }
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({error:'Sign in required'},{status:401});
  const rate = await hitRateLimit('media-upload', user.id, {limit:20,windowSeconds:3600});
  if (!rate.allowed) return NextResponse.json({error:'Upload limit reached'},{status:429});
  // Read with a hard cap *before* calling formData(). Parsing multipart first
  // would buffer the upload before uploadToPinata can enforce the file limit,
  // allowing a huge body to exhaust memory even though the file is later
  // rejected. Content-Length is a fast early check; the streaming count below
  // also protects requests that omit or understate that header.
  let maxRequestBytes: number;
  try {
    const storage = pinataConfig();
    if (!storage.configured) {
      return NextResponse.json(
        { error: 'Media storage is not configured. Ask an administrator to set it up.' },
        { status: 503 },
      );
    }
    if (!Number.isSafeInteger(storage.maxUploadBytes) || storage.maxUploadBytes <= 0) {
      return NextResponse.json(
        { error: 'Media storage is not configured correctly. Ask an administrator to check the upload limit.' },
        { status: 503 },
      );
    }
    maxRequestBytes = storage.maxUploadBytes + MAX_MULTIPART_OVERHEAD_BYTES;
    if (!Number.isSafeInteger(maxRequestBytes)) {
      return NextResponse.json(
        { error: 'Media storage is not configured correctly. Ask an administrator to check the upload limit.' },
        { status: 503 },
      );
    }
  } catch {
    return NextResponse.json(
      { error: 'Media storage is not configured. Ask an administrator to set it up.' },
      { status: 503 },
    );
  }

  let rawBody: Uint8Array;
  try {
    rawBody = await readBodyAtMost(request, maxRequestBytes);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json(
        { error: 'That upload is too large. Resize it and try again.' },
        { status: 413 },
      );
    }
    if (error instanceof InvalidContentLengthError) {
      return NextResponse.json({ error: 'Invalid upload request.' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Could not read that upload. Try again.' }, { status: 400 });
  }

  // The original Request body has now been consumed. Rebuild only from the
  // already bounded bytes and let the standard parser handle the multipart
  // boundary; discard stale transport length headers for the reconstructed
  // in-memory request.
  const formHeaders = new Headers(request.headers);
  formHeaders.delete('content-length');
  formHeaders.delete('transfer-encoding');

  // Make an explicitly ArrayBuffer-backed copy for Fetch's BodyInit type.
  // The bytes are already bounded above; this does not increase the allowed
  // request size and avoids passing a generic Uint8Array buffer.
  const multipartBuffer = new ArrayBuffer(rawBody.byteLength);
  new Uint8Array(multipartBuffer).set(rawBody);

  let form: FormData;
  try {
    form = await new Request(request.url, {
      method: 'POST',
      headers: formHeaders,
      body: multipartBuffer,
    }).formData();
  } catch {
    return NextResponse.json({ error: 'Invalid multipart upload.' }, { status: 400 });
  }

  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({error:'File is required'},{status:400});
  const requestedVisibility = form.get('visibility') === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC';
  const entityType = String(form.get('entityType') ?? '').trim().slice(0,60) || null;
  const entityId = String(form.get('entityId') ?? '').trim() || null;
  const altText = String(form.get('altText') ?? '').trim().slice(0,240) || null;
  const sortOrder = Math.max(0, Math.min(9999, Number(form.get('sortOrder') ?? 0) || 0));

  // Reject malformed private customer attachments before authorization. This
  // distinguishes an invalid/orphan upload from a valid private upload that a
  // customer is not permitted to create. Staff retain the ability to upload
  // private assets without an entity association.
  if (requestedVisibility === 'PRIVATE' && !isStaff(user)) {
    if (!entityType || !entityId) {
      return NextResponse.json({error:'Private media must belong to a valid record'},{status:400});
    }
    if (entityType === 'product') {
      const product = await queryMaybe<{id:string}>('SELECT id FROM products WHERE id=$1',[entityId]);
      if (!product) {
        return NextResponse.json({error:'Private media must belong to a valid record'},{status:400});
      }
    }
  }

  // Media is an administrative operation: staff only, public or private.
  // (Private uploads used to belong to customers' kitchen enquiries; that
  // feature has been removed, so no customer upload path remains.)
  if (requestedVisibility === 'PUBLIC' && !isStaff(user)) return NextResponse.json({error:'Staff access required for public media'},{status:403});
  if (requestedVisibility === 'PRIVATE' && !isStaff(user)) return NextResponse.json({error:'Staff access required for private media'},{status:403});
  // Validate before pinning, not after. Pinning is the one irreversible step
  // in this handler: the bytes land on a billed IPFS account and the only
  // record of them would have been the media_assets row that the 404 below
  // returns before ever writing. Checking first means a stale product id
  // costs a round trip instead of an orphan nobody can find to unpin.
  if (requestedVisibility === 'PUBLIC' && entityType === 'product' && entityId) {
    const product = await queryMaybe<{id:string}>('SELECT id FROM products WHERE id=$1',[entityId]);
    if (!product) return NextResponse.json({error:'Product not found'},{status:404});
  }
  try {
    const data = await uploadToPinata(file, requestedVisibility, {entity_type:entityType??'', entity_id:entityId??'', uploaded_by:user.id});
    const media = await insertMedia({cid:data.cid!,providerFileId:data.id??null,filename:file.name,mimeType:data.mime_type ?? file.type,sizeBytes:file.size,visibility:requestedVisibility,uploadedBy:user.id,entityType,entityId,altText,sortOrder,checksum:await checksum(file)});
    if (requestedVisibility === 'PUBLIC' && entityType === 'product' && entityId) {
      await import('@/lib/db').then(({query})=>query(`INSERT INTO product_media(product_id,media_id,alt_text,position) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[entityId,media.id,altText,sortOrder]));
    }
    return NextResponse.json({id:media.id,cid:media.cid,visibility:requestedVisibility,mimeType:data.mime_type ?? file.type,sizeBytes:file.size},{status:201});
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Upload failed';
    const { status, text } = describeUploadFailure(message);
    return NextResponse.json({ error: text }, { status });
  }
}
