/**
 * The dLocal Go notification signature.
 *
 * This is the only thing standing between the notification endpoint and anyone
 * who can guess a `DP-…` id, so it is tested as a security control rather than
 * as a utility: the expected digest is computed here, independently, from the
 * documented construction, and the verifier is then asked to reject every
 * near-miss.
 *
 * Documented construction (`docs/DLOCAL-GO-VERIFIED.md` §5):
 *
 *     Authorization: V2-HMAC-SHA256, Signature: hex( HMAC-SHA256( secret, apiKey + rawBody ) )
 */

import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  dlocalGoAuthorization,
  dlocalGoSignature,
  verifyGoNotificationSignature,
} from '@/server/dlocal/go-signature';

const API_KEY = 'zztest-go-api-key';
const SECRET = 'zztest-go-secret-key';
const BODY = '{"payment_id":"DP-283"}';

/** The documented construction, written out by hand rather than imported. */
function expected(apiKey: string, body: string, secret: string): string {
  return createHmac('sha256', secret).update(apiKey + body, 'utf8').digest('hex');
}

describe('dlocalGoSignature', () => {
  it('signs the API key concatenated with the raw body, with no delimiter', () => {
    expect(dlocalGoSignature({ apiKey: API_KEY, rawBody: BODY, secretKey: SECRET })).toBe(
      expected(API_KEY, BODY, SECRET),
    );
  });

  it('is lowercase hex of 64 characters', () => {
    expect(dlocalGoSignature({ apiKey: API_KEY, rawBody: BODY, secretKey: SECRET })).toMatch(
      /^[0-9a-f]{64}$/,
    );
  });

  it('does not use the payins construction', () => {
    // payins signs x-login + x-date + body with the payins secret. If these two
    // ever produced the same digest, a notification verified against the wrong
    // provider's secret would pass.
    const payins = createHmac('sha256', SECRET).update(`${API_KEY}2026-10-11T00:00:00.000Z${BODY}`, 'utf8').digest('hex');
    expect(dlocalGoSignature({ apiKey: API_KEY, rawBody: BODY, secretKey: SECRET })).not.toBe(payins);
  });

  it('changes when the API key changes', () => {
    expect(dlocalGoSignature({ apiKey: 'other', rawBody: BODY, secretKey: SECRET })).not.toBe(
      dlocalGoSignature({ apiKey: API_KEY, rawBody: BODY, secretKey: SECRET }),
    );
  });

  it('wraps a signature in the documented header form', () => {
    expect(dlocalGoAuthorization('a'.repeat(64))).toBe(
      `V2-HMAC-SHA256, Signature: ${'a'.repeat(64)}`,
    );
  });
});

describe('verifyGoNotificationSignature', () => {
  const valid = dlocalGoAuthorization(expected(API_KEY, BODY, SECRET));

  it('accepts a correctly signed notification', () => {
    expect(
      verifyGoNotificationSignature({
        authorization: valid,
        apiKey: API_KEY,
        rawBody: BODY,
        secretKey: SECRET,
      }),
    ).toBe(true);
  });

  it('accepts an upper-case digest', () => {
    // Hex casing is not meaning. Digests are compared as bytes so that a
    // provider changing its formatting cannot look like a forgery.
    expect(
      verifyGoNotificationSignature({
        authorization: dlocalGoAuthorization(expected(API_KEY, BODY, SECRET).toUpperCase()),
        apiKey: API_KEY,
        rawBody: BODY,
        secretKey: SECRET,
      }),
    ).toBe(true);
  });

  it('tolerates whitespace around the comma and colon', () => {
    const signature = expected(API_KEY, BODY, SECRET);
    expect(
      verifyGoNotificationSignature({
        authorization: `V2-HMAC-SHA256 ,  Signature :  ${signature}`,
        apiKey: API_KEY,
        rawBody: BODY,
        secretKey: SECRET,
      }),
    ).toBe(true);
  });

  it('rejects a missing header', () => {
    for (const authorization of [null, undefined, '']) {
      expect(
        verifyGoNotificationSignature({ authorization, apiKey: API_KEY, rawBody: BODY, secretKey: SECRET }),
      ).toBe(false);
    }
  });

  it('rejects a malformed header', () => {
    for (const authorization of [
      'V2-HMAC-SHA256',
      'V2-HMAC-SHA256, Signature:',
      `Bearer ${expected(API_KEY, BODY, SECRET)}`,
      `V1-HMAC-SHA256, Signature: ${expected(API_KEY, BODY, SECRET)}`,
      // A truncated digest must not match on a prefix.
      `V2-HMAC-SHA256, Signature: ${expected(API_KEY, BODY, SECRET).slice(0, 32)}`,
      // Nor an over-long one.
      `V2-HMAC-SHA256, Signature: ${expected(API_KEY, BODY, SECRET)}00`,
      'V2-HMAC-SHA256, Signature: not-hex-at-all-not-hex-at-all-not-hex-at-all-not-hex-at-all-xx',
    ]) {
      expect(
        verifyGoNotificationSignature({ authorization, apiKey: API_KEY, rawBody: BODY, secretKey: SECRET }),
      ).toBe(false);
    }
  });

  it('rejects a signature made with the wrong secret', () => {
    expect(
      verifyGoNotificationSignature({
        authorization: dlocalGoAuthorization(expected(API_KEY, BODY, 'attacker-secret')),
        apiKey: API_KEY,
        rawBody: BODY,
        secretKey: SECRET,
      }),
    ).toBe(false);
  });

  it('rejects a signature over a different body', () => {
    expect(
      verifyGoNotificationSignature({
        authorization: dlocalGoAuthorization(expected(API_KEY, '{"payment_id":"DP-999"}', SECRET)),
        apiKey: API_KEY,
        rawBody: BODY,
        secretKey: SECRET,
      }),
    ).toBe(false);
  });

  it('verifies the exact bytes received, not a re-serialised equivalent', () => {
    // The payload a provider sends and the payload `JSON.stringify` produces
    // from it are different strings: key order, spacing and number formatting
    // are all free to change. The HMAC covers bytes, so a handler that parsed
    // first and verified second would reject every genuine notification — or,
    // worse, be "fixed" by signing the re-serialised form and accept forgeries
    // that happen to parse the same.
    const asSent = '{ "payment_id" : "DP-283" }';
    const reserialised = JSON.stringify(JSON.parse(asSent));
    expect(reserialised).not.toBe(asSent);

    const authorization = dlocalGoAuthorization(expected(API_KEY, asSent, SECRET));

    expect(
      verifyGoNotificationSignature({ authorization, apiKey: API_KEY, rawBody: asSent, secretKey: SECRET }),
    ).toBe(true);
    expect(
      verifyGoNotificationSignature({ authorization, apiKey: API_KEY, rawBody: reserialised, secretKey: SECRET }),
    ).toBe(false);
  });

  it('refuses to verify without credentials', () => {
    // A server with no Go secret cannot verify anything, and must not treat
    // "nothing to compare against" as a pass.
    expect(
      verifyGoNotificationSignature({ authorization: valid, apiKey: '', rawBody: BODY, secretKey: '' }),
    ).toBe(false);
  });
});
