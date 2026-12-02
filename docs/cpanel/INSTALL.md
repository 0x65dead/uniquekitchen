# Installing Unique Kitchen on cPanel, step by step

Follow this top to bottom. Every step names the exact cPanel screen. The
map and the requirements checklist are in [README.md](./README.md); if
something fails, see [TROUBLESHOOTING.md](./TROUBLESHOOTING.md).

You need the two ZIPs first. On a computer with the repository checked out
and dependencies installed:

```bash
BACKEND_ORIGIN=https://api.uniquekitchen.ng ./deploy/cpanel/build-cpanel.sh
```

That produces `dist-cpanel/uniquekitchen-frontend.zip` and
`dist-cpanel/uniquekitchen-backend.zip`. The `BACKEND_ORIGIN` value is the
**api subdomain of YOUR domain**, and it is baked into the frontend while
it builds — if you later change the api address, you rebuild and
re-upload the frontend ZIP. There is no setting on the server that changes
it afterwards.

---

## Step 1 — Create the subdomain

1. In cPanel, open **Subdomains** (under Domains).
2. Create the subdomain **`api`** on your main domain, so you get
   `api.uniquekitchen.ng`.
3. Note the document root cPanel suggests — you will not use it as the app
   root, but the subdomain must exist so the Node.js app can be attached
   to it in step 5.

## Step 2 — Create the database

The application needs **PostgreSQL**. MySQL will not work.

**Option A — your host offers PostgreSQL:**

1. Open **PostgreSQL Databases** (under Databases).
2. Create a database named `uniquekitchen`.
3. Create a user with a strong password, and add the user to the database
   with **ALL PRIVILEGES**.
4. Your connection string is:
   `postgresql://USER_DBUSER:PASSWORD@localhost:5432/USER_uniquekitchen`
   (cPanel prefixes database and user names with your account username —
   use the full prefixed names it shows you.)

**Option B — external PostgreSQL (Neon, Supabase, …):**

1. Create a project/database in that service and copy its connection
   string. It looks like
   `postgresql://user:password@host:5432/dbname?sslmode=require`.
2. For an external database you will also set `DATABASE_SSL=require` in
   both apps' environments (steps 5 and 8).

Keep the connection string somewhere safe. It is the `DATABASE_URL` both
apps will use — the frontend needs it too, because pages and server
actions read the database directly (explained in
[CONNECT.md](./CONNECT.md)).

## Step 3 — Upload and extract the backend

1. Open **File Manager**.
2. Go to your **home directory** (the top-level folder, above
   `public_html`). Turn on **Settings → Show Hidden Files** — the app
   contains a folder whose name starts with a dot, and you need to be able
   to see it later.
3. **Upload** `uniquekitchen-backend.zip` here.
4. Right-click the ZIP → **Extract** into a new folder named
   **`api.uniquekitchen.ng`**. When extraction finishes, that folder must
   contain `server.js` directly inside it (alongside `node_modules`,
   `public`, `db`, `scripts`, `src`). If you see a single `backend`
   folder instead, move its contents up one level — the app root is the
   folder that contains `server.js`.

## Step 4 — Save the backend's environment file

Still in **File Manager**, inside `api.uniquekitchen.ng`:

1. Create a new file named **`.env.local`**.
2. Edit it and paste the backend values: open
   `deploy/cpanel/backend.env.example` from the repository, copy it, and
   fill in every value (database, secrets, payment, email, Termii…).
   Generate the two signing secrets with the command in that file, and
   make sure `APP_URL` is the **main domain**
   (`https://uniquekitchen.ng`), not the api subdomain.
3. Save. This file holds every secret the business has — never share it,
   never commit it, and check in **File Manager** that the app root is not
   inside `public_html`.

(You can instead type the same variables into the Node.js app's
**Environment Variables** editor in step 5. The file is recommended because
the Terminal commands in step 7 read `.env.local` too, and the app panel
variables are not visible to a Terminal shell.)

## Step 5 — Create the backend Node.js app

1. Open **Setup Node.js App** → **Create Application**.
2. **Node.js version:** the newest available, 20 or higher (22+ preferred).
3. **Application mode:** Production.
4. **Application root:** `api.uniquekitchen.ng` (the folder from step 3).
5. **Application URL:** the `api` subdomain.
6. **Application startup file:** `server.js`
7. Create, then **Restart** the app once.
8. If you did not use `.env.local` in step 4, add the backend variables
   now via the app's **Environment Variables** section and Restart again.

Do not press **Run NPM Install**. The package is complete as uploaded.

## Step 6 — Check the backend answers

In a browser, visit:

```
https://api.uniquekitchen.ng/api/health
```

You should see `{"ok":true,"service":"uniquekitchen"}`. If you instead get
a 503 with `"ok":false`, the app is running but cannot reach the database
— check `DATABASE_URL` (and `DATABASE_SSL` for an external database), then
Restart. If you get a cPanel/Passenger error page, see
[TROUBLESHOOTING.md](./TROUBLESHOOTING.md).

