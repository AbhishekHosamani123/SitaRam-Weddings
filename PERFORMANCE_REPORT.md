# SitaRam Weddings — Production Performance & Reliability Audit (2026-12-03)

Stack found: Cloudflare Worker `sita` (`worker.mjs`) serving `public/` through the
ASSETS binding at `https://sita.ramweddings.workers.dev`, Supabase (PostgREST over
HTTPS, service-role key in Worker secrets), Razorpay (orders + signature verify),
Ram Mandir pages are a Framer export patched per couple. No framework build step,
no npm dependencies. Design, URLs, pricing (₹999) and payment logic are unchanged.

**Status:** deployed to production on 2026-12-03 as Worker version `a82e2f0b`
(via `npm run deploy`; all preview and production smoke checks passed). Rollback target:
`2350de21` (`npx wrangler rollback`). Code changes are not committed to git.

## 1. Changes implemented

### Frontend / images
- **Resized image variants** (biggest win). Framer srcsets request
  `image?scale-down-to=N`; static hosting ignored the query, so phones downloaded
  full-size originals. `_tools/make_image_variants.py` (`npm run images`) pre-generates
  88 WebP copies at the sizes Framer asks for (160/512/1024/2048/4096) into
  `public/mirror/framerusercontent.com/images/_sd/`; the Worker serves them only to
  browsers that accept WebP (others get the original). Example: decorative frame
  248 KB → 56 KB. Visually checked (alpha preserved, no broken images on a full scroll).
- **Hero (LCP) image preload** on Ram Mandir pages: `fetchpriority="high"` preload with
  the same srcset/sizes, added in both the static build (`tools/build.js`) and the
  Worker's dynamic renderer (`worker/lib/legacy-build.mjs`). The hero is rendered by the
  Framer runtime after hydration, so it previously started downloading ~3 s late.
- **Baraat** demo: preload of the hero video poster (its LCP element).
- Already done earlier today (kept): compressed hero videos with 720p mobile sources,
  compressed Baraat images/logos, lazy-loaded below-the-fold images, cache headers.

### Caching
- Immutable 1-year cache for `/mirror/` assets and resized variants (`Vary: Accept`);
  HTML stays `max-age=0, must-revalidate` so edits/prices show immediately.
- Dynamic couple pages now send a full-content **ETag** with `Cache-Control: no-cache`
  → repeat visits get a 304 (previously re-downloaded with `no-store`).
- **Couple-row cache** per Worker isolate: 60 s for found couples, 15 s for unknown
  slugs. A shared invitation link opened by hundreds of guests no longer does 3
  Supabase queries per view, and random URLs cannot hammer the database. Cache is
  cleared on publish. Payment/API/preview responses remain `no-store`.

### Backend reliability & security
- `GET /api/health` (config booleans only, no secrets) and `/api/health?deep=1`
  (Supabase ping, rate-limited; 503 when down).
- **Rate limiting** on all public POST APIs (create-preview, Razorpay order/verify,
  publish, form payments) via the Workers Rate Limiting binding `RL_WRITE`
  (30/min per endpoint+IP) with a per-isolate fallback. Webhooks are exempt
  (signature-checked instead). Returns 429 + `Retry-After`.
- **Timeouts**: Supabase reads 8 s (one retry on network error/502/503/504), writes
  15 s (no retry); Razorpay 15 s; Google Apps Script 25 s. Errors become clear 503/504s.
- **Duplicate-order prevention**: a second checkout click/retry for the same preview
  reuses the open Razorpay order instead of creating another (avoids two charges).
