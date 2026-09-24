/**
 * dLocal request signing and notification verification.
 *
 * Signing is the whole authentication scheme in both directions, so it gets
 * known-answer tests rather than self-consistency ones: the expected digests
 * below were computed independently in Python
 * (`hmac.new(secret, login + date + body, sha256).hexdigest()`) and pasted in.
 * A refactor that changes the concatenation, the encoding or the digest format
 * breaks these, which is the point — a signature bug does not fail loudly, it
 * comes back as `401 invalid credential` from a provider with no visibility
 * into which of the three inputs was wrong.
 *
 * The verification half matters more than it looks. A notification is what
 * moves an order to PAID, so a handler that accepts an unverified body lets
 * anyone mark any order paid for free. Every rejection case below is a way that
 * could happen.
 */

import { describe, expect, it } from 'vitest';

import {
  DLOCAL_API_VERSION,
  dlocalAuthorization,
  dlocalDate,
  dlocalHeaders,
  dlocalSignature,
  isHexDigest,
  verifyNotificationSignature,
} from '@/server/dlocal/signature';

const LOGIN = 'uk_live_2f8c4d1a';
const TRANS_KEY = 'uk_trans_7b3e';
const SECRET = '9d4f7c2ba18e5f60c3a9';
const DATE = '2026-09-23T10:15:30.123Z';
const BODY = '{"amount":168000.00,"currency":"NGN","country":"NG","order_id":"UK-23092026-1"}';

/** Computed in Python, not by this implementation. */
const SIGNATURE_WITH_BODY = 'c8f19e40d0ba8aaf4a828908712c60013acf07990d1da03c67c5024054705955';
const SIGNATURE_NO_BODY = 'ca0417272925e10117e165d568e69554fb939db115af9191893d5fb91962a198';

const USER_AGENT = 'UniqueKitchen/1.0';

describe('dlocalSignature', () => {
  it('matches an independently computed HMAC over login + date + body', () => {
    expect(dlocalSignature({ xLogin: LOGIN, date: DATE, body: BODY, secretKey: SECRET })).toBe(
      SIGNATURE_WITH_BODY,
    );
  });

  it('treats a body-less request as the empty string, not as omitted', () => {
    // POST /payments/{id}/cancel sends no body. dLocal's samples concatenate
    // the serialised body unconditionally, so '' is the correct third part.
    expect(dlocalSignature({ xLogin: LOGIN, date: DATE, body: '', secretKey: SECRET })).toBe(
      SIGNATURE_NO_BODY,
    );
  });

  it('concatenates with no delimiters', () => {
    // The documented rule is "x-login + x-date + requestBody (all as strings,
    // no delimiters)". If any separator crept in, signing ('a','b','c') would
    // stop equalling a plain HMAC of "abc".
    expect(dlocalSignature({ xLogin: 'a', date: 'b', body: 'c', secretKey: 'k' })).toBe(
      '342e519ce0ad6c03a36b98eeb3f1d130db4813b9df4d1160eda488d712dc78ee',
    );
  });

  it('emits lowercase hexadecimal', () => {
    const signature = dlocalSignature({ xLogin: LOGIN, date: DATE, body: BODY, secretKey: SECRET });
    expect(signature).toBe(signature.toLowerCase());
    expect(isHexDigest(signature)).toBe(true);
    expect(signature).toHaveLength(64);
  });

  it('changes when any single input changes', () => {
    const base = { xLogin: LOGIN, date: DATE, body: BODY, secretKey: SECRET };
    const variants = [
      { ...base, xLogin: `${LOGIN}x` },
      { ...base, date: '2026-09-23T10:15:30.124Z' },
      { ...base, body: BODY.replace('168000.00', '1.00') },
      { ...base, secretKey: `${SECRET}x` },
    ];
    for (const variant of variants) {
      expect(dlocalSignature(variant)).not.toBe(SIGNATURE_WITH_BODY);
    }
  });

  it('signs the UTF-8 bytes of the message', () => {
    // Payer names carry non-ASCII — Adébáyò, Ngọzi. Both expected digests were
    // computed in Python over the same string, encoded two ways. Signing as
    // latin1 would produce the second, which dLocal cannot reproduce, and the
    // failure would look intermittent: only the orders with accented names.
    const body = '{"payer":{"name":"Adébáyò Ògúnrìndé"}}';
    expect(dlocalSignature({ xLogin: LOGIN, date: DATE, body, secretKey: SECRET })).toBe(
      '2e818604f170eae68a39c57d2d51f1b153325cddb8bb440d57392e60b183f9e4',
    );
    expect(dlocalSignature({ xLogin: LOGIN, date: DATE, body, secretKey: SECRET })).not.toBe(
      '8ca29eb2530a1868081f05bdde1be0f76a35147849439a1615f2928369c0c11a',
    );
  });
});

