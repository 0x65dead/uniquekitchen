/**
 * Environment configuration.
 *
 * Every variable the application reads is declared here, in one place, with an
 * explicit answer to "what happens when it is missing". Nothing else in the
 * codebase reads process.env directly.
 *
 * Three deliberate rules:
 *
 *  1. Secrets are read in server-only modules. Nothing here is exported to the
 *     browser. The only values safe for the client are re-exported through
 *     NEXT_PUBLIC_* variables, and there are only two of them.
 *
 *  2. An integration that is not configured reports itself as *not configured*.
 *     It never falls back to a fake implementation. A missing email transport
 *     means emails queue and the admin sees "email is not configured" — it does
 *     not mean pretending a message was sent.
 *
 *  3. Secrets are validated for strength at boot in production, so the app
 *     refuses to start with a placeholder signing key rather than running with
 *     forgeable receipts.
 */

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new ConfigError(
      `${name} is required but not set. See .env.example and docs/ENVIRONMENT.md.`,
    );
  }
  return value.trim();
}

function optional(name: string): string | null {
  const value = process.env[name];
  return value && value.trim() !== '' ? value.trim() : null;
}

function requiredSecret(name: string, minLength = 32): string {
  const value = required(name);
  if (value.length < minLength) {
    throw new ConfigError(`${name} must be at least ${minLength} characters`);
  }
  if (isProduction() && /^(change-?me|placeholder|secret|test|example)/i.test(value)) {
    throw new ConfigError(`${name} still holds a placeholder value; set a real secret`);
  }
  return value;
}

function optionalNumber(name: string, fallback: number): number {
  const raw = optional(name);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new ConfigError(`${name} must be a number, received "${raw}"`);
  }
  return value;
}

