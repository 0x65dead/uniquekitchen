# Troubleshooting the cPanel deployment

Each entry is: what you see, what it means, what to do. The layout being
assumed is [README.md](./README.md); the wiring reference is
[CONNECT.md](./CONNECT.md).

## The frontend is answering `/api/*` itself

**Symptom.** The shop loads, but checkout says payments are not
configured, media upload is unavailable, email never sends — even though
every secret is set on the backend. Or: `https://uniquekitchen.ng/api/health`
answers even with the backend app stopped.

**Cause.** The frontend was built without `BACKEND_ORIGIN` (or with the
wrong one), so its compiled routes answer `/api/*` locally — with a
deployment that deliberately holds no payment credentials, no Pinata JWT
and no mail transport. The secrets are not missing; the requests are
going to the wrong app.

**Check.** Read the frontend's baked-in manifest (in the frontend app
root):

```bash
python3 -c "import json;print(json.load(open('.next-cpanel-frontend/routes-manifest.json'))['rewrites'])"
```

It must show a `beforeFiles` entry forwarding `/api/:path*` to
`https://api.uniquekitchen.ng`. `beforeFiles: []` means the build had no
`BACKEND_ORIGIN`. Also check the backend's manifest the same way
(`.next-cpanel-backend/routes-manifest.json`): it must show
`beforeFiles: []`. A backend with a rewrite forwards to itself.

**Fix.** There is no server-side setting — the value is compiled in.
Rebuild the frontend ZIP with the correct value and re-upload:

```bash
BACKEND_ORIGIN=https://api.uniquekitchen.ng ./deploy/cpanel/build-cpanel.sh
```

`build-cpanel.sh` verifies both manifests before zipping, so a package it
produced cannot have this fault; a package built any other way can.

## 502 Bad Gateway / Passenger error page

**Symptom.** A domain returns 502, or a Phusion Passenger error page,
while the other app works.

**Causes, in the order to check them.**

1. **Wrong startup file.** In **Setup Node.js App**, the app's
   *Application startup file* must be exactly `server.js`. Anything else
   (including a path like `dist/server.js`) and Passenger has nothing
   valid to run.
2. **Wrong app root.** The *Application root* must be the folder that
   directly contains `server.js`. If extraction left the files one level
   down (a `frontend` or `backend` folder inside the app root), move the
   contents up.
3. **Node.js version too old.** The app requires Node ≥ 20.9. In
   **Setup Node.js App**, switch the app to the newest version offered
   and Restart. (Below 20, `server.js` may not even parse; the migration
   and task scripts additionally rely on newer Node features.)
4. **The generated `.htaccess` was overwritten.** Passenger routes
   through an `.htaccess` that **Setup Node.js App** generates in the app
   root. If an upload replaced it, open the app in **Setup Node.js App**,
   confirm the startup file, and Restart — do not hand-write an
   `.htaccess`. The ZIPs do not contain one, so extracting them cannot
   cause this; extracting some other archive over the app root can.
5. **Environment so wrong the app refuses to start.** In production the
   app rejects placeholder signing secrets. Check the app's error log
   (in the app root, or via **Setup Node.js App**) for a message naming
   the variable, fix it in `.env.local`, Restart.

## `/api/health` returns 503 — database connection errors

**Symptom.** `{"ok":false,"service":"uniquekitchen"}` from `/api/health`,
or log lines about connection refused / timeout / TLS.

**Meaning.** The app is up; the database is not reachable *as configured*.
Work through:

1. **`DATABASE_URL` correctness.** Full prefixed names on cPanel
   PostgreSQL (`USER_dbname`, `USER_dbuser`), the right password, the
   right port (5432). A URL copied from the VPS or Vercel deployment
   points at the old cluster.
2. **TLS.** For an external Postgres (Neon, Supabase) set
   `DATABASE_SSL=require` in **both** apps. If the database presents a
   self-signed certificate, also set
   `DATABASE_SSL_REJECT_UNAUTHORIZED=false` — the connection stays
   encrypted; only verification is relaxed.
3. **The database is MySQL.** There is no fix by configuration: the
   application speaks PostgreSQL only. Use **PostgreSQL Databases** if
   the host offers it, or an external PostgreSQL (INSTALL.md step 2).
