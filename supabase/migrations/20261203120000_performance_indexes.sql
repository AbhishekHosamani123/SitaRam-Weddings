-- Performance indexes for the query patterns used by worker.mjs, server.js
-- (dashboard) and worker/lib/*.mjs. Additive only: no table, column, row or
-- constraint is changed or removed, so this is safe to run on the live
-- database and backward compatible with the currently deployed code.
--
-- Already covered by existing constraints (no new index needed):
--   couples.slug = ?                 unique(slug)            page/bundle lookups
--   couples.payment_ref = ?          unique(payment_ref)     publish idempotency
--   preview_drafts.token_hash = ?    unique(token_hash)      every preview request
--   preview_payment_orders.order_id  primary key             verify + webhook
--   preview_payment_orders.draft_id  preview_payment_orders_draft_idx
--   orders.order_id / payment_id     primary key / unique
--   expired-draft purge (cron)       preview_drafts_expiry_idx (partial)
--
-- New:
-- 1. Slug collision check on publish: `slug LIKE 'bride-groom%'`.
--    The unique btree on slug uses the database collation and cannot serve
--    LIKE prefix searches; text_pattern_ops can.
create index if not exists couples_slug_pattern_idx
  on public.couples (slug text_pattern_ops);

-- 2. Dashboard: leads list ordered newest first.
create index if not exists leads_created_at_idx
  on public.leads (created_at desc);

-- 3. Dashboard: couples list ordered by creation.
create index if not exists couples_created_at_idx
  on public.couples (created_at);

-- 4. Dashboard: "which lead got a live website" (status = 'published').
create index if not exists preview_drafts_published_idx
  on public.preview_drafts (lead_id, couple_slug)
  where status = 'published';

-- 5. Order lookups by the couple they were used for.
create index if not exists orders_couple_slug_idx
  on public.orders (couple_slug)
  where couple_slug is not null;

analyze public.couples;
analyze public.leads;
analyze public.preview_drafts;
analyze public.orders;

-- To check a plan in the Supabase SQL editor, e.g.:
--   explain analyze select slug from public.couples where slug like 'sita-ram%';
--   explain analyze select * from public.preview_drafts where token_hash = '…';
-- With only a handful of rows Postgres will still pick a sequential scan
-- (that is faster for tiny tables); the indexes take over as tables grow.
