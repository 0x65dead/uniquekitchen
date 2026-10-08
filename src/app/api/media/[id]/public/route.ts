import { NextResponse } from 'next/server';

import { publicMediaUrl } from '@/lib/media';
import { getMedia } from '@/server/media-storage';

const PASS_THROUGH_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'etag',
  'last-modified',
] as const;

function responseHeaders(upstream: Response, storedMimeType: string): Headers {
  const headers = new Headers();
  for (const name of PASS_THROUGH_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }

  headers.set('Content-Type', storedMimeType);

  // Media is addressed by an immutable media row/CID. Keep the browser's
  // second visit off the application server while preserving the upstream
  // range semantics that HTMLMediaElement uses for seeking and buffering.
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Disposition', 'inline');

  return headers;
}

async function proxy(
  request: Request,
  id: string,
  method: 'GET' | 'HEAD',
): Promise<Response> {
  const media = await getMedia(id);
  if (!media || media.visibility !== 'PUBLIC') {
    return new NextResponse('Not found', { status: 404 });
  }

  const url = publicMediaUrl(media.cid);
  if (!url) {
    return new NextResponse('Media unavailable', { status: 503 });
  }

  const headers = new Headers();
  const range = request.headers.get('range');
  if (range && method === 'GET') headers.set('Range', range);

  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method,
      headers,
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return new NextResponse('Media unavailable', { status: 502 });
  }

  if (!upstream.ok && upstream.status !== 206) {
    return new NextResponse('Media unavailable', { status: upstream.status === 404 ? 404 : 502 });
  }

  return new Response(method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers: responseHeaders(upstream, media.mime_type),
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return proxy(request, id, 'GET');
}

export async function HEAD(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return proxy(request, id, 'HEAD');
}
