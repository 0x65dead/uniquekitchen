# How everything connects

The cPanel topology from [README.md](./README.md), in detail: which piece
talks to which, over what, and which environment variable makes it happen.
The background design document is
[docs/DEPLOYMENT-SPLIT.md](../DEPLOYMENT-SPLIT.md); the reference for what
each variable does when absent is [docs/ENVIRONMENT.md](../ENVIRONMENT.md).

## The three connections that matter

### 1. Browser → frontend → backend (the `/api/*` forwarding)

The browser only ever talks to the main domain. The frontend deployment
forwards every `/api/*` request to the backend **server-side**, using a
Next.js rewrite:

- **Cookies stay first-party.** The session cookie is set by whichever app
  answered, on the main domain, with no `SameSite=None`, no `Domain=`
  widening and no third-party-cookie problem — because as far as the
  browser knows, there is only one origin.
- **No CORS.** No preflight, no `Access-Control-*` headers to configure.
- **The CSP stays tight.** The site's Content-Security-Policy keeps
  `connect-src 'self'`.

Only `/api/*` is forwarded. Pages and server actions run on the frontend.

### 2. Both apps → PostgreSQL

Both apps connect to the **same** PostgreSQL database with the **same**
`DATABASE_URL`. The frontend needing the database surprises people, so:
server actions are posted to the page's own URL and run on the deployment
that served the page — they are not `/api` calls. Cart updates, sign-in,
checkout and the admin forms are server actions, so they execute on the
frontend and write to PostgreSQL directly.

What the frontend never holds is the *secrets*: every action that needs
payment keys, the Pinata JWT or the mail transport goes through an
`/api/*` route or a scheduled task, and those run on the backend.

### 3. Backend → the outside world

Payments (dLocal), media (Pinata), email (SMTP) and login codes (Termii)
are all called **from the backend only**, with credentials that exist only
in the backend's environment.

## `BACKEND_ORIGIN` — the one build-time variable

`BACKEND_ORIGIN=https://api.uniquekitchen.ng` is what makes a build a
frontend. Two facts about it cause most of the confusion, so both are
stated plainly:

1. **It is read at build time, not at runtime.** Next.js compiles
   `rewrites()` into `routes-manifest.json` during the build. The value is
   baked into the frontend ZIP by `deploy/cpanel/build-cpanel.sh`, which
   refuses to build without it.
2. **Changing it means rebuilding the frontend.** Edit nothing on the
   server; re-run the build script with the new value, re-upload the
   frontend ZIP, Restart the frontend app.

The copy of `BACKEND_ORIGIN` in `frontend.env.example` documents what was
baked in. Changing it in the app's environment at runtime does nothing —
the manifest is already written.

To check what a built frontend actually forwards to, read its
`routes-manifest.json` (in the app root, inside the folder named
`.next-cpanel-frontend`):

```bash
python3 -c "import json;print(json.load(open('.next-cpanel-frontend/routes-manifest.json'))['rewrites'])"
```

The frontend must show a `beforeFiles` rewrite of `/api/:path*` to the
backend origin. The backend must show `beforeFiles: []` — a backend that
forwarded `/api/*` would forward to itself.

## Environment variable table

"Frontend?" / "Backend?" say where each variable belongs in the cPanel
topology. The starting files are `deploy/cpanel/frontend.env.example` and
`deploy/cpanel/backend.env.example`; the full behavioural reference is
[docs/ENVIRONMENT.md](../ENVIRONMENT.md).

