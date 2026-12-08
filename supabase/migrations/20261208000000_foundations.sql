-- SMB platform, Phase 0: front door and foundations
--
-- Adds
--   organizations.type   customer | supplier | practice | smb. Exactly one `smb` organisation;
--                        its members are SMB staff (replaces profiles.is_staff).
--   customer_profiles    one per customer business: the front-door answer (new or trading).
--   suppliers.org_id     links a panel entry to the supplier's own organisation (their login).
--   event_log            append-only record of every state change: who, what, when, before/after.
--   consent_records      consents with the exact wording agreed to. Never edited; withdrawing
--                        adds a new record.
--   storage buckets      compliance-docs, contracts, deliverables. Private; files live under
--                        "<organisation id>/...".
--
-- Security: suppliers see only their own panel entry and nothing from procurement. Customers
-- see approved suppliers only. Nobody can make themselves staff, change an organisation's type,
-- or write to the event log directly. Tested in supabase/tests/rls.test.ts.

-- ---------------------------------------------------------------------------
-- Organisation types and staff
-- ---------------------------------------------------------------------------
create type public.org_type as enum ('customer', 'supplier', 'practice', 'smb');

alter table public.organizations add column type public.org_type not null default 'customer';
create unique index organizations_one_smb on public.organizations (type) where type = 'smb';

-- Owners may rename their organisation but never change its type.
revoke update on public.organizations from anon, authenticated;
grant update (name) on public.organizations to authenticated;

create function public.org_is(org uuid, t public.org_type) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organizations o where o.id = org and o.type = t);
$$;

-- True if the signed-in user belongs to any organisation of this type.
create function public.has_org_type(t public.org_type) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships m join organizations o on o.id = m.org_id
     where m.user_id = auth.uid() and o.type = t
  );
$$;

-- The one SMB organisation. Anyone flagged as staff before this migration joins it.
insert into public.organizations (name, type) values ('Start My Business', 'smb');
insert into public.memberships (org_id, user_id, role)
select o.id, p.id, 'member' from public.profiles p cross join public.organizations o
 where p.is_staff and o.type = 'smb'
on conflict do nothing;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_org_type('smb');
$$;

drop policy "users update own profile" on public.profiles;
alter table public.profiles drop column is_staff;
create policy "users update own profile" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

create policy "staff read all organizations" on public.organizations
  for select to authenticated using (public.is_staff());
create policy "staff read all memberships" on public.memberships
  for select to authenticated using (public.is_staff());
-- Memberships have no insert, update or delete policy: they're only created by sign-up
-- (handle_new_user) or by a database admin. So nobody can add themselves to the SMB org.

-- ---------------------------------------------------------------------------
-- Customer profile: the front-door answer
-- ---------------------------------------------------------------------------
create type public.business_stage as enum ('new', 'trading');

