create table if not exists public.orders (
  order_id text primary key,
  payment_id text not null unique,
  signature text,
  amount bigint not null,
  couple_slug text,
  created_at timestamptz not null default now()
);

alter table public.orders enable row level security;
grant all privileges on table public.orders to service_role;

notify pgrst, 'reload schema';
