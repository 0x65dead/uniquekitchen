/**
 * dLocal Go configuration, and the provider selection that governs it.
 *
 * Everything here runs with no credentials and no network: these are the rules
 * that decide *which company this server sends a customer's money through*, and
 * they should be provable without either.
 *
 * The cases are chosen around the one failure this file exists to prevent — a
 * server quietly paying through a provider nobody chose, or quietly falling
 * back to the other one when the chosen provider is misconfigured.
 */

import { afterEach, describe, expect, it } from 'vitest';

import {
  ConfigError,
  dlocalGoConfig,
  inspectConfig,
  paymentProviderConfig,
  paymentProviderLabel,
} from '@/lib/config';

const originalEnv = { ...process.env };

const GO_KEY = 'zztest-go-api-key';
const GO_SECRET = 'zztest-go-secret-key';

function clearProviders(): void {
  for (const key of [
    'PAYMENT_PROVIDER',
    'DLOCAL_X_LOGIN',
    'DLOCAL_TRANS_KEY',
    'DLOCAL_SECRET_KEY',
    'DLOCAL_ENVIRONMENT',
    'DLOCAL_GO_API_KEY',
    'DLOCAL_GO_SECRET_KEY',
    'DLOCAL_GO_ENVIRONMENT',
    'DLOCAL_GO_CHECKOUT_HOSTS',
  ]) {
    delete process.env[key];
  }
}

function withGo(environment?: string): void {
  process.env.DLOCAL_GO_API_KEY = GO_KEY;
  process.env.DLOCAL_GO_SECRET_KEY = GO_SECRET;
  if (environment) process.env.DLOCAL_GO_ENVIRONMENT = environment;
}

function withStandard(): void {
  process.env.DLOCAL_X_LOGIN = 'zztest-login';
  process.env.DLOCAL_TRANS_KEY = 'zztest-trans';
  process.env.DLOCAL_SECRET_KEY = 'zztest-secret';
}

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

describe('dlocalGoConfig', () => {
  it('derives the sandbox host, never a configured URL', () => {
    clearProviders();
    withGo('sandbox');
    expect(dlocalGoConfig().baseUrl).toBe('https://api-sbx.dlocalgo.com');
  });

  it('derives the production host', () => {
    clearProviders();
    withGo('production');
    expect(dlocalGoConfig().baseUrl).toBe('https://api.dlocalgo.com');
  });

  it('defaults to sandbox outside production', () => {
    clearProviders();
    withGo();
    const config = dlocalGoConfig();
    expect(config.environment).toBe('sandbox');
    expect(config.baseUrl).toBe('https://api-sbx.dlocalgo.com');
  });

  it('defaults to production when NODE_ENV is production', () => {
    // The loud failure is the safe one: production credentials against the
    // production host, or sandbox credentials failing to authenticate against
    // it. Defaulting to sandbox here would mean a live shop collecting nothing
    // while every page looked healthy.
    clearProviders();
    Object.defineProperty(process.env, 'NODE_ENV', {
      value: 'production',
      configurable: true,
      enumerable: true,
      writable: true,
    });
    withGo();
    expect(dlocalGoConfig().environment).toBe('production');
  });

  it('refuses an environment value that is neither', () => {
    clearProviders();
    withGo('staging');
    expect(() => dlocalGoConfig()).toThrow(ConfigError);
  });

  it('reports itself unconfigured when either credential is missing', () => {
    clearProviders();
    process.env.DLOCAL_GO_API_KEY = GO_KEY;
    expect(dlocalGoConfig().configured).toBe(false);

    clearProviders();
    process.env.DLOCAL_GO_SECRET_KEY = GO_SECRET;
    expect(dlocalGoConfig().configured).toBe(false);

    clearProviders();
    withGo();
    expect(dlocalGoConfig().configured).toBe(true);
  });

  it('treats a blank credential as absent rather than as an empty secret', () => {
    clearProviders();
    process.env.DLOCAL_GO_API_KEY = '   ';
    process.env.DLOCAL_GO_SECRET_KEY = GO_SECRET;
    expect(dlocalGoConfig().configured).toBe(false);
  });

  it('reads extra checkout hosts as a trimmed, lowercased list', () => {
    clearProviders();
    withGo();
    process.env.DLOCAL_GO_CHECKOUT_HOSTS = ' Pay.Example.NG , , checkout.example.ng ';
    expect(dlocalGoConfig().checkoutHosts).toEqual(['pay.example.ng', 'checkout.example.ng']);
  });

  it('charges in NGN for NG, fixed in code rather than configured', () => {
    clearProviders();
    withGo();
    expect(dlocalGoConfig().country).toBe('NG');
    expect(dlocalGoConfig().currency).toBe('NGN');
  });
});