create table public.customer_profiles (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  business_stage public.business_stage,           -- null until the question is answered
  stage_answered_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Existing customer businesses get an empty profile.
insert into public.customer_profiles (org_id)
select id from public.organizations where type = 'customer';

create function public.stamp_customer_profile() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.business_stage is distinct from old.business_stage then
    new.stage_answered_at := case when new.business_stage is null then null else now() end;
  end if;
  return new;
end;
$$;
create trigger customer_profiles_stamp before update on public.customer_profiles
  for each row execute function public.stamp_customer_profile();

alter table public.customer_profiles enable row level security;
revoke insert, update, delete on public.customer_profiles from anon, authenticated;
grant update (business_stage) on public.customer_profiles to authenticated;

create policy "members and staff read customer profiles" on public.customer_profiles
  for select to authenticated using (public.is_member(org_id) or public.is_staff());
create policy "members update their customer profile" on public.customer_profiles
  for update to authenticated using (public.is_member(org_id)) with check (public.is_member(org_id));

-- ---------------------------------------------------------------------------
-- Suppliers: link the panel entry to the supplier's organisation
-- ---------------------------------------------------------------------------
alter table public.suppliers add column org_id uuid unique references public.organizations (id) on delete set null;
-- New panel entries are pending until staff approve them (self sign-ups must never be live).
alter table public.suppliers alter column approved set default false;

drop policy "signed-in users read approved suppliers" on public.suppliers;
create policy "customers read approved suppliers" on public.suppliers
  for select to authenticated using (approved and public.has_org_type('customer'));
create policy "suppliers read their own entry" on public.suppliers
  for select to authenticated using (org_id is not null and public.is_member(org_id));
-- "staff manage suppliers" (from the first migration) still applies.

-- Procurement belongs to customer businesses only.
drop policy "members manage their requests" on public.procurement_requests;
create policy "customers manage their requests" on public.procurement_requests
  for all to authenticated
  using (public.is_member(org_id) and public.org_is(org_id, 'customer'))
  with check (public.is_member(org_id) and public.org_is(org_id, 'customer'));

-- ---------------------------------------------------------------------------
-- Sign-up: create a typed organisation for each new user
-- ---------------------------------------------------------------------------
-- raw_user_meta_data is chosen by the person signing up, so treat it as untrusted:
-- only `customer` and `supplier` can be created here, never `smb` or `practice`.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  kind org_type := case when meta ->> 'account_type' = 'supplier' then 'supplier'::org_type else 'customer'::org_type end;
  stage business_stage := case meta ->> 'business_stage' when 'new' then 'new'::business_stage
                                                        when 'trading' then 'trading'::business_stage end;
  org_name text := coalesce(nullif(left(btrim(meta ->> 'business_name'), 120), ''), 'My business');
  cats text[];
  new_org uuid;
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, left(meta ->> 'full_name', 120));

  insert into organizations (name, type) values (org_name, kind) returning id into new_org;
  insert into memberships (org_id, user_id, role) values (new_org, new.id, 'owner');

  if kind = 'customer' then
    insert into customer_profiles (org_id, business_stage, stage_answered_at)
    values (new_org, stage, case when stage is not null then now() end);
  else
    select coalesce(array_agg(left(c, 80)), '{}') into cats
      from (select jsonb_array_elements_text(case when jsonb_typeof(meta -> 'categories') = 'array'
                                                  then meta -> 'categories' else '[]'::jsonb end) as c
             limit 20) x;
    insert into suppliers (org_id, name, categories, approved) values (new_org, org_name, cats, false);
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Event log (append-only)
-- ---------------------------------------------------------------------------
create table public.event_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,                 -- null when the system made the change (e.g. sign-up)
  org_id uuid,                   -- whose log this is; null = staff only. No foreign key, so
                                 -- deleting an organisation never rewrites its history.
  entity_type text not null,     -- table or object name, e.g. "suppliers"
  entity_id text not null,
  action text not null,          -- insert | update | delete, or a named action
  before jsonb,
  after jsonb
);
create index on public.event_log (org_id, at desc);
create index on public.event_log (entity_type, entity_id);

alter table public.event_log enable row level security;
revoke insert, update, delete, truncate on public.event_log from anon, authenticated;
create policy "members and staff read events" on public.event_log
  for select to authenticated using (public.is_staff() or (org_id is not null and public.is_member(org_id)));

create function public.block_event_log_change() returns trigger
language plpgsql as $$
begin
  raise exception 'The event log is append-only';
end;
$$;
create trigger event_log_no_update before update or delete on public.event_log
  for each row execute function public.block_event_log_change();
create trigger event_log_no_truncate before truncate on public.event_log
  for each statement execute function public.block_event_log_change();