function optionalBool(name: string, fallback: boolean): boolean {
  const raw = optional(name);
  if (raw === null) return fallback;
  return raw === 'true' || raw === '1' || raw === 'yes';
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function isTest(): boolean {
  return process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
}

/* ----------------------------------------------------------------- app -- */

export function appConfig() {
  return {
    /** Absolute origin. Used for receipt QR codes, email links and callbacks. */
    url: required('APP_URL').replace(/\/+$/, ''),
    name: optional('APP_NAME') ?? 'Unique Kitchen',
    supportEmail: optional('SUPPORT_EMAIL'),
    supportPhone: optional('SUPPORT_PHONE'),
  };
}

/**
 * Scheduled-task authorisation.
 *
 * The expiry sweep releases reserved stock and cancels orders. Exposed over
 * HTTP so a platform scheduler can drive it, it is therefore a route a stranger
 * could use to cancel a shop's live orders, so it is closed unless a secret is
 * configured. `null` means the HTTP entry point refuses everything and the
 * sweep is run by `npm run task:expire-orders` instead — a real deployment
 * choice, not a degraded one.
 */
export function tasksConfig() {
  const secret = optional('CRON_SECRET');
  return {
    secret: secret && secret.length >= 32 ? secret : null,
    /** True when a secret exists but is too short to be worth trusting. */
    secretTooShort: secret !== null && secret.length < 32,
  };
}

/**
 * Presentation-only identity: what the site calls itself and how to reach it.
 *
 * Separate from `appConfig()` because that one requires `APP_URL` and throws
 * without it. `APP_URL` is genuinely required to build an absolute link for a
 * receipt QR code or a payment callback, but it has no business stopping a
 * footer from rendering a phone number. Splitting them means a misconfigured
 * deployment shows a working site with a loud setup notice, rather than a
 * stack trace on every route.
 */
export function brandConfig() {
  return {
    name: optional('APP_NAME') ?? 'Unique Kitchen',
    tagline: optional('APP_TAGLINE') ?? 'Home • Living • Fashion • More',
    /**
     * Null when unset, and every surface then omits the contact line rather
     * than printing an address nobody reads. An invented inbox is worse than
     * no inbox: it goes onto a PDF receipt a customer keeps, and their email
     * about a real order bounces or vanishes.
     */
    supportEmail: optional('SUPPORT_EMAIL'),
    supportPhone: optional('SUPPORT_PHONE'),
    /** Absolute origin when it is known, else null. Never throws. */
    url: optional('APP_URL')?.replace(/\/+$/, '') ?? null,
  };
}

/* ------------------------------------------------------------ secrets -- */

export function sessionSecret(): string {
  return requiredSecret('SESSION_SECRET');
}

export function receiptTokenSecret(): string {
  return requiredSecret('RECEIPT_TOKEN_SECRET');
}

export function mediaSigningSecret(): string {
  // Falls back to the session secret so a small deployment has one fewer knob,
  // while a larger one can separate the two.
  return optional('MEDIA_SIGNING_SECRET') ?? sessionSecret();
}

/* ---------------------------------------------------------- database -- */

export function databaseUrl(): string {
  return required('DATABASE_URL');
}

export interface DatabaseConfig {
  connectionString: string;
  poolMax: number;
  /**
   * node-postgres' `ssl` option. `undefined` means plain TCP, which is right
   * for a local socket and wrong for anything over the public internet.
   */
  ssl: { rejectUnauthorized: boolean } | undefined;
}

/**
 * Everything the connection pool needs, read in one place.
 *
 * Managed Postgres (Neon, Supabase, RDS) terminates TLS with a chain a slim
 * container image often does not carry. `DATABASE_SSL=require` opts in, and
 * `DATABASE_SSL_REJECT_UNAUTHORIZED=false` is the explicit, documented escape
 * hatch for exactly that case — it is deliberately a separate variable so that
 * turning off certificate verification is a decision somebody had to write
 * down, not a side effect of enabling TLS.
 */
export function databaseConfig(): DatabaseConfig {
  return {
    connectionString: databaseUrl(),
    poolMax: optionalNumber('DATABASE_POOL_MAX', 10),
    ssl:
      optional('DATABASE_SSL') === 'require'
        ? { rejectUnauthorized: optionalBool('DATABASE_SSL_REJECT_UNAUTHORIZED', true) }
        : undefined,
  };
}

/* ------------------------------------------------------------ commerce -- */

export function commerceConfig() {
  return {
    /**
     * Tax is off unless a rate is configured. We do not assume a VAT rate on
     * the merchant's behalf — that is a business and legal decision.
     */
    taxPercent: optionalNumber('TAX_PERCENT', 0),
    taxLabel: optional('TAX_LABEL') ?? 'VAT',
    taxInclusive: optionalBool('TAX_INCLUSIVE', true),
    /** How long an unpaid order stays live before it is expired by the sweeper. */
    unpaidOrderTtlHours: optionalNumber('UNPAID_ORDER_TTL_HOURS', 24),
    /**
     * How long an order awaiting a bank transfer stays live. Longer than the
     * card window on purpose: a customer who takes a dLocal bank-transfer
     * ticket to their bank is at the mercy of settlement times and weekends,
     * and expiring that order on the same 24-hour clock as an abandoned card
     * payment would release stock somebody is in the middle of paying for.
     */
    bankTransferTtlHours: optionalNumber('BANK_TRANSFER_TTL_HOURS', 72),
    /** Guest cart lifetime. */
    cartTtlDays: optionalNumber('CART_TTL_DAYS', 30),
  };
}

/* --------------------------------------------------------------- email -- */

export interface EmailConfig {
  configured: boolean;
  host: string | null;
  port: number;
  secure: boolean;
  user: string | null;
  pass: string | null;
  from: string | null;
  replyTo: string | null;
  /** A relay is set but `EMAIL_FROM` is missing, so nothing can be sent. */
  fromMissing: boolean;
}

/**
 * SMTP, because it is a standard rather than a vendor API — any transactional
 * provider the business chooses can be pointed at it without code changes.
 *
 * When SMTP is not configured, `configured` is false: messages are still
 * recorded in the notifications table with status PENDING, the admin sees the
 * unsent queue, and nothing pretends to have been delivered.
 */
export function emailConfig(): EmailConfig {
  const host = optional('SMTP_HOST');
  const from = optional('EMAIL_FROM');
  return {
    /**
     * Both halves are required. A `From` address is not cosmetic: it is the
     * domain SPF and DKIM are checked against, so mail sent under an address
     * the business does not own is rejected by the receiving relay or filed as
     * spam. Defaulting it would turn that into a silent failure — the queue
     * would drain, every row would read SENT, and no customer would have
     * received anything. Unset means not configured, and the queue holds.
     */
    configured: host !== null && from !== null,
    fromMissing: host !== null && from === null,
    host,
    port: optionalNumber('SMTP_PORT', 587),
    secure: optionalBool('SMTP_SECURE', false),
    user: optional('SMTP_USER'),
    pass: optional('SMTP_PASSWORD'),
    from,
    replyTo: optional('EMAIL_REPLY_TO'),
  };
}

/* --------------------------------------------------------------- media -- */

export interface PinataConfig {
  configured: boolean;
  jwt: string | null;
  /** Dedicated gateway host used to build public media URLs. */
  gateway: string | null;
  maxUploadBytes: number;
}

/**
 * Pinata credentials are server-only. The JWT is never sent to the browser and
 * never embedded in a NEXT_PUBLIC_ variable — uploads go through our own API
 * route, which authenticates the caller, validates the file, and forwards it.
 */
export function pinataConfig(): PinataConfig {
  const jwt = optional('PINATA_JWT');
  return {
    configured: jwt !== null,
    jwt,
    gateway: optional('PINATA_GATEWAY'),
    maxUploadBytes: optionalNumber('MEDIA_MAX_UPLOAD_BYTES', 25 * 1024 * 1024),
  };
}

/* -------------------------------------------------------------- dlocal -- */

export type DlocalEnvironment = 'sandbox' | 'production';

export interface DlocalConfig {
  configured: boolean;
  environment: DlocalEnvironment;
  /** Base URL for every payins call. Derived from `environment`, never set directly. */
  baseUrl: string;
  xLogin: string | null;
  transKey: string | null;
  secretKey: string | null;
  /** ISO 3166 country the payer is charged in. Nigeria only, for now. */
  country: string;
  currency: string;
}

/**
 * dLocal payin credentials.
 *
 * Variable names follow dLocal's own worked example on the signature page,
 * which reads `process.env.DLOCAL_X_LOGIN` and `process.env.DLOCAL_SECRET_KEY`
 * (see docs/dlocal-reference/archived-generate-signature.txt). Matching their
 * naming means an operator copying credentials out of the Merchant Dashboard
 * under Settings > Integration does not have to translate three labels.
 *
 * All three are server-only. None is exposed through a NEXT_PUBLIC_ variable,
 * and the eslint config boundary keeps this module out of client bundles — a
 * leaked secret key would let anyone forge both requests and webhooks, since
 * dLocal signs in both directions with the same key.
 *
 * The base URL is derived rather than configured. Hosts and credentials are
 * environment-paired: sandbox keys fail against production and vice versa, so
 * letting them be set independently only creates a way to point live
 * credentials at the sandbox and wonder why nothing settles.
 */
export function dlocalConfig(): DlocalConfig {
  const xLogin = optional('DLOCAL_X_LOGIN');
  const transKey = optional('DLOCAL_TRANS_KEY');
  const secretKey = optional('DLOCAL_SECRET_KEY');

  const raw = optional('DLOCAL_ENVIRONMENT') ?? (isProduction() ? 'production' : 'sandbox');
  if (raw !== 'sandbox' && raw !== 'production') {
    throw new ConfigError(`DLOCAL_ENVIRONMENT must be "sandbox" or "production", received "${raw}"`);
  }

  return {
    configured: xLogin !== null && transKey !== null && secretKey !== null,
    environment: raw,
    baseUrl: raw === 'production' ? 'https://api.dlocal.com' : 'https://sandbox.dlocal.com',
    xLogin,
    transKey,
    secretKey,
    country: 'NG',
    currency: 'NGN',
  };
}


/* -------------------------------------------------------------- Google auth -- */
export function googleOAuthConfig() {
  const clientId = optional('GOOGLE_CLIENT_ID');
  const clientSecret = optional('GOOGLE_CLIENT_SECRET');
  return { configured: clientId !== null && clientSecret !== null, clientId, clientSecret };
}

/* ------------------------------------------------------------- client -- */

/**
 * The only configuration the browser is allowed to see. Both values are public
 * by nature: the site's own origin, and the media gateway host that appears in
 * every image URL anyway.
 */
export const publicConfig = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? '',
  mediaGateway: process.env.NEXT_PUBLIC_MEDIA_GATEWAY ?? '',
} as const;

