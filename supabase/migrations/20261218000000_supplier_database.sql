-- Supplier database, stage U1 of docs/UPDATE_SUPPLIERS.md.
--
-- One row per supplier service, with its own price, currency, timeline and markup, and the
-- customer price worked out from them. Rows come from self-registered suppliers (their packages
-- and services, kept in step by triggers), from staff, and later from file imports (U2) and
-- email (U3). Every change is kept in a history that nobody can edit.
--
-- Staff only. Customers, suppliers, practices and visitors can't read or change any of it
-- (docs/DECISIONS.md S1, S7). Contact details stay in supplier_private, which customers already
-- can't read; nothing is added to the suppliers table, which customers can still read until U4.

-- ---------------------------------------------------------------------------
-- The markup default becomes 30% (docs/DECISIONS.md B1, decided 11 Dec 2026)
-- ---------------------------------------------------------------------------
update public.markup_rules
   set percent = 30, is_placeholder = false,
       note = 'Default markup: 30% (docs/DECISIONS.md B1, 11 Dec 2026).'
 where supplier_id is null and category is null and is_placeholder;

create or replace function public.markup_for(sup uuid, cat text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select percent from markup_rules where supplier_id = sup),
    (select percent from markup_rules where supplier_id is null and category = cat),
    (select percent from markup_rules where supplier_id is null and category is null),
    30);
$$;
revoke execute on function public.markup_for from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Where a row came from, and how a change was made
-- ---------------------------------------------------------------------------
create type public.supplier_source as enum ('self_registered', 'file_import', 'email', 'staff');
create type public.change_via as enum ('staff', 'supplier', 'import', 'email', 'system');

-- How the current change is being made. Import (U2) and email (U3) code sets smb.change_via and
-- smb.change_ref for its transaction; otherwise it's staff, the supplier themselves, or the
-- system (migrations and scheduled jobs).
create function public.current_change_via() returns public.change_via
language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(current_setting('smb.change_via', true), '')::change_via,
    case when auth.uid() is null then 'system'
         when is_staff() then 'staff'
         else 'supplier' end::change_via);
$$;
revoke execute on function public.current_change_via from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Contact phone, beside the contact email (staff and the supplier themselves only)
-- ---------------------------------------------------------------------------
alter table public.supplier_private
  add column phone text check (length(phone) <= 40);

-- ---------------------------------------------------------------------------
-- The supplier table: one row per supplier service
-- ---------------------------------------------------------------------------
create table public.supplier_services (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  -- Set when the row mirrors one of the supplier's own standard packages.
  package_id uuid unique references public.standard_packages (id) on delete set null,
  service_name text not null check (length(btrim(service_name)) between 1 and 200),
  -- One of SMB's services (CATEGORIES in src/lib/procurement/domain.ts), or null: not matched yet.
  service_type text check (length(service_type) <= 80),
  description text check (length(description) <= 4000),
  price numeric(12,2) check (price >= 0),
  currency text not null default 'GBP' check (currency ~ '^[A-Z]{3}$'),
  timeline text check (length(timeline) <= 120),
  markup_pct numeric(5,2) not null default 30 check (markup_pct between 0 and 100),
  -- What customers will be quoted (U4), in the row's own currency (docs/DECISIONS.md S5).
  customer_price numeric(12,2) generated always as (public.with_markup(price, markup_pct)) stored,
  source public.supplier_source not null default 'staff',
  source_ref text check (length(source_ref) <= 300),   -- the file name or mailbox
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  updated_via public.change_via not null default 'staff'
);
create index on public.supplier_services (supplier_id);
create index on public.supplier_services (service_type);

alter table public.supplier_services enable row level security;
create policy "staff manage supplier services" on public.supplier_services
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.supplier_services from anon;

