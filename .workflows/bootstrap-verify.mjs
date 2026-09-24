export const meta = {
  name: 'uk-bootstrap-verify',
  description: 'Verify dLocal + Pinata APIs from official sources and execute the first install/migrate/test of Unique Kitchen',
  phases: [
    { title: 'Recon', detail: 'inventory reference material on disk' },
    { title: 'Verify', detail: 'dLocal API facts, Pinata API facts, toolchain execution' },
    { title: 'Repair', detail: 'fix whatever the first real execution broke' },
    { title: 'Critic', detail: 'what is still unverified' },
  ],
}

const REPO = '/root/unique/uniquekitchen'

phase('Recon')
const recon = await agent(
  `Inventory the reference material supplied with this project. Do NOT modify anything.

Working roots to inspect: /root/unique (parent), ${REPO} (the app), /tmp/docx (a previously unzipped .docx).

Do all of this:
1. Recursively list /root/unique EXCLUDING ${REPO}/node_modules and ${REPO}/.next. Report every file with size: PDFs, .docx, screenshots (png/jpg/webp), .txt, .md, anything else.
2. For /tmp/docx: confirm whether word/document.xml exists and its byte size.
3. Report whether ${REPO}/node_modules exists, whether package-lock.json exists, and whether .env.local exists.
4. List ${REPO}/docs/dlocal-reference/ contents if present.
5. Read ${REPO}/docs/ASSESSMENT.md and summarise in <=10 lines what dLocal facts it already records as VERIFIED.

Return the inventory as structured data. Be exhaustive on file paths — later agents depend on knowing exactly what source material exists.`,
  {
    label: 'recon:reference-material',
    phase: 'Recon',
    schema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string' },
              bytes: { type: 'number' },
              kind: { type: 'string', description: 'pdf | docx | image | text | markdown | code | other' },
            },
            required: ['path', 'kind'],
          },
        },
        docxDocumentXmlPath: { type: 'string' },
        docxDocumentXmlBytes: { type: 'number' },
        nodeModulesPresent: { type: 'boolean' },
        lockfilePresent: { type: 'boolean' },
        envLocalPresent: { type: 'boolean' },
        dlocalReferenceDirContents: { type: 'array', items: { type: 'string' } },
        assessmentVerifiedDlocalFacts: { type: 'array', items: { type: 'string' } },
        notes: { type: 'string' },
      },
      required: ['files', 'nodeModulesPresent', 'lockfilePresent'],
    },
  },
)

log(`Recon: ${recon && recon.files ? recon.files.length : 0} reference files found; node_modules=${recon ? recon.nodeModulesPresent : '?'}`)

const inventoryForPrompt = recon && recon.files
  ? recon.files.map(f => `${f.path} (${f.kind}${f.bytes ? ', ' + f.bytes + ' bytes' : ''})`).join('\n')
  : '(recon failed — discover the files yourself)'

phase('Verify')

const DLOCAL_SCHEMA = {
  type: 'object',
  properties: {
    sourcesActuallyRead: { type: 'array', items: { type: 'string' }, description: 'exact file paths or URLs successfully read' },
    sourcesBlocked: { type: 'array', items: { type: 'string' } },
    docxExtractedTo: { type: 'string' },
    verified: {
      type: 'object',
      properties: {
        sandboxBaseUrl: { type: 'string' },
        productionBaseUrl: { type: 'string' },
        authScheme: { type: 'string', description: 'exact header names and how each value is built' },
        signatureAlgorithm: { type: 'string' },
        signatureStringToSign: { type: 'string', description: 'the exact concatenation that is HMACed' },
        dateHeaderFormat: { type: 'string' },
        endpoints: {
          type: 'array',
          items: {
            type: 'object',
            properties: { purpose: { type: 'string' }, method: { type: 'string' }, path: { type: 'string' } },
            required: ['purpose', 'method', 'path'],
          },
        },
        createPaymentRequestFields: { type: 'array', items: { type: 'string' } },
        createPaymentResponseFields: { type: 'array', items: { type: 'string' } },
        bankTransferResponseFields: { type: 'array', items: { type: 'string' } },
        webhookNotificationPayloadFields: { type: 'array', items: { type: 'string' } },
        webhookSignatureVerification: { type: 'string' },
        paymentStatuses: { type: 'array', items: { type: 'string' } },
        paymentStatusCodes: { type: 'array', items: { type: 'string' } },
        idempotencyBehaviour: { type: 'string' },
        refundFlow: { type: 'string' },
        recommendedEnvVarNames: { type: 'array', items: { type: 'string' } },
      },
    },
    stillUnverified: { type: 'array', items: { type: 'string' } },
    reportPath: { type: 'string' },
    verbatimQuotesFile: { type: 'string' },
  },
  required: ['sourcesActuallyRead', 'verified', 'stillUnverified', 'reportPath'],
}

