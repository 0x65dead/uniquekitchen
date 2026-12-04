# Split deployment: backend on the VPS, frontend on Vercel

The application is one Next.js project and stays that way. Nothing under `src/`
moved, and no file there knows which host it is running on. The split is made
entirely by configuration: **one environment variable, `BACKEND_ORIGIN`,
decides whether a deployment owns the data plane or forwards it.**

```
                    ┌──────────────────────────── Vercel (frontend) ───┐
  browser  ───────▶ │ pages, server actions, static assets, next/image │
   one origin       │ /api/*  ──── rewrite (server-side) ──────────┐    │
                    └─────────────────────────────────────────────│────┘
                                                                  ▼
                    ┌──────────────────────────── VPS (backend) ───────┐
                    │ Caddy :443  ──▶  next start :3401                │
                    │   /api/* ─ Paystack webhook, media, cart, tasks    │
                    │ PostgreSQL :5432 (TLS)                           │
                    │ systemd timers ─ expiry, refunds, mail queue     │
                    └──────────────────────────────────────────────────┘
```

## Why a rewrite rather than a second origin

The frontend forwards `/api/*` through a Next.js rewrite, which is resolved
server-side. The browser therefore only ever talks to one origin, and three
problems never arise:

- **Cookies stay first-party.** The session cookie needs no `SameSite=None`,
  no `Domain=` widening, and no third-party-cookie exemption.
- **No CORS.** There is no preflight to configure and no `Access-Control-*`
  header to get wrong.
- **The CSP stays tight.** `src/middleware.ts` keeps `connect-src 'self'`
  instead of naming a second host.

The cost is one extra network hop for API calls. That is why only `/api/*` is
forwarded: pages are rendered by whichever deployment received the request.

## What lives where

| | VPS | Vercel |
|---|---|---|
| PostgreSQL | **owns it** | connects over TLS |
| `/api/*` — cart, media, search, webhook, tasks | **serves all of it** | forwards |
| Paystack webhook and refund reconciliation | **yes** | never |
| Pinata JWT, SMTP credentials, Paystack key, Google secret | **only here** | not set |
| Scheduled sweeps | systemd timers | no crons declared |
| Pages, layouts, CSS, fonts, `next/image` | (also able to) | **serves them** |
| Server actions | | **run here** |

### Server actions run on the frontend

A server action is posted to the page's own URL, not to `/api`, so Next.js
runs it in the deployment that served the page. Moving actions to the VPS
would mean rewriting them as API routes — a change to application code, which
this split deliberately does not make.

The consequence is the reason the frontend needs `DATABASE_URL`: cart updates,
sign-in, checkout and the admin forms all execute on Vercel and write to
PostgreSQL directly. Secrets that only the *backend* needs — payment keys, the
Pinata JWT, SMTP — stay on the VPS, because every action that uses them goes
through an `/api/*` route or a scheduled task.

## `BACKEND_ORIGIN` is read at build time

Next.js compiles `rewrites()` into `routes-manifest.json` during `next build`.
Setting `BACKEND_ORIGIN` only in the runtime environment does nothing — the
manifest is already written. On Vercel this is automatic, because project
environment variables are present during the build. Locally and on the VPS it
means: **change `BACKEND_ORIGIN`, rebuild.**

Verify what a build actually baked in:

```bash
python3 -c "import json;print(json.load(open('.next-prod/routes-manifest.json'))['rewrites'])"
```

The backend must show `beforeFiles: []`. A backend that forwarded `/api/*`
would forward to itself.

The rewrite is registered in `beforeFiles`, which matters: the frontend is
built from this same repository and therefore carries its own compiled copy of
every route under `src/app/api`. A rewrite in `afterFiles` would never fire,
and the frontend would answer with a handler that has no payment credentials,
no Pinata JWT and no mail transport behind it.

## VPS runbook

```bash
cd /root/unique/uniquekitchen-merged
git pull
./deploy/vps-backend-up.sh        # install, build, migrate, restart, health-check
```

The script is idempotent. It builds into `.next-prod`, installs the units from
`deploy/systemd/`, enables the three task timers when `CRON_SECRET` is set, and
fails loudly if `/api/health` does not answer.

