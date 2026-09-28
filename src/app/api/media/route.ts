import { NextResponse } from 'next/server';
import { isStaff, currentUser } from '@/server/session';
import { hitRateLimit } from '@/server/rate-limit';
import { checksum, insertMedia, uploadToPinata } from '@/server/media-storage';
import { queryMaybe } from '@/lib/db';

export const runtime='nodejs';

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({error:'Sign in required'},{status:401});
  const rate = await hitRateLimit('media-upload', user.id, {limit:20,windowSeconds:3600});
  if (!rate.allowed) return NextResponse.json({error:'Upload limit reached'},{status:429});
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({error:'File is required'},{status:400});
  const requestedVisibility = form.get('visibility') === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC';
  const entityType = String(form.get('entityType') ?? '').trim().slice(0,60) || null;
  const entityId = String(form.get('entityId') ?? '').trim() || null;
  const altText = String(form.get('altText') ?? '').trim().slice(0,240) || null;
  const sortOrder = Math.max(0, Math.min(9999, Number(form.get('sortOrder') ?? 0) || 0));

  // Public catalogue media is an administrative operation. Private kitchen media
  // is allowed to the customer who owns that enquiry, and to staff.
  if (requestedVisibility === 'PUBLIC' && !isStaff(user)) return NextResponse.json({error:'Staff access required for public media'},{status:403});
  if (requestedVisibility === 'PRIVATE') {
    if (entityType !== 'kitchen_request' || !entityId) return NextResponse.json({error:'Private media must belong to a kitchen request'},{status:400});
    if (!isStaff(user)) {
      const owned = await queryMaybe<{id:string}>(`SELECT id FROM kitchen_requests WHERE id=$1 AND user_id=$2`,[entityId,user.id]);
      if (!owned) return NextResponse.json({error:'Not allowed'},{status:403});
    }
  }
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
    const media = await insertMedia({cid:data.cid!,providerFileId:data.id??null,filename:file.name,mimeType:file.type,sizeBytes:file.size,visibility:requestedVisibility,uploadedBy:user.id,entityType,entityId,altText,sortOrder,checksum:await checksum(file),providerSizeBytes:data.size??null});
    if (requestedVisibility === 'PUBLIC' && entityType === 'product' && entityId) {
      await import('@/lib/db').then(({query})=>query(`INSERT INTO product_media(product_id,media_id,alt_text,position) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[entityId,media.id,altText,sortOrder]));
    }
    return NextResponse.json({id:media.id,cid:media.cid,visibility:requestedVisibility,mimeType:file.type,sizeBytes:file.size},{status:201});
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Upload failed';
    const status = message === 'MEDIA_TOO_LARGE' || message.startsWith('UNSUPPORTED') ? 400 : message === 'MEDIA_NOT_CONFIGURED' ? 503 : 502;
    return NextResponse.json({error:status===503?'Media storage is not configured.':'Could not upload that file.'},{status});
  }
}