const PINATA_SCHEMA = {
  type: 'object',
  properties: {
    sourcesActuallyRead: { type: 'array', items: { type: 'string' } },
    sourcesBlocked: { type: 'array', items: { type: 'string' } },
    verified: {
      type: 'object',
      properties: {
        publicUploadEndpoint: { type: 'string' },
        privateUploadEndpoint: { type: 'string' },
        authHeader: { type: 'string' },
        requestFormat: { type: 'string' },
        responseFields: { type: 'array', items: { type: 'string' } },
        publicGatewayUrlPattern: { type: 'string' },
        privateAccessMechanism: { type: 'string', description: 'how a private file is served — signed URL endpoint and its exact shape' },
        resumableUploadMechanism: { type: 'string' },
        sizeThresholdForResumable: { type: 'string' },
        deleteUnpinMechanism: { type: 'string' },
        listFilesEndpoint: { type: 'string' },
        envVarNames: { type: 'array', items: { type: 'string' } },
        deprecatedApisToAvoid: { type: 'array', items: { type: 'string' } },
      },
    },
    stillUnverified: { type: 'array', items: { type: 'string' } },
    reportPath: { type: 'string' },
  },
  required: ['sourcesActuallyRead', 'verified', 'stillUnverified', 'reportPath'],
}

const BOOTSTRAP_SCHEMA = {
  type: 'object',
  properties: {
    npmInstall: { type: 'object', properties: { ok: { type: 'boolean' }, detail: { type: 'string' } }, required: ['ok', 'detail'] },
    databaseProvisioned: { type: 'object', properties: { ok: { type: 'boolean' }, detail: { type: 'string' }, connectionString: { type: 'string' } }, required: ['ok', 'detail'] },
    migrations: { type: 'object', properties: { ok: { type: 'boolean' }, detail: { type: 'string' } }, required: ['ok', 'detail'] },
    unitTests: { type: 'object', properties: { ok: { type: 'boolean' }, passed: { type: 'number' }, failed: { type: 'number' }, detail: { type: 'string' } }, required: ['ok', 'detail'] },
    typecheck: { type: 'object', properties: { ok: { type: 'boolean' }, detail: { type: 'string' } }, required: ['ok', 'detail'] },
    lint: { type: 'object', properties: { ok: { type: 'boolean' }, detail: { type: 'string' } }, required: ['ok', 'detail'] },
    orderNumberLiveProof: { type: 'string', description: 'actual order numbers returned by allocate_order_number() against the live database' },
    concurrencyProof: { type: 'string', description: 'result of the live concurrent-allocation experiment' },
    filesChanged: { type: 'array', items: { type: 'string' } },
    remainingFailures: { type: 'array', items: { type: 'string' } },
  },
  required: ['npmInstall', 'migrations', 'unitTests', 'typecheck', 'lint', 'remainingFailures'],
}

