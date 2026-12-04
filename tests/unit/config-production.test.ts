import { afterEach, describe, expect, it } from 'vitest';

import { inspectConfig } from '@/lib/config';

const originalEnv = { ...process.env };

function setProductionEnv(): void {
  Object.assign(process.env, {
    NODE_ENV: 'production',
    APP_URL: 'https://example.com',
    NEXT_PUBLIC_APP_URL: 'https://example.com',
    DATABASE_URL: 'postgresql://user:pass@example.com:5432/uk',
    DATABASE_SSL: 'require',
    SESSION_SECRET: 'a'.repeat(48),
    RECEIPT_TOKEN_SECRET: 'b'.repeat(48),
    MEDIA_SIGNING_SECRET: 'c'.repeat(48),
    CRON_SECRET: 'd'.repeat(48),
    SUPPORT_EMAIL: 'support@example.com',
    SMTP_HOST: 'smtp.example.com',
    EMAIL_FROM: 'orders@example.com',
    PINATA_JWT: 'pinata-test-token',
    PINATA_GATEWAY: 'gateway.mypinata.cloud',
    PAYSTACK_SECRET_KEY: 'sk_live_zztest',
    TAX_PERCENT: '0',
    LEGAL_POLICIES_APPROVED: 'true',
    TAX_TREATMENT_CONFIRMED: 'true',
    BACKUP_RESTORE_VERIFIED_AT: '2026-10-07T00:00:00.000Z',
    PAYMENT_SANDBOX_VERIFIED_AT: '2026-10-07T00:00:00.000Z',
    PAYMENT_PRODUCTION_VERIFIED_AT: '2026-10-07T00:00:00.000Z',
    EMAIL_DELIVERY_VERIFIED_AT: '2026-10-07T00:00:00.000Z',
    MEDIA_UPLOAD_VERIFIED_AT: '2026-10-07T00:00:00.000Z',
  });
}

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

describe('production configuration inspection', () => {
  it('fails when the Paystack secret key is missing', () => {
    setProductionEnv();
    delete process.env.PAYSTACK_SECRET_KEY;
    const issues = inspectConfig();
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ variable: 'PAYSTACK_SECRET_KEY', severity: 'error' }),
    ]));
  });

  it('fails when a Paystack test key is used in production', () => {
    setProductionEnv();
    process.env.PAYSTACK_SECRET_KEY = 'sk_test_zztest';
    const issues = inspectConfig();
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ variable: 'PAYSTACK_SECRET_KEY', severity: 'error' }),
    ]));
  });

  it('fails when Pinata is missing', () => {
    setProductionEnv();
    delete process.env.PINATA_JWT;
    const issues = inspectConfig();
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ variable: 'PINATA_JWT', severity: 'error' }),
    ]));
  });

  it('fails when PostgreSQL TLS is not required', () => {
    setProductionEnv();
    delete process.env.DATABASE_SSL;
    const issues = inspectConfig();
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ variable: 'DATABASE_SSL', severity: 'error' }),
    ]));
  });

  it('fails when the public origin differs from the server origin', () => {
    setProductionEnv();
    process.env.NEXT_PUBLIC_APP_URL = 'https://wrong.example.com';
    const issues = inspectConfig();
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ variable: 'NEXT_PUBLIC_APP_URL', severity: 'error' }),
    ]));
  });

  it('does not throw when a production attestation timestamp is malformed', () => {
    setProductionEnv();
    process.env.EMAIL_DELIVERY_VERIFIED_AT = 'not-a-date';
    expect(() => inspectConfig()).not.toThrow();
    expect(inspectConfig()).toEqual(expect.arrayContaining([
      expect.objectContaining({ variable: 'PRODUCTION_ATTESTATION', severity: 'error' }),
    ]));
  });
});
