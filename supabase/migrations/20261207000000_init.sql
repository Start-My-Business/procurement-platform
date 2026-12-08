-- SMB platform: initial schema
-- Run with the Supabase CLI (`supabase db push`) or paste into the SQL editor.
--
-- Model
--   organizations   a customer business. Every row of customer data belongs to one.
--   memberships     which users belong to which organization (owner / member).
--   profiles        one row per user; is_staff marks Start My Business staff.
--   suppliers       the approved supplier panel, curated by SMB staff and visible to all customers.
--   procurement_requests, request_invites, quotes, milestones   the Procurement module.
--
-- Security: row-level security is on for every table. Customers only ever see rows of
-- organizations they belong to. Staff can manage the supplier panel.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Accounts
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text,
  is_staff boolean not null default false,
  created_at timestamptz not null default now()
);

create type public.member_role as enum ('owner', 'member');

create table public.memberships (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on public.memberships (user_id);

-- Helpers used by the policies below. SECURITY DEFINER so they can read memberships
-- without recursing through memberships' own policies.
create function public.is_member(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships m where m.org_id = org and m.user_id = auth.uid());
$$;

create function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_staff from profiles p where p.id = auth.uid()), false);
$$;

-- New user: create their profile, a business for them, and make them its owner.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  new_org uuid;
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, new.raw_user_meta_data ->> 'full_name');

  insert into organizations (name)
  values (coalesce(nullif(new.raw_user_meta_data ->> 'business_name', ''), 'My business'))
  returning id into new_org;

  insert into memberships (org_id, user_id, role) values (new_org, new.id, 'owner');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;

create policy "members read their organizations" on public.organizations
  for select using (public.is_member(id));
create policy "owners rename their organizations" on public.organizations
  for update using (exists (select 1 from public.memberships m where m.org_id = id and m.user_id = auth.uid() and m.role = 'owner'));

create policy "users read own profile" on public.profiles
  for select using (id = auth.uid() or public.is_staff());
create policy "users update own profile" on public.profiles
  for update using (id = auth.uid())
  with check (id = auth.uid() and is_staff = public.is_staff());  -- users can't make themselves staff

create policy "members see co-members" on public.memberships
  for select using (public.is_member(org_id));

-- ---------------------------------------------------------------------------
-- Supplier panel (shared across customers, managed by SMB staff)
-- ---------------------------------------------------------------------------
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  categories text[] not null default '{}',
  quality numeric(2,1) check (quality between 0 and 5),       -- average quality score, 0-5
  on_time_pct int check (on_time_pct between 0 and 100),       -- % of jobs delivered on time
  csat numeric(2,1) check (csat between 0 and 5),              -- customer satisfaction, 0-5
  jobs int not null default 0,
  typical_days int,
  price_band text check (price_band in ('£', '££', '£££')),
  location text,
  notes text,
  regulated_by text,                                           -- e.g. "SRA", "ICAEW"
  approved boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.suppliers using gin (categories);

alter table public.suppliers enable row level security;
create policy "signed-in users read approved suppliers" on public.suppliers
  for select to authenticated using (approved or public.is_staff());
create policy "staff manage suppliers" on public.suppliers
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- ---------------------------------------------------------------------------
-- Procurement
-- ---------------------------------------------------------------------------
create type public.request_status as enum ('quotes', 'underway', 'completed', 'cancelled');

create table public.procurement_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  title text not null,
  category text not null,
  need text not null,
  budget numeric(12,2),
  needed_by date,
  -- {summary, deliverables[], acceptance[], assumptions[], questions[]}
  scope jsonb not null,
  -- {time, cost, quality, satisfaction}; integers summing to ~100
  weights jsonb not null default '{"time":25,"cost":35,"quality":25,"satisfaction":15}',
  status public.request_status not null default 'quotes',
  quote_deadline date,
  message text,
  awarded_to uuid references public.suppliers (id),
  awarded_price numeric(12,2),
  start_date date,
  finish_date date,
  awarded_at timestamptz,
  completed_at timestamptz,
  -- {quality 1-5, satisfaction 1-5, onTime boolean, comment}
  rating jsonb,
  created_at timestamptz not null default now()
);
create index on public.procurement_requests (org_id, created_at desc);

create table public.request_invites (
  request_id uuid not null references public.procurement_requests (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id),
  status text not null default 'Invited',   -- Invited | Quoted | Declined | Awarded | Not selected
  fit int,                                   -- 0-100 match score
  reason text,
  primary key (request_id, supplier_id)
);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.procurement_requests (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id),
  price numeric(12,2) not null check (price > 0),
  start_date date not null,
  finish_date date not null check (finish_date >= start_date),
  notes text,
  submitted_at timestamptz not null default now(),
  unique (request_id, supplier_id)
);

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.procurement_requests (id) on delete cascade,
  position int not null,
  label text not null,
  done boolean not null default false,
  done_at timestamptz
);
create index on public.milestones (request_id, position);

alter table public.procurement_requests enable row level security;
alter table public.request_invites enable row level security;
alter table public.quotes enable row level security;
alter table public.milestones enable row level security;

create policy "members manage their requests" on public.procurement_requests
  for all to authenticated using (public.is_member(org_id)) with check (public.is_member(org_id));

-- Child tables follow their request's organization.
create function public.can_access_request(req uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from procurement_requests r where r.id = req and is_member(r.org_id));
$$;

create policy "members manage invites" on public.request_invites
  for all to authenticated using (public.can_access_request(request_id)) with check (public.can_access_request(request_id));
create policy "members manage quotes" on public.quotes
  for all to authenticated using (public.can_access_request(request_id)) with check (public.can_access_request(request_id));
create policy "members manage milestones" on public.milestones
  for all to authenticated using (public.can_access_request(request_id)) with check (public.can_access_request(request_id));

-- Award a request to one supplier's quote. Runs as the calling user (security invoker),
-- so row-level security still applies, and everything changes in one transaction.
create function public.award_request(req uuid, sup uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare
  q quotes%rowtype;
begin
  select * into q from quotes where request_id = req and supplier_id = sup;
  if not found then
    raise exception 'No quote from this supplier';
  end if;

  update procurement_requests
     set status = 'underway', awarded_to = sup, awarded_price = q.price,
         start_date = q.start_date, finish_date = q.finish_date, awarded_at = now()
   where id = req and status = 'quotes';
  if not found then
    raise exception 'Request is not open for quotes';
  end if;

  update request_invites
     set status = case when supplier_id = sup then 'Awarded'
                       when exists (select 1 from quotes x where x.request_id = req and x.supplier_id = request_invites.supplier_id) then 'Not selected'
                       else status end
   where request_id = req;

  insert into milestones (request_id, position, label)
  select req, d.ord - 1, d.label
    from procurement_requests r,
         jsonb_array_elements_text(r.scope -> 'deliverables') with ordinality as d(label, ord)
   where r.id = req;
end;
$$;