const verifications = await parallel([
  () => agent(
    `You are verifying dLocal's payment API against the ACTUAL official/supplied documentation. This is a hard requirement: the project owner wrote "NEVER INVENT DLOCAL API DETAILS" and "Do not invent APIs, SDK methods, payment parameters, database fields, environment variables, provider behavior, or framework capabilities."

Reference material present on disk:
${inventoryForPrompt}

Previously unzipped: /tmp/docx/word/document.xml (a Word doc supplied by the project owner — likely the dLocal integration guide).

YOUR JOB — in this order:

STEP 1. Extract /tmp/docx/word/document.xml to plain text at /root/unique/dlocal/docx-extracted.txt (mkdir -p the directory). Use python3 with a regex over <w:p>...</w:p> paragraphs pulling <w:t> runs and html.unescape-ing them, one line per paragraph. Also extract tables: <w:tbl> rows (<w:tr>) and cells (<w:tc>) matter enormously here because API field tables are usually tables — emit table rows as pipe-separated lines so nothing is lost. If document.xml is missing, find the original .docx anywhere under /root/unique and unzip it to /tmp/docx yourself.

STEP 2. Read every PDF in the inventory that could be dLocal documentation, using the Read tool with the pages parameter (max 20 pages per call — iterate through the whole document, do not stop at page 20). Read ALL of them.

STEP 3. Try the network as a cross-check. https://docs.dlocal.com returned HTTP 403 to curl previously (bot wall titled "Hello there, human!"). Try, in order, and report which worked:
   - curl -sS https://docs.dlocal.com/llms.txt  (the project owner explicitly pointed at this file)
   - curl -sS https://docs.dlocal.com/llms-full.txt
   - the WebFetch tool on https://docs.dlocal.com/llms.txt and on specific doc pages (WebFetch may succeed where curl is WAF-blocked)
   - WebSearch for the specific facts, then WebFetch the result URLs
   - curl with a browser User-Agent, and to any api.dlocal.com / sandbox.dlocal.com openapi/swagger JSON
   Try genuinely hard here; multiple angles.

STEP 4. From what you ACTUALLY READ, extract these facts and nothing invented:
   - sandbox and production base URLs
   - authentication: exact HTTP header names (e.g. is it X-Date / X-Login / X-Trans-Key / Authorization: V2-HMAC-SHA256 ...) and exactly how each value is constructed
   - signature: algorithm, and the EXACT string that is signed (concatenation order of login + date + body, etc.)
   - date header format
   - endpoint paths: create payment, get payment, get payment status, refund, cancel, list payment methods, create/get order
   - create-payment request fields and response fields
   - bank-transfer specific response fields (virtual account number, bank name, expiry) — Nigeria method IO
   - webhook/notification payload fields, and EXACTLY how to verify a webhook signature server-side
   - the full set of payment status values and status codes
   - idempotency behaviour
   - refund flow

STEP 5. Write two files:
   (a) /root/unique/uniquekitchen/docs/dlocal-reference/VERIFIED-API.md — only facts you read, each with a citation naming the source file/page/URL. A clearly separated section at the end titled "NOT VERIFIED — DO NOT IMPLEMENT ON GUESSWORK" listing what you could not confirm.
   (b) /root/unique/uniquekitchen/docs/dlocal-reference/VERBATIM-QUOTES.md — verbatim excerpts backing each claim, so a later reader can audit you.

RULES: Never write a fact you did not read. If a source contradicts another, record both and say which is more authoritative and why. Distinguish clearly between "dLocal Direct API" and "dLocal Go / Smart Fields / redirect checkout" if the docs cover several products — say which product each fact belongs to. Do not modify any application source code.`,
    { label: 'verify:dlocal-api', phase: 'Verify', schema: DLOCAL_SCHEMA, effort: 'xhigh' },
  ),

  () => agent(
    `You are verifying Pinata's CURRENT official API so a media layer can be built on facts, not memory. The project owner requires: "Verify current official Pinata docs; don't invent endpoints" and "Do NOT expose the Pinata JWT/API secret to the browser."

Context: Pinata has changed its API significantly over time — there is a legacy api.pinata.cloud/pinning/pinFileToIPFS world and a newer uploads.pinata.cloud / "Files API" world with public vs private buckets. Getting this wrong is exactly the failure mode to avoid. Determine what is CURRENT as of today, 2026-09-15.

Use WebFetch and WebSearch (and curl if it helps) against docs.pinata.cloud and pinata.cloud. Also check https://docs.pinata.cloud/llms.txt and llms-full.txt if they exist. Cross-check at least two independent pages per fact.

Establish, for the CURRENT API:
 - the upload endpoint(s) for PUBLIC files and for PRIVATE files, exact host + path + HTTP method
 - the auth header format (exact)
 - the request body format (multipart field names — is the file field "file"? what about "network", "name", "keyvalues"/metadata, "group_id")
 - the response JSON field names (cid, id, size, mime_type, ...)
 - how to build a browser-usable URL for a PUBLIC file from a dedicated gateway
 - how a PRIVATE file is served: the exact endpoint that creates a signed/temporary access URL, its parameters (expires, cid/url), and its response shape
 - resumable/TUS upload: does Pinata support it, at what endpoint, and above what file size is it required (the project owner said >100MB needs resumable — verify the real threshold)
 - unpin/delete mechanism
 - list-files endpoint and its filters
 - the canonical environment variable names Pinata's own docs use
 - which older endpoints are deprecated and must NOT be used

Write /root/unique/uniquekitchen/docs/PINATA-VERIFIED.md containing only verified facts, each with the URL it came from, plus a "NOT VERIFIED" section. Do not modify application source code.`,
    { label: 'verify:pinata-api', phase: 'Verify', schema: PINATA_SCHEMA, effort: 'high' },
  ),

  () => agent(
    `You are performing the FIRST real execution of the Unique Kitchen codebase. Nothing in it has ever been run: no npm install, no migration applied, no test executed. Your job is to make the toolchain actually work and report the truth about what passes.

Repo: ${REPO}

Environment facts already established: Node v22.23.2, npm at /usr/bin/npm, PostgreSQL 16.15 already running and accepting connections on /var/run/postgresql:5432, npm registry reachable, docker NOT installed. You are root.

DO ALL OF THIS, in order, and report exactly what happened:

1. \`cd ${REPO} && npm install\`. If a package version in package.json does not exist or conflicts, fix package.json to a real published version that satisfies the code, and say what you changed and why. Report the resulting install summary and any peer-dep warnings that matter.

2. Provision the database. Create a role and database matching the DATABASE_URL convention in .env.example (user uniquekitchen, db uniquekitchen). Use \`sudo -u postgres psql\` or \`su postgres -c\` — whichever works as root. Then create ${REPO}/.env.local from .env.example with: real DATABASE_URL, APP_URL=http://localhost:3000, NEXT_PUBLIC_APP_URL=http://localhost:3000, and freshly generated 48-byte base64url SESSION_SECRET and RECEIPT_TOKEN_SECRET (generate with node crypto — these are local dev secrets only). Leave SMTP_* and PINATA_* empty. Confirm .env.local is covered by .gitignore (create .gitignore if absent, and make sure it ignores .env*.local, node_modules, .next).

3. \`npm run db:migrate\`. If the SQL fails, FIX THE SQL in db/migrations/*.sql (these have never been applied, so editing them is correct — there is no deployed schema to diverge from). Iterate until both migrations apply cleanly. Report every SQL error you fixed.

4. Prove the order-number machinery works against the LIVE database — this is the project's single most important invariant. Run psql directly:
   - \`SELECT allocate_order_number('UK', '2026-09-14'::date);\` three times -> must return UK-14092026-1, UK-14092026-2, UK-14092026-3
   - \`SELECT allocate_order_number('UK', '2026-09-15'::date);\` -> must return UK-15092026-1 (new day resets)
   - \`SELECT allocate_order_number('KQ', '2026-09-14'::date);\` -> must return KQ-14092026-1 (independent prefix)
   - CONCURRENCY: launch at least 50 simultaneous allocations for one day from separate connections (e.g. \`seq 1 50 | xargs -P 50 -I{} psql ... -c "SELECT allocate_order_number('UK','2026-09-20'::date);"\`), collect the results, and prove there are ZERO duplicates and the set is exactly 1..50 with no gaps. Report the actual counts.
   - Verify the CHECK constraint rejects a bad order number: try inserting order_number 'UK-14092026-0' and confirm it is refused.
   Then clean up your test rows from order_daily_sequences so the sequences start fresh.

5. \`npm test\` (vitest unit tests, 7 files). Report pass/fail counts. If a test fails, determine whether the TEST or the CODE is wrong, fix the wrong one, and explain the reasoning. Do not weaken a test to make it pass — the tests encode the project owner's non-negotiable requirements.

6. \`npm run typecheck\`. Fix every error. Report what you fixed.

7. \`npm run lint\`. If eslint has no config file yet, create a minimal flat config (eslint.config.mjs) extending next/core-web-vitals appropriate to eslint 9 + Next 15, then fix real violations. Report what you fixed.

8. Do NOT run \`npm run build\` — there is no app/ directory yet, so it would fail for reasons that are not bugs. Say so rather than reporting a false failure.

RULES:
- Report failures honestly and in detail. Never claim something passed if it did not. Exact command output for anything that failed.
- Do not add fake data, stub functions, or placeholder implementations to make something pass.
- Do not commit anything to git. Do not create a git repo.
- Never write real credentials anywhere but .env.local.`,
    { label: 'bootstrap:install-migrate-test', phase: 'Verify', schema: BOOTSTRAP_SCHEMA, effort: 'xhigh' },
  ),
])

