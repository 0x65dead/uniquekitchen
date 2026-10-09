# Unique Kitchen production audit — 2026-10-09

## Verified findings

- Repository inspected through the linked GitHub identity `0x65dead`; access to `0x65dead/uniquekitchen` has admin and push permissions.
- Pull request #18 (`Marketplace complete bugfix 20261008`) is closed and was **not merged**. Its head branch is in `agentaegis/uniquekitchen`; this PR does not assume those unmerged changes exist on `main`.
- Production workflow run `37750822246` failed during `pnpm typecheck`; later steps (lint, unit tests, migrations, integration tests, build, E2E) were skipped.
- CI typecheck diagnostics reported `loading` as an unsupported JSX attribute on `video` in `src/app/admin/catalogue/ProductMediaManager.tsx` and `src/components/ProductGallery.tsx`. Current `main` source no longer contains a `loading` attribute on either video element, which means that CI log no longer exactly matches the currently inspected source. Re-run CI to establish the current compiler status.
- `package.json` and `pnpm-lock.yaml` are the declared package-manager source according to README, but `package-lock.json` also exists and declares a different Next.js dependency range (`^15.5.0` vs `^15.5.27`). Use pnpm consistently and consider removing or regenerating the npm lockfile to avoid contradictory install graphs.
- The production readiness guide says the merchant's production credentials, legal/policy copy, real catalogue/media, backup/restore testing, and real payment/email round-trips are deployment launch gates.

## Not established by this repository inspection

- No claim is made that Vercel deployment currently succeeds; deployment logs and Vercel project settings were not available in this GitHub connection.
- No full local dependency-backed build, test suite, dependency vulnerability scan, secret scan, or runtime payment verification was run in this inspection.
- No malicious code finding is asserted. A source-level security audit must inspect the relevant application/server files and run dedicated secret/dependency scanning before asserting a clean bill of health.

## Recommended gate order

1. Re-run the production workflow against the exact latest commit.
2. Fix every TypeScript and ESLint error before investigating any later failures.
3. Require unit and integration tests with a disposable PostgreSQL database.
4. Require a production build and browser checkout tests.
5. Run dependency and secret scanning; review alerts and lockfile provenance.
6. Verify Vercel build/runtime logs and environment variable names/values without exposing secrets.
7. Complete the business-owned production gates in `docs/PRODUCTION-READINESS.md` before accepting real orders.
