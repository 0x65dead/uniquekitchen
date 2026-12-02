# cPanel deployment package

Everything in this folder supports one thing: running Unique Kitchen on a
cPanel host as **two Node.js apps** — a frontend on the main domain and a
backend on an `api` subdomain — from two ZIP files.

**Start with the guides, not these files:**

| Guide | What it does |
| --- | --- |
| [docs/cpanel/README.md](../../docs/cpanel/README.md) | The map: what runs where, host requirements |
| [docs/cpanel/INSTALL.md](../../docs/cpanel/INSTALL.md) | Step-by-step install, following along in cPanel |
| [docs/cpanel/CONNECT.md](../../docs/cpanel/CONNECT.md) | How frontend, backend, database and the Android app connect; the full env-var table |
| [docs/cpanel/TROUBLESHOOTING.md](../../docs/cpanel/TROUBLESHOOTING.md) | The predictable failures and how to recognise each |

## Files here

| File | Purpose |
| --- | --- |
| `build-cpanel.sh` | Builds both apps and produces `dist-cpanel/uniquekitchen-frontend.zip` and `dist-cpanel/uniquekitchen-backend.zip`. Run it on a machine with the repo checked out and dependencies installed — **not** on the cPanel host. |
| `frontend.env.example` | The environment variables for Node.js App #1 (frontend). Secrets are deliberately absent. |
| `backend.env.example` | The environment variables for Node.js App #2 (backend). Every secret lives here. |
| `cron.cpanel.example` | The cPanel Cron Job entries for the scheduled tasks. |

## A note on Passenger and `.htaccess`

cPanel's "Setup Node.js App" (the CloudLinux Node.js Selector, running
under Phusion Passenger) **generates an `.htaccess` file in the app root**
that points Passenger at your startup file. Two rules follow:

1. **The startup file is `server.js`** — that is the file the standalone
   build puts at the root of each package. Enter exactly `server.js` as
   the "Application startup file" when you create each app.
2. **Do not overwrite, edit or delete the generated `.htaccess`.** If you
   extract a ZIP over an app root that already has one, keep the existing
   `.htaccess`. The ZIPs built by `build-cpanel.sh` deliberately do not
   contain one, so extracting them cannot clobber it — and if Passenger
   ever stops routing to the app after an upload, the fix is to open
   "Setup Node.js App", confirm the startup file still says `server.js`,
   and click **Restart**, not to write your own `.htaccess`.

Passenger also owns the port: the standalone `server.js` listens on the
`PORT` environment variable, which the Node selector sets. Do not set
`PORT` yourself in either app's environment.
