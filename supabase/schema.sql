-- Olympe initial schema. Apply only to a NEW Supabase project after review.
create extension if not exists pgcrypto;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  role text not null default 'admin' check (role in ('admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.availability_slots (
  id uuid primary key default gen_random_uuid(),
  slot_date date not null,
  slot_time time not null,
  status text not null default 'available' check (status in ('available','held','booked','blocked')),
  reservation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(slot_date, slot_time)
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  price numeric(8,2) not null check (price >= 0),
  duration_minutes integer not null default 45 check (duration_minutes > 0),
  description text not null default '',
  keywords text[] not null default '{}',
  active boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  customer_email text not null,
  service_id uuid references public.services(id) on delete set null,
  service_name text not null,
  price numeric(8,2),
  slot_id uuid references public.availability_slots(id) on delete set null,
  requested_date date,
  requested_time time,
  message text not null default '',
  status text not null default 'pending' check (status in ('pending','accepted','rejected','confirmed','cancelled','expired')),
  source text not null default 'website',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.availability_slots
  add constraint availability_slots_reservation_fk
  foreign key (reservation_id) references public.reservations(id) on delete set null;

create table if not exists public.site_content (
  content_key text primary key,
  content_value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists reservations_created_at_idx on public.reservations(created_at desc);
create index if not exists reservations_status_idx on public.reservations(status);
create index if not exists availability_date_idx on public.availability_slots(slot_date, slot_time);
create index if not exists activity_created_at_idx on public.activity_log(created_at desc);

-- RLS: authenticated administrators only. Public website should use vetted server functions,
-- never direct client writes to private tables.
alter table public.admin_users enable row level security;
alter table public.availability_slots enable row level security;
alter table public.services enable row level security;
alter table public.reservations enable row level security;
alter table public.site_content enable row level security;
alter table public.activity_log enable row level security;

create or replace function public.is_olympe_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.admin_users a where a.user_id = auth.uid());
$$;

create policy "admins read admin list" on public.admin_users for select to authenticated using (public.is_olympe_admin());
create policy "admins manage slots" on public.availability_slots for all to authenticated using (public.is_olympe_admin()) with check (public.is_olympe_admin());
create policy "admins manage services" on public.services for all to authenticated using (public.is_olympe_admin()) with check (public.is_olympe_admin());
create policy "admins manage reservations" on public.reservations for all to authenticated using (public.is_olympe_admin()) with check (public.is_olympe_admin());
create policy "admins manage content" on public.site_content for all to authenticated using (public.is_olympe_admin()) with check (public.is_olympe_admin());
create policy "admins read activity" on public.activity_log for select to authenticated using (public.is_olympe_admin());
create policy "admins insert activity" on public.activity_log for insert to authenticated with check (public.is_olympe_admin());

-- Seed the nine approved offers. Adjust descriptions only after confirming the final content copy.
insert into public.services (name, price, duration_minutes, sort_order) values
('Le Soleil',20,45,1),
('La Flèche',25,45,2),
('L''Œil Divin',25,45,3),
('Le Trépied',30,45,4),
('La Source Castalie',30,45,5),
('La Lyre',40,45,6),
('Pack du 7ème Jour',60,45,7),
('Pack Pleine Lune',50,45,8),
('Pack Nouvelle Lune',60,45,9)
on conflict (name) do nothing;
