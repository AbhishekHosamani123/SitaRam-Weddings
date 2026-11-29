create table if not exists public.couples (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  template text not null default 'ram-mandir',
  title text not null default '',
  meta_description text,
  source text not null default 'public',
  demo boolean not null default false,
  active boolean not null default true,
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'paid')),
  payment_ref text unique,
  paid_at timestamptz,
  contact text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.couples enable row level security;
grant usage on schema public to service_role;
grant all privileges on table public.couples to service_role;

notify pgrst, 'reload schema';