| | |
|---|---|
| Service | `systemctl status uniquekitchen` |
| Logs | `journalctl -u uniquekitchen -f` |
| Timers | `systemctl list-timers 'uniquekitchen-*'` |
| Listens on | `127.0.0.1:3401`, TLS terminated by Caddy |
| Build output | `.next-prod` (pinned in the unit, so a stray `next build` cannot replace chunks a running server holds) |
| Environment | `.env.local` in the working directory, loaded by Next.js itself |

Caddy already proxies this host to `127.0.0.1:3401`. Only `/api/v1/*` and
`/health` are reserved by another application on the same vhost; this app uses
`/api/health`, so there is no collision.

### Do not run a second server in this checkout

A `next dev` or a stray `next start` sharing `.next/` with a build will tear
the generated type files mid-write and the next production build fails type
checking with a syntax error in `.next/dev/types/validator.ts`. If that
happens: `rm -rf .next/dev` and rebuild.

## Vercel runbook

```bash
cp .env.vercel.example .env.vercel     # fill it in
./deploy/vercel-frontend-up.sh         # link, push env, deploy --prod
```

Or connect the GitHub repository in the Vercel dashboard — which also gives
preview deployments per branch — and use `./deploy/vercel-frontend-up.sh
--env-only` for the environment.

`vercel.json` sets `framework`, pins the install command to pnpm (the
authoritative lockfile) and puts functions in `fra1`, the region nearest the
VPS — every page render makes at least one database round trip, so the
frontend wants to be close to the data, not to the customer.

**`vercel.json` deliberately declares no crons.** The VPS owns scheduling. Two
schedulers driving the same expiry sweep would race over the same order rows.

### Database access

Pages and server actions read PostgreSQL directly, so the frontend needs the
cluster. `deploy/enable-remote-postgres.sh` opens it:

- listens on the public interface;
- `pg_hba` gains a **`hostssl`** rule — TLS only, scram-authenticated, scoped
  to one role and one database. A plaintext attempt is refused, not downgraded;
- loopback rules, other roles and other databases are untouched.

This does expose port 5432 to the internet. The hardening path is to narrow the
rule to known egress addresses once you have static ones (Vercel Secure
Compute), which is one CIDR on one line:

```bash
ALLOW_CIDR=203.0.113.0/24 ./deploy/enable-remote-postgres.sh
```

`DATABASE_SSL_REJECT_UNAUTHORIZED=false` is set on Vercel because the cluster
presents a self-signed certificate that a Vercel function has no CA for. The
connection is still encrypted. Replace the certificate with a publicly-trusted
one and drop that variable to get full verification.

## Wiring the public origin

`APP_URL` and `NEXT_PUBLIC_APP_URL` must both equal **the public frontend
origin** — on *both* deployments. Production preflight compares them and
refuses a mismatch, and they are what receipt QR codes, email links, OAuth
redirect URIs and Paystack callback URLs are built from. Those must point at the
origin the customer's browser is using; the request then arrives at Vercel and
is forwarded to the VPS.

After the domain is final:

1. Set both variables on Vercel, redeploy.
2. Set both in `.env.local` on the VPS, then `systemctl restart uniquekitchen`.
3. Register `https://<origin>/api/auth/google/callback` as an authorised
   redirect URI in the Google console.
4. Set the webhook URL in the Paystack dashboard to `https://<origin>/api/webhooks/paystack`.

Both land on Vercel and are forwarded to the VPS, which holds the credentials
that verify them.

## Verification

```bash
# backend, on the VPS
curl -s http://127.0.0.1:3401/api/health
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:3401/api/tasks/send-emails   # 401 without the bearer token

# database, from anywhere
psql "postgresql://uniquekitchen:PASSWORD@vmi3483659.contaboserver.net:5432/uniquekitchen?sslmode=require" -c 'select 1'
psql "postgresql://uniquekitchen:PASSWORD@vmi3483659.contaboserver.net:5432/uniquekitchen?sslmode=disable" -c 'select 1'  # must fail

# frontend, once deployed: the API answer must come from the VPS
curl -s https://<frontend-origin>/api/health
```

## Rollback

The split is configuration, so backing it out is too. Remove `BACKEND_ORIGIN`
from the Vercel project and redeploy, and the frontend serves its own API
routes again — it needs the backend-only secrets to do so. To go back to a
single host entirely, point DNS at the VPS: it is a complete deployment on its
own and always has been.