const dlocal = verifications[0]
const pinata = verifications[1]
const boot = verifications[2]

log(`dLocal: ${dlocal ? (dlocal.stillUnverified || []).length + ' facts still unverified' : 'agent failed'}`)
log(`Pinata: ${pinata ? (pinata.stillUnverified || []).length + ' facts still unverified' : 'agent failed'}`)
log(`Bootstrap: tests ok=${boot && boot.unitTests ? boot.unitTests.ok : '?'}, typecheck ok=${boot && boot.typecheck ? boot.typecheck.ok : '?'}, ${boot ? (boot.remainingFailures || []).length : '?'} remaining failures`)

phase('Repair')

let repair = null
const remaining = boot && boot.remainingFailures ? boot.remainingFailures.filter(Boolean) : []
if (remaining.length > 0) {
  repair = await agent(
    `The first execution of the Unique Kitchen codebase left these failures unresolved:

${remaining.map((r, i) => `${i + 1}. ${r}`).join('\n')}

Context from the bootstrap run:
- npm install: ${boot.npmInstall ? boot.npmInstall.detail : 'n/a'}
- migrations: ${boot.migrations ? boot.migrations.detail : 'n/a'}
- unit tests: ${boot.unitTests ? boot.unitTests.detail : 'n/a'}
- typecheck: ${boot.typecheck ? boot.typecheck.detail : 'n/a'}
- lint: ${boot.lint ? boot.lint.detail : 'n/a'}

Repo: ${REPO}

Fix every one of them properly. Then re-run, in ${REPO}: \`npm test\`, \`npm run typecheck\`, \`npm run lint\`, and re-apply migrations from a clean database if the schema changed (\`sudo -u postgres psql -c "DROP DATABASE uniquekitchen"\`, recreate, \`npm run db:migrate\`).

Never weaken a test or loosen a type to make something pass — the tests encode non-negotiable requirements (concurrency-safe UK-DDMMYYYY-N order numbers, server-authoritative pricing, no client-supplied payment state). If a test is genuinely wrong about the requirement, say so explicitly and justify it.

Report the final state of each command as run output, not as a claim.`,
    { label: 'repair:toolchain', phase: 'Repair', effort: 'xhigh',
      schema: {
        type: 'object',
        properties: {
          fixed: { type: 'array', items: { type: 'string' } },
          testCommandOutput: { type: 'string' },
          typecheckCommandOutput: { type: 'string' },
          lintCommandOutput: { type: 'string' },
          migrateCommandOutput: { type: 'string' },
          stillBroken: { type: 'array', items: { type: 'string' } },
        },
        required: ['fixed', 'stillBroken'],
      },
    },
  )
  log(`Repair: ${repair ? (repair.stillBroken || []).length + ' still broken' : 'agent failed'}`)
} else {
  log('Repair: nothing to fix — first execution was clean')
}