## Step 7 — Run the database migrations

Once per release, after the backend is up:

1. Open **Terminal** (under Advanced) in cPanel.
2. Run, replacing `USER` with your cPanel username and `20` with the
   Node.js version you picked in step 5:

```bash
cd /home/USER/api.uniquekitchen.ng
source /home/USER/nodevenv/home/USER/api.uniquekitchen.ng/20/bin/activate
npm run db:migrate
```

(The `source` line enters the environment cPanel created for the app, so
the `node` and `npm` on your path are the app's version. The exact
`nodevenv` path is shown on the app's page in **Setup Node.js App** — copy
it from there if yours differs.)

3. The runner applies `db/migrations/*.sql` in order and records each in
   `schema_migrations`. Running it again is a no-op. There are no "down"
   migrations.

## Step 8 — Upload and create the frontend app

Repeat steps 3–5 for the frontend, with these differences:

1. Extract `uniquekitchen-frontend.zip` into a folder named
   **`uniquekitchen.ng`** in the home directory.
2. Its `.env.local` comes from `deploy/cpanel/frontend.env.example`:
   `APP_URL` and `NEXT_PUBLIC_APP_URL` are the main domain, `DATABASE_URL`
   is the **same** string as the backend's, and `SESSION_SECRET` /
   `RECEIPT_TOKEN_SECRET` are **byte-identical** to the backend's. It
   contains no payment, Pinata, SMTP or Termii secrets — that is
   deliberate.
3. In **Setup Node.js App**, create the app with root
   `uniquekitchen.ng`, URL = the main domain, startup file `server.js`.

## Step 9 — Check the whole shop

1. Visit `https://uniquekitchen.ng` — the shop should load.
2. Visit `https://uniquekitchen.ng/api/health`. This is the important one:
   the request arrives at the **frontend**, which forwards `/api/*` to the
   backend. `{"ok":true,...}` here proves the whole chain — frontend,
   forwarding, backend, database — in a single call.

## Step 10 — Turn on SSL

1. Open **SSL/TLS Status**, select both domains, and **Run AutoSSL** (or
   use Let's Encrypt if your host offers it there instead).
2. Wait until both domains show a valid certificate, then Restart both
   apps. The shop expects HTTPS: session cookies are Secure in
   production, and on plain HTTP customers would appear to sign in and
   immediately be signed out again.

## Step 11 — Add the Cron Jobs

1. Open **Cron Jobs** (under Advanced).
2. Open `deploy/cpanel/cron.cpanel.example` from the repository. It lists
   each job with the five schedule fields separated out, ready to copy
   into cPanel's form: the expiry sweep and the email drain every
   5 minutes, refund reconciliation every 10 minutes, and notes on the
   dLocal Go reconciliation command.
3. Replace the example `CRON_SECRET` in the commands with the real value
   from the backend's environment. Without a matching `CRON_SECRET`, the
   task endpoints refuse to run — by design.

There must be only **one** scheduler. If this shop previously ran on a
VPS or Vercel with timers/crons of its own, turn those off now.

## Step 12 — Point the outside world at the new home

These addresses are built from `APP_URL` — the **main domain** — and the
frontend forwards them to the backend, which holds the credentials that
verify them. Register them exactly like this:

1. **dLocal** (dashboard): the notification/webhook URL is sent with each
   payment as `{APP_URL}/api/webhooks/dlocal`, i.e.
   `https://uniquekitchen.ng/api/webhooks/dlocal`. There is no separate
   webhook field to set in the app; make sure the dLocal account's
   settings match and that `APP_URL` is correct in **both** apps.
2. **Google Cloud console** (sign-in): add the authorised redirect URI
   `https://uniquekitchen.ng/api/auth/google/callback`.
3. **Pinata**: nothing to re-point. Product images live on Pinata's
   gateway (`PINATA_GATEWAY` / `NEXT_PUBLIC_MEDIA_GATEWAY` in the
   environments); the domain change does not affect them. If the gateway
   variable is empty, images will not load — see Troubleshooting.
4. **Termii**: nothing to re-point. Login codes are sent by outbound API
   calls from the backend; Termii has no webhook into this app. The keys
   (`TERMII_API_KEY`, `TERMII_SENDER_ID`) live in the backend environment
   only.
5. **Android app**: rebuild it with `MOBILE_APP_ORIGIN` set to the main
   domain — see [CONNECT.md](./CONNECT.md). The app talks to the shop's
   public origin, never to the api subdomain directly.

## Step 13 — Before you call it live

Run through the production runbook,
[docs/PRODUCTION-LAUNCH-RUNBOOK.md](../PRODUCTION-LAUNCH-RUNBOOK.md), and
set the production attestation variables
(`LEGAL_POLICIES_APPROVED`, `PAYMENT_SANDBOX_VERIFIED_AT`, …) in **both**
apps' environments only as each real-world check is actually completed.
Production preflight runs on both deployments and compares them.
