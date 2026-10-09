import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';

import { pinataConfig } from '@/lib/config';
import { query, queryMaybe } from '@/lib/db';
import { uuidSchema } from '@/lib/validation';
import { currentUser, isStaff } from '@/server/session';
import { hitRateLimit } from '@/server/rate-limit';
import {
  createSignedPinataUploadUrl,
  mediaTypeAllowed,
  safeMediaFilename,
  type MediaVisibility,
} from '@/server/presigned-media';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type StartUploadBody = {
  filename?: unknown;
  mimeType?: unknown;
  sizeBytes?: unknown;
  visibility?: unknown;
  entityType?: unknown;
  entityId?: unknown;
  altText?: unknown;
  sortOrder?: unknown;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_ALT_TEXT = 240;

function errorResponse(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await currentUser();
  if (!user) return errorResponse(401, 'Sign in required');

  const rate = await hitRateLimit('media-upload', user.id, { limit: 20, windowSeconds: 3600 });
  if (!rate.allowed) return errorResponse(429, 'Upload limit reached');

  let body: StartUploadBody;
  try {
    body = await request.json() as StartUploadBody;
  } catch {
    return errorResponse(400, 'Invalid upload request.');
  }

  const visibility: MediaVisibility | null =
    body.visibility === 'PUBLIC' ? 'PUBLIC' :
    body.visibility === 'PRIVATE' ? 'PRIVATE' : null;
  if (!visibility) return errorResponse(400, 'Choose a valid media visibility.');

  if (typeof body.filename !== 'string' || !body.filename.trim()) {
    return errorResponse(400, 'Choose a file to upload.');
  }
  if (typeof body.mimeType !== 'string' || !mediaTypeAllowed(body.mimeType, visibility)) {
    return errorResponse(400, 'That file type cannot be used here.');
  }
  const config = pinataConfig();
  if (!config.configured || !config.gateway) {
    return errorResponse(503, 'Media storage is not configured. Ask an administrator to set it up.');
  }
  if (!Number.isSafeInteger(config.maxUploadBytes) || config.maxUploadBytes <= 0) {
    return errorResponse(503, 'Media storage is not configured correctly. Ask an administrator to check the upload limit.');
  }
  if (
    typeof body.sizeBytes !== 'number' ||
    !Number.isSafeInteger(body.sizeBytes) ||
    body.sizeBytes <= 0 ||
    body.sizeBytes > config.maxUploadBytes
  ) {
    return errorResponse(413, 'That upload is too large or has an invalid size.');
  }

  const entityType = typeof body.entityType === 'string' ? body.entityType.trim() : '';
  const entityId = typeof body.entityId === 'string' ? body.entityId.trim() : '';
  const canonicalEntityId = entityId || null;
  if (visibility === 'PUBLIC') {
    if (!isStaff(user)) return errorResponse(403, 'Staff access required for public media.');
    // The create form stages media before a product row exists. Existing-product
    // uploads must reference a real UUID; other public attachment types are not
    // needed by this uploader and are refused rather than accepted implicitly.
    if (entityType !== 'product') return errorResponse(400, 'Public uploads must belong to a product.');
    if (canonicalEntityId !== null) {
      if (!UUID_PATTERN.test(canonicalEntityId) || !uuidSchema.safeParse(canonicalEntityId).success) {
        return errorResponse(400, 'That product is not valid.');
      }
      const product = await queryMaybe<{ id: string }>(
        'SELECT id FROM products WHERE id = $1',
        [canonicalEntityId],
      );
      if (!product) return errorResponse(404, 'Product not found.');
    }
  } else {
    if (entityType !== 'kitchen_request' || !canonicalEntityId || !UUID_PATTERN.test(canonicalEntityId)) {
      return errorResponse(400, 'Private media must belong to a kitchen request.');
    }
    const owned = isStaff(user)
      ? await queryMaybe<{ id: string }>(
          'SELECT id FROM kitchen_requests WHERE id = $1',
          [canonicalEntityId],
        )
      : await queryMaybe<{ id: string }>(
          'SELECT id FROM kitchen_requests WHERE id = $1 AND user_id = $2',
          [canonicalEntityId, user.id],
        );
    if (!owned) {
      return errorResponse(isStaff(user) ? 404 : 403, isStaff(user)
        ? 'Kitchen request not found.'
        : 'Not allowed to upload to that request.');
    }
  }

  // Opportunistically prune old intent rows. Upload URLs expire after ten
  // minutes and this intent is no longer useful a day after its deadline.
  await query(
    `DELETE FROM media_upload_intents
      WHERE completed_at IS NULL
        AND expires_at < now() - interval '24 hours'`,
  ).catch(() => undefined);

  const filename = safeMediaFilename(body.filename.trim());
  const altText = typeof body.altText === 'string' ? body.altText.trim().slice(0, MAX_ALT_TEXT) || null : null;
  const rawSortOrder = typeof body.sortOrder === 'number' ? body.sortOrder : Number(body.sortOrder ?? 0);
  const sortOrder = Number.isFinite(rawSortOrder)
    ? Math.max(0, Math.min(9999, Math.trunc(rawSortOrder)))
    : 0;
  const intentId = randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  // The database intent is the authority for owner, target, name, MIME and size.
  // Pinata's signed keyvalues bind the completed provider object back to it.
  await query(
    `INSERT INTO media_upload_intents
       (id, user_id, visibility, entity_type, entity_id, filename, mime_type,
        size_bytes, alt_text, sort_order, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      intentId,
      user.id,
      visibility,
      entityType,
      canonicalEntityId,
      filename,
      body.mimeType,
      body.sizeBytes,
      altText,
      sortOrder,
      expiresAt,
    ],
  );

  try {
    const uploadUrl = await createSignedPinataUploadUrl({
      visibility,
      intentId,
      userId: user.id,
      filename,
      mimeType: body.mimeType,
      sizeBytes: body.sizeBytes,
    });

    return NextResponse.json(
      { intentId, uploadUrl, network: visibility.toLowerCase(), filename },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    await query(
      'DELETE FROM media_upload_intents WHERE id = $1 AND completed_at IS NULL',
      [intentId],
    ).catch(() => undefined);
    console.error('[media-upload-sign]', error instanceof Error ? error.message : 'unknown');
    return errorResponse(502, 'Could not start that upload. Try again in a moment.');
  }
}
