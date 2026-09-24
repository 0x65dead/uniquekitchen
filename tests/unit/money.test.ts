import { describe, expect, it } from 'vitest';
import {
  addKobo,
  assertKobo,
  formatNaira,
  koboFromDb,
  koboToProviderAmount,
  multiplyKobo,
  nairaToKobo,
  percentageOfKobo,
  providerAmountToKobo,
  subtractKobo,
} from '@/lib/money';

describe('assertKobo', () => {
  it('accepts whole non-negative amounts', () => {
    expect(() => assertKobo(0)).not.toThrow();
    expect(() => assertKobo(4_500_000)).not.toThrow();
  });

  it('rejects fractional kobo — there is no sub-kobo unit', () => {
    expect(() => assertKobo(10.5)).toThrow(/whole number/);
  });

  it.each([-1, NaN, Infinity, '500', null, undefined])('rejects %s', (value) => {
    expect(() => assertKobo(value)).toThrow();
  });
});

describe('nairaToKobo', () => {
  it('converts whole naira', () => {
    expect(nairaToKobo(45_000)).toBe(4_500_000);
  });

  it('survives binary floating point: 19.99 * 100 must be 1999, not 1998', () => {
    expect(nairaToKobo(19.99)).toBe(1999);
    expect(nairaToKobo(0.29)).toBe(29);
    expect(nairaToKobo(1.005)).toBe(101);
  });
});

describe('provider amount round-trip', () => {
  it('renders kobo as a two-decimal naira amount for dLocal', () => {
    // dLocal's Nigeria country reference gives NGN 2 decimal places.
    expect(koboToProviderAmount(4_500_000)).toBe(45_000);
    expect(koboToProviderAmount(1999)).toBe(19.99);
    expect(koboToProviderAmount(5100)).toBe(51); // dLocal's 51 NGN card minimum
  });

  it('round-trips without drift, so webhook amounts compare exactly', () => {
    for (const kobo of [5100, 1999, 4_500_000, 123_456_789, 1]) {
      expect(providerAmountToKobo(koboToProviderAmount(kobo))).toBe(kobo);
    }
  });

  it('parses a provider amount supplied as a string', () => {
    expect(providerAmountToKobo('45000.00')).toBe(4_500_000);
    expect(providerAmountToKobo('19.99')).toBe(1999);
  });

  it('rejects a non-numeric provider amount instead of silently yielding zero', () => {
    expect(() => providerAmountToKobo('forty-five thousand')).toThrow();
  });
});

describe('koboFromDb', () => {
  it('accepts the string form node-postgres returns for int8 columns', () => {
    expect(koboFromDb('4500000')).toBe(4_500_000);
    expect(koboFromDb(4_500_000)).toBe(4_500_000);
  });

  it('throws on null rather than defaulting to zero', () => {
    expect(() => koboFromDb(null, 'total_kobo')).toThrow(/total_kobo/);
  });
});

describe('arithmetic', () => {
  it('adds', () => {
    expect(addKobo(1000, 2500, 300)).toBe(3800);
    expect(addKobo()).toBe(0);
  });

  it('clamps subtraction at zero so a discount cannot invert a total', () => {
    expect(subtractKobo(1000, 300)).toBe(700);
    expect(subtractKobo(300, 1000)).toBe(0);
  });

  it('multiplies by whole quantities only', () => {
    expect(multiplyKobo(4_500_000, 3)).toBe(13_500_000);
    expect(() => multiplyKobo(4_500_000, 1.5)).toThrow();
    expect(() => multiplyKobo(4_500_000, -1)).toThrow();
  });

  it('rounds percentages down, never charging above the stated rate', () => {
    expect(percentageOfKobo(10_000, 10)).toBe(1000);
    expect(percentageOfKobo(999, 10)).toBe(99); // 99.9 -> 99
    expect(percentageOfKobo(10_000, 0)).toBe(0);
    expect(() => percentageOfKobo(10_000, 101)).toThrow();
  });
});

describe('formatNaira', () => {
  it('renders whole naira without decimal noise', () => {
    expect(formatNaira(4_500_000)).toBe('₦45,000');
    expect(formatNaira(0)).toBe('₦0');
  });

  it('keeps kobo visible when an amount actually has them', () => {
    expect(formatNaira(1999)).toBe('₦19.99');
  });

  it('groups thousands', () => {
    expect(formatNaira(125_000_000)).toBe('₦1,250,000');
  });
});
