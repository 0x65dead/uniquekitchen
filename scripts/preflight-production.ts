import { inspectConfig, isProduction, dlocalConfig, pinataConfig, googleOAuthConfig } from '@/lib/config';
if (!isProduction()) { console.error('Run preflight with NODE_ENV=production.'); process.exit(2); }
const issues=inspectConfig();
for(const issue of issues) console.error(`[${issue.severity.toUpperCase()}] ${issue.variable}: ${issue.message}`);
if(issues.some(i=>i.severity==='error')) process.exit(1);
const d=dlocalConfig(); if(!d.configured||d.environment!=='production'){console.error('dLocal production credentials are required.');process.exit(1)}
const p=pinataConfig(); if(!p.configured||!p.gateway){console.error('Pinata JWT and dedicated gateway are required for production media.');process.exit(1)}
const app=process.env.APP_URL?.replace(/\/$/,''); const pub=process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/,''); if(!app||app!==pub){console.error('APP_URL and NEXT_PUBLIC_APP_URL must match exactly.');process.exit(1)}
if(process.env.DATABASE_SSL!=='require'){console.error('DATABASE_SSL=require is required for production unless Postgres is a local private socket.');process.exit(1)}
if(!process.env.CRON_SECRET) console.warn('[WARNING] CRON_SECRET is unset; schedule maintenance via local process instead.');
console.log(`Production preflight passed. Google OAuth: ${googleOAuthConfig().configured?'configured':'not configured'}`);