- **Razorpay webhook for preview checkouts** (`/api/razorpay/webhook`, also handled on the
  existing `/api/form-payment/webhook`): signature-verified, amount-checked, idempotent.
  If a customer pays and closes the tab before `/verify`, the draft is still marked
  paid (so the cleanup cron can't purge it) and they can finish publishing from the
  preview link. Conflicts are logged for manual review instead of retried forever.
- Order `notes` now carry the `draft_id` for webhook matching.
- **Structured JSON logging** (`log()`) for orders, verifications, webhooks, publish
  failures and rate limiting; Workers Logs enabled in `wrangler.jsonc`.
- Unhandled errors return a generic message (no internal error text/`detail` leaked).
- Security headers on every response: `X-Content-Type-Options`, `Referrer-Policy`,
  `Strict-Transport-Security`, `Permissions-Policy` (no CSP — Framer and Razorpay
  checkout need inline scripts/frames).
- Secret scan: no Razorpay secret, Supabase service key or webhook/sheet secret
  appears in any frontend file; `.env`/`.dev.vars` are not tracked by git.

### Database
- Publish flows no longer download the **whole `couples` table (including every
  site's JSON)** to pick a free slug — they query only `slug LIKE 'bride-groom%'`
  with the needed columns (N+1/over-fetch fix in `worker.mjs` and `worker/lib/publish.mjs`).
- New migration `supabase/migrations/20261203120000_performance_indexes.sql` (additive,
  backward compatible): `text_pattern_ops` slug index for the LIKE query, plus indexes
  for the dashboard's leads/couples ordering, published-draft lookup and orders by slug.
- Connection pooling: the Worker talks to Supabase over PostgREST (HTTPS), which pools
  connections on Supabase's side — there are no direct Postgres connections to tune.

### Deployment
- `npm run deploy`: tests → build → `wrangler versions upload` → smoke-test the preview
  URL (pages, `/api/health?deep=1`, expired-preview 410) → deploy 100 % → smoke-test
  production → **automatic rollback** to the previous version on failure.
  `npm run deploy:check` stops before going live. Worker version switches are atomic
  (zero downtime). Manual rollback: `npx wrangler rollback`.

### Tests
- 8 new tests (`test/worker-reliability.test.mjs`): health, rate limits, image variants,
  negative cache, order reuse, webhook idempotency.
- 3 stale tests in `test/cloudflare-worker.test.js` still described the removed Vercel
  proxy (failing before this work); rewritten for the native behaviour.
- **49/49 pass** (was 38/41).

## 2. Files modified / added
Modified: `worker.mjs`, `worker/lib/supabase.mjs`, `worker/lib/razorpay.mjs`,
`worker/lib/drafts.mjs`, `worker/lib/publish.mjs`, `worker/lib/legacy-build.mjs`,
`lib/form-payment.mjs`, `tools/build.js`, `wrangler.jsonc`, `package.json`,
`public/templates/baraat/index.html`, `test/cloudflare-worker.test.js`, regenerated
`public/sita-ram/index.html` and `public/templates/ram-mandir/index.html` (via `npm run build`).
Added: `_tools/make_image_variants.py`, `public/mirror/framerusercontent.com/images/_sd/` (88 files, 3.7 MB),
`supabase/migrations/20261203120000_performance_indexes.sql`, `tools/deploy.mjs`,
`test/worker-reliability.test.mjs`, this report.
(`../.claude/launch.json` got a local test-server entry.)

## 3. Measured before / after (Lighthouse 12, mobile, real Cloudflare edge)
Before = production (2 runs); after = preview version `33d0a46e` (1–2 runs).
Lighthouse on this connection varies ±0.1 in score, so ranges are shown.

| Page | Perf before | Perf after | LCP before | LCP after | Page weight before → after |
|---|---|---|---|---|---|
| `/sita-ram/` (invitation) | 0.36–0.49 | 0.45–0.59 | 7.8–12.1 s | **3.0–4.6 s** | 3.29–3.35 MB → **2.89–2.91 MB** |
| `/templates/ram-mandir/` | 0.52–0.55 | 0.44–0.62 | 4.0–4.5 s | 2.2–4.6 s | 3.53–3.55 MB → **3.15 MB** |
| `/templates/baraat/` | 0.38–0.41 | 0.34–0.39 | 6.7–7.5 s | 6.1–8.9 s | 3.44 MB → 3.44 MB |
| `/` landing | 0.82–0.95 | 0.73 | 2.8–4.5 s | 3.0 s | 1.23 MB (unchanged) |
| `/create/` builder | 0.98–1.0 | 0.97 | 1.5–1.9 s | 1.6 s | 120 KB (unchanged) |

- Invitation pages: LCP roughly halved, ~400 KB less per mobile visit; CLS stays 0.
- Landing/builder/Baraat: no meaningful change (within run-to-run noise; landing and
  builder were already fast). The SEO score drop on the preview URL is only because
  Cloudflare adds `X-Robots-Tag: noindex` to preview URLs — production is unaffected.
- Perf scores on Framer pages remain held back by **Total Blocking Time 0.7–2.6 s** from
  the Framer runtime (motion/react bundles ≈ 9 s of main-thread work on a throttled phone).

## 4. Payment / DB testing done (no real charges)
Against the local Worker with Razorpay **test** keys and the real Supabase:
create preview → order (second click reused same order) → bad amount 400 → bad
signature 400 → signed webhook marks paid → replay ignored → publish → publish again
returns the same slug → couple page renders with the names → rate limit 429 after 30
requests. All test rows were then deleted by their exact IDs; table counts were
verified back to the original (couples 0, leads 1, drafts 1, orders 0).

## 5. Remaining issues / action items
1. **Production has no `RZP_WEBHOOK_SECRET`** (`/api/health` shows `razorpay_webhook:false`).
   Both the Baraat form webhook and the new preview webhook are inactive until you add a
   Razorpay webhook (events `payment.captured`, `order.paid`) pointing at
   `https://sita.ramweddings.workers.dev/api/razorpay/webhook` and run
   `npx wrangler secret put RZP_WEBHOOK_SECRET`.
2. **Apply the index migration** in the Supabase SQL editor (no DB password is available
   here, and EXPLAIN is disabled on the REST API). Tables currently hold ~1 row, so
   EXPLAIN ANALYZE would show sequential scans regardless; the indexes matter as data grows.
3. `.env` contains what looks like the **live Razorpay key id and secret in a comment**.
   It is not in git, but rotate that secret in the Razorpay dashboard and delete the comment.
4. Framer runtime main-thread cost (TBT) can only be reduced by re-exporting/simplifying
   the Framer project — not fixable safely in this codebase.
5. Baraat template: images come from Webflow's CDN at `-p-800` sizes and the page runs
   GSAP/inline scripts (TBT 1.4–2.6 s); console shows pre-existing `<svg height="auto">` errors.
6. `workers.dev` limits: no Cloudflare WAF/Bot Fight/Cache Rules and the Cache API is a
   no-op. A free **custom domain** on Cloudflare would enable WAF + bot protection,
   edge caching rules and HTTP/3 tuning.
7. Supabase round-trip from the edge is ~0.7–1.8 s; first view of an uncached couple page
   pays it. Consider Smart Placement or a Supabase region close to India.
8. `public/mirror/.../sites/` holds leftover static bundles for test couples
   (`pv-*`, `duptest-*`) and ~130 dev-cache `*__hash` image files; harmless but could be
   removed (not deleted — your call). Original Vercel `api/*.js` functions are unused.
9. Redis / queues: not added. The only non-critical background work (Google Sheet
   update) already has the webhook as its retry path; a queue would add cost without benefit
   at current volume.

## 6. Additional infrastructure / cost
None required. Rate Limiting binding and Workers Logs are included in the Workers
Free plan quotas. Optional: custom domain (domain registration cost only) for WAF/bot
protection and edge caching.