-- ---------------------------------------------------------------------------
-- History: one line per changed field. Written only by the triggers below.
-- ---------------------------------------------------------------------------
create table public.supplier_service_history (
  id bigint generated always as identity primary key,
  -- No foreign key: the history outlives a removed row.
  service_id uuid,
  supplier_id uuid references public.suppliers (id) on delete cascade,
  service_label text,                 -- "Supplier: service" at the time, so removed rows still read
  field text not null,                -- a column name, or 'created' / 'removed'
  old_value text,
  new_value text,
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users (id) on delete set null,
  via public.change_via not null,
  source_ref text
);
create index on public.supplier_service_history (service_id, changed_at desc);
create index on public.supplier_service_history (supplier_id, changed_at desc);

alter table public.supplier_service_history enable row level security;
create policy "staff read supplier history" on public.supplier_service_history
  for select to authenticated using (public.is_staff());
-- Append-only: no insert, update or delete policy, and no privileges for clients.
revoke all on public.supplier_service_history from anon;
revoke insert, update, delete, truncate on public.supplier_service_history from authenticated;

-- ---------------------------------------------------------------------------
-- Triggers on the supplier table
-- ---------------------------------------------------------------------------
-- Every save stamps the row: when, who and how. A save that changes nothing changes nothing.
create function public.stamp_supplier_service() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.created_at := old.created_at;
    new.source := old.source;
    new.source_ref := old.source_ref;
    if (new.supplier_id, new.package_id, new.service_name, new.service_type, new.description, new.price,
        new.currency, new.timeline, new.markup_pct)
       is not distinct from
       (old.supplier_id, old.package_id, old.service_name, old.service_type, old.description, old.price,
        old.currency, old.timeline, old.markup_pct) then
      new.updated_at := old.updated_at;
      new.updated_by := old.updated_by;
      new.updated_via := old.updated_via;
      return new;
    end if;
  end if;
  new.service_name := btrim(new.service_name);
  new.service_type := nullif(btrim(new.service_type), '');
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.updated_via := current_change_via();
  return new;
end;
$$;
create trigger stamp_supplier_service before insert or update on public.supplier_services
  for each row execute function public.stamp_supplier_service();

create function public.supplier_service_label(sup uuid, service text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select name from suppliers where id = sup), 'Removed supplier') || ': ' || service;
$$;
revoke execute on function public.supplier_service_label from public, anon, authenticated;

create function public.record_supplier_service_history() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r supplier_services := case when tg_op = 'DELETE' then old else new end;
  via change_via := current_change_via();
  ref text := nullif(current_setting('smb.change_ref', true), '');
  label text := supplier_service_label(r.supplier_id, r.service_name);
  f text;
  o text;
  n text;
begin
  if tg_op = 'INSERT' then
    insert into supplier_service_history (service_id, supplier_id, service_label, field, new_value, changed_by, via, source_ref)
    values (new.id, new.supplier_id, label, 'created', new.service_name, auth.uid(), via, coalesce(ref, new.source_ref));
  elsif tg_op = 'DELETE' then
    -- A supplier being deleted takes its history with it; only log a row removed on its own.
    if exists (select 1 from suppliers where id = old.supplier_id) then
      insert into supplier_service_history (service_id, supplier_id, service_label, field, old_value, changed_by, via, source_ref)
      values (old.id, old.supplier_id, label, 'removed', old.service_name, auth.uid(), via, ref);
    end if;
  else
    foreach f in array array['service_name', 'service_type', 'description', 'price', 'currency', 'timeline', 'markup_pct'] loop
      o := to_jsonb(old) ->> f;
      n := to_jsonb(new) ->> f;
      if o is distinct from n then
        insert into supplier_service_history (service_id, supplier_id, service_label, field, old_value, new_value, changed_by, via, source_ref)
        values (new.id, new.supplier_id, label, f, o, n, auth.uid(), via, ref);
      end if;
    end loop;
  end if;

  -- A row with a service type means the supplier offers that service, so it needs that
  -- service's documents before they can be matched for it (docs/DECISIONS.md P2-1). Never removed
  -- here: dropping a service is a staff decision on the supplier's page.
  -- smb.row_sync tells sync_supplier_categories this came from a row, so it adds no new rows
  -- (otherwise retyping a row would bring back an empty row for its old type).
  if tg_op <> 'DELETE' and new.service_type is not null then
    perform set_config('smb.row_sync', 'on', true);
    update suppliers set categories = categories || new.service_type
     where id = new.supplier_id and not (new.service_type = any (categories));
    perform set_config('smb.row_sync', '', true);
  end if;
  return null;
