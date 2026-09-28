import type { MetadataRoute } from 'next';
import { query } from '@/lib/db';
import { publicConfig } from '@/lib/config';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base=publicConfig.appUrl||'http://localhost:3000';
  const urls:MetadataRoute.Sitemap=['/','/shop','/kitchen-design','/signin','/signup'].map(path=>({url:`${base}${path}`,changeFrequency:path==='/'?'daily':'weekly',priority:path==='/'?1:.7}));
  try { const rows=await query<{slug:string;updated_at:Date}>(`SELECT slug,updated_at FROM products WHERE status='PUBLISHED' ORDER BY updated_at DESC`); urls.push(...rows.map(r=>({url:`${base}/p/${r.slug}`,lastModified:r.updated_at,changeFrequency:'weekly' as const,priority:.8}))); } catch {}
  try { const rows=await query<{slug:string}>(`SELECT slug FROM categories WHERE is_active`); urls.push(...rows.map(r=>({url:`${base}/c/${r.slug}`,changeFrequency:'weekly' as const,priority:.7}))); } catch {}
  return urls;
}
