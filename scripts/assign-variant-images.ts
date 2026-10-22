/**
 * Assign an existing public image asset to a product variant.
 *
 * Usage:
 *   pnpm db:assign-variant-image
 *
 * Prompts for a product variant UUID and either a media_assets UUID, a CID,
 * an ipfs:// URL, or a public IPFS gateway URL containing /ipfs/<CID>.
 *
 * This does not upload arbitrary remote URLs. Product images are stored as
 * media_assets backed by IPFS CIDs, so an image must already exist as a public
 * image asset before it can be assigned.
 */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { Client } from 'pg';

function cidFromInput(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  if (value.startsWith('ipfs://')) {
    return value.slice('ipfs://'.length).split(/[/?#]/, 1)[0] || null;
  }
  try {
    const url = new URL(value);
    const marker = '/ipfs/';
    const index = url.pathname.indexOf(marker);
    if (index >= 0) return url.pathname.slice(index + marker.length).split(/[/?#]/, 1)[0] || null;
  } catch {
    // A plain CID or UUID is expected, not necessarily a URL.
  }
  return value;
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set. Load your trusted .env.local first.');
  }

  const rl = createInterface({ input: stdin, output: stdout });
  const client = new Client({ connectionString });

  try {
    const variantId = (await rl.question('Product variant ID (UUID): ')).trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(variantId)) {
      throw new Error('Variant ID must be a UUID.');
    }

    const imageInput = (await rl.question('Image media ID, CID, ipfs:// URL, or IPFS gateway URL: ')).trim();
    if (!imageInput) throw new Error('An image media ID or CID is required.');

    await client.connect();

    const variantResult = await client.query<{ id: string; name: string; sku: string; product_name: string }>(
      `SELECT v.id, v.name, v.sku, p.name AS product_name
         FROM product_variants v
         JOIN products p ON p.id = v.product_id
        WHERE v.id = $1 AND v.is_active`,
      [variantId],
    );
    const variant = variantResult.rows[0];
    if (!variant) throw new Error('No active product variant found for that ID.');

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(imageInput);
    const cid = isUuid ? null : cidFromInput(imageInput);
    const mediaResult = await client.query<{
      id: string;
      cid: string;
      filename: string;
      mime_type: string;
      visibility: string;
    }>(
      `SELECT id, cid, filename, mime_type, visibility
         FROM media_assets
        WHERE visibility = 'PUBLIC'
          AND mime_type LIKE 'image/%'
          AND (${isUuid ? 'id = $1::uuid' : 'cid = $1'})
        ORDER BY created_at
        LIMIT 1`,
      [isUuid ? imageInput : cid],
    );
    const media = mediaResult.rows[0];
    if (!media) {
      throw new Error(
        isUuid
          ? 'No public image media asset found for that media ID.'
          : 'No public image asset found for that CID. Upload/register the image in the existing media system first; arbitrary external URLs cannot be stored in this mapping.',
      );
    }

    const { rows: inserted } = await client.query<{ id: string }>(
      `INSERT INTO product_variant_media (variant_id, media_id, position)
       VALUES ($1, $2, 0)
       ON CONFLICT (variant_id, media_id) DO UPDATE SET position = 0
       RETURNING id`,
      [variant.id, media.id],
    );

    console.log('\nVariant image assigned:');
    console.log(`  Product: ${variant.product_name}`);
    console.log(`  Variant: ${variant.name} (${variant.sku})`);
    console.log(`  Media:   ${media.filename} [${media.mime_type}]`);
    console.log(`  CID:     ${media.cid}`);
    console.log(`  Mapping: ${inserted[0]?.id}`);
    console.log('The Android product API will use this as the variant image after the backend is deployed.');
  } finally {
    rl.close();
    await client.end().catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  console.error('Could not assign variant image:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