end;
$$;
create trigger record_supplier_service_history after insert or update or delete on public.supplier_services
  for each row execute function public.record_supplier_service_history();

-- The event log, staff-only like the rest of this table.
create trigger log_supplier_services after insert or update or delete on public.supplier_services
  for each row execute function public.log_row_change('staff');

revoke execute on function public.stamp_supplier_service from public, anon, authenticated;
revoke execute on function public.record_supplier_service_history from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Supplier-level fields shown on every row: name, email and phone
-- ---------------------------------------------------------------------------
create function public.record_supplier_contact_history() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  via change_via := current_change_via();
  ref text := nullif(current_setting('smb.change_ref', true), '');
begin
  if tg_table_name = 'suppliers' then
    if old.name is distinct from new.name then
      insert into supplier_service_history (supplier_id, service_label, field, old_value, new_value, changed_by, via, source_ref)
      values (new.id, new.name, 'supplier_name', old.name, new.name, auth.uid(), via, ref);
    end if;
  else
    if old.contact_email is distinct from new.contact_email then
      insert into supplier_service_history (supplier_id, service_label, field, old_value, new_value, changed_by, via, source_ref)
      values (new.supplier_id, (select name from suppliers where id = new.supplier_id), 'email', old.contact_email, new.contact_email, auth.uid(), via, ref);
    end if;
    if old.phone is distinct from new.phone then
      insert into supplier_service_history (supplier_id, service_label, field, old_value, new_value, changed_by, via, source_ref)
      values (new.supplier_id, (select name from suppliers where id = new.supplier_id), 'phone', old.phone, new.phone, auth.uid(), via, ref);
    end if;
  end if;
  return null;
end;
$$;
create trigger record_supplier_name_history after update of name on public.suppliers
  for each row execute function public.record_supplier_contact_history();
create trigger record_supplier_contact_history after update of contact_email, phone on public.supplier_private
  for each row execute function public.record_supplier_contact_history();
revoke execute on function public.record_supplier_contact_history from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Keeping self-registered suppliers' rows in step with their portal
-- ---------------------------------------------------------------------------
create function public.supplier_source_of(sup uuid) returns public.supplier_source
language sql stable security definer set search_path = public as $$
  select case when org_id is not null then 'self_registered' else 'staff' end::supplier_source
    from suppliers where id = sup;
$$;
revoke execute on function public.supplier_source_of from public, anon, authenticated;

-- A package is one priced service. A supplier's change to it updates the row (and its history,
-- "by supplier"). A staff edit in the supplier table stays on the row; the package isn't changed.
create function public.sync_package_service() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  tl text := case when new.turnaround_days is null then null
                        when new.turnaround_days = 1 then '1 day'
                        else new.turnaround_days || ' days' end;
begin
  if tg_op = 'INSERT' then
    insert into supplier_services (supplier_id, package_id, service_name, service_type, description, price, timeline, markup_pct, source)
    values (new.supplier_id, new.id, new.name, new.category, new.summary, new.supplier_price, tl,
            markup_for(new.supplier_id, new.category), supplier_source_of(new.supplier_id));
    -- The service's placeholder row (no price, never edited by staff) gives way to the package.
    delete from supplier_services
     where supplier_id = new.supplier_id and service_type = new.category and package_id is null
       and price is null and updated_via in ('supplier', 'system');
  elsif (old.name, old.category, old.summary, old.supplier_price, old.turnaround_days)
        is distinct from (new.name, new.category, new.summary, new.supplier_price, new.turnaround_days) then
    update supplier_services
       set service_name = case when old.name is distinct from new.name then new.name else service_name end,
           service_type = case when old.category is distinct from new.category then new.category else service_type end,
           description = case when old.summary is distinct from new.summary then new.summary else description end,
           price = case when old.supplier_price is distinct from new.supplier_price then new.supplier_price else price end,
           timeline = case when old.turnaround_days is distinct from new.turnaround_days then tl else supplier_services.timeline end
     where package_id = new.id;
  end if;
  return null;
