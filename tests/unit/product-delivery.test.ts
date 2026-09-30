/**
 * Turning stored delivery minutes back into something a person reads.
 *
 * The database holds two integers. Everything a customer or an admin sees about
 * a delivery window is derived from them here, which is the point: the product
 * page, the checkout and the admin editor cannot drift into three different
 * phrasings of the same window if only one module knows how to phrase it.
 *
 * The case that justifies the whole module is Kano to Katsina — two to three
 * HOURS. Whole days cannot say it, and a string like '2-3 hours' cannot be
 * compared, added or sorted, so minutes are stored and these functions do the
 * talking.
 */

import { describe, expect, it } from 'vitest';

import type { DeliveryZone } from '@/server/pricing';
import {
  PRODUCT_DELIVERY_SENTINEL_ID,
  displayDuration,
  formatDeliveryWindow,
  minutesToDays,
  overrideZone,
} from '@/server/product-delivery';

const HOUR = 60;
const DAY = 1440;

describe('displayDuration', () => {
  it('gives an hours window back in hours', () => {
    // What the admin typed for Kano is what the admin sees when they reopen it.
    expect(displayDuration(2 * HOUR, 3 * HOUR)).toEqual({ unit: 'hours', min: 2, max: 3 });
  });

  it('gives a days window back in days', () => {
    expect(displayDuration(DAY, 3 * DAY)).toEqual({ unit: 'days', min: 1, max: 3 });
    expect(displayDuration(7 * DAY, 14 * DAY)).toEqual({ unit: 'days', min: 7, max: 14 });
  });

  it('round-trips everything the admin form can create', () => {
    // `durationToMinutes` only ever produces whole hours or whole days, so any
    // rule written through the UI must come back in the unit it was typed in.
    for (const value of [1, 2, 3, 6, 12, 23]) {
      expect(displayDuration(value * HOUR, value * HOUR)).toEqual({
        unit: 'hours',
        min: value,
        max: value,
      });
    }
    for (const value of [1, 2, 5, 30, 365]) {
      expect(displayDuration(value * DAY, value * DAY)).toEqual({
        unit: 'days',
        min: value,
        max: value,
      });
    }
  });

  it('stays in hours for exactly 24 hours, because that is how it was entered', () => {
    // 1440 minutes is both "24 hours" and "1 day". The tie goes to days only
    // when the window's top end reaches a day AND both ends divide evenly, so a
    // 12–24 hour window is not silently promoted to "0–1 days".
    expect(displayDuration(12 * HOUR, DAY)).toEqual({ unit: 'hours', min: 12, max: 24 });
    expect(displayDuration(DAY, DAY)).toEqual({ unit: 'days', min: 1, max: 1 });
  });

  it('never shows a zero, however small the window', () => {
    // A 30-minute window in an hours field is "1 hour", not "0 hours" — which
    // would read as "we do not deliver".
    expect(displayDuration(30, 30)).toEqual({ unit: 'hours', min: 1, max: 1 });
    expect(displayDuration(1, 1)).toEqual({ unit: 'hours', min: 1, max: 1 });
  });

  it('rounds a hand-poked value to the nearest hour rather than inventing a unit', () => {
    // 90 minutes is not a thing the application can write. If one appears, it is
    // shown as 2 hours and re-saving stores the rounded figure — a deliberate
    // trade, documented on the function, rather than a third dropdown unit.
    expect(displayDuration(90, 150)).toEqual({ unit: 'hours', min: 2, max: 3 });
  });
});

describe('formatDeliveryWindow', () => {
  it('says the Kano sentence the brief asks for', () => {
    expect(formatDeliveryWindow(2 * HOUR, 3 * HOUR)).toBe('2–3 hours');
  });

  it('uses minutes below two hours, where a fraction of an hour reads badly', () => {
    expect(formatDeliveryWindow(45, 90)).toBe('45–90 minutes');
    expect(formatDeliveryWindow(90, 90)).toBe('about 90 minutes');
  });

  it('switches to hours at two hours and to days at a day', () => {
    expect(formatDeliveryWindow(2 * HOUR, 2 * HOUR)).toBe('about 2 hours');
    expect(formatDeliveryWindow(DAY, 2 * DAY)).toBe('1–2 days');
  });

  it('keeps the singular for one', () => {
    expect(formatDeliveryWindow(DAY, DAY)).toBe('about 1 day');
    expect(formatDeliveryWindow(HOUR, HOUR)).toBe('about 60 minutes');
  });

  it('shows one decimal rather than a misleading whole number', () => {
    // 2.5 days is not 2 days and it is not 3. Saying 2.5 is the honest option.
    expect(formatDeliveryWindow(2 * DAY, Math.round(2.5 * DAY))).toBe('2–2.5 days');
  });

  it('uses an en dash, not a hyphen', () => {
    // A range dash. Worth pinning: it is the kind of character a later edit
    // quietly replaces, and it appears on the product page and the receipt.
    expect(formatDeliveryWindow(2 * HOUR, 3 * HOUR)).toContain('–');
    expect(formatDeliveryWindow(2 * HOUR, 3 * HOUR)).not.toContain('-');
  });
});

