import {
  inspectConfig,
  isProduction,
  dlocalConfig,
  pinataConfig,
  googleOAuthConfig,
  productionReadinessConfig,
} from '@/lib/config';

if (!isProduction()) {
  console.error('Run preflight with NODE_ENV=production.');
  process.exit(2);
}

const issues = inspectConfig();
for (const issue of issues) {
  console.error(`[${issue.severity.toUpperCase()}] ${issue.variable}: ${issue.message}`);
}

const dlocal = dlocalConfig();
if (!dlocal.configured || dlocal.environment !== 'production') {
  console.error('[ERROR] dLocal production credentials and DLOCAL_ENVIRONMENT=production are required.');
}
const pinata = pinataConfig();
if (!pinata.configured || !pinata.gateway) {
  console.error('[ERROR] Pinata JWT and dedicated gateway are required for production media.');
}

const app = process.env.APP_URL?.replace(/\/+$/, '');
const pub = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '');
if (!app || app !== pub) {
  console.error('[ERROR] APP_URL and NEXT_PUBLIC_APP_URL must match exactly.');
}
if (process.env.DATABASE_SSL !== 'require') {
  console.error('[ERROR] DATABASE_SSL=require is required for a networked production PostgreSQL deployment.');
}

const readiness = productionReadinessConfig();
console.log(`Readiness: legal=${readiness.legalApproved ? 'yes' : 'no'}, tax=${readiness.taxConfirmed ? 'yes' : 'no'}, backup=${readiness.backupRestoreVerifiedAt ? 'yes' : 'no'}, sandbox-payment=${readiness.paymentSandboxVerifiedAt ? 'yes' : 'no'}, production-payment=${readiness.paymentProductionVerifiedAt ? 'yes' : 'no'}, email=${readiness.emailDeliveryVerifiedAt ? 'yes' : 'no'}, media=${readiness.mediaUploadVerifiedAt ? 'yes' : 'no'}`);
console.log(`Google OAuth: ${googleOAuthConfig().configured ? 'configured' : 'not configured'}`);

if (issues.some((issue) => issue.severity === 'error')) {
  process.exit(1);
}

console.log('Production preflight passed.');