/* ------------------------------------------------------------ preflight -- */

export interface ConfigIssue {
  variable: string;
  message: string;
  severity: 'error' | 'warning';
}

/**
 * Check configuration without throwing, for the admin "system health" panel
 * and for a boot-time log line. Returns every problem rather than the first.
 */
function productionFlag(name: string): boolean {
  const raw = optional(name);
  return raw === 'true' || raw === '1' || raw === 'yes';
}

function productionDate(name: string): Date | null {
  const raw = optional(name);
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new ConfigError(`${name} must be an ISO date/time, received "${raw}"`);
  }
  return date;
}

/**
 * Operational attestations are intentionally explicit. The application cannot
 * prove that an operator restored a real production backup, completed a real
 * payment, or received an email in an external inbox. Production preflight
 * therefore requires those facts to be recorded after the corresponding
 * runbook step has actually happened.
 */
export function productionReadinessConfig() {
  return {
    legalApproved: productionFlag('LEGAL_POLICIES_APPROVED'),
    taxConfirmed: productionFlag('TAX_TREATMENT_CONFIRMED'),
    backupRestoreVerifiedAt: productionDate('BACKUP_RESTORE_VERIFIED_AT'),
    paymentSandboxVerifiedAt: productionDate('PAYMENT_SANDBOX_VERIFIED_AT'),
    paymentProductionVerifiedAt: productionDate('PAYMENT_PRODUCTION_VERIFIED_AT'),
    emailDeliveryVerifiedAt: productionDate('EMAIL_DELIVERY_VERIFIED_AT'),
    mediaUploadVerifiedAt: productionDate('MEDIA_UPLOAD_VERIFIED_AT'),
  };
}