end;
$$;
create trigger sync_package_service after insert or update on public.standard_packages
  for each row execute function public.sync_package_service();
revoke execute on function public.sync_package_service from public, anon, authenticated;

-- A service newly added to what the supplier offers (in their portal, or by staff on the
-- Suppliers page) gets a row with no price yet, unless a row for it already exists.
create function public.sync_supplier_categories() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('smb.row_sync', true) = 'on' then return null; end if;
  insert into supplier_services (supplier_id, service_name, service_type, source)
  select new.id, c, c, supplier_source_of(new.id)
    from unnest(new.categories) as c
   where (tg_op = 'INSERT' or not (c = any (old.categories)))
     and not exists (select 1 from supplier_services s where s.supplier_id = new.id and s.service_type = c);
  return null;
end;
$$;
create trigger sync_supplier_categories after insert or update of categories on public.suppliers
  for each row execute function public.sync_supplier_categories();
revoke execute on function public.sync_supplier_categories from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Staff: add a service, for an existing supplier or a new one
-- ---------------------------------------------------------------------------
-- A new supplier starts not approved: listed in the table, but given no work until staff approve
-- them through the usual documents and tier (docs/DECISIONS.md S7, P2-1).
create function public.staff_add_supplier_service(
  sup uuid, new_supplier text, email_in text, phone_in text, svc jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := sup;
  row_id uuid;
begin
  if not is_staff() then raise exception 'Only SMB staff can add suppliers' using errcode = '42501'; end if;
  if sid is null then
    if length(btrim(coalesce(new_supplier, ''))) not between 1 and 120 then raise exception 'Give the supplier a name'; end if;
    insert into suppliers (name, approved) values (btrim(new_supplier), false) returning id into sid;
  elsif not exists (select 1 from suppliers where id = sid) then
    raise exception 'Supplier not found';
  end if;
  if email_in is not null or phone_in is not null then
    update supplier_private
       set contact_email = coalesce(nullif(btrim(email_in), ''), contact_email),
           phone = coalesce(nullif(btrim(phone_in), ''), supplier_private.phone)
     where supplier_id = sid;
  end if;
  insert into supplier_services (supplier_id, service_name, service_type, description, price, currency, timeline, markup_pct, source)
  values (sid, svc ->> 'service_name', nullif(svc ->> 'service_type', ''), nullif(svc ->> 'description', ''),
          (svc ->> 'price')::numeric, coalesce(nullif(svc ->> 'currency', ''), 'GBP'), nullif(svc ->> 'timeline', ''),
          coalesce((svc ->> 'markup_pct')::numeric, 30), 'staff')
  returning id into row_id;
  return row_id;
end;
$$;
revoke execute on function public.staff_add_supplier_service from public, anon;
grant execute on function public.staff_add_supplier_service to authenticated;

-- ---------------------------------------------------------------------------
-- Bring in the suppliers already on the platform
-- ---------------------------------------------------------------------------
select set_config('smb.change_via', 'system', true);
select set_config('smb.change_ref', 'Copied in when the supplier table was added', true);

insert into public.supplier_services (supplier_id, package_id, service_name, service_type, description, price, timeline, markup_pct, source)
select p.supplier_id, p.id, p.name, p.category, p.summary, p.supplier_price,
       case when p.turnaround_days = 1 then '1 day' when p.turnaround_days is not null then p.turnaround_days || ' days' end,
       public.markup_for(p.supplier_id, p.category), public.supplier_source_of(p.supplier_id)
  from public.standard_packages p;

insert into public.supplier_services (supplier_id, service_name, service_type, source)
select s.id, c, c, public.supplier_source_of(s.id)
  from public.suppliers s, unnest(s.categories) as c
 where not exists (select 1 from public.supplier_services x where x.supplier_id = s.id and x.service_type = c);

select set_config('smb.change_via', '', true);
select set_config('smb.change_ref', '', true);