4. **Frontend healthy, backend not (or the reverse).** Both apps carry
   their own copy of `DATABASE_URL`. A value fixed in one app and not
   the other produces exactly this split behaviour — pages load (one
   app's DB works) while `/api/health` on the main domain fails
   (forwarded to the app whose DB does not).

## Customers sign in and are immediately signed out — cookies not sticking

**Symptom.** Login appears to succeed, the next page load shows a guest
again. Often only in production, not in testing.

**Causes.**

1. **Mixed HTTP/HTTPS.** Session cookies are `Secure` in production: a
   browser will not send them back over plain HTTP. If any part of the
   journey lands on `http://` (an old link, a redirect, SSL not yet
   active on one domain), the cookie vanishes. Finish INSTALL.md step 10
   (SSL on **both** domains) and make sure `APP_URL` /
   `NEXT_PUBLIC_APP_URL` start with `https://` in both apps.
2. **`SESSION_SECRET` differs between the apps.** A session minted by
   one deployment is rejected by the other. The two values must be
   byte-identical — compare them character for character, including
   trailing whitespace from a paste.
3. **Someone "fixed" the split with cookie settings.** Do not widen the
   cookie (`Domain=`, `SameSite=None`) to make this go away. The design
   keeps cookies first-party because `/api/*` is forwarded server-side;
   if cookies are crossing origins, the forwarding is broken — see the
   first entry in this file.

## Product images do not load

**Symptom.** Pages render, image areas are empty or show the "media is
not configured" state.

**Cause.** The media gateway is unset. `NEXT_PUBLIC_MEDIA_GATEWAY`
(same value in both apps, and `PINATA_GATEWAY` on the backend) tells the
site which Pinata gateway host builds image URLs and is allow-listed for
the image optimiser. Empty means "not configured" — deliberately: a
wildcard would let any host proxy images through the site. Set the three
variables and Restart both apps. Uploads failing while images display is
the neighbouring fault: `PINATA_JWT` missing on the **backend**.

## Cron Jobs are not running the tasks

**Symptom.** Unpaid orders never expire and stock stays reserved; queued
email is never retried; the admin panel shows the unsent queue growing.

**Checks.**

1. **`CRON_SECRET` matches.** The Cron Job commands send it as a bearer
   token; the backend compares it with its own `CRON_SECRET`. A mismatch
   gets a refusal, and an unset backend `CRON_SECRET` makes the task
   endpoints return 503 to everyone. (Deliberate: an unprotected expiry
   endpoint is a button a stranger can press to empty the order book.)
2. **The commands point at the api subdomain** (per
   `deploy/cpanel/cron.cpanel.example`), and that subdomain's SSL is
   valid — `curl -f` fails silently on a certificate error. Test a
   command by hand in **Terminal** and look at the output instead of the
   `>/dev/null` the cron version uses.
3. **Only one scheduler exists.** If the old VPS timers or Vercel crons
   are still on, the sweeps race. Turn the old ones off; keep exactly
   one.
4. **cPanel cron email.** Until it works, remove the output suppression
   on one job and let cPanel mail you its output — the error is usually
   in the first line.

## Payments take money but never confirm

**Symptom.** A customer pays at Paystack; the order stays unpaid.

**Cause.** Paystack sends the confirmation to the webhook URL set in
its dashboard, `{APP_URL}/api/webhooks/paystack`. If `APP_URL` is wrong in either app
(it must be the **main domain**, `https://uniquekitchen.ng`, in both), or
the frontend is not forwarding (first entry in this file), the webhook
never reaches the backend that can verify its signature. Check `APP_URL`
in both environments, then the forwarding, then that
`https://uniquekitchen.ng/api/webhooks/paystack` is publicly reachable.

## Google sign-in fails with a redirect error

The authorised redirect URI in the Google Cloud console must be exactly
`https://uniquekitchen.ng/api/auth/google/callback` — main domain, https,
no trailing slash. A URI left over from the Vercel domain produces
Google's `redirect_uri_mismatch` and nothing in the app logs will explain
it better than Google's own error page does.

## "It worked before I re-uploaded"

Re-extracting a ZIP over a live app root replaces `server.js` and
`node_modules` but keeps your `.env.local` and the Passenger
`.htaccess` (the ZIPs contain neither) — that part is safe. What is not
safe is extracting into a *different* folder than the app root points
at: **Setup Node.js App** keeps serving the old folder. After any
re-upload: confirm the app root in **Setup Node.js App**, then **Restart**
the app — Passenger does not pick up new code without one.