phase('Critic')

const critic = await agent(
  `You are the completeness critic for a verification pass on the Unique Kitchen project (${REPO}).

Three agents just ran. Here is what they reported:

=== dLOCAL API VERIFICATION ===
Sources actually read: ${dlocal ? JSON.stringify(dlocal.sourcesActuallyRead) : 'AGENT FAILED'}
Sources blocked: ${dlocal ? JSON.stringify(dlocal.sourcesBlocked || []) : 'n/a'}
Verified: ${dlocal ? JSON.stringify(dlocal.verified, null, 1) : 'n/a'}
Still unverified: ${dlocal ? JSON.stringify(dlocal.stillUnverified) : 'n/a'}

=== PINATA API VERIFICATION ===
Sources actually read: ${pinata ? JSON.stringify(pinata.sourcesActuallyRead) : 'AGENT FAILED'}
Verified: ${pinata ? JSON.stringify(pinata.verified, null, 1) : 'n/a'}
Still unverified: ${pinata ? JSON.stringify(pinata.stillUnverified) : 'n/a'}

=== TOOLCHAIN BOOTSTRAP ===
${boot ? JSON.stringify(boot, null, 1) : 'AGENT FAILED'}
${repair ? '\n=== REPAIR ===\n' + JSON.stringify(repair, null, 1) : ''}

YOUR JOB — be adversarial, and VERIFY ON DISK rather than trusting the reports:

1. Open the files they claim to have written (docs/dlocal-reference/VERIFIED-API.md, docs/dlocal-reference/VERBATIM-QUOTES.md, docs/PINATA-VERIFIED.md). Do they exist? Does every claimed fact carry a real citation? Flag ANY fact that looks like it came from model memory rather than a cited source — that is the single most dangerous failure mode here.
2. Re-run \`cd ${REPO} && npm test 2>&1 | tail -30\` and \`npm run typecheck 2>&1 | tail -30\` yourself. Do they actually pass? Report the real output.
3. Independently re-verify the order-number invariant against the live database with your own psql commands, including a concurrency burst. Report the actual returned values.
4. Check whether .env.local contains real secrets AND whether .gitignore protects it.
5. Say precisely which dLocal facts remain unknown, and for each: is it a HARD blocker for writing the payment client, or can the client be written with that part behind a documented interface?
6. Name any modality NOT yet tried for dLocal verification (a source file unread, a URL unfetched, an openapi spec, a public SDK on npm/GitHub whose source encodes the signature scheme — note that reading dLocal's own published SDK source is a legitimate primary source).

Return a blunt assessment. Do not be reassuring.`,
  { label: 'critic:completeness', phase: 'Critic', effort: 'xhigh',
    schema: {
      type: 'object',
      properties: {
        docsExistAndAreCited: { type: 'boolean' },
        suspectedUncitedFacts: { type: 'array', items: { type: 'string' } },
        testsActuallyPass: { type: 'boolean' },
        testOutput: { type: 'string' },
        typecheckActuallyPasses: { type: 'boolean' },
        orderNumberInvariantHolds: { type: 'boolean' },
        orderNumberEvidence: { type: 'string' },
        secretsSafe: { type: 'boolean' },
        hardBlockersForPaymentClient: { type: 'array', items: { type: 'string' } },
        softGapsForPaymentClient: { type: 'array', items: { type: 'string' } },
        untriedVerificationModalities: { type: 'array', items: { type: 'string' } },
        bluntAssessment: { type: 'string' },
      },
      required: ['testsActuallyPass', 'orderNumberInvariantHolds', 'hardBlockersForPaymentClient', 'untriedVerificationModalities', 'bluntAssessment'],
    },
  },
)

return {
  recon: recon,
  dlocal: dlocal,
  pinata: pinata,
  bootstrap: boot,
  repair: repair,
  critic: critic,
}
