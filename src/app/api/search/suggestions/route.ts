import { NextResponse } from 'next/server';
import { searchSuggestions } from '@/server/catalogue';
import { z } from 'zod';
export async function GET(request:Request){const q=z.string().trim().max(120).safeParse(new URL(request.url).searchParams.get('q')??'');if(!q.success||q.data.length<2)return NextResponse.json({suggestions:[]});return NextResponse.json({suggestions:await searchSuggestions(q.data,8)},{headers:{'Cache-Control':'public, max-age=30, stale-while-revalidate=300'}})}