| Variable | Frontend? | Backend? | What breaks without it |
| --- | --- | --- | --- |
| `BACKEND_ORIGIN` | **build-time** | never | Frontend serves its own `/api/*` with no secrets behind it — payments, media, mail all report unconfigured. On the backend: it forwards to itself and `/api/*` loops. |
| `APP_URL` | yes | yes (same value) | Required. Receipt QR codes, email links, OAuth redirects and dLocal return/notification URLs are built from it. Preflight refuses a mismatch with `NEXT_PUBLIC_APP_URL`. Must be the **main domain** in both. |
| `NEXT_PUBLIC_APP_URL` | yes | yes (same value) | Same as `APP_URL` — it is the browser-visible copy of the same origin. |
| `DATABASE_URL` | yes | yes (same value) | Required in both. No catalogue, no orders, `/api/health` returns 503. |
| `DATABASE_SSL` | yes | yes | External/managed Postgres (Neon, Supabase) refuses or mishandles the connection; set `require`. |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | yes | yes | With a self-signed DB certificate and this left `true`, connections fail verification. Set `false` only for a cert you control. |
| `DATABASE_POOL_MAX` | yes (5) | yes (10) | Defaults apply (10). On small shared hosts, lower values avoid exhausting the database's connection limit. |
| `SESSION_SECRET` | yes | yes — **identical** | Required. A session minted on one app is rejected by the other if these differ; rotating it signs everyone out. |
| `RECEIPT_TOKEN_SECRET` | yes | yes — **identical** | Required. Receipt QR verification tokens differ between apps and receipts stop verifying. |
| `MEDIA_SIGNING_SECRET` | no | yes | Falls back to `SESSION_SECRET` on the backend. |
| `NEXT_PUBLIC_MEDIA_GATEWAY` | yes | yes (same value) | `next/image` refuses remote product images; the site shows its "media not configured" state. |
| `PINATA_JWT` | **no** | yes | Media upload unavailable on the backend (existing images still render). Never put this on the frontend. |
| `PINATA_GATEWAY` | no | yes | Public media URLs cannot be built server-side. |
| `MEDIA_MAX_UPLOAD_BYTES` | no | yes | Default 25 MB applies. |
| `PAYMENT_PROVIDER` | no | yes | Provider is inferred from credentials; both products configured with no choice named → payments unavailable. |
| `DLOCAL_X_LOGIN` / `DLOCAL_TRANS_KEY` / `DLOCAL_SECRET_KEY` | **no** | yes | dLocal payins not configured: no online payment method at checkout (orders still created). |
| `DLOCAL_ENVIRONMENT` | no | yes | Defaults to sandbox — **no real money settles**. Production preflight errors if this is `sandbox` in production. |
| `DLOCAL_GO_API_KEY` / `DLOCAL_GO_SECRET_KEY` | **no** | yes | dLocal Go not configured, as above. |
| `DLOCAL_GO_ENVIRONMENT` | no | yes | Defaults to sandbox (or production when `NODE_ENV=production`). |
| `DLOCAL_GO_CHECKOUT_HOSTS` | no | yes | Only `dlocalgo.com` hosts are accepted as payment redirect targets. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASSWORD` | **no** | yes | Email not configured: messages queue as PENDING, nothing pretends to be sent. |
| `EMAIL_FROM` | no | yes | Required with `SMTP_HOST` — without it email counts as unconfigured and the queue holds (it is the SPF/DKIM domain). |
| `EMAIL_REPLY_TO` | no | yes | Replies go to `EMAIL_FROM`. |
| `TERMII_API_KEY` / `TERMII_SENDER_ID` | **no** | yes | SMS/WhatsApp login codes are recorded as NOT_CONFIGURED and nothing is sent. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | **no** | yes | Google sign-in unavailable. The callback is verified on the backend. |
| `CRON_SECRET` | no | yes | The HTTP task endpoints (`/api/tasks/*`) return 503 and the Cron Jobs cannot run the sweeps. |
| `APP_NAME` / `APP_TAGLINE` / `SUPPORT_EMAIL` / `SUPPORT_PHONE` | yes | yes (same values) | Defaults / omitted contact lines. |
| `TAX_PERCENT` / `TAX_LABEL` / `TAX_INCLUSIVE` | yes | yes (same values) | Tax defaults to 0 — deliberate; see ENVIRONMENT.md before setting a rate. |
| `UNPAID_ORDER_TTL_HOURS` / `CART_TTL_DAYS` | — | yes | Defaults 24 h / 30 days apply. |
| Production attestations (`LEGAL_POLICIES_APPROVED`, `TAX_TREATMENT_CONFIRMED`, `*_VERIFIED_AT`) | yes | yes | Preflight on **both** deployments checks them; set each only after the real-world step it records. |

## Public URLs to register elsewhere

All of these are on the **main domain**, because that is `APP_URL`. They
arrive at the frontend and are forwarded to the backend, which holds the
credentials that verify them.

| Where | URL | Notes |
| --- | --- | --- |
| dLocal | `https://uniquekitchen.ng/api/webhooks/dlocal` | Sent per payment as `notification_url`, built from `APP_URL`. One route serves both dLocal products. Must be publicly reachable or payments take money and never confirm. |
| Google Cloud | `https://uniquekitchen.ng/api/auth/google/callback` | The authorised redirect URI for the OAuth client whose secret lives on the backend. |
| Pinata | — | No URL of ours is registered with Pinata; the gateway host is configuration, not a callback. |
| Termii | — | No webhook. Codes are requested and verified through our own API; Termii is only called outbound, from the backend. |

## The Android app

The app does **not** have an "API base URL" pointing at the backend. It is
configured with a single **storefront origin**:

- Build-time variable `MOBILE_APP_ORIGIN` (see `.env.android.example`),
  falling back to `uk.storefrontOrigin` in `app-android/gradle.properties`.
- Set it to the **frontend origin**: `https://uniquekitchen.ng`. It must be
  `https`.
- That one value becomes the WebView start URL, the App Links host in the
  manifest, and the origin the app refuses to navigate away from.
- API calls the app makes go to the storefront origin and are forwarded to
  the backend exactly like a browser's — the app never learns the api
  subdomain exists.
- Because the value is baked into the APK, changing domains means
  **rebuilding and republishing the app** (`deploy/android-build.sh`),
  not editing a setting. Also regenerate the Digital Asset Links file for
  the new host (`deploy/android-assetlinks.sh`) so App Links keep working.

## Email and login codes

- **Email** is queued in the database by whichever app owes the message
  and drained only on the backend — by a post-response hook and by the
  `task:send-emails` Cron Job. SMTP credentials exist only on the backend.
  Without the cron job, a message the hook drops is never retried.
- **Termii** keys exist only on the backend. Requesting a login code hits
  `/api/*` (therefore the backend), which calls Termii outbound. Nothing
  about Termii is configured on the frontend.
