# Running Unique Kitchen on cPanel

This is the map for the cPanel deployment. If you are installing, go to
[INSTALL.md](./INSTALL.md) and follow it top to bottom. This page explains
what the pieces are; [CONNECT.md](./CONNECT.md) explains how they talk to
each other; [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) covers what goes
wrong.

## The shape of it

Unique Kitchen is **one** application deployed **twice**. The same code runs
in both places; a single build-time setting decides which job a copy does.

```
  customer ──▶ https://uniquekitchen.ng            (FRONTEND app)
                 pages, images, server actions
                 /api/* ── forwarded server-side ──┐
                                                    ▼
               https://api.uniquekitchen.ng        (BACKEND app)
                 /api/* — cart, checkout, media, webhooks, tasks
                 payment keys, Pinata, SMTP, Termii live here only
                                                    │
                                                    ▼
               PostgreSQL  (DATABASE_URL)
                 cPanel PostgreSQL, or external (Neon / Supabase)

  Android app ──▶ https://uniquekitchen.ng   (the frontend origin —
                 the app is pointed at the shop, never at the api host)
```

Why two copies instead of one? So the secrets — payment credentials, the
Pinata JWT, the mail password — exist in exactly one place, while the
public website runs somewhere that never holds them. The background is in
[docs/DEPLOYMENT-SPLIT.md](../DEPLOYMENT-SPLIT.md); nothing about the
application code changes for cPanel. Only the host does.

## What you download / build

Two ZIPs, produced by `deploy/cpanel/build-cpanel.sh` on a computer with
the repository checked out (not on the cPanel host):

| ZIP | Goes to | Becomes |
| --- | --- | --- |
| `uniquekitchen-frontend.zip` | Node.js App #1, main domain | The public website |
| `uniquekitchen-backend.zip` | Node.js App #2, `api` subdomain | The data plane: API, webhooks, tasks |

Each ZIP is a complete, self-contained Node.js application: a `server.js`
startup file and everything it needs beside it. **Neither ZIP needs
`npm install`.** Do not press "Run NPM Install" in cPanel — the packages
already contain a pruned `node_modules` built for exactly this code, and
replacing it can only break the match between the code and its libraries.

## The order to do things

1. Check your host meets the requirements below.
2. Create the database (or get an external connection string).
3. Upload and extract the **backend** ZIP, create Node.js App #2, set its
   environment variables, run the migrations.
4. Upload and extract the **frontend** ZIP, create Node.js App #1, set its
   environment variables.
5. Confirm SSL is active on both domains.
6. Add the Cron Jobs.
7. Point the outside world at the new home: Paystack webhook, Google
   sign-in redirect, Android app origin.

[INSTALL.md](./INSTALL.md) walks through every one of those, in order.

## Host requirements checklist

Your cPanel account must provide all of these. Check before you start —
most are visible on the cPanel home page or under **Setup Node.js App**.

- [ ] **Node.js 20 or newer** in **Setup Node.js App** (the CloudLinux
      Node.js Selector). The app's `package.json` requires Node ≥ 20.9;
      the migration and task scripts use Node's built-in TypeScript
      support, so pick the **newest** version offered (22+ if available).
- [ ] **Two Node.js apps** can be created (some shared plans allow only
      one — if yours does, this topology does not fit; run a single app
      with no `BACKEND_ORIGIN` instead, accepting that the one app then
      holds every secret, and skip the frontend/backend split in the
      guides).
- [ ] **One subdomain** (`api.`), creatable under **Subdomains**.
- [ ] **PostgreSQL**: either the host offers **PostgreSQL Databases** in
      cPanel, or you use an external PostgreSQL (Neon, Supabase) and only
      need its connection string. **MySQL will NOT work** — cPanel's
      MySQL/MariaDB is a different database and this application speaks
      PostgreSQL only. There is no setting that changes that.
- [ ] **SSL certificates** for both domains — **SSL/TLS Status** with
      AutoSSL, or Let's Encrypt if your host offers it. The shop must not
      run on plain HTTP: session cookies are marked Secure in production.
- [ ] **Terminal** access in cPanel (or SSH), for running the database
      migrations once per release.
- [ ] **Cron Jobs** (under Advanced) for the scheduled tasks.
- [ ] Enough disk space: each extracted app is roughly 250 MB, most of it
      its own `node_modules`.

## Names used in these guides

The guides use the real intended names. Replace them with yours if they
differ, everywhere, consistently:

| Thing | Example value |
| --- | --- |
| Main domain | `uniquekitchen.ng` |
| API subdomain | `api.uniquekitchen.ng` |
| Frontend app root | `~/uniquekitchen.ng` (a folder in your home directory) |
| Backend app root | `~/api.uniquekitchen.ng` |
| cPanel username | `USER` in command examples |
