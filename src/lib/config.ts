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
    supportPhone: (optional('SUPPORT_PHONE') ?? '07059518771') as string | null,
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
    tagline: optional('APP_TAGLINE') ?? 'Kitchen • Home • Living • More',
    /**
     * Null when unset, and every surface then omits the contact line rather
     * than printing an address nobody reads. An invented inbox is worse than
     * no inbox: it goes onto a PDF receipt a customer keeps, and their email
     * about a real order bounces or vanishes.
     */
    supportEmail: optional('SUPPORT_EMAIL'),
    supportPhone: (optional('SUPPORT_PHONE') ?? '07059518771') as string | null,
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

/* ----------------------------------------------------------------- sms -- */

export interface SmsConfig {
  configured: boolean;
  /** Termii API key. Server-only: it is never sent to the browser. */
  apiKey: string | null;
  /** Registered sender ID the login codes arrive from. */
  senderId: string | null;
}

/**
 * SMS and WhatsApp login codes, through Termii — a Nigerian provider that
 * bills in naira and speaks to both channels through one endpoint.
 *
 * Mirrors `emailConfig`'s honesty rule. When either value is unset the
 * provider is NOT configured: a code row is still recorded (with its
 * delivery status marked NOT_CONFIGURED and an owed-message row in the
 * notifications table), but no message is sent and nothing anywhere reports
 * one as sent. A customer in that state simply never receives a code, which
 * is visible and fixable, rather than receiving a fake success.
 */
