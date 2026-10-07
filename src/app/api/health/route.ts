import { NextResponse } from 'next/server';

import { databaseUrl } from '@/lib/config';
import { query } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(): Promise<NextResponse> {
  try {
    databaseUrl();
    await query<{ ok: number }>('SELECT 1 AS ok');
    return NextResponse.json({ ok: true, service: 'uniquekitchen' }, { status: 200 });
  } catch {
    return NextResponse.json({ ok: false, service: 'uniquekitchen' }, { status: 503 });
  }
}
