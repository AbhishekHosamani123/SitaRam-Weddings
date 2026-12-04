-- =====================================================================
-- SitaRam Weddings — Baraat template database (its own Supabase project)
-- Run once in the Baraat project: Supabase dashboard → SQL Editor → New
-- query → paste all of this → Run. Safe to run again (idempotent).
--
-- Flow
--   1. The couple fills the Baraat form and taps "Generate".
--      → a row in baraat_leads (name + WhatsApp, kept for outreach)
--      → a row in baraat_drafts (their details) + photos in the private
--        bucket "baraat-drafts"
--   2. They get a private preview link valid for 24 hours.
--   3. Paid   → baraat_sites row + photos copied to the public bucket
--               "baraat-sites"; the site is live at /<groom>-<bride>/.
--      Unpaid → after 24 hours the website server deletes the draft and its
--               photos. The lead (names + number) is kept, marked "expired".
-- Only the website server (service-role key) can read or write: row level
-- security is on and there are no public policies.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- leads: kept forever for follow-up / outreach ----------
create table if not exists public.baraat_leads (
  id           uuid primary key default gen_random_uuid(),
  groom_name   text not null,
  bride_name   text not null,
  whatsapp     text not null unique,          -- digits only, e.g. 919876543210
  wedding_date date,
  status       text not null default 'previewed'
               check (status in ('previewed', 'paid', 'expired')),
  drafts_count integer not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  paid_at      timestamptz
);

-- ---------- drafts: erased 24h after creation unless paid ----------
create table if not exists public.baraat_drafts (
  id                    uuid primary key default gen_random_uuid(),
  token_hash            text not null unique,          -- sha256 of the preview token
  lead_id               uuid references public.baraat_leads(id) on delete set null,
  details               jsonb not null,                -- names, date, venue, about, tags
  photos                jsonb not null default '{}'::jsonb,  -- slot -> upload time (file: baraat-drafts/<id>/<slot>)
  status                text not null default 'draft'
                        check (status in ('draft', 'unpaid', 'paid', 'published')),
  expires_at            timestamptz not null,
  payment_order_id      text,
  payment_pending_until timestamptz,
  payment_id            text,
  paid_at               timestamptz,
  site_slug             text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index if not exists baraat_drafts_expiry_idx
  on public.baraat_drafts (expires_at) where status in ('draft', 'unpaid');
create index if not exists baraat_drafts_lead_idx on public.baraat_drafts (lead_id);

-- ---------- Razorpay orders linked to a draft ----------
create table if not exists public.baraat_payment_orders (
  order_id    text primary key,
  draft_id    uuid not null references public.baraat_drafts(id) on delete cascade,
  amount      integer not null,
  payment_id  text unique,
  signature   text,
  created_at  timestamptz not null default now(),
  verified_at timestamptz
);
create index if not exists baraat_payment_orders_draft_idx on public.baraat_payment_orders (draft_id);

-- ---------- published (paid) websites ----------
create table if not exists public.baraat_sites (
  id                  uuid primary key default gen_random_uuid(),
  slug                text not null unique,           -- /<groom>-<bride>/
  draft_id            uuid references public.baraat_drafts(id) on delete set null,
  lead_id             uuid references public.baraat_leads(id) on delete set null,
  details             jsonb not null,
  photos              jsonb not null default '{}'::jsonb,  -- slot -> public URL
  -- the couple's own hero video (made with Google Flow) once delivered;
  -- empty = the sample Baraat video is shown
  hero_video_url      text,
  hero_video_720_url  text,
  hero_poster_url     text,
  payment_id          text,
  active              boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ---------- storage buckets ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('baraat-drafts', 'baraat-drafts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('baraat-sites',  'baraat-sites',  true,  52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------- lock everything down to the server ----------
alter table public.baraat_leads          enable row level security;
alter table public.baraat_drafts         enable row level security;
alter table public.baraat_payment_orders enable row level security;
alter table public.baraat_sites          enable row level security;

grant usage on schema public to service_role;
grant all privileges on table
  public.baraat_leads, public.baraat_drafts, public.baraat_payment_orders, public.baraat_sites
  to service_role;

-- keep updated_at fresh
create or replace function public.baraat_touch() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists baraat_leads_touch  on public.baraat_leads;
drop trigger if exists baraat_drafts_touch on public.baraat_drafts;
drop trigger if exists baraat_sites_touch  on public.baraat_sites;
create trigger baraat_leads_touch  before update on public.baraat_leads  for each row execute function public.baraat_touch();
create trigger baraat_drafts_touch before update on public.baraat_drafts for each row execute function public.baraat_touch();
create trigger baraat_sites_touch  before update on public.baraat_sites  for each row execute function public.baraat_touch();

-- add one photo to a draft atomically (photos upload in parallel)
create or replace function public.baraat_set_photo(p_draft uuid, p_slot text, p_ver bigint)
returns void language sql security definer set search_path = public as $$
  update public.baraat_drafts
     set photos = photos || jsonb_build_object(p_slot, p_ver)
   where id = p_draft and status in ('draft', 'unpaid');
$$;
revoke all on function public.baraat_set_photo(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.baraat_set_photo(uuid, text, bigint) to service_role;

-- Handy views for you in the dashboard (Table editor → these appear as views)
create or replace view public.baraat_outreach as
  select groom_name, bride_name, whatsapp, wedding_date, status, drafts_count, created_at, paid_at
  from public.baraat_leads
  order by created_at desc;
revoke all on public.baraat_outreach from anon, authenticated;