describe('dlocalDate', () => {
  it('produces the documented shape: ISO 8601, milliseconds, Z', () => {
    expect(dlocalDate(new Date('2018-07-12T13:46:28.629Z'))).toBe('2018-07-12T13:46:28.629Z');
  });

  it('defaults to now, still in that shape', () => {
    expect(dlocalDate()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe('dlocalHeaders', () => {
  const headers = dlocalHeaders({
    xLogin: LOGIN,
    transKey: TRANS_KEY,
    secretKey: SECRET,
    date: DATE,
    body: BODY,
    userAgent: USER_AGENT,
  });

  it('sends the exact date string that was signed', () => {
    // The header and the signature input must agree character for character.
    // Generating the timestamp inside this function instead of passing it in
    // is how that normally breaks.
    expect(headers['X-Date']).toBe(DATE);
    expect(headers.Authorization).toContain(SIGNATURE_WITH_BODY);
  });

  it('carries every documented header', () => {
    expect(Object.keys(headers).sort()).toEqual([
      'Authorization',
      'Content-Type',
      'User-Agent',
      'X-Date',
      'X-Login',
      'X-Trans-Key',
      'X-Version',
    ]);
    expect(headers['X-Version']).toBe(DLOCAL_API_VERSION);
    expect(headers['X-Version']).toBe('2.1');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['X-Login']).toBe(LOGIN);
    expect(headers['X-Trans-Key']).toBe(TRANS_KEY);
  });

  it('uses the documented Authorization scheme', () => {
    expect(headers.Authorization).toBe(`V2-HMAC-SHA256, Signature: ${SIGNATURE_WITH_BODY}`);
    expect(dlocalAuthorization('abc')).toBe('V2-HMAC-SHA256, Signature: abc');
  });

  it('never puts the secret key in a header', () => {
    // The secret is an HMAC key, not a credential to transmit. x-trans-key is
    // the one that goes on the wire.
    for (const value of Object.values(headers)) {
      expect(value).not.toContain(SECRET);
    }
  });
});

describe('verifyNotificationSignature', () => {
  const genuine = {
    authorization: dlocalAuthorization(
      dlocalSignature({ xLogin: LOGIN, date: DATE, body: BODY, secretKey: SECRET }),
    ),
    date: DATE,
    rawBody: BODY,
    xLogin: LOGIN,
    secretKey: SECRET,
  };

  it('accepts a genuine notification', () => {
    expect(verifyNotificationSignature(genuine)).toBe(true);
  });

  it('rejects a tampered body', () => {
    // The attack this stops: replay a real PAID notification with the amount,
    // the order_id or the status rewritten.
    expect(
      verifyNotificationSignature({
        ...genuine,
        rawBody: BODY.replace('UK-23092026-1', 'UK-23092026-9'),
      }),
    ).toBe(false);
  });

  it('rejects a body that was parsed and re-serialised', () => {
    // Not an attack — a mistake, and an easy one. JSON.parse + JSON.stringify
    // is lossy for formatting: `168000.00` comes back as `168000`. The handler
    // must verify against the raw bytes it received.
    const reserialised = JSON.stringify(JSON.parse(BODY));
    expect(reserialised).not.toBe(BODY);
    expect(verifyNotificationSignature({ ...genuine, rawBody: reserialised })).toBe(false);
  });

  it('rejects a mismatched date', () => {
    expect(verifyNotificationSignature({ ...genuine, date: '2026-09-23T10:15:31.123Z' })).toBe(
      false,
    );
  });

  it('rejects a signature made with the wrong secret', () => {
    expect(
      verifyNotificationSignature({
        ...genuine,
        authorization: dlocalAuthorization(
          dlocalSignature({ xLogin: LOGIN, date: DATE, body: BODY, secretKey: 'not-the-secret' }),
        ),
      }),
    ).toBe(false);
  });

  it('rejects a signature made for a different merchant login', () => {
    expect(
      verifyNotificationSignature({
        ...genuine,
        authorization: dlocalAuthorization(
          dlocalSignature({ xLogin: 'someone_else', date: DATE, body: BODY, secretKey: SECRET }),
        ),
      }),
    ).toBe(false);
  });

  it('rejects an absent or empty Authorization header', () => {
    for (const authorization of [null, undefined, '']) {
      expect(verifyNotificationSignature({ ...genuine, authorization })).toBe(false);
    }
  });

  it('rejects an absent or empty X-Date header', () => {
    for (const date of [null, undefined, '']) {
      expect(verifyNotificationSignature({ ...genuine, date })).toBe(false);
    }
  });

  it('rejects a header that is not the V2-HMAC-SHA256 scheme', () => {
    const digest = dlocalSignature({ xLogin: LOGIN, date: DATE, body: BODY, secretKey: SECRET });
    const malformed = [
      digest, // bare digest, no scheme
      `Bearer ${digest}`,
      `V1-HMAC-SHA256, Signature: ${digest}`,
      `V2-HMAC-SHA512, Signature: ${digest}`,
      `V2-HMAC-SHA256 Signature: ${digest}`, // missing comma
      `V2-HMAC-SHA256, ${digest}`, // missing label
      `V2-HMAC-SHA256, Signature: ${digest} extra`,
    ];
    for (const authorization of malformed) {
      expect(verifyNotificationSignature({ ...genuine, authorization })).toBe(false);
    }
  });

  it('rejects a digest of the wrong length or alphabet', () => {
    // Buffer.from(hex, 'hex') silently discards invalid characters, so a
    // truncated or non-hex digest could otherwise decode to a short buffer and
    // reach the comparison. The header pattern is what stops that.
    const digest = dlocalSignature({ xLogin: LOGIN, date: DATE, body: BODY, secretKey: SECRET });
    for (const bad of [digest.slice(0, 63), `${digest}00`, `${digest.slice(0, 63)}z`]) {
      expect(verifyNotificationSignature({ ...genuine, authorization: dlocalAuthorization(bad) })).toBe(
        false,
      );
    }
  });

  it('tolerates header whitespace and uppercase hex', () => {
    // Formatting of an inbound header is not ours to dictate, and comparing
    // digests as bytes makes casing irrelevant. Only the scheme is exact.
    const digest = dlocalSignature({ xLogin: LOGIN, date: DATE, body: BODY, secretKey: SECRET });
    for (const authorization of [
      `V2-HMAC-SHA256,Signature:${digest}`,
      `V2-HMAC-SHA256 ,  Signature :   ${digest}`,
      `  V2-HMAC-SHA256, Signature: ${digest}  `,
      `V2-HMAC-SHA256, Signature: ${digest.toUpperCase()}`,
    ]) {
      expect(verifyNotificationSignature({ ...genuine, authorization })).toBe(true);
    }
  });

  it('rejects an empty body signed as empty when the body is not empty', () => {
    expect(
      verifyNotificationSignature({
        ...genuine,
        authorization: dlocalAuthorization(SIGNATURE_NO_BODY),
      }),
    ).toBe(false);
  });
});