-- Named events from the app (e.g. "email sent"). The actor is always the caller.
create function public.log_event(p_org uuid, p_entity_type text, p_entity_id text, p_action text,
                                 p_before jsonb default null, p_after jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not (public.is_staff() or (p_org is not null and public.is_member(p_org))) then
    raise exception 'Not allowed to log events for this organisation';
  end if;
  insert into event_log (actor_id, org_id, entity_type, entity_id, action, before, after)
  values (auth.uid(), p_org, left(p_entity_type, 60), left(p_entity_id, 120), left(p_action, 60), p_before, p_after);
end;
$$;
revoke execute on function public.log_event from public, anon;
grant execute on function public.log_event to authenticated;

-- Row changes. The trigger argument says which organisation the event belongs to:
--   a column name holding the org id, 'request' (look it up from request_id), or 'staff'.
create function public.log_row_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  scope text := tg_argv[0];
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  org uuid;
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then
    return null;
  end if;
  if scope = 'request' then
    select p.org_id into org from procurement_requests p where p.id = (r ->> 'request_id')::uuid;
  elsif scope <> 'staff' then
    org := (r ->> scope)::uuid;
  end if;
  insert into event_log (actor_id, org_id, entity_type, entity_id, action, before, after)
  values (auth.uid(), org, tg_table_name,
          coalesce(r ->> 'id', concat_ws(':', r ->> 'org_id', r ->> 'request_id', r ->> 'user_id', r ->> 'supplier_id')),
          lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end;
$$;

create trigger log_organizations after insert or update or delete on public.organizations
  for each row execute function public.log_row_change('id');
create trigger log_memberships after insert or update or delete on public.memberships
  for each row execute function public.log_row_change('org_id');
create trigger log_customer_profiles after insert or update on public.customer_profiles
  for each row execute function public.log_row_change('org_id');
create trigger log_suppliers after insert or update or delete on public.suppliers
  for each row execute function public.log_row_change('org_id');
create trigger log_procurement_requests after insert or update or delete on public.procurement_requests
  for each row execute function public.log_row_change('org_id');
create trigger log_request_invites after insert or update or delete on public.request_invites
  for each row execute function public.log_row_change('request');
create trigger log_milestones after insert or update or delete on public.milestones
  for each row execute function public.log_row_change('request');
-- Quotes hold supplier prices, which customers must not see once markup exists (Phase 1),
-- so their history is staff-only.
create trigger log_quotes after insert or update or delete on public.quotes
  for each row execute function public.log_row_change('staff');

-- ---------------------------------------------------------------------------
-- Consent records
-- ---------------------------------------------------------------------------
create type public.consent_kind as enum ('gdpr_audit', 'accountant_data_sharing', 'supplier_code_of_conduct', 'platform_terms');

create table public.consent_records (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  kind public.consent_kind not null,
  granted boolean not null,              -- false = declined or withdrawn
  wording text not null check (length(wording) between 1 and 10000),
  wording_version text not null check (length(wording_version) between 1 and 40),
  recorded_at timestamptz not null default now()
);
create index on public.consent_records (org_id, kind, recorded_at desc);

alter table public.consent_records enable row level security;
revoke update, delete, truncate on public.consent_records from anon, authenticated;
create policy "members and staff read consents" on public.consent_records
  for select to authenticated using (public.is_member(org_id) or public.is_staff());
create policy "members record their own consent" on public.consent_records
  for insert to authenticated with check (user_id = auth.uid() and public.is_member(org_id));

create trigger log_consent_records after insert on public.consent_records
  for each row execute function public.log_row_change('org_id');

-- ---------------------------------------------------------------------------
-- File storage (Supabase Storage)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values
  ('compliance-docs', 'compliance-docs', false),   -- supplier insurance, registrations, policies
  ('contracts', 'contracts', false),               -- T&Cs and engagement letters
  ('deliverables', 'deliverables', false)          -- files handed over on jobs
on conflict (id) do nothing;

-- The organisation a file belongs to: the first folder of its path, if that's a uuid.
create function public.path_org(path text) returns uuid
language plpgsql immutable as $$
begin
  return split_part(path, '/', 1)::uuid;
exception when others then
  return null;
end;
$$;

create policy "smb: members and staff read org files" on storage.objects
  for select to authenticated
  using (bucket_id in ('compliance-docs', 'contracts', 'deliverables')
         and (public.is_staff() or public.is_member(public.path_org(name))));
create policy "smb: members add org files" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('compliance-docs', 'contracts', 'deliverables')
              and public.is_member(public.path_org(name)));
create policy "smb: members change org files" on storage.objects
  for update to authenticated
  using (bucket_id in ('compliance-docs', 'contracts', 'deliverables') and public.is_member(public.path_org(name)))
  with check (bucket_id in ('compliance-docs', 'contracts', 'deliverables') and public.is_member(public.path_org(name)));
create policy "smb: members remove org files" on storage.objects
  for delete to authenticated
  using (bucket_id in ('compliance-docs', 'contracts', 'deliverables') and public.is_member(public.path_org(name)));
