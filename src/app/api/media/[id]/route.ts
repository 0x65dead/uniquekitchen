import { NextResponse } from 'next/server';
import { isStaff, currentUser } from '@/server/session';
import { verifyPrivateMediaSignature } from '@/server/private-media';
import { createPrivateDownloadUrl, getMedia } from '@/server/media-storage';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request: Request, {params}:{params:Promise<{id:string}>}) {
  const {id}=await params;
  const media=await getMedia(id);
  if(!media) return new NextResponse('Not found',{status:404});
  if(media.visibility==='PUBLIC') return NextResponse.redirect(new URL(`/api/media/${encodeURIComponent(id)}/public`,request.url));
  const url=new URL(request.url);
  if(!verifyPrivateMediaSignature(id,url.searchParams.get('expires'),url.searchParams.get('sig'))) return new NextResponse('Forbidden',{status:403});
  const user=await currentUser(); if(!user) return new NextResponse('Unauthorized',{status:401});
  // Private media is staff-only since the kitchen-enquiry feature was removed.
  if(!isStaff(user)) return new NextResponse('Forbidden',{status:403});
  try { const signed=await createPrivateDownloadUrl(media.cid); return NextResponse.redirect(signed,{headers:{'Cache-Control':'private, no-store'}}); }
  catch { return new NextResponse('Media unavailable',{status:503}); }
}
