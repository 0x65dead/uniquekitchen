/**
 * Partial masking of an identifier shown back to its owner.
 *
 * The cases that matter are the short ones. A masker that keeps "three
 * characters then bullets" shows `al@x.com` back in full, which is no mask at
 * all, and turns a malformed value into something that looks deliberate.
 */

import { describe, expect, it } from 'vitest';

import { maskEmail, maskPhone } from '@/lib/mask';

describe('maskEmail', () => {
  it('keeps enough of the local part to recognise, and the whole domain', () => {
    // The domain is the part people use to tell their own addresses apart, so
    // it survives intact.
    expect(maskEmail('adebayo.okonkwo@gmail.com')).toBe('ade••••@gmail.com');
  });

  it('never shows more than half of a short local part', () => {
    expect(maskEmail('al@example.com')).toBe('a•@example.com');
    expect(maskEmail('ada@example.com')).toBe('a••@example.com');
  });

  it('keeps one character when there is only one to keep', () => {
    expect(maskEmail('a@example.com')).toBe('a•@example.com');
  });

  it('caps the run of bullets so a long address stays one line', () => {
    const masked = maskEmail(`${'x'.repeat(60)}@example.com`);
    expect(masked).toBe(`xxx${'•'.repeat(4)}@example.com`);
  });

  it('splits on the last @, which is the one that separates the domain', () => {
    expect(maskEmail('odd"@"name@example.com')).toBe('odd••••@example.com');
  });

  it('returns anything that is not an address unchanged', () => {
    // A caller handed a malformed value should see the malformed value, not a
    // confident-looking mask of it.
    expect(maskEmail('')).toBe('');
    expect(maskEmail('not-an-address')).toBe('not-an-address');
    expect(maskEmail('@example.com')).toBe('@example.com');
    expect(maskEmail('name@')).toBe('name@');
  });

  it('trims before masking, so stored whitespace does not become a kept character', () => {
    expect(maskEmail('  ada@example.com  ')).toBe('a••@example.com');
  });
});

describe('maskPhone', () => {
  it('keeps the last four digits and the original separators', () => {
    // The last four are what a courier reads back; masking the spaces too turns
    // a recognisable Nigerian number into an unreadable block.
    expect(maskPhone('+234 803 555 0114')).toBe('+••• ••• ••• 0114');
  });

  it('masks a bare national number', () => {
    expect(maskPhone('08035550114')).toBe('•••••••0114');
  });

  it('returns a value too short to mask unchanged', () => {
    expect(maskPhone('0114')).toBe('0114');
    expect(maskPhone('')).toBe('');
  });
});
