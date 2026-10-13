import { NextResponse } from 'next/server';

import { queryMaybe, withTransaction } from '@/lib/db';
import { currentUser, isStaff } from '@/server/session';
import { hitRateLimit } from '@/server/rate-limit';
import {
  deletePinataUpload,
  getPinataFileInfo,
  validatePinnedMediaBytes,
} from '@/server/presigned-media';
import type { MediaVisibility } from '@/server/presigned-media';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type UploadIntent = {
  id: string;
  user_id: string;
  visibility: MediaVisibility;
  entity_type: string;
  entity_id: string | null;
  filename: string;
  mime_type: string;
  size_bytes: string | number;
  alt_text: string | null;
  sort_order: number;
  expires_at: Date | string;
  provider_file_id: string | null;
  media_id: string | null;
  completed_at: Date | string | null;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonError(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

function success(media: { id: string; cid: string; visibility: MediaVisibility; size_bytes: string | number; mime_type: string }, status: number) {
  return NextResponse.json({
    id: media.id,
    cid: media.cid,
    visibility: media.visibility,
    sizeBytes: Number(media.size_bytes),
    mimeType: media.mime_type,
  }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await currentUser();
  if (!user) return jsonError(401, 'Sign in required');

  const rate = await hitRateLimit('media-upload-complete', user.id, {
    limit: 40,
    windowSeconds: 3600,
  });
  if (!rate.allowed) return jsonError(429, 'Upload confirmation limit reached');

  let body: { intentId?: unknown; providerFileId?: unknown };
  try {
    body = await request.json() as { intentId?: unknown; providerFileId?: unknown };
  } catch {
    return jsonError(400, 'Invalid upload confirmation.');
  }

  if (typeof body.intentId !== 'string' || !UUID_PATTERN.test(body.intentId)) {
    return jsonError(400, 'That upload could not be confirmed.');
  }
  if (typeof body.providerFileId !== 'string' || !UUID_PATTERN.test(body.providerFileId)) {
    return jsonError(400, 'That upload could not be confirmed.');
  }
  const intentId = body.intentId;
  const providerFileId = body.providerFileId;

  const intent = await queryMaybe<UploadIntent>(
    'SELECT * FROM media_upload_intents WHERE id = $1 AND user_id = $2',
    [intentId, user.id],
  );
  if (!intent) return jsonError(404, 'Upload not found. Start the upload again.');

  if (intent.completed_at) {
    if (intent.provider_file_id !== providerFileId || !intent.media_id) {
      return jsonError(409, 'That upload has already been completed.');
    }
    const existing = await queryMaybe<{
      id: string;
      cid: string;
      visibility: MediaVisibility;
      size_bytes: string | number;
      mime_type: string;
    }>(
      'SELECT id,cid,visibility,size_bytes,mime_type FROM media_assets WHERE id = $1',
      [intent.media_id],
    );
    if (!existing) return jsonError(410, 'The completed media is no longer available.');
    return success(existing, 200);
  }

  if (new Date(intent.expires_at).getTime() <= Date.now()) {
    return jsonError(410, 'That upload expired. Start it again.');
  }

  let pinataFile;
  try {
    pinataFile = await getPinataFileInfo(intent.visibility, providerFileId);
  } catch {
    // Provider uploads can finish after a slow connection or take a short time
    // to appear in the API listing. The intent remains retryable until expiry.
    return jsonError(409, 'The upload is not ready to confirm yet. Retry in a moment.');
  }

  const values = pinataFile.keyvalues ?? {};
  const boundToThisIntent =
    values.uk_upload_intent === intent.id &&
    values.uk_uploaded_by === intent.user_id;

  /*
   * Metadata that names a different upload is the normal signature of a
   * duplicate, not of a stolen file id.
   *
   * Pinata is content-addressed. Uploading bytes it already holds does not
   * create a second object: it returns the ORIGINAL one, with the original
   * id, the original name and the original keyvalues. So the moment an image
   * has been uploaded once, every later upload of those same bytes comes back
   * stamped with the *first* intent — and a check written as "these keyvalues
   * must name this request" rejects it forever. That is not hypothetical; it
   * is what put every image already on the account permanently out of reach,
   * including files uploaded by earlier versions of this code that carry
   * different keyvalues, or none at all.
   *
   * The question worth asking is not "did this exact request create the
   * object" but "is this caller entitled to the content", and the answer
   * differs by visibility:
   *
   *   PUBLIC  — product imagery. The intent could only be created by staff
   *             (`/api/media/signed-url` enforces that), and the object is
   *             already readable by anyone who has its CID, because that is
   *             what a public IPFS object is. Re-using one leaks nothing that
   *             the gateway does not already serve, and attaching an existing
   *             catalogue photo to a second product is a thing an operator
   *             legitimately wants to do.
   *
   *   PRIVATE — kitchen-request photographs, which belong to the customer who
   *             sent them. Here the duplicate is only accepted when the stored
   *             object traces back to this same user. A customer cannot attach
   *             another customer's photograph by presenting its file id, which
   *             is the protection this check exists for.
   *
   * The visibility boundary itself is enforced a step earlier and does not
   * depend on any of this: `getPinataFileInfo` looks the id up inside the
   * intent's own network, so a PUBLIC intent can never resolve a PRIVATE
   * object however the metadata reads.
   */
  const previousUploader = values.uk_uploaded_by ?? values.uploaded_by;
  const deduplicated = !boundToThisIntent;
  const duplicateUsable =
    intent.visibility === 'PUBLIC' || previousUploader === intent.user_id;

  if ((deduplicated && !duplicateUsable) || pinataFile.id !== providerFileId) {
    return jsonError(403, 'That uploaded file does not belong to this request.');
  }

  /**
   * Remove the provider object, but only when this request is what created it.
   *
   * On a duplicate there is exactly one object and the earlier upload still
   * owns it — along with the `media_assets` row and every product image
   * pointing at it. Deleting it to reject *this* upload would take a live
   * catalogue photograph down with it.
   */
  const discardUpload = async (): Promise<void> => {
    if (deduplicated) return;
    await deletePinataUpload(intent.visibility, providerFileId).catch(() => undefined);
  };

  if (pinataFile.network && pinataFile.network.toLowerCase() !== intent.visibility.toLowerCase()) {
    await discardUpload();
    return jsonError(400, 'The uploaded file metadata does not match the requested upload.');
  }
  // The stored name belongs to whichever upload stored the bytes first, so on a
  // duplicate it legitimately differs from the name this caller chose. The
  // filename is a label; `size`, `mime_type` and the content sniffing below are
  // what actually establish that these are the bytes the intent described.
  if (!deduplicated && pinataFile.name && pinataFile.name !== intent.filename) {
    await discardUpload();
    return jsonError(400, 'The uploaded file metadata does not match the requested upload.');
  }

  // A product or kitchen request can be removed while the browser is uploading.
  // Do not pin a media row to a stale loose entity reference.
  if (intent.entity_type === 'product' && intent.entity_id) {
    const product = await queryMaybe<{ id: string }>(
      'SELECT id FROM products WHERE id = $1',
      [intent.entity_id],
    );
    if (!product) {
      await discardUpload();
      return jsonError(404, 'Product not found. Start the upload again.');
    }
  } else if (intent.entity_type === 'kitchen_request' && intent.entity_id) {
    const kitchenRequest = await queryMaybe<{ id: string }>(
      'SELECT id FROM kitchen_requests WHERE id = $1',
      [intent.entity_id],
    );
    if (!kitchenRequest) {
      await discardUpload();
      return jsonError(404, 'Kitchen request not found. Start the upload again.');
    }
  }

  const expectedSize = Number(intent.size_bytes);
  if (
    !Number.isSafeInteger(pinataFile.size) ||
    pinataFile.size !== expectedSize ||
    pinataFile.size <= 0
  ) {
    await discardUpload();
    return jsonError(400, 'The uploaded file size does not match the requested file.');
  }
  if (pinataFile.mime_type !== intent.mime_type) {
    await discardUpload();
    return jsonError(400, 'The file type does not match the requested upload.');
  }
  if (!pinataFile.cid) {
    return jsonError(409, 'The upload is not ready to confirm yet. Retry in a moment.');
  }

  try {
    await validatePinnedMediaBytes(pinataFile.cid, intent.visibility, intent.mime_type);
  } catch (error) {
    const code = error instanceof Error ? error.message : 'MEDIA_VERIFY_FAILED';
    if (
      code === 'UNSUPPORTED_MEDIA_CONTENT' ||
      code === 'UNSUPPORTED_MEDIA_MISMATCH' ||
      code === 'UNSUPPORTED_VIDEO_CODEC'
    ) {
      await discardUpload();
      const message = code === 'UNSUPPORTED_VIDEO_CODEC'
        ? 'That MP4 uses a video codec that is not reliable across browsers. Export it as H.264/AVC MP4 or VP8/VP9 WebM.'
        : code === 'UNSUPPORTED_MEDIA_MISMATCH'
          ? 'The file contents do not match the selected file type.'
          : 'The file is not a supported image or video.';
      return jsonError(400, message);
    }
    return jsonError(502, 'The uploaded file could not be verified. Retry in a moment.');
  }

  try {
    const saved = await withTransaction(async (tx) => {
      const locked = await tx.queryMaybe<UploadIntent>(
        'SELECT * FROM media_upload_intents WHERE id = $1 AND user_id = $2 FOR UPDATE',
        [intentId, user.id],
      );
      if (!locked) throw new Error('UPLOAD_INTENT_NOT_FOUND');

      // A retry of the same completion is idempotent; another object cannot
      // replace an intent which has already been consumed.
      if (locked.completed_at) {
        if (locked.provider_file_id !== providerFileId || !locked.media_id) {
          throw new Error('UPLOAD_INTENT_ALREADY_USED');
        }
        const prior = await tx.queryMaybe<{
          id: string; cid: string; visibility: MediaVisibility; size_bytes: string | number; mime_type: string;
        }>(
          'SELECT id,cid,visibility,size_bytes,mime_type FROM media_assets WHERE id = $1',
          [locked.media_id],
        );
        if (!prior) throw new Error('UPLOAD_MEDIA_NOT_FOUND');
        return { media: prior, reused: true };
      }
      if (new Date(locked.expires_at).getTime() <= Date.now()) throw new Error('UPLOAD_INTENT_EXPIRED');
      if (locked.visibility === 'PUBLIC' && locked.entity_type === 'product' && locked.entity_id) {
        // Serialize concurrent uploads to the same product so the first
        // image remains first and subsequent images append in deterministic order.
        const product = await tx.queryMaybe<{ id: string }>(
          'SELECT id FROM products WHERE id = $1 FOR UPDATE',
          [locked.entity_id],
        );
        if (!product) throw new Error('UPLOAD_TARGET_NOT_FOUND');
      } else if (locked.visibility === 'PRIVATE' && locked.entity_type === 'kitchen_request' && locked.entity_id) {
        const target = isStaff(user)
          ? await tx.queryMaybe<{ id: string }>(
              'SELECT id FROM kitchen_requests WHERE id = $1 FOR UPDATE',
              [locked.entity_id],
            )
          : await tx.queryMaybe<{ id: string }>(
              'SELECT id FROM kitchen_requests WHERE id = $1 AND user_id = $2 FOR UPDATE',
              [locked.entity_id, user.id],
            );
        if (!target) throw new Error('UPLOAD_TARGET_NOT_FOUND');
      }
      if (
        locked.visibility !== intent.visibility ||
        locked.user_id !== user.id ||
        locked.mime_type !== pinataFile.mime_type ||
        Number(locked.size_bytes) !== pinataFile.size
      ) {
        throw new Error('UPLOAD_INTENT_MISMATCH');
      }

      const media = await tx.queryOne<{
        id: string;
        cid: string;
        visibility: MediaVisibility;
        size_bytes: string | number;
        mime_type: string;
      }>(
        `INSERT INTO media_assets
           (cid, filename, mime_type, size_bytes, visibility, uploaded_by,
            entity_type, entity_id, alt_text, sort_order, status,
            provider_size_bytes, provider_file_id, checksum_sha256)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'READY',$4,$11,NULL)
         ON CONFLICT (cid, visibility) DO UPDATE
           SET entity_type = COALESCE(media_assets.entity_type, EXCLUDED.entity_type),
               entity_id = COALESCE(media_assets.entity_id, EXCLUDED.entity_id)
         RETURNING id,cid,visibility,size_bytes,mime_type`,
        [
          pinataFile.cid,
          locked.filename,
          locked.mime_type,
          pinataFile.size,
          locked.visibility,
          locked.user_id,
          locked.entity_type,
          locked.entity_id,
          locked.alt_text,
          locked.sort_order,
          providerFileId,
        ],
      );

      if (locked.visibility === 'PUBLIC' && locked.entity_type === 'product' && locked.entity_id) {
        await tx.query(
          `INSERT INTO product_media(product_id,media_id,alt_text,position)
           VALUES($1,$2,$3,(SELECT COALESCE(max(position) + 1, 0) FROM product_media WHERE product_id = $1))
           ON CONFLICT DO NOTHING`,
          [locked.entity_id, media.id, locked.alt_text],
        );
      }

      await tx.query(
        `UPDATE media_upload_intents
            SET provider_file_id = $2, media_id = $3, completed_at = now()
          WHERE id = $1`,
        [intentId, providerFileId, media.id],
      );

      return { media, reused: false };
    });

    return success(saved.media, saved.reused ? 200 : 201);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown';
    if (reason === 'UPLOAD_INTENT_EXPIRED') return jsonError(410, 'That upload expired. Start it again.');
    if (reason === 'UPLOAD_INTENT_NOT_FOUND') return jsonError(404, 'Upload not found. Start the upload again.');
    if (reason === 'UPLOAD_INTENT_ALREADY_USED') return jsonError(409, 'That upload has already been completed.');
    if (reason === 'UPLOAD_MEDIA_NOT_FOUND') return jsonError(410, 'The completed media is no longer available.');
    if (reason === 'UPLOAD_TARGET_NOT_FOUND') {
      await discardUpload();
      return jsonError(404, 'The target record was removed. Start the upload again.');
    }
    console.error('[media-upload-complete]', reason);
    return jsonError(500, 'The upload could not be saved. Retry in a moment.');
  }
}
