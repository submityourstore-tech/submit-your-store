# Cloudflare migration — submit-your-store

Phase 1 (2026-12-25): local code adaptation + build verification only.
**The site is NOT on Cloudflare yet.** Production stays on Vercel until the
test deployment is verified and DNS cutover is approved.

## Architecture chosen

- **OpenNext `@opennextjs/cloudflare` 1.21.2 on Cloudflare Workers**
  (not Pages). Wrangler 4.177. Next.js resolves to 15.5.31 from `^15.3.3`
  — required: adapter 1.21 needs Next ≥15.5.31 (Dec 2026 security floor),
  so do not pin Next back to 15.3.3. Cloudflare now pushes vinext for new
  Next apps and Workers Builds auto-config defaults to it; committed
  `wrangler.jsonc` + explicit OpenNext build/deploy commands prevent
  auto-config from hijacking this existing auth-heavy app.
- `wrangler.jsonc`: worker name `submit-your-store`, main
  `.open-next/worker.js`, `compatibility_date: 2026-12-17`,
  flags `nodejs_compat` + `global_fetch_strictly_public`, static assets
  binding `ASSETS`, KV binding `NEXT_INC_CACHE_KV` (namespace
  `submit-your-store-inc-cache`, id `61f9dafa6d834f9ba3c477cb240b2b9b`),
  D1 binding `NEXT_TAG_CACHE_D1` (database `submit-your-store-tag-cache`,
  id `f91d106e-12ef-4fd5-9021-f684f4140ca9`), `WORKER_SELF_REFERENCE`
  service binding, source maps, observability on. `public/_headers`
  gives `/_next/static/*` immutable caching (static assets bypass the
  Worker, so next.config headers don't reach them).
  **No routes/custom domains in config yet** — added at cutover.
- `open-next.config.ts`: **KV incremental cache + D1 tag cache — no R2.**
  The owner wants to stay completely free with no payment method on file;
  activating R2 requires adding a card/PayPal (even at $0/month), so R2
  was dropped (2026-12-25). KV and D1 are both included in the Workers
  Free plan and were created via API with no payment method: KV namespace
  `submit-your-store-inc-cache`, D1 database `submit-your-store-tag-cache`
  with the `revalidations` table created. ISR pages and `unstable_cache`
  data live in KV instead of re-rendering/re-querying per request;
  `revalidateTag`/`revalidatePath` in admin/listing routes work via the
  D1 tag cache. Trade-offs vs R2: KV is eventually consistent (a
  just-revalidated entry can serve stale for up to ~60s) and the Free
  plan caps KV at **1,000 writes/day** (100k reads/day, 1 GB storage).
  Mitigations: pages have no time-based ISR revalidate (SSG + on-demand
  only), build cache is ~177 entries/14 MB (populate fits the write
  budget), `unstable_cache` intervals were raised (businesses/blog-city
  300s→3600s, reviews 60s→600s, votes 120s→600s, blog comments
  60s→300s; all are tag-invalidated on write), and the adapter swallows
  cache-set failures — hitting the write cap means re-rendering, not
  errors. Revalidation queue stays at the default (no DO queue yet).
  Always deploy with `opennextjs-cloudflare deploy` (populates cache),
  not plain `wrangler deploy`.
- **Images: `images.unoptimized: true`.** Workers has no built-in Next
  image optimizer (sharp). Listing media is already optimized WebP from
  Cloudinary; Cloudflare Images would be a paid add-on for little gain.
  Revisit if local `/public` images become a performance issue.
- Scripts: `npm run preview` / `deploy` / `upload` (OpenNext build +
  wrangler), `npm run cf-typegen`.

### Build verification (phase 1, dummy env + local Supabase mock)

- `npx tsc --noEmit` passes.
- `npx opennextjs-cloudflare build` **succeeds** with dummy env vars and a
  local mock Supabase REST server returning empty tables (no real
  secrets). Next build prerenders 204 pages; OpenNext bundles the Worker.
  - With a placeholder Supabase URL instead of the mock, the build fails
    prerendering `/search` (Supabase fetch) — expected: a real build
    needs real `NEXT_PUBLIC_SUPABASE_URL` + keys in the build env.
  - `generateStaticParams` for business/vertical/members now catch
    Supabase failures and return `[]` (pages render on demand via
    `dynamicParams`), so a DB outage no longer fails the whole build.
- `wrangler deploy --dry-run`: **Total Upload 10,333 KiB / gzip
  2,078 KiB**, 745 asset files. Well under the 64 MiB Worker size limit
  and 20,000-file Free static-assets limit; CPU time is the real
  constraint (Free: 10 ms/request, Paid: 30 s default up to 5 min —
  Cloudflare's own Vercel-to-Workers guide says SSR apps usually need
  Workers Paid).
- Local `wrangler dev` smoke test (dummy secrets, mock Supabase, local
  R2 simulation): `/` 200, `/about` 200, `/listings` 200, `/blog` 200,
  `/search` 200, `/list-your-business` 200, `/faq` 200, `/contact` 200,
  `/auth/sign-in` 200, `/robots.txt` 200, `/sitemap.xml` 200,
  `/tools` 410, `/tools/word-counter` 410 (tools removal preserved),
  `/articles` 307 → `/blog` (existing redirect), `/admin` 307 →
  `/admin/dashboard`. Review-OTP send reached the email step and failed
  cleanly (no email key in dummy env); claim-OTP send returned
  "Business not found" against the empty mock. **Not verified locally:**
  anything needing real Supabase data, real email, Google OAuth,
  Cloudinary upload, or admin login with the real secret.

## Workers-incompatible code: fixed / gated

Core read paths were already Supabase-REST based. The blockers were in
write flows that depended on the local filesystem — several were already
broken on Vercel's read-only deployment FS.

| Area | Change |
|---|---|
| Claim OTP (`claim-otp-store.ts`) | Stateless signed JWT as `verificationId` (`stateless-token.server.ts`, jose HS256, 15 min). Code stored only as HMAC keyed with `AUTH_SECRET` (token holder can't brute-force the 6-digit code). No single-use/revocation: replayable within 15 min; already-claimed listings are rejected downstream. |
| Review OTP (`review-auth-store.ts`) | Same stateless JWT approach. |
| Manage sessions (`listing-verification-store.ts`) | Signed JWT `{businessId, email, exp 7d}`. No revocation. Dead verification/pending-listing store functions deleted. |
| Media upload (`upload-media` route, `listing-media.ts`, `image-process.ts`/sharp) | Direct signed Cloudinary REST upload; resize/format via Cloudinary incoming transformations (logo 256px/q86, gallery 1200px/q82, WebP). fs + sharp deleted. Gallery cap 3 enforced at resolve time. Min-dimension validation lost; type allowlist + 8 MB cap + Cloudinary rejection remain. |
| Cloudinary SDK (`cloudinary.server.ts`, `remote-media.server.ts`, `listing-media-cloudinary.server.ts`) | Replaced with signed REST (`fetch`+`FormData`, SHA-1 signature). SDK dependency removed. |
| Playwright GBP scrape (`gbp-playwright.ts`) | **Removed entirely** (file + dependency). Chromium can't run on Workers, and even a dynamic import pulled playwright-core into the bundle and broke the OpenNext build (`chromium-bidi` resolution errors). Places API, reverse-geocode and HTML scrape remain for GBP prefill. |
| Users JSON store (`user-store.ts`) | Supabase-only; `data/users.json` fallback and dead session-token lookup deleted. Supabase failures now surface instead of writing to FS. |
| `pg` direct DB (`outreach-db.server.ts`, `security-db.server.ts`) | Admin migration tooling only. Dynamic `import("pg")` behind the DB-URL env check; **do not set `SUPABASE_DB_PASSWORD`/`SUPABASE_DB_URL`/`DATABASE_URL` on Cloudflare** — routes then return clean errors. `getSecurityRlsSql` no longer 500s when migration files aren't bundled. Run migrations in the Supabase SQL editor. No Hyperdrive. Outreach data itself is Supabase REST and works. |
| Firebase (`firebase-admin.ts`, `firebase-client.ts`) | Dead code (zero importers). Files + `firebase`/`firebase-admin` deps deleted. |
| next-auth v5 (`src/auth.ts`) | No change needed: JWT sessions, no adapter, `trustHost: true`. Needs `AUTH_SECRET`; Google provider only if `AUTH_GOOGLE_ID/SECRET` set. **Google OAuth redirect URI must include the Cloudflare hostname** (workers.dev for test, production domain at cutover — production URI likely already exists). |
| Admin login | HMAC cookie, Workers-safe. Needs `ADMIN_SECRET`. |

Deleted files: `src/lib/json-store-cache.server.ts`,
`src/lib/users-store-cache.server.ts`, `src/lib/listing-media.ts`,
`src/lib/image-process.ts`, `src/lib/firebase-admin.ts`,
`src/lib/firebase-client.ts`, `src/lib/gbp-playwright.ts`.
Removed deps: `sharp`, `cloudinary`, `firebase`, `firebase-admin`,
`playwright`. Added: `@opennextjs/cloudflare`, `wrangler` (dev).

Note: the dormant tools code (`src/app/tools/**`, `src/lib/tools/**`,
etc.) is still in the bundle behind the 410 middleware — it accounts for
a large share of the Worker size. Deleting it is a safe follow-up.

## Env vars needed on Cloudflare (names only)

Build-time (must be in the build environment; `NEXT_PUBLIC_*` are inlined
into client JS): `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`,
`NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`, plus server vars used during
prerender: `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_SECRET`, `AUTH_URL`,
`ADMIN_SECRET`.

Worker secrets (runtime): `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_SECRET`,
`AUTH_URL`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `ADMIN_SECRET`,
`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`,
`BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`,
`BREVO_REPLY_TO`, `BREVO_WEBHOOK_SECRET`, `RESEND_API_KEY`,
`LISTING_EMAIL_FROM`, `OUTREACH_SENDER_EMAIL`, `OUTREACH_REPLY_TO`,
`GOOGLE_PLACES_API_KEY`. (`NEXT_PUBLIC_*` also set as Worker vars for
server-side reads.)

Do **not** carry over: `DATABASE_URL`, `SUPABASE_DB_URL`,
`SUPABASE_DB_PASSWORD` (pg gate), `FIREBASE_*` / `NEXT_PUBLIC_FIREBASE_*`
(dead), `VERCEL`, `VERCEL_URL`, `PLAYWRIGHT_GBP_ENABLED` (removed).
Known present in Vercel production (names): the Supabase, Cloudinary,
Firebase-public, Brevo sender/API, Resend, listing-email, site/auth URL,
Google auth and admin-secret vars. `GOOGLE_PLACES_API_KEY`,
`BREVO_WEBHOOK_SECRET`, `BREVO_REPLY_TO`, `BREVO_SENDER_NAME` and
outreach sender vars are used in code but were not in the known Vercel
production list — confirm whether they exist before cutover.

`.dev.vars.example` in the repo root lists the local-preview set.

## Deploy path (recommended)

**Workers Builds Git integration** is the cleanest route given our
access: push this work to a branch, connect the GitHub repo in the
Cloudflare dashboard (Workers & Pages → Create → Workers → connect Git),
build command `npx opennextjs-cloudflare build`, deploy command
`npx opennextjs-cloudflare deploy` (or `npx wrangler deploy`), root
directory `/`. Every push then builds/deploys; preview URLs per branch.
Env vars are two stores: Workers Builds *build variables/secrets*
(all `NEXT_PUBLIC_*` + SSG needs) and Worker *runtime* variables/secrets
— set both. Override any auto-detected vinext preset. Preview command:
`npx @opennextjs/cloudflare upload`.

Alternatives:
- **Wrangler deploy with an API token** the user creates (Workers
  Scripts Edit + KV/D1 + account read): works from any machine/CI, but the
  token must be created by the user and stored securely; not needed if
  Workers Builds is used.
- **Connector API upload** (`/opt/hatch/bin/cloudflare execute`): the
  connector can call the Workers API, but uploading an OpenNext bundle
  (745 asset files + module graph + KV/D1 bindings + secrets) through it is
  impractical/fragile. Use it for account/zone/KV/D1/DNS management instead.
  A workers.dev test deploy was therefore **not** attempted in phase 1:
  it needs either Workers Builds, an API token, or dashboard action.

### Who does what next

User (or user-approved): 
1. Approve pushing this branch to GitHub (snapshot push cannot delete
   files — the 7 deleted files need `delete_file` calls or a normal git
   push; deletions matter, e.g. `gbp-playwright.ts`).
2. In Cloudflare dashboard: connect GitHub repo to Workers Builds
   (one-time OAuth/install), or create an API token if preferring
   wrangler deploys.
3. Approve transferring env values from Vercel (reading decrypted values
   needs explicit approval) or copy them into Cloudflare dashboard
   manually. Never paste secrets in chat.
4. ~~Create the R2 bucket~~ — not needed: owner chose no-card/free-only,
   cache moved to KV + D1 (already created via API, no payment method).
5. Decide Workers plan: Free (10 ms CPU/request) will likely throttle
   SSR pages; **Workers Paid ($5/mo, 30 s default CPU)** is recommended for
   production. Test on Free first if desired.
6. At cutover only: change nameservers at Hostinger (registrar) to the
   Cloudflare-assigned pair.

Agent can do: push branch/PR, create KV/D1/zone via connector
API (with approval), set secrets via API once values are approved for
transfer, inventory current DNS, configure custom domains/routes,
verify test deployment, run cutover checks and rollback.

## DNS cutover (later phase, not done)

Current state: registrar **Hostinger**, nameservers
`NS1.VERCEL-DNS.COM` / `NS2.VERCEL-DNS.COM` (checked 2026-12-25 via
ICANN Lookup). Cloudflare account has **no zones yet**.

1. **Inventory current DNS first** (Vercel DNS zone): export/screenshot
   every record. Must preserve email records exactly: MX, SPF (TXT),
   DKIM (Brevo/Resend selectors), DMARC, plus any verification TXT
   (Google Search Console, Brevo/Resend domain verification) and
   subdomains. Losing these breaks support@ email and OTP/outreach
   sending.
2. Add zone `submityourstore.com` to Cloudflare; diff Cloudflare's quick
   scan against the exported records (scan misses records); recreate all
   records, email records DNS-only (grey cloud), never proxied; disable
   DNSSEC at Hostinger first if active;
   point apex + `www` at the Worker via custom domains (apex → www
   redirect to match current behavior: apex 308 → www).
3. Lower TTLs a day ahead if possible. Change nameservers at Hostinger.
4. Verify: site, auth (Google redirect), OTP emails (SPF/DKIM pass),
   admin, sitemap/robots, AdSense/ads.txt if present, Search Console.
5. SSL/TLS Full (strict) or Automatic, never Flexible; Always Use
   HTTPS; HSTS only after cutover is proven.
6. **Rollback:** fastest is inside Cloudflare — remove Worker custom
   domains and restore Vercel A/CNAME records (DNS-only is the safe
   fallback; verify proxied-Vercel cert behavior before relying on it).
   Nameservers back to Vercel's pair is the slow path (up to 24h). Keep
   the Vercel project/env untouched through a soak period. Bad Worker
   deploy alone: dashboard Deployments → Rollback / `wrangler rollback`.
   Data is in Supabase/Cloudinary, so no data rollback is needed.

## Risks / open items

- **CPU limits:** SSR directory pages + Supabase reads may exceed the
  Free plan's 10 ms CPU. KV ISR cache helps repeat views; first-hit and
  API routes still run the Worker. Owner chose to stay free (no card);
  if CPU throttling shows in the test, options are more aggressive
  caching/static generation — Workers Paid is off the table for now.
- **KV write cap:** 1,000 writes/day on Free. Deploy-day populate
  (~177 entries) plus revalidations must fit; worst case entries stop
  refreshing until 00:00 UTC and pages re-render (no errors, no charges —
  Free plan operations simply fail past the cap).
- **Bundle size:** 2.08 MiB gzip today, inflated by dormant tools code.
  Deleting tools code is the first lever if size/CPU becomes an issue.
- **Cache invalidation:** D1 tag cache configured, so admin edits
  invalidate by tag; KV eventual consistency can still serve a stale
  entry for up to ~60 s after revalidation.
- **OTP/manage tokens are stateless:** no revocation/single-use (see
  table). Accept or add a Supabase OTP table later.
- **Admin bulk CSV / data-issues scan:** `maxDuration` is ignored on
  Workers; long admin jobs are bounded by Worker CPU/time limits.
- **Password hashing** is unsalted SHA-256 (pre-existing, flagged by
  audit; not a migration blocker, fix separately).
- **Build needs real Supabase env** in Workers Builds settings, or
  prerender fails on data pages.

Env transfer note (2026-12-25): Workers Builds build variables (8) and Worker runtime secrets (12) set on Cloudflare. Vercel production vars are "sensitive" type (write-only, values cannot be read back); Supabase/Cloudinary/ADMIN_SECRET values came from the decryptable development copies, AUTH_SECRET was freshly generated for Cloudflare, and BREVO_API_KEY / RESEND_API_KEY / AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET / LISTING_EMAIL_FROM still need values from their provider dashboards. GOOGLE_PLACES_API_KEY, BREVO_WEBHOOK_SECRET, BREVO_REPLY_TO, BREVO_SENDER_NAME, OUTREACH_SENDER_EMAIL, OUTREACH_REPLY_TO do not exist in Vercel production (code defaults cover most). AUTH_URL/site URL kept on www; Google OAuth redirect URI must add the workers.dev test host.

Supabase restore note (2026-12-25): project lblzpbeohtucdnjolvgt was paused, which failed the first Workers Builds prerender ("fetch failed"). Project restored and responding again; retriggering the test build.
