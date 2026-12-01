-- Public website <-> Olympe integration
-- Run once in Supabase SQL Editor. Public visitors can only read published
-- services/content and available future slots, and submit a reservation through
-- a validated atomic RPC. They never receive direct table write permissions.

begin;

create or replace function public.get_public_services()
returns table (
  id uuid, name text, price numeric, duration_minutes integer,
  description text, keywords text[], sort_order integer
)
language sql stable security definer
set search_path = ''
as $$
  select s.id, s.name, s.price, s.duration_minutes, s.description, s.keywords, s.sort_order
  from public.services s
  where s.active = true
  order by s.sort_order, s.name;
$$;

create or replace function public.get_public_availability(p_from date default current_date)
returns table (id uuid, slot_date date, slot_time time)
language sql stable security definer
set search_path = ''
as $$
  select a.id, a.slot_date, a.slot_time
  from public.availability_slots a
  where a.status = 'available'
    and a.slot_date >= greatest(coalesce(p_from, current_date), current_date)
    and (a.slot_date + a.slot_time) > timezone('Europe/Paris', now())
  order by a.slot_date, a.slot_time;
$$;

create or replace function public.get_public_site_content()
returns table (content_key text, content_value jsonb)
language sql stable security definer
set search_path = ''
as $$
  select c.content_key, c.content_value
  from public.site_content c
  where c.content_key in ('hero_title','hero_intro','inspiration_intro','contact_intro','inspiration_pillars');
$$;

create or replace function public.create_public_reservation(
  p_customer_name text,
  p_customer_email text,
  p_service_id uuid,
  p_slot_id uuid,
  p_message text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot public.availability_slots%rowtype;
  v_service public.services%rowtype;
  v_reservation_id uuid;
begin
  if length(trim(coalesce(p_customer_name, ''))) < 2 or length(p_customer_name) > 120 then
    raise exception 'Veuillez saisir un nom valide.';
  end if;
  if length(trim(coalesce(p_customer_email, ''))) > 254
     or trim(coalesce(p_customer_email, '')) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then
    raise exception 'Veuillez saisir une adresse e-mail valide.';
  end if;
  if length(coalesce(p_message, '')) > 2000 then
    raise exception 'Votre message est trop long (2 000 caractères maximum).';
  end if;

  select * into v_service
  from public.services
  where id = p_service_id and active = true;
  if not found then
    raise exception 'Cette prestation n’est plus disponible.';
  end if;

  select * into v_slot
  from public.availability_slots
  where id = p_slot_id
  for update;
  if not found or v_slot.status <> 'available'
     or (v_slot.slot_date + v_slot.slot_time) <= timezone('Europe/Paris', now()) then
    raise exception 'Ce créneau vient d’être pris ou n’est plus disponible. Choisissez-en un autre.';
  end if;

  insert into public.reservations (
    customer_name, customer_email, service_id, service_name, price,
    slot_id, requested_date, requested_time, message, status, source
  ) values (
    trim(p_customer_name), lower(trim(p_customer_email)), v_service.id,
    v_service.name, v_service.price, v_slot.id, v_slot.slot_date,
    v_slot.slot_time, trim(coalesce(p_message, '')), 'pending', 'website'
  ) returning id into v_reservation_id;

  update public.availability_slots
  set status = 'held', reservation_id = v_reservation_id, updated_at = now()
  where id = v_slot.id;

  return jsonb_build_object('reservation_id', v_reservation_id, 'status', 'pending');
end;
$$;

-- Keep slot status in sync with Olympe's confirm/reject actions.
create or replace function public.sync_slot_after_reservation_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.slot_id is not null and new.status is distinct from old.status then
    if new.status in ('confirmed','accepted') then
      update public.availability_slots
      set status = 'booked', reservation_id = new.id, updated_at = now()
      where id = new.slot_id;
    elsif new.status in ('rejected','cancelled','expired') then
      update public.availability_slots
      set status = 'available', reservation_id = null, updated_at = now()
      where id = new.slot_id and reservation_id = new.id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists reservations_sync_slot_status on public.reservations;
create trigger reservations_sync_slot_status
after update of status on public.reservations
for each row execute function public.sync_slot_after_reservation_status();

revoke all on function public.get_public_services() from public;
revoke all on function public.get_public_availability(date) from public;
revoke all on function public.get_public_site_content() from public;
revoke all on function public.create_public_reservation(text,text,uuid,uuid,text) from public;
grant execute on function public.get_public_services() to anon, authenticated;
grant execute on function public.get_public_availability(date) to anon, authenticated;
grant execute on function public.get_public_site_content() to anon, authenticated;
grant execute on function public.create_public_reservation(text,text,uuid,uuid,text) to anon, authenticated;

commit;