export function smsConfig(): SmsConfig {
  const apiKey = optional('TERMII_API_KEY');
  const senderId = optional('TERMII_SENDER_ID');
  return {
    configured: apiKey !== null && senderId !== null,
    apiKey,
    senderId,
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

/* ----------------------------------------------------------- dLocal Go -- */

export interface DlocalGoConfig {
  configured: boolean;
  environment: DlocalEnvironment;
  /** Base URL for every Go call. Derived from `environment`, never set directly. */
  baseUrl: string;
  apiKey: string | null;
  secretKey: string | null;
  /**
   * Hosts a provider-returned `redirect_url` may point at.
   *
   * Always includes `dlocalgo.com` and its subdomains; `DLOCAL_GO_CHECKOUT_HOSTS`
   * appends to that list rather than replacing it. See `isGoCheckoutUrl`.
   */
  checkoutHosts: readonly string[];
  country: string;
  currency: string;
}

/**
 * dLocal **Go** credentials — a different product from the payins API above,
 * with a different host, a different authentication scheme and a different
 * notification signature. The two are deliberately kept apart: mixing their
 * credentials produces a 403 at best and a silently unsigned webhook at worst.
 *
 * Go authenticates with a single header, `Authorization: Bearer <key>:<secret>`,
 * and signs its notifications over `apiKey + rawBody`. Neither value is sent to
 * the browser, and the same eslint boundary that protects the payins secret
 * protects these.
 *
 * The base URL is derived from `environment` for the same reason it is for
 * payins: Go sandbox keys do not authenticate against the production host, so a
 * separately configurable URL would only create a way to point live credentials
 * at the sandbox. `DLOCAL_GO_ENVIRONMENT` defaults the same way
 * `DLOCAL_ENVIRONMENT` does — sandbox unless NODE_ENV is production — so a
 * production deployment that forgets it fails loudly against the production
 * host rather than quietly collecting nothing in the sandbox.
 */
export function dlocalGoConfig(): DlocalGoConfig {
  const apiKey = optional('DLOCAL_GO_API_KEY');
  const secretKey = optional('DLOCAL_GO_SECRET_KEY');

  const raw = optional('DLOCAL_GO_ENVIRONMENT') ?? (isProduction() ? 'production' : 'sandbox');
  if (raw !== 'sandbox' && raw !== 'production') {
    throw new ConfigError(
      `DLOCAL_GO_ENVIRONMENT must be "sandbox" or "production", received "${raw}"`,
    );
  }

  const extraHosts = (optional('DLOCAL_GO_CHECKOUT_HOSTS') ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host.length > 0);

  return {
    configured: apiKey !== null && secretKey !== null,
    environment: raw,
    baseUrl:
      raw === 'production' ? 'https://api.dlocalgo.com' : 'https://api-sbx.dlocalgo.com',
    apiKey,
    secretKey,
    checkoutHosts: extraHosts,
    country: 'NG',
    currency: 'NGN',
  };
}

/* ------------------------------------------------------ provider choice -- */

export const PAYMENT_PROVIDERS = ['dlocal', 'dlocal_go'] as const;

export type PaymentProviderId = (typeof PAYMENT_PROVIDERS)[number];

export const PAYMENT_PROVIDER_LABELS: Record<PaymentProviderId, string> = {
  dlocal: 'dLocal',
  dlocal_go: 'dLocal Go',
};

/** A label safe to render when the provider is unknown or unresolved. */
export function paymentProviderLabel(provider: PaymentProviderId | null): string {
  return provider === null ? 'the payment provider' : PAYMENT_PROVIDER_LABELS[provider];
}

/** How the provider was chosen, for the admin panel and for diagnostics. */
export type PaymentProviderSource = 'explicit' | 'inferred' | 'default';

interface PaymentProviderShared {
  source: PaymentProviderSource;
  environment: DlocalEnvironment;
  country: string;
  currency: string;
}

/**
 * Which provider this deployment pays through.
 *
 * A discriminated union so that a call site which has checked `configured`
 * gets a non-null `provider` from the typechecker rather than from a comment.
 */
export type PaymentProviderSelection =
  | (PaymentProviderShared & {
      configured: true;
      provider: PaymentProviderId;
      issue: null;
    })
  | (PaymentProviderShared & {
      configured: false;
      /** Null only when the configuration is ambiguous — see below. */
      provider: PaymentProviderId | null;
      issue: ConfigIssue;
    });

/**
 * Resolve the payment provider, explicitly and predictably.
 *
 * `PAYMENT_PROVIDER` is the control. It is read first and it is final: a
 * deployment that names a provider gets that provider, and if its credentials
 * are incomplete the answer is "not configured", never a quiet fall back to
 * the other one. Falling back would be the worst possible behaviour here —
 * credentials are environment- and product-paired, so a fallback either fails
 * authentication or, if both sets happen to be present, charges the customer
 * through a provider the operator did not choose and cannot reconcile.
 *
 * With `PAYMENT_PROVIDER` unset the selection is inferred, but only from an
 * unambiguous signal: credentials present for exactly one of the two products.
 * Note what is being inferred — *which product the operator was configuring*,
 * not whether it is usable. A deployment with `DLOCAL_GO_API_KEY` and no secret
 * key selects Go and then reports Go as misconfigured, naming the missing
 * variable. It does not silently become a standard-dLocal deployment.
 *
 * Credentials for both products with no explicit choice is the one case with no
 * safe answer, so it gets none: `provider` is null, `configured` is false, and
 * the issue says which variable to set. Guessing would mean money moving
 * through a provider nobody selected.
 */
export function paymentProviderConfig(): PaymentProviderSelection {
  const standard = dlocalConfig();
  const go = dlocalGoConfig();

  const standardPresent =
    standard.xLogin !== null || standard.transKey !== null || standard.secretKey !== null;
  const goPresent = go.apiKey !== null || go.secretKey !== null;

  const requested = optional('PAYMENT_PROVIDER')?.toLowerCase() ?? null;
  if (requested !== null && !PAYMENT_PROVIDERS.includes(requested as PaymentProviderId)) {
    throw new ConfigError(
      `PAYMENT_PROVIDER must be one of ${PAYMENT_PROVIDERS.join(' | ')}, received "${requested}"`,
    );
  }

  let provider: PaymentProviderId | null;
  let source: PaymentProviderSource;

  if (requested !== null) {
    provider = requested as PaymentProviderId;
    source = 'explicit';
  } else if (goPresent && !standardPresent) {
    provider = 'dlocal_go';
    source = 'inferred';
  } else if (standardPresent && !goPresent) {
    provider = 'dlocal';
    source = 'inferred';
  } else if (goPresent && standardPresent) {
    provider = null;
    source = 'default';
  } else {
    // Nothing is configured at all. The nominal provider keeps the "payments
    // are not configured" messaging concrete rather than abstract.
    provider = 'dlocal';
    source = 'default';
  }

  if (provider === null) {
    return {
      configured: false,
      provider: null,
      source,
      environment: go.environment,
      country: go.country,
      currency: go.currency,
      issue: {
        variable: 'PAYMENT_PROVIDER',
        message:
          'Credentials are present for both dLocal and dLocal Go, and no provider is selected. ' +
          'Set PAYMENT_PROVIDER=dlocal or PAYMENT_PROVIDER=dlocal_go — a payment will not be ' +
          'created through a provider that was not chosen.',
        severity: 'error',
      },
    };
  }

  const shared: PaymentProviderShared = {
    source,
    environment: provider === 'dlocal_go' ? go.environment : standard.environment,
    country: provider === 'dlocal_go' ? go.country : standard.country,
    currency: provider === 'dlocal_go' ? go.currency : standard.currency,
  };

  if (provider === 'dlocal_go') {
    if (go.configured) return { ...shared, configured: true, provider, issue: null };
    return {
      ...shared,
      configured: false,
      provider,
      issue: {
        variable: go.apiKey === null ? 'DLOCAL_GO_API_KEY' : 'DLOCAL_GO_SECRET_KEY',
        message:
          'dLocal Go is the selected payment provider but its credentials are incomplete. ' +
          'Set DLOCAL_GO_API_KEY and DLOCAL_GO_SECRET_KEY. Online payment is unavailable at ' +
          'checkout until they are set; nothing falls back to standard dLocal.',
        severity: isProduction() ? 'error' : 'warning',
      },
    };
  }

  if (standard.configured) return { ...shared, configured: true, provider, issue: null };
  return {
    ...shared,
    configured: false,
    provider,
    issue: {
      variable:
        standard.xLogin === null
          ? 'DLOCAL_X_LOGIN'
          : standard.transKey === null
            ? 'DLOCAL_TRANS_KEY'
            : 'DLOCAL_SECRET_KEY',
      message:
        'dLocal is not configured. Online payment is unavailable at checkout.',
      severity: isProduction() ? 'error' : 'warning',
    },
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

  // Payments are reported against the *selected* provider. Naming
  // DLOCAL_X_LOGIN on a deployment that pays through dLocal Go would send an
  // operator to set a variable this server never reads, while the real problem
  // — an unset PAYMENT_PROVIDER, or a missing Go secret — went unmentioned.
  let payments: PaymentProviderSelection | null = null;
  try {
    payments = paymentProviderConfig();
  } catch (error) {
    // Resolving the provider reads both products' configuration, so this throw
    // may be about `DLOCAL_GO_ENVIRONMENT` or `DLOCAL_ENVIRONMENT` rather than
    // about the selection itself. Every `ConfigError` in this module opens with
    // the name of the variable at fault ("NAME must be ..."), so the first word
    // is the right thing to file it under — sending an operator to the variable
    // that is actually wrong, rather than to the one that merely asked.
    const message = (error as Error).message;
    issues.push({
      variable: /^([A-Z][A-Z0-9_]+)\b/.exec(message)?.[1] ?? 'PAYMENT_PROVIDER',
      message,
      severity: 'error',
    });
  }

  if (payments !== null && !payments.configured) {
    issues.push(payments.issue);
  } else if (payments !== null && payments.environment === 'sandbox' && isProduction()) {
    issues.push({
      variable: payments.provider === 'dlocal_go' ? 'DLOCAL_GO_ENVIRONMENT' : 'DLOCAL_ENVIRONMENT',
      message: `Running in production against the ${paymentProviderLabel(payments.provider)} sandbox. No real payment will settle.`,
      severity: 'error',
    });
  }

  if (payments !== null && payments.configured && payments.source !== 'explicit') {
    issues.push({
      variable: 'PAYMENT_PROVIDER',
      message: `No provider is named, so ${paymentProviderLabel(payments.provider)} was inferred from the credentials present. Set PAYMENT_PROVIDER=${payments.provider} to make the choice explicit.`,
      severity: isProduction() ? 'error' : 'warning',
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
    const publicAppUrl = optional('NEXT_PUBLIC_APP_URL')?.replace(/\/+$/, '');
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
