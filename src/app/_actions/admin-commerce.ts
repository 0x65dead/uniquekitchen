'use server';

import { revalidatePath } from 'next/cache';

import { nairaToKobo } from '@/lib/money';
import { adminDeliveryZoneSchema, adminPromotionSchema } from '@/lib/validation';
import { query, withTransaction } from '@/lib/db';
import { requireStaff } from '@/server/session';

function fail(message: string): never {
  throw new Error(message);
}

export async function createPromotionAction(formData: FormData): Promise<void> {
  const actor = await requireStaff();
  const parsed = adminPromotionSchema.safeParse({
    code: formData.get('code'),
    description: formData.get('description') ?? '',
    type: formData.get('type'),
    value: formData.get('value'),
    minOrderNaira: formData.get('minOrderNaira') ?? '0',
    maxDiscountNaira: formData.get('maxDiscountNaira') ?? '',
    startsAt: formData.get('startsAt') ?? '',
    endsAt: formData.get('endsAt') ?? '',
    usageLimit: formData.get('usageLimit') ?? '',
    usageLimitPerUser: formData.get('usageLimitPerUser') ?? '',
  });
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? 'Check the promotion details.');

  const valueKobo =
    parsed.data.type === 'FIXED' ? nairaToKobo(Number(parsed.data.value)) : parsed.data.value;
  const minKobo = nairaToKobo(Number(parsed.data.minOrderNaira));
  const maxKobo = parsed.data.maxDiscountNaira
    ? nairaToKobo(Number(parsed.data.maxDiscountNaira))
    : null;
  const startsAt = parsed.data.startsAt ? new Date(parsed.data.startsAt) : new Date();
  const endsAt = parsed.data.endsAt ? new Date(parsed.data.endsAt) : null;

  if (Number.isNaN(startsAt.getTime()) || (endsAt && Number.isNaN(endsAt.getTime()))) {
    fail('Enter valid promotion dates.');
  }

  await withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO promotions (
         code, description, type, value, min_order_kobo, max_discount_kobo,
         starts_at, ends_at, usage_limit, usage_limit_per_user
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        parsed.data.code,
        parsed.data.description || null,
        parsed.data.type,
        valueKobo,
        minKobo,
        maxKobo,
        startsAt,
        endsAt,
        parsed.data.usageLimit ?? null,
        parsed.data.usageLimitPerUser ?? null,
      ],
    );
    await tx.query(
      `INSERT INTO audit_logs(actor_id, actor_email, action, entity_type, metadata)
       VALUES ($1,$2,'PROMOTION_CREATED','promotion',$3::jsonb)`,
      [actor.id, actor.email, JSON.stringify({ code: parsed.data.code, type: parsed.data.type })],
    );
  });

  revalidatePath('/admin/commerce');
  revalidatePath('/checkout');
}

export async function togglePromotionAction(formData: FormData): Promise<void> {
  const actor = await requireStaff();
  const id = String(formData.get('id') ?? '');
  const active = String(formData.get('active') ?? '') === 'true';
  if (!/^[0-9a-f-]{36}$/i.test(id)) fail('That promotion no longer exists.');

  await withTransaction(async (tx) => {
    const rows = await tx.query<{ code: string }>(
      'UPDATE promotions SET is_active = $1 WHERE id = $2 RETURNING code',
      [active, id],
    );
    if (!rows[0]) fail('That promotion no longer exists.');
    await tx.query(
      `INSERT INTO audit_logs(actor_id, actor_email, action, entity_type, entity_id, metadata)
       VALUES ($1,$2,$3,'promotion',$4,$5::jsonb)`,
      [actor.id, actor.email, active ? 'PROMOTION_ENABLED' : 'PROMOTION_DISABLED', id, JSON.stringify({ code: rows[0].code })],
    );
  });
  revalidatePath('/admin/commerce');
  revalidatePath('/checkout');
}

export async function createDeliveryZoneAction(formData: FormData): Promise<void> {
  const actor = await requireStaff();
  const states = String(formData.get('states') ?? '')
    .split(',')
    .map((state) => state.trim())
    .filter(Boolean);

  const parsed = adminDeliveryZoneSchema.safeParse({
    name: formData.get('name'),
    states,
    feeNaira: formData.get('feeNaira'),
    freeAboveNaira: formData.get('freeAboveNaira') ?? '',
    minDays: formData.get('minDays') ?? '2',
    maxDays: formData.get('maxDays') ?? '7',
  });
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? 'Check the delivery zone.');

  const feeKobo = nairaToKobo(Number(parsed.data.feeNaira));
  const freeKobo = parsed.data.freeAboveNaira
    ? nairaToKobo(Number(parsed.data.freeAboveNaira))
    : null;

  await withTransaction(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended('uniquekitchen:delivery-zones', 0))`);

    const overlap = await tx.query<{ name: string }>(
      `SELECT name
         FROM delivery_zones
        WHERE is_active
          AND states && $1::text[]
        LIMIT 1
        FOR UPDATE`,
      [parsed.data.states],
    );
    if (overlap[0]) fail(`Those states already belong to active delivery zone "${overlap[0].name}".`);

    const rows = await tx.query<{ id: string }>(
      `INSERT INTO delivery_zones(name, states, fee_kobo, free_above_kobo, min_days, max_days)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
      [
        parsed.data.name,
        parsed.data.states,
        feeKobo,
        freeKobo,
        parsed.data.minDays,
        parsed.data.maxDays,
      ],
    );
    await tx.query(
      `INSERT INTO audit_logs(actor_id, actor_email, action, entity_type, entity_id, metadata)
       VALUES ($1,$2,'DELIVERY_ZONE_CREATED','delivery_zone',$3,$4::jsonb)`,
      [actor.id, actor.email, rows[0]?.id ?? null, JSON.stringify({ states: parsed.data.states })],
    );
  });

  revalidatePath('/admin/commerce');
  revalidatePath('/checkout');
}