export function inspectConfig(): ConfigIssue[] {
  const issues: ConfigIssue[] = [];

  const check = (variable: string, read: () => unknown, severity: 'error' | 'warning') => {
    try {
      read();
    } catch (error) {
      issues.push({ variable, message: (error as Error).message, severity });
    }
  };

  check('DATABASE_URL', databaseUrl, 'error');
  check('APP_URL', appConfig, 'error');
  check('SESSION_SECRET', sessionSecret, 'error');
  check('RECEIPT_TOKEN_SECRET', receiptTokenSecret, 'error');

  const email = emailConfig();
  if (email.fromMissing) {
    issues.push({
      variable: 'EMAIL_FROM',
      message:
        'An SMTP relay is set but EMAIL_FROM is not. Nothing will be sent: mail from an ' +
        'unverified domain is rejected or filed as spam, so the queue holds instead.',
      severity: 'error',
    });
  } else if (!email.configured) {
    issues.push({
      variable: 'SMTP_HOST',
      message: 'Email is not configured. Transactional email will queue unsent.',
      severity: 'warning',
    });
  }

  if (brandConfig().supportEmail === null) {
    issues.push({
      variable: 'SUPPORT_EMAIL',
      message:
        'No support address is set, so receipts, emails and the site footer omit the ' +
        'contact line. Customers have no documented way to reach the business.',
      severity: 'warning',
    });
  }

  let dlocal: DlocalConfig | null = null;
  try {
    dlocal = dlocalConfig();
  } catch (error) {
    issues.push({
      variable: 'DLOCAL_ENVIRONMENT',
      message: (error as Error).message,
      severity: 'error',
    });
  }

  if (dlocal && !dlocal.configured) {
    issues.push({
      variable: 'DLOCAL_X_LOGIN',
      message: 'dLocal is not configured. Online payment is unavailable at checkout.',
      severity: isProduction() ? 'error' : 'warning',
    });
  } else if (dlocal?.environment === 'sandbox' && isProduction()) {
    issues.push({
      variable: 'DLOCAL_ENVIRONMENT',
      message: 'Running in production against the dLocal sandbox. No real payment will settle.',
      severity: 'error',
    });
  }

  if (isProduction()) {
    let readiness: ReturnType<typeof productionReadinessConfig>;
    try {
      readiness = productionReadinessConfig();
    } catch (error) {
      issues.push({
        variable: 'PRODUCTION_ATTESTATION',
        message: (error as Error).message,
        severity: 'error',
      });
      readiness = {
        legalApproved: false,
        taxConfirmed: false,
        backupRestoreVerifiedAt: null,
        paymentSandboxVerifiedAt: null,
        paymentProductionVerifiedAt: null,
        emailDeliveryVerifiedAt: null,
        mediaUploadVerifiedAt: null,
      };
    }

    if (!email.configured) {
      issues.push({
        variable: 'SMTP_HOST/EMAIL_FROM',
        message: 'Production requires a configured transactional SMTP relay and verified From address.',
        severity: 'error',
      });
    }

    if (tasksConfig().secret === null) {
      issues.push({
        variable: 'CRON_SECRET',
        message: 'Production requires CRON_SECRET so expiry, refund reconciliation and email delivery can run remotely.',
        severity: 'error',
      });
    }

    if (brandConfig().supportEmail === null) {
      issues.push({
        variable: 'SUPPORT_EMAIL',
        message: 'Production requires a monitored customer-support email address.',
        severity: 'error',
      });
    }

    const configuredAppUrl = brandConfig().url;
    const publicAppUrl = optional('NEXT_PUBLIC_APP_URL')?.replace(/\\/+$/, '');
    if (!configuredAppUrl || publicAppUrl !== configuredAppUrl) {
      issues.push({
        variable: 'NEXT_PUBLIC_APP_URL',
        message: 'NEXT_PUBLIC_APP_URL must exactly match APP_URL.',
        severity: 'error',
      });
    }

    if (optional('DATABASE_SSL') !== 'require') {
      issues.push({
        variable: 'DATABASE_SSL',
        message: 'Production requires DATABASE_SSL=require for networked PostgreSQL.',
        severity: 'error',
      });
    }

    try {
      const taxPercent = commerceConfig().taxPercent;
      if (taxPercent < 0 || taxPercent > 100) {
        issues.push({
          variable: 'TAX_PERCENT',
          message: 'Tax rate must be between 0 and 100.',
          severity: 'error',
        });
      }
    } catch (error) {
      issues.push({
        variable: 'TAX_PERCENT',
        message: (error as Error).message,
        severity: 'error',
      });
    }

    if (!readiness.legalApproved) {
      issues.push({
        variable: 'LEGAL_POLICIES_APPROVED',
        message: 'Terms, privacy, returns, delivery and kitchen policies must be approved before production launch.',
        severity: 'error',
      });
    }

    if (!readiness.taxConfirmed) {
      issues.push({
        variable: 'TAX_TREATMENT_CONFIRMED',
        message: 'The merchant tax treatment must be confirmed before production launch.',
        severity: 'error',
      });
    }

    const attestations: Array<[string, Date | null, string]> = [
      ['BACKUP_RESTORE_VERIFIED_AT', readiness.backupRestoreVerifiedAt, 'A real production backup restore test is required.'],
      ['PAYMENT_SANDBOX_VERIFIED_AT', readiness.paymentSandboxVerifiedAt, 'A dLocal sandbox payment round-trip is required.'],
      ['PAYMENT_PRODUCTION_VERIFIED_AT', readiness.paymentProductionVerifiedAt, 'A low-value production payment and webhook round-trip is required.'],
      ['EMAIL_DELIVERY_VERIFIED_AT', readiness.emailDeliveryVerifiedAt, 'A real transactional email delivery test is required.'],
      ['MEDIA_UPLOAD_VERIFIED_AT', readiness.mediaUploadVerifiedAt, 'A real Pinata upload and retrieval test is required.'],
    ];

    for (const [variable, date, message] of attestations) {
      if (date === null) issues.push({ variable, message, severity: 'error' });
    else if (date.getTime() > Date.now()) issues.push({ variable, message: `${message} Recorded timestamp cannot be in the future.`, severity: 'error' });
    }
  }

  try {
    const pinata = pinataConfig();
    if (!pinata.configured) {
      issues.push({
        variable: 'PINATA_JWT',
        message: 'Pinata is not configured. Media upload is unavailable.',
        severity: isProduction() ? 'error' : 'warning',
      });
    } else if (!pinata.gateway) {
      issues.push({
        variable: 'PINATA_GATEWAY',
        message: 'No dedicated gateway set; public media URLs cannot be built.',
        severity: isProduction() ? 'error' : 'warning',
      });
    }
  } catch (error) {
    issues.push({
      variable: 'PINATA_JWT',
      message: (error as Error).message,
      severity: 'error',
    });
  }

  return issues;
}
