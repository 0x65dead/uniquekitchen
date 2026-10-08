import {
  inspectConfig,
  isProduction,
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

try {
  const readiness = productionReadinessConfig();
  console.log(
    `Readiness: legal=${readiness.legalApproved ? 'yes' : 'no'}, ` +
      `tax=${readiness.taxConfirmed ? 'yes' : 'no'}, ` +
      `backup=${readiness.backupRestoreVerifiedAt ? 'yes' : 'no'}, ` +
      `sandbox-payment=${readiness.paymentSandboxVerifiedAt ? 'yes' : 'no'}, ` +
      `production-payment=${readiness.paymentProductionVerifiedAt ? 'yes' : 'no'}, ` +
      `email=${readiness.emailDeliveryVerifiedAt ? 'yes' : 'no'}, ` +
      `media=${readiness.mediaUploadVerifiedAt ? 'yes' : 'no'}`,
  );
} catch {
  console.log('Readiness: invalid or incomplete attestation values');
}

console.log(`Google OAuth: ${googleOAuthConfig().configured ? 'configured' : 'not configured'}`);

if (issues.some((issue) => issue.severity === 'error')) {
  process.exit(1);
}

console.log('Production preflight passed.');