describe('paymentProviderConfig', () => {
  it('is explicit when PAYMENT_PROVIDER names the provider', () => {
    clearProviders();
    process.env.PAYMENT_PROVIDER = 'dlocal_go';
    withGo('sandbox');
    const selection = paymentProviderConfig();
    expect(selection.source).toBe('explicit');
    expect(selection.configured).toBe(true);
    expect(selection.provider).toBe('dlocal_go');
    expect(selection.environment).toBe('sandbox');
  });

  it('never falls back to standard dLocal when Go is selected but incomplete', () => {
    // The whole point of an explicit selection. Both credential sets present,
    // Go's secret missing: the answer is "Go is misconfigured", not "use the
    // other one" — a silent fallback would charge the customer through a
    // provider the operator did not choose and cannot reconcile.
    clearProviders();
    withStandard();
    process.env.PAYMENT_PROVIDER = 'dlocal_go';
    process.env.DLOCAL_GO_API_KEY = GO_KEY;

    const selection = paymentProviderConfig();
    expect(selection.provider).toBe('dlocal_go');
    expect(selection.configured).toBe(false);
    expect(selection.issue?.variable).toBe('DLOCAL_GO_SECRET_KEY');
  });

  it('never falls back to Go when standard dLocal is selected but incomplete', () => {
    clearProviders();
    withGo();
    process.env.PAYMENT_PROVIDER = 'dlocal';
    process.env.DLOCAL_X_LOGIN = 'zztest-login';

    const selection = paymentProviderConfig();
    expect(selection.provider).toBe('dlocal');
    expect(selection.configured).toBe(false);
    expect(selection.issue?.variable).toBe('DLOCAL_TRANS_KEY');
  });

  it('refuses to choose when both providers have credentials and none is named', () => {
    clearProviders();
    withStandard();
    withGo();

    const selection = paymentProviderConfig();
    expect(selection.provider).toBeNull();
    expect(selection.configured).toBe(false);
    expect(selection.issue?.variable).toBe('PAYMENT_PROVIDER');
  });

  it('infers Go when only Go credentials are present', () => {
    clearProviders();
    withGo();
    const selection = paymentProviderConfig();
    expect(selection.provider).toBe('dlocal_go');
    expect(selection.source).toBe('inferred');
    expect(selection.configured).toBe(true);
  });

  it('infers the product being configured, not merely a usable one', () => {
    // A Go API key and nothing else selects Go and reports Go as broken. It
    // must not quietly become a standard-dLocal deployment, and it must not
    // report a Go problem as a DLOCAL_X_LOGIN problem.
    clearProviders();
    process.env.DLOCAL_GO_API_KEY = GO_KEY;
    const selection = paymentProviderConfig();
    expect(selection.provider).toBe('dlocal_go');
    expect(selection.configured).toBe(false);
    expect(selection.issue?.variable).toBe('DLOCAL_GO_SECRET_KEY');
  });

  it('infers standard dLocal when only payins credentials are present', () => {
    clearProviders();
    withStandard();
    const selection = paymentProviderConfig();
    expect(selection.provider).toBe('dlocal');
    expect(selection.source).toBe('inferred');
    expect(selection.configured).toBe(true);
  });

  it('reports no provider at all as unconfigured standard dLocal', () => {
    clearProviders();
    const selection = paymentProviderConfig();
    expect(selection.configured).toBe(false);
    expect(selection.provider).toBe('dlocal');
    expect(selection.issue?.variable).toBe('DLOCAL_X_LOGIN');
  });

  it('rejects an unknown PAYMENT_PROVIDER value rather than guessing', () => {
    clearProviders();
    withGo();
    process.env.PAYMENT_PROVIDER = 'stripe';
    expect(() => paymentProviderConfig()).toThrow(ConfigError);
  });

  it('labels providers for customer-facing copy', () => {
    expect(paymentProviderLabel('dlocal')).toBe('dLocal');
    expect(paymentProviderLabel('dlocal_go')).toBe('dLocal Go');
    expect(paymentProviderLabel(null)).toBe('the payment provider');
  });
});

describe('inspectConfig payment reporting', () => {
  it('does not blame DLOCAL_X_LOGIN when Go is correctly configured', () => {
    clearProviders();
    process.env.PAYMENT_PROVIDER = 'dlocal_go';
    withGo('sandbox');

    const variables = inspectConfig().map((issue) => issue.variable);
    expect(variables).not.toContain('DLOCAL_X_LOGIN');
  });

  it('names the missing Go variable when Go is selected and incomplete', () => {
    clearProviders();
    process.env.PAYMENT_PROVIDER = 'dlocal_go';

    const issues = inspectConfig();
    expect(issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ variable: 'DLOCAL_GO_API_KEY' })]),
    );
  });

  it('asks for an explicit selection when the provider was inferred', () => {
    clearProviders();
    withGo();

    const issues = inspectConfig();
    const provider = issues.find((issue) => issue.variable === 'PAYMENT_PROVIDER');
    expect(provider?.message).toContain('PAYMENT_PROVIDER=dlocal_go');
  });

  it('reports a bad Go environment value under its own variable', () => {
    // Not under PAYMENT_PROVIDER: resolving the provider is what *read* the
    // value, but the variable at fault is the one the operator has to fix.
    clearProviders();
    process.env.PAYMENT_PROVIDER = 'dlocal_go';
    withGo('staging');

    const issues = inspectConfig();
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ variable: 'DLOCAL_GO_ENVIRONMENT', severity: 'error' }),
      ]),
    );
  });

  it('is an error to run production against the Go sandbox', () => {
    clearProviders();
    Object.defineProperty(process.env, 'NODE_ENV', {
      value: 'production',
      configurable: true,
      enumerable: true,
      writable: true,
    });
    process.env.PAYMENT_PROVIDER = 'dlocal_go';
    withGo('sandbox');

    const issues = inspectConfig();
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ variable: 'DLOCAL_GO_ENVIRONMENT', severity: 'error' }),
      ]),
    );
  });
});