describe('minutesToDays', () => {
  it('rounds up, because the estimate columns are DATEs', () => {
    // `orders.estimated_delivery_from`/`_to` are DATE columns that 172 live
    // orders and every receipt already use. A two-hour window has to become a
    // whole number of days to be stored, and "by tomorrow, arrived this
    // afternoon" is the safe direction to be wrong in.
    expect(minutesToDays(2 * HOUR)).toBe(1);
    expect(minutesToDays(DAY)).toBe(1);
    expect(minutesToDays(DAY + 1)).toBe(2);
    expect(minutesToDays(3 * DAY)).toBe(3);
  });

  it('never returns zero, which a DATE column would read as today', () => {
    expect(minutesToDays(0)).toBe(1);
    expect(minutesToDays(1)).toBe(1);
  });

  it('always returns a whole number', () => {
    for (const minutes of [1, 59, 60, 119, 1439, 1441, 10_000]) {
      expect(Number.isInteger(minutesToDays(minutes))).toBe(true);
    }
  });
});

describe('overrideZone', () => {
  const zone: DeliveryZone = {
    id: 'a3c9f0e1-2b3c-4d5e-8f90-1a2b3c4d5e6f',
    name: 'Northern corridor',
    states: ['Kano', 'Katsina', 'Jigawa'],
    feeKobo: 800_000,
    freeAboveKobo: 20_000_000,
    minDays: 3,
    maxDays: 5,
    supportsPickup: true,
  };
  const override = { feeKobo: 250_000, minMinutes: 2 * HOUR, maxMinutes: 3 * HOUR, covered: 1 };

  it('replaces the fee and the window and nothing else', () => {
    const result = overrideZone(zone, override, 'Kano');
    expect(result.feeKobo).toBe(250_000);
    expect(result.minDays).toBe(1);
    expect(result.maxDays).toBe(1);
    expect(result.name).toBe('Northern corridor');
    expect(result.states).toEqual(['Kano', 'Katsina', 'Jigawa']);
    expect(result.supportsPickup).toBe(true);
  });

  it('keeps the covering zone id, which the order record and order page need', () => {
    // `orders.delivery_zone_id` is recorded per order and the order page joins
    // on it. Throwing it away to signal "an override applied" would cost real
    // information for no gain — the fee and window are what the override is for.
    expect(overrideZone(zone, override, 'Kano').id).toBe(zone.id);
  });

  it('inherits the free-delivery threshold rather than inventing one', () => {
    // A per-state fee says what the journey costs, not whether the merchant
    // waives it. Making one up here would silently change the discount on every
    // order that used an override.
    expect(overrideZone(zone, override, 'Kano').freeAboveKobo).toBe(20_000_000);
    expect(overrideZone({ ...zone, freeAboveKobo: null }, override, 'Kano').freeAboveKobo).toBeNull();
  });

  it('falls back to a recognisable sentinel when no zone covers the address', () => {
    // The column has no foreign key by design and the order page LEFT JOINs it,
    // so this shows as "no zone" rather than breaking a read.
    const result = overrideZone(null, override, 'Katsina');
    expect(result.id).toBe(PRODUCT_DELIVERY_SENTINEL_ID);
    expect(result.name).toBe('Katsina delivery');
    expect(result.states).toEqual(['Katsina']);
    expect(result.freeAboveKobo).toBeNull();
    expect(result.supportsPickup).toBe(false);
  });

  it('produces day counts a DATE column can hold', () => {
    const long = overrideZone(zone, { ...override, minMinutes: 5 * DAY, maxMinutes: 9 * DAY, covered: 2 }, 'Kano');
    expect(long.minDays).toBe(5);
    expect(long.maxDays).toBe(9);
    expect(Number.isInteger(long.minDays)).toBe(true);
  });
});
