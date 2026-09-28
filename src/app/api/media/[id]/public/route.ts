import { NextResponse } from 'next/server';
import { publicMediaUrl } from '@/lib/media';
import { getMedia } from '@/server/media-storage';
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;const media=await getMedia(id);if(!media||media.visibility!=='PUBLIC')return new NextResponse('Not found',{status:404});const url=publicMediaUrl(media.cid);if(!url)return new NextResponse('Media unavailable',{status:503});return NextResponse.redirect(url,{headers:{'Cache-Control':'public, max-age=31536000, immutable'}})}
