-- SMB platform, Phase 1: procurement, complete
--
-- Adds
--   markup_rules           SMB markup: per supplier, per category, or the platform fallback
--                          (a 15% PLACEHOLDER until SMB decides, docs/DECISIONS.md B1 and P1-1).
--   standard_packages      fixed-price packages, owned by a supplier, priced in supplier prices;
--                          staff confirm the price (until then customers see "Sample price").
--   supplier_terms         terms of business and engagement letters. Every save is a new,
--                          unchangeable version; quotes point at the version they were sent with.
--   quote_pricing          the supplier price and markup behind each quote (never customer-readable).
--   job_pricing            the supplier price behind each awarded job (never customer-readable).
--   request_terms_acceptances  what the customer accepted before work started, with the wording.
--   return_events          milestones returned as supplier error or client change.
--   change_requests        change control in both directions (+ change_request_pricing).
--
-- Changes
--   quotes.price  → quote_pricing.supplier_price; quotes now hold the customer price only.
--   milestones    → open | submitted | accepted | returned, marked by the supplier.
--   procurement_requests: standard or custom scope, the package it came from, baselines.
--   suppliers: KPI columns (Supplier Code of Conduct, section 10).
--
-- Security model
--   Customers read their own requests and everything on them that's priced in customer prices.
--   They never see supplier prices or markup: those live only in quote_pricing, job_pricing,
--   change_request_pricing, markup_rules and standard_packages, which customers can't read.
--   Suppliers read RFQs sent to them and their own jobs through supplier_work(), which leaves
--   out the customer's budget and only names the customer once the job is theirs.
--   Every change to a request goes through one of the functions below (security definer), which
--   checks who is calling and what state the request is in. Nobody writes these tables directly.
-- Tested in supabase/tests/procurement.test.ts.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- True if the signed-in user belongs to the supplier's own organisation.
create function public.is_my_supplier(sup uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from suppliers s where s.id = sup and s.org_id is not null and is_member(s.org_id));
$$;

-- The supplier panel entry the signed-in user acts for (one supplier organisation per person).
create function public.my_supplier_id() returns uuid
language sql stable security definer set search_path = public as $$
  select s.id from suppliers s join memberships m on m.org_id = s.org_id
   where m.user_id = auth.uid() order by s.created_at limit 1;
$$;

-- True if the request was awarded to the signed-in user's supplier.
create function public.is_my_job(req uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from procurement_requests r where r.id = req and r.awarded_to is not null and is_my_supplier(r.awarded_to));
$$;

-- Services that normally need a letter of engagement (procurement.html EL_REQUIRED).
create function public.el_required(category text) returns boolean
language sql immutable as $$
  select category in ('Legal assistance & contracts', 'Trade mark', 'Bookkeeping & accounting',
                      'SEIS & EIS', 'Startup funding', 'Company formation');
$$;

-- Customer price = supplier price plus markup, to the nearest pound (as in procurement.html).
create function public.with_markup(supplier_price numeric, pct numeric) returns numeric
language sql immutable as $$
  select round(supplier_price * (1 + pct / 100), 0);
$$;
-- And back again, for a price a customer proposes in a change request.
create function public.without_markup(customer_price numeric, pct numeric) returns numeric
language sql immutable as $$
  select round(customer_price / (1 + pct / 100), 2);
$$;

-- ---------------------------------------------------------------------------
-- Markup
-- ---------------------------------------------------------------------------
create table public.markup_rules (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid references public.suppliers (id) on delete cascade,
  category text,
  percent numeric(5,2) not null check (percent between 0 and 100),
  is_placeholder boolean not null default false,
  note text check (length(note) <= 300),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  -- A rule is for one supplier, or one category, or (neither) the whole platform.
  check (supplier_id is null or category is null)
);
create unique index markup_rules_scope on public.markup_rules (coalesce(supplier_id::text, ''), coalesce(category, ''));

insert into public.markup_rules (percent, is_placeholder, note)
values (15, true, 'PLACEHOLDER until SMB sets the markup (docs/DECISIONS.md B1).');

alter table public.markup_rules enable row level security;
create policy "staff manage markup" on public.markup_rules
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
-- Suppliers see the rules that apply to them: their fee is pre-agreed and shown in their portal.
create policy "suppliers read their markup" on public.markup_rules
  for select to authenticated
  using (public.has_org_type('supplier') and (supplier_id is null or public.is_my_supplier(supplier_id)));

create trigger log_markup_rules after insert or update or delete on public.markup_rules
  for each row execute function public.log_row_change('staff');

-- The markup for a supplier and category: supplier rule, then category rule, then platform.
create function public.markup_for(sup uuid, cat text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select percent from markup_rules where supplier_id = sup),
    (select percent from markup_rules where supplier_id is null and category = cat),
    (select percent from markup_rules where supplier_id is null and category is null),
    15);
$$;
-- Only used inside the functions below: a customer must not be able to ask for the markup.
revoke execute on function public.markup_for from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Supplier KPIs (Supplier Code of Conduct, section 10). Kept up to date at sign-off.
-- ---------------------------------------------------------------------------
alter table public.suppliers
  add column kpi_time int check (kpi_time between 0 and 100),        -- (quote timeliness + on-time delivery) / 2
  add column kpi_quality int check (kpi_quality between 0 and 100),  -- % of jobs with no supplier-error returns
  add column kpi_cost int check (kpi_cost between 0 and 100),        -- on-budget rate: needs invoices (B3), null until then
  add column kpi_updated_at timestamptz;

-- ---------------------------------------------------------------------------
-- Terms of business and engagement letters
-- ---------------------------------------------------------------------------
create type public.terms_kind as enum ('terms', 'engagement_letter');

create table public.supplier_terms (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  kind public.terms_kind not null,
  version text not null check (length(version) between 1 and 20),
  body text check (length(body) between 1 and 50000),           -- typed text, or
  file_path text check (length(file_path) <= 300),               -- a PDF in the contracts bucket
  file_name text check (length(file_name) <= 200),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check ((body is null) <> (file_path is null))
);
create index on public.supplier_terms (supplier_id, kind, created_at desc);

alter table public.supplier_terms enable row level security;
revoke update, delete, truncate on public.supplier_terms from anon, authenticated;
create policy "suppliers add their own terms" on public.supplier_terms
  for insert to authenticated
  with check (public.is_my_supplier(supplier_id) and created_by = auth.uid()
              and (file_path is null or public.path_org(file_path) = (select s.org_id from public.suppliers s where s.id = supplier_id)));
create policy "suppliers and staff read terms" on public.supplier_terms
  for select to authenticated using (public.is_my_supplier(supplier_id) or public.is_staff());
-- Terms are attached to every quote, so any customer can read an approved supplier's terms.
create policy "customers read approved suppliers' terms" on public.supplier_terms
  for select to authenticated
  using (public.has_org_type('customer') and exists (select 1 from public.suppliers s where s.id = supplier_id and s.approved));

create trigger log_supplier_terms after insert on public.supplier_terms
  for each row execute function public.log_row_change('staff');

-- The newest version of each kind for a supplier.
create function public.current_terms(sup uuid, k public.terms_kind) returns uuid
language sql stable security definer set search_path = public as $$
  select id from supplier_terms where supplier_id = sup and kind = k order by created_at desc, id limit 1;
$$;
revoke execute on function public.current_terms from public, anon, authenticated;

-- Files: customers can read a terms PDF they can read the terms of. A terms PDF, once used,
-- can't be replaced or removed, so a quote's snapshot never changes underneath it.
create function public.is_terms_file(path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from supplier_terms where file_path = path);
$$;
create policy "smb: customers read supplier terms files" on storage.objects
  for select to authenticated
  using (bucket_id = 'contracts' and exists (select 1 from public.supplier_terms t where t.file_path = name));
create policy "smb: terms files are kept" on storage.objects
  as restrictive for update to authenticated
  using (not (bucket_id = 'contracts' and public.is_terms_file(name)));
create policy "smb: terms files are never removed" on storage.objects
  as restrictive for delete to authenticated
  using (not (bucket_id = 'contracts' and public.is_terms_file(name)));

-- ---------------------------------------------------------------------------
-- Standard packages
-- ---------------------------------------------------------------------------
create table public.standard_packages (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  category text not null check (length(category) between 1 and 80),
  name text not null check (length(name) between 1 and 80),
  summary text not null default '' check (length(summary) <= 500),
  deliverables text[] not null check (cardinality(deliverables) between 1 and 15),
  acceptance text[] not null default '{}' check (cardinality(acceptance) <= 15),
  turnaround_days int not null check (turnaround_days between 1 and 365),
  supplier_price numeric(12,2) not null check (supplier_price > 0 and supplier_price <= 10000000),
  price_confirmed boolean not null default false,
  price_confirmed_by uuid references auth.users (id) on delete set null,
  price_confirmed_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.standard_packages (category) where active;

-- Only staff confirm prices. A supplier's price change puts the "Sample price" label back.
create function public.guard_package() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if not public.is_staff() then new.price_confirmed := false; end if;
  else
    new.supplier_id := old.supplier_id;
    if not public.is_staff() then
      new.price_confirmed := old.price_confirmed;
      new.price_confirmed_by := old.price_confirmed_by;
      new.price_confirmed_at := old.price_confirmed_at;
    end if;
    if new.supplier_price <> old.supplier_price and not (public.is_staff() and new.price_confirmed) then
      new.price_confirmed := false;
    end if;
  end if;
  if new.price_confirmed and (tg_op = 'INSERT' or not old.price_confirmed) then
    new.price_confirmed_by := auth.uid();
    new.price_confirmed_at := now();
  elsif not new.price_confirmed then
    new.price_confirmed_by := null;
    new.price_confirmed_at := null;
  end if;
  return new;
end;
$$;
create trigger standard_packages_guard before insert or update on public.standard_packages
  for each row execute function public.guard_package();

alter table public.standard_packages enable row level security;
-- Customers have no access to this table (it holds supplier prices): they use package_offers().
create policy "suppliers manage their packages" on public.standard_packages
  for all to authenticated using (public.is_my_supplier(supplier_id)) with check (public.is_my_supplier(supplier_id));
create policy "staff manage packages" on public.standard_packages
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

create trigger log_standard_packages after insert or update or delete on public.standard_packages
  for each row execute function public.log_row_change('staff');

-- What a customer sees: customer price, "Sample price" until confirmed, and who delivers it.
create function public.package_offers(cat text default null)
returns table (id uuid, category text, name text, summary text, deliverables text[], acceptance text[],
               turnaround_days int, customer_price numeric, sample boolean, supplier_id uuid, supplier_name text)
language sql stable security definer set search_path = public as $$
  select p.id, p.category, p.name, p.summary, p.deliverables, p.acceptance, p.turnaround_days,
         with_markup(p.supplier_price, markup_for(p.supplier_id, p.category)), not p.price_confirmed, s.id, s.name
    from standard_packages p join suppliers s on s.id = p.supplier_id
   where p.active and s.approved and (cat is null or p.category = cat)
     and (has_org_type('customer') or is_staff())
   order by 8, p.name;
$$;

-- ---------------------------------------------------------------------------
-- Requests, quotes, invites, milestones: Phase 1 columns
-- ---------------------------------------------------------------------------
alter table public.procurement_requests
  add column scope_type text not null default 'custom' check (scope_type in ('custom', 'standard')),
  add column package_id uuid references public.standard_packages (id) on delete set null,
  -- The standard package a custom scope started from: {name, price (customer), summary, deliverables, acceptance}.
  add column base jsonb,
  add column baseline_price numeric(12,2),   -- customer price agreed at award
  add column baseline_finish_date date;       -- finish date agreed at award
-- awarded_price and finish_date are the current baselines: they move only with agreed changes.
-- rating: {time, cost, quality (1-5), satisfaction (their mean), onTime (measured), comment}

alter table public.request_invites add column responded_at timestamptz;

create table public.quote_pricing (
  quote_id uuid primary key references public.quotes (id) on delete cascade,
  supplier_price numeric(12,2) not null check (supplier_price > 0),
  markup_pct numeric(5,2) not null
);

alter table public.quotes
  add column customer_price numeric(12,2),
  add column on_time boolean not null default true,     -- sent by the quote deadline (Time KPI)
  add column terms_id uuid references public.supplier_terms (id),
  add column el_id uuid references public.supplier_terms (id);

-- Existing quotes: their price was the supplier price. Move it out of customers' reach.
insert into public.quote_pricing (quote_id, supplier_price, markup_pct)
select q.id, q.price, public.markup_for(q.supplier_id, r.category)
  from public.quotes q join public.procurement_requests r on r.id = q.request_id;
update public.quotes q set customer_price = public.with_markup(p.supplier_price, p.markup_pct)
  from public.quote_pricing p where p.quote_id = q.id;
alter table public.quotes drop column price;
alter table public.quotes alter column customer_price set not null;

create table public.job_pricing (
  request_id uuid primary key references public.procurement_requests (id) on delete cascade,
  markup_pct numeric(5,2) not null,
  supplier_price numeric(12,2) not null,           -- current, after agreed changes
  baseline_supplier_price numeric(12,2) not null   -- at award
);

-- Existing awarded jobs: their awarded price was the supplier price too.
insert into public.job_pricing (request_id, markup_pct, supplier_price, baseline_supplier_price)
select r.id, public.markup_for(r.awarded_to, r.category), r.awarded_price, r.awarded_price
  from public.procurement_requests r where r.awarded_to is not null and r.awarded_price is not null;
update public.procurement_requests r
   set awarded_price = public.with_markup(j.supplier_price, j.markup_pct),
       baseline_price = public.with_markup(j.supplier_price, j.markup_pct),
       baseline_finish_date = r.finish_date
  from public.job_pricing j where j.request_id = r.id;

create type public.milestone_status as enum ('open', 'submitted', 'accepted', 'returned');
alter table public.milestones
  add column status public.milestone_status not null default 'open',
  add column supplier_note text check (length(supplier_note) <= 1000),
  add column submitted_at timestamptz,
  add column accepted_at timestamptz;
update public.milestones set status = 'accepted', accepted_at = done_at where done;
alter table public.milestones drop column done, drop column done_at;

create type public.return_category as enum ('supplier_error', 'client_change');
create table public.return_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.procurement_requests (id) on delete cascade,
  milestone_id uuid references public.milestones (id) on delete set null,
  milestone_label text not null,
  category public.return_category not null,
  reason text not null check (length(reason) between 1 and 1000),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.return_events (request_id);

create type public.party as enum ('customer', 'supplier');
create type public.change_status as enum ('pending', 'approved', 'rejected');
create table public.change_requests (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.procurement_requests (id) on delete cascade,
  raised_by public.party not null,
  raised_by_user uuid references auth.users (id) on delete set null,
  description text not null check (length(description) between 1 and 2000),
  new_customer_price numeric(12,2) check (new_customer_price > 0),
  new_finish date,
  status public.change_status not null default 'pending',
  responded_by uuid references auth.users (id) on delete set null,
  responded_at timestamptz,
  from_return uuid references public.return_events (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.change_requests (request_id, created_at);

create table public.change_request_pricing (
  change_id uuid primary key references public.change_requests (id) on delete cascade,
  new_supplier_price numeric(12,2) not null check (new_supplier_price > 0)
);

create table public.request_terms_acceptances (
  request_id uuid primary key references public.procurement_requests (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id),
  terms_id uuid references public.supplier_terms (id),
  el_id uuid references public.supplier_terms (id),
  wording text not null,
  accepted_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Access: reading
-- ---------------------------------------------------------------------------
-- From now on every write goes through the functions below.
drop policy "customers manage their requests" on public.procurement_requests;
drop policy "members manage invites" on public.request_invites;
drop policy "members manage quotes" on public.quotes;
drop policy "members manage milestones" on public.milestones;
revoke insert, update, delete, truncate on public.procurement_requests, public.request_invites, public.quotes,
  public.milestones, public.quote_pricing, public.job_pricing, public.return_events, public.change_requests,
  public.change_request_pricing, public.request_terms_acceptances from anon, authenticated;

create or replace function public.can_access_request(req uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from procurement_requests r where r.id = req and is_member(r.org_id) and org_is(r.org_id, 'customer'));
$$;

create policy "customers read their requests" on public.procurement_requests
  for select to authenticated using (public.is_member(org_id) and public.org_is(org_id, 'customer'));
create policy "customers read invites on their requests" on public.request_invites
  for select to authenticated using (public.can_access_request(request_id));
create policy "customers read quotes on their requests" on public.quotes
  for select to authenticated using (public.can_access_request(request_id));
create policy "customers read milestones on their requests" on public.milestones
  for select to authenticated using (public.can_access_request(request_id));
create policy "customers read returns on their requests" on public.return_events
  for select to authenticated using (public.can_access_request(request_id));
create policy "customers read changes on their requests" on public.change_requests
  for select to authenticated using (public.can_access_request(request_id));
create policy "customers read their acceptances" on public.request_terms_acceptances
  for select to authenticated using (public.can_access_request(request_id));
-- Suppliers read their own quote pricing directly (their portal also uses supplier_work()).
create policy "suppliers read their quotes" on public.quotes
  for select to authenticated using (public.is_my_supplier(supplier_id));
create policy "suppliers read their job pricing" on public.job_pricing
  for select to authenticated
  using (public.is_my_job(request_id));
create policy "suppliers read their quote pricing" on public.quote_pricing
  for select to authenticated
  using (exists (select 1 from public.quotes q where q.id = quote_id and public.is_my_supplier(q.supplier_id)));

do $$
declare t text;
begin
  foreach t in array array['procurement_requests', 'request_invites', 'quotes', 'quote_pricing', 'milestones', 'job_pricing',
                           'return_events', 'change_requests', 'change_request_pricing', 'request_terms_acceptances'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "staff read %s" on public.%I for select to authenticated using (public.is_staff())', t, t);
  end loop;
end $$;

-- Event history: quotes no longer hold supplier prices, so customers may see them. The
-- supplier-price tables are logged for staff only.
drop trigger log_quotes on public.quotes;
create trigger log_quotes after insert or update or delete on public.quotes
  for each row execute function public.log_row_change('request');
create trigger log_quote_pricing after insert or update or delete on public.quote_pricing
  for each row execute function public.log_row_change('staff');
create trigger log_job_pricing after insert or update or delete on public.job_pricing
  for each row execute function public.log_row_change('staff');
create trigger log_return_events after insert on public.return_events
  for each row execute function public.log_row_change('request');
create trigger log_change_requests after insert or update on public.change_requests
  for each row execute function public.log_row_change('request');
create trigger log_change_request_pricing after insert on public.change_request_pricing
  for each row execute function public.log_row_change('staff');
create trigger log_request_terms_acceptances after insert on public.request_terms_acceptances
  for each row execute function public.log_row_change('request');

-- ---------------------------------------------------------------------------
-- Writing: one function per step of the flow
-- ---------------------------------------------------------------------------
create function public.require_customer_of(req uuid) returns procurement_requests
language plpgsql stable security definer set search_path = public as $$
declare r procurement_requests;
begin
  select * into r from procurement_requests where id = req;
  if not found or not (is_member(r.org_id) and org_is(r.org_id, 'customer')) then
    raise exception 'Request not found' using errcode = '42501';
  end if;
  return r;
end;
$$;
revoke execute on function public.require_customer_of from public, anon, authenticated;

-- The side the signed-in user is on for this request, or an error.
create function public.party_of(req uuid) returns party
language plpgsql stable security definer set search_path = public as $$
declare r procurement_requests;
begin
  select * into r from procurement_requests where id = req;
  if found and is_member(r.org_id) and org_is(r.org_id, 'customer') then return 'customer'; end if;
  if found and r.awarded_to is not null and is_my_supplier(r.awarded_to) then return 'supplier'; end if;
  raise exception 'Request not found' using errcode = '42501';
end;
$$;
revoke execute on function public.party_of from public, anon, authenticated;

-- Milestones from the scope's deliverables, and the supplier-price record, at award.
create function public.start_job(req uuid, sup uuid, sup_price numeric, pct numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into job_pricing (request_id, markup_pct, supplier_price, baseline_supplier_price)
  values (req, pct, sup_price, sup_price);
  insert into milestones (request_id, position, label)
  select req, d.ord - 1, left(d.label, 300)
    from procurement_requests r, jsonb_array_elements_text(r.scope -> 'deliverables') with ordinality as d(label, ord)
   where r.id = req;
end;
$$;
revoke execute on function public.start_job from public, anon, authenticated;

create function public.record_acceptance(req uuid, sup uuid, t uuid, el uuid, accept_terms boolean, accept_el boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  tv text := (select version from supplier_terms where id = t);
  ev text := (select version from supplier_terms where id = el);
  words text[] := '{}';
begin
  if t is not null and not coalesce(accept_terms, false) then
    raise exception 'Please accept the supplier''s terms of business before awarding.';
  end if;
  if el is not null and not coalesce(accept_el, false) then
    raise exception 'Please acknowledge the engagement letter before awarding.';
  end if;
  if t is null and el is null then return; end if;
  if t is not null then words := words || format('I confirm I have read and accept the supplier''s terms of business (v%s)', tv); end if;
  if el is not null then words := words || format('I acknowledge receipt of this letter of engagement (v%s) and agree to its terms', ev); end if;
  insert into request_terms_acceptances (request_id, supplier_id, terms_id, el_id, wording, accepted_by)
  values (req, sup, t, el, array_to_string(words, E'\n'), auth.uid());
end;
$$;
revoke execute on function public.record_acceptance from public, anon, authenticated;

-- Path B (changed) and Path C: create a request for quotes and invite suppliers.
-- p: {title, category, need, budget, neededBy, scope, weights, quoteDeadline, message, packageId,
--     invites: [{supplierId, fit, reason}]}
create function public.create_rfq(org uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  req uuid;
  pkg standard_packages;
  base jsonb;
  inv jsonb := coalesce(p -> 'invites', '[]'::jsonb);
  n int;
begin
  if not (is_member(org) and org_is(org, 'customer')) then
    raise exception 'Only customers can request quotes' using errcode = '42501';
  end if;
  if jsonb_typeof(inv) <> 'array' or jsonb_array_length(inv) not between 1 and 10 then
    raise exception 'Pick between 1 and 10 suppliers';
  end if;
  select count(distinct s.id) into n
    from jsonb_array_elements(inv) i join suppliers s on s.id::text = i ->> 'supplierId'
   where s.approved and (p ->> 'category') = any (s.categories);
  if n <> jsonb_array_length(inv) then
    raise exception 'Every supplier must be approved for this service, and picked once';
  end if;
  if (p ->> 'quoteDeadline')::date < current_date then
    raise exception 'The quote deadline can''t be in the past';
  end if;
  if jsonb_typeof(p -> 'scope' -> 'deliverables') <> 'array' or jsonb_array_length(p -> 'scope' -> 'deliverables') not between 1 and 15 then
    raise exception 'Add between 1 and 15 deliverables';
  end if;
  if p ->> 'packageId' is not null then
    select * into pkg from standard_packages where id = (p ->> 'packageId')::uuid and active;
    if found then
      base := jsonb_build_object('name', pkg.name, 'summary', pkg.summary,
                                 'price', with_markup(pkg.supplier_price, markup_for(pkg.supplier_id, pkg.category)),
                                 'deliverables', to_jsonb(pkg.deliverables), 'acceptance', to_jsonb(pkg.acceptance));
    end if;
  end if;

  insert into procurement_requests (org_id, created_by, title, category, need, budget, needed_by, scope, weights,
                                    quote_deadline, message, scope_type, package_id, base)
  values (org, auth.uid(), left(p ->> 'title', 90), p ->> 'category', left(p ->> 'need', 3000),
          nullif(p ->> 'budget', '')::numeric, nullif(p ->> 'neededBy', '')::date, p -> 'scope',
          coalesce(p -> 'weights', '{"time":25,"cost":35,"quality":25,"satisfaction":15}'),
          (p ->> 'quoteDeadline')::date, left(p ->> 'message', 3000), 'custom', pkg.id, base)
  returning id into req;

  insert into request_invites (request_id, supplier_id, status, fit, reason)
  select req, (i ->> 'supplierId')::uuid, 'Invited', (i ->> 'fit')::int, left(i ->> 'reason', 300)
    from jsonb_array_elements(inv) i;
  return req;
end;
$$;

-- Path A, and Path B with the scope unchanged: order a package at its price. No quotes.
create function public.order_package(org uuid, pkg_id uuid, accept_terms boolean default false, accept_el boolean default false)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pkg standard_packages;
  sup suppliers;
  pct numeric;
  price numeric;
  t uuid;
  el uuid;
  req uuid;
  finish date;
begin
  if not (is_member(org) and org_is(org, 'customer')) then
    raise exception 'Only customers can place orders' using errcode = '42501';
  end if;
  select * into pkg from standard_packages where id = pkg_id and active;
  select * into sup from suppliers where id = pkg.supplier_id and approved;
  if pkg.id is null or sup.id is null then
    raise exception 'This package isn''t available any more';
  end if;
  pct := markup_for(sup.id, pkg.category);
  price := with_markup(pkg.supplier_price, pct);
  t := current_terms(sup.id, 'terms');
  el := case when el_required(pkg.category) then current_terms(sup.id, 'engagement_letter') end;
  finish := current_date + pkg.turnaround_days;

  insert into procurement_requests (org_id, created_by, title, category, need, scope, status, scope_type, package_id, base,
                                    awarded_to, awarded_price, baseline_price, start_date, finish_date, baseline_finish_date, awarded_at)
  values (org, auth.uid(), left(pkg.category || ': ' || pkg.name, 90), pkg.category, 'Standard package: ' || pkg.name,
          jsonb_build_object('summary', pkg.summary, 'deliverables', to_jsonb(pkg.deliverables), 'acceptance', to_jsonb(pkg.acceptance),
                             'assumptions', '[]'::jsonb, 'questions', '[]'::jsonb),
          'underway', 'standard', pkg.id,
          jsonb_build_object('name', pkg.name, 'summary', pkg.summary, 'price', price, 'sample', not pkg.price_confirmed,
                             'deliverables', to_jsonb(pkg.deliverables), 'acceptance', to_jsonb(pkg.acceptance)),
          sup.id, price, price, current_date, finish, finish, now())
  returning id into req;

  perform record_acceptance(req, sup.id, t, el, accept_terms, accept_el);
  perform start_job(req, sup.id, pkg.supplier_price, pct);
  return req;
end;
$$;

create function public.cancel_request(req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r procurement_requests := require_customer_of(req);
begin
  if r.status <> 'quotes' then raise exception 'Only a request still taking quotes can be cancelled'; end if;
  update procurement_requests set status = 'cancelled' where id = req;
end;
$$;

-- A supplier's fixed-price quote. Their current terms (and engagement letter, for services
-- that need one) are attached as they stand now: that's the snapshot.
create function public.submit_quote(req uuid, price numeric, start_on date, finish_on date, notes text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  r procurement_requests;
  sup uuid;
  pct numeric;
  q uuid;
begin
  select * into r from procurement_requests where id = req;
  select i.supplier_id into sup from request_invites i where i.request_id = req and is_my_supplier(i.supplier_id);
  if r.id is null or sup is null then raise exception 'Request not found' using errcode = '42501'; end if;
  if r.status <> 'quotes' then raise exception 'This request is no longer taking quotes'; end if;
  if not exists (select 1 from suppliers where id = sup and approved) then raise exception 'Your supplier account isn''t approved'; end if;
  if price is null or price <= 0 or price > 10000000 then raise exception 'Enter a price'; end if;
  if start_on is null or finish_on is null or finish_on < start_on then
    raise exception 'Add a start date and a finish date after the start';
  end if;
  pct := markup_for(sup, r.category);

  insert into quotes (request_id, supplier_id, customer_price, start_date, finish_date, notes, submitted_at, on_time, terms_id, el_id)
  values (req, sup, with_markup(price, pct), start_on, finish_on, left(nullif(btrim(notes), ''), 1000), now(),
          r.quote_deadline is null or current_date <= r.quote_deadline,
          current_terms(sup, 'terms'), case when el_required(r.category) then current_terms(sup, 'engagement_letter') end)
  on conflict (request_id, supplier_id) do update
    set customer_price = excluded.customer_price, start_date = excluded.start_date, finish_date = excluded.finish_date,
        notes = excluded.notes, submitted_at = excluded.submitted_at, terms_id = excluded.terms_id, el_id = excluded.el_id,
        on_time = quotes.on_time and excluded.on_time
  returning id into q;
  insert into quote_pricing (quote_id, supplier_price, markup_pct) values (q, price, pct)
  on conflict (quote_id) do update set supplier_price = excluded.supplier_price, markup_pct = excluded.markup_pct;

  update request_invites set status = 'Quoted', responded_at = coalesce(responded_at, now())
   where request_id = req and supplier_id = sup;
end;
$$;

create function public.decline_quote(req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r procurement_requests;
  sup uuid;
begin
  select * into r from procurement_requests where id = req;
  select i.supplier_id into sup from request_invites i where i.request_id = req and is_my_supplier(i.supplier_id);
  if r.id is null or sup is null then raise exception 'Request not found' using errcode = '42501'; end if;
  if r.status <> 'quotes' then raise exception 'This request is no longer taking quotes'; end if;
  delete from quotes where request_id = req and supplier_id = sup;
  update request_invites set status = 'Declined', responded_at = coalesce(responded_at, now())
   where request_id = req and supplier_id = sup;
end;
$$;

-- Award one quote. If it came with terms or an engagement letter, the customer must accept
-- them here (the T&Cs / EL diamond on the workflow map).
drop function public.award_request(uuid, uuid);
create function public.award_request(req uuid, sup uuid, accept_terms boolean default false, accept_el boolean default false)
returns void
language plpgsql security definer set search_path = public as $$
declare
  r procurement_requests := require_customer_of(req);
  q quotes;
  qp quote_pricing;
begin
  if r.status <> 'quotes' then raise exception 'Request is not open for quotes'; end if;
  select * into q from quotes where request_id = req and supplier_id = sup;
  if not found then raise exception 'No quote from this supplier'; end if;
  select * into qp from quote_pricing where quote_id = q.id;

  update procurement_requests
     set status = 'underway', awarded_to = sup, awarded_price = q.customer_price, baseline_price = q.customer_price,
         start_date = q.start_date, finish_date = q.finish_date, baseline_finish_date = q.finish_date, awarded_at = now()
   where id = req;
  update request_invites
     set status = case when supplier_id = sup then 'Awarded'
                       when exists (select 1 from quotes x where x.request_id = req and x.supplier_id = request_invites.supplier_id) then 'Not selected'
                       else status end
   where request_id = req;
  perform record_acceptance(req, sup, q.terms_id, q.el_id, accept_terms, accept_el);
  perform start_job(req, sup, qp.supplier_price, qp.markup_pct);
end;
$$;

-- The supplier marks a milestone complete; the customer accepts it or returns it.
create function public.submit_milestone(ms uuid, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m milestones;
begin
  select * into m from milestones where id = ms;
  if not found or party_of(m.request_id) <> 'supplier' then raise exception 'Milestone not found' using errcode = '42501'; end if;
  if (select status from procurement_requests where id = m.request_id) <> 'underway' then raise exception 'This job isn''t underway'; end if;
  if m.status not in ('open', 'returned') then raise exception 'This milestone is already with the customer'; end if;
  update milestones set status = 'submitted', submitted_at = now(), supplier_note = left(nullif(btrim(note), ''), 1000) where id = ms;
end;
$$;

create function public.accept_milestone(ms uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m milestones;
begin
  select * into m from milestones where id = ms;
  if not found or party_of(m.request_id) <> 'customer' then raise exception 'Milestone not found' using errcode = '42501'; end if;
  if (select status from procurement_requests where id = m.request_id) <> 'underway' then raise exception 'This job isn''t underway'; end if;
  if m.status <> 'submitted' then raise exception 'The supplier hasn''t marked this milestone complete yet'; end if;
  update milestones set status = 'accepted', accepted_at = now() where id = ms;
end;
$$;

-- Supplier error: a rework event against the supplier's Quality KPI. Client change: no
-- penalty, and it's recorded as an agreed change (as in procurement.html).
create function public.return_milestone(ms uuid, cat return_category, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  m milestones;
  ev uuid;
begin
  select * into m from milestones where id = ms;
  if not found or party_of(m.request_id) <> 'customer' then raise exception 'Milestone not found' using errcode = '42501'; end if;
  if (select status from procurement_requests where id = m.request_id) <> 'underway' then raise exception 'This job isn''t underway'; end if;
  if m.status not in ('submitted', 'accepted') then raise exception 'Only a milestone the supplier has marked complete can be returned'; end if;
  if nullif(btrim(reason), '') is null then raise exception 'Add a brief reason before logging the return'; end if;
  update milestones set status = 'returned', accepted_at = null where id = ms;
  insert into return_events (request_id, milestone_id, milestone_label, category, reason)
  values (m.request_id, ms, m.label, cat, left(btrim(reason), 1000)) returning id into ev;
  if cat = 'client_change' then
    insert into change_requests (request_id, raised_by, raised_by_user, description, status, responded_by, responded_at, from_return)
    values (m.request_id, 'customer', auth.uid(), left('Client returned milestone: ' || btrim(reason), 2000), 'approved', auth.uid(), now(), ev);
  end if;
end;
$$;

-- Change control. Each side proposes a price in its own terms (P1-10); the other side answers.
create function public.raise_change(req uuid, description text, new_price numeric default null, new_finish date default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  who party := party_of(req);
  r procurement_requests;
  j job_pricing;
  cid uuid;
begin
  select * into r from procurement_requests where id = req;
  select * into j from job_pricing where request_id = req;
  if r.status <> 'underway' then raise exception 'Changes can only be raised while the job is underway'; end if;
  if nullif(btrim(description), '') is null then raise exception 'Describe what''s changing and why'; end if;
  if new_price is not null and (new_price <= 0 or new_price > 10000000) then raise exception 'Enter a valid price'; end if;
  if new_finish is not null and new_finish < r.start_date then raise exception 'The new finish date can''t be before the start'; end if;
  if exists (select 1 from change_requests c where c.request_id = req and c.status = 'pending' and c.raised_by = who) then
    raise exception 'You already have a change request waiting for an answer';
  end if;
  insert into change_requests (request_id, raised_by, raised_by_user, description, new_customer_price, new_finish)
  values (req, who, auth.uid(), left(btrim(description), 2000),
          case when new_price is null then null when who = 'customer' then round(new_price, 2) else with_markup(new_price, j.markup_pct) end,
          new_finish)
  returning id into cid;
  if new_price is not null then
    insert into change_request_pricing (change_id, new_supplier_price)
    values (cid, case when who = 'supplier' then round(new_price, 2) else without_markup(new_price, j.markup_pct) end);
  end if;
  return cid;
end;
$$;

create function public.respond_change(change uuid, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  c change_requests;
  who party;
  sp numeric;
begin
  select * into c from change_requests where id = change;
  if not found then raise exception 'Change request not found' using errcode = '42501'; end if;
  who := party_of(c.request_id);
  if c.raised_by = who then raise exception 'The other side answers this change request'; end if;
  if c.status <> 'pending' then raise exception 'This change request has already been answered'; end if;
  if (select status from procurement_requests where id = c.request_id) <> 'underway' then raise exception 'This job isn''t underway'; end if;
  update change_requests set status = case when approve then 'approved'::change_status else 'rejected'::change_status end,
         responded_by = auth.uid(), responded_at = now()
   where id = change;
  if approve then
    -- Agreed changes become the new baselines for the Time and Cost KPIs (Supplier Code 10.5).
    update procurement_requests set awarded_price = coalesce(c.new_customer_price, awarded_price),
                                    finish_date = coalesce(c.new_finish, finish_date)
     where id = c.request_id;
    select new_supplier_price into sp from change_request_pricing where change_id = change;
    if sp is not null then update job_pricing set supplier_price = sp where request_id = c.request_id; end if;
  end if;
end;
$$;

-- Recalculate a supplier's KPIs from their last 12 months on the platform. Seeded figures
-- stay until the supplier has a real completed job (docs/DECISIONS.md P1-8).
create function public.refresh_supplier_kpis(sup uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_jobs int;
  v_on_time int;
  v_clean int;
  v_csat numeric;
  v_quality numeric;
  v_due int;
  v_timely int;
  v_delivery numeric;
begin
  select count(*), count(*) filter (where (r.rating ->> 'onTime')::boolean),
         count(*) filter (where not exists (select 1 from return_events e where e.request_id = r.id and e.category = 'supplier_error')),
         avg((r.rating ->> 'satisfaction')::numeric), avg((r.rating ->> 'quality')::numeric)
    into v_jobs, v_on_time, v_clean, v_csat, v_quality
    from procurement_requests r
   where r.awarded_to = sup and r.status = 'completed' and r.completed_at > now() - interval '12 months';
  if v_jobs = 0 then return; end if;

  -- Quote timeliness: invitations whose deadline has passed (or that were answered) in the period.
  select count(*), count(*) filter (where i.responded_at is not null and (r.quote_deadline is null or i.responded_at::date <= r.quote_deadline)
                                     and coalesce((select q.on_time from quotes q where q.request_id = r.id and q.supplier_id = sup), true))
    into v_due, v_timely
    from request_invites i join procurement_requests r on r.id = i.request_id
   where i.supplier_id = sup and r.created_at > now() - interval '12 months'
     and (i.responded_at is not null or r.quote_deadline < current_date);
  v_delivery := v_on_time * 100.0 / v_jobs;

  update suppliers set
    jobs = v_jobs,
    on_time_pct = round(v_delivery),
    quality = round(v_quality, 1),
    csat = round(v_csat, 1),
    kpi_time = round(case when v_due > 0 then (v_timely * 100.0 / v_due + v_delivery) / 2 else v_delivery end),
    kpi_quality = round(v_clean * 100.0 / v_jobs),
    kpi_updated_at = now()
  where id = sup;
end;
$$;
revoke execute on function public.refresh_supplier_kpis from public, anon, authenticated;

-- Sign-off: every milestone accepted, then Time, Cost and Quality rated 1-5. Satisfaction is
-- their mean; on time is measured against the agreed (adjusted) finish date.
create function public.sign_off(req uuid, time_score int, cost_score int, quality_score int, comment text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare r procurement_requests := require_customer_of(req);
begin
  if r.status <> 'underway' then raise exception 'Only a job underway can be signed off'; end if;
  if exists (select 1 from milestones where request_id = req and status <> 'accepted') then
    raise exception 'Accept every milestone before signing off';
  end if;
  if time_score not between 1 and 5 or cost_score not between 1 and 5 or quality_score not between 1 and 5 then
    raise exception 'Rate time, cost and quality from 1 to 5';
  end if;
  update procurement_requests
     set status = 'completed', completed_at = now(),
         rating = jsonb_build_object('time', time_score, 'cost', cost_score, 'quality', quality_score,
                                     'satisfaction', round((time_score + cost_score + quality_score) / 3.0, 1),
                                     'onTime', current_date <= r.finish_date,
                                     'comment', left(nullif(btrim(comment), ''), 1000))
   where id = req;
  perform refresh_supplier_kpis(r.awarded_to);
end;
$$;

-- ---------------------------------------------------------------------------
-- The supplier's view: RFQs sent to them and their jobs, in supplier prices.
-- ---------------------------------------------------------------------------
create function public.supplier_work() returns setof jsonb
language sql stable security definer set search_path = public as $$
  with me as (select my_supplier_id() as id)
  select jsonb_build_object(
    'id', r.id, 'title', r.title, 'category', r.category, 'scope', r.scope, 'scopeType', r.scope_type, 'base', r.base,
    'neededBy', r.needed_by, 'quoteDeadline', r.quote_deadline, 'message', r.message, 'createdAt', r.created_at,
    'status', case when r.status in ('underway', 'completed') and r.awarded_to <> me.id then 'not_selected' else r.status::text end,
    'invite', (select jsonb_build_object('status', i.status, 'respondedAt', i.responded_at)
                 from request_invites i where i.request_id = r.id and i.supplier_id = me.id),
    'quote', (select jsonb_build_object('supplierPrice', qp.supplier_price, 'customerPrice', q.customer_price, 'markupPct', qp.markup_pct,
                                        'startDate', q.start_date, 'finishDate', q.finish_date, 'notes', q.notes,
                                        'submittedAt', q.submitted_at, 'onTime', q.on_time, 'termsId', q.terms_id, 'elId', q.el_id)
                from quotes q join quote_pricing qp on qp.quote_id = q.id where q.request_id = r.id and q.supplier_id = me.id),
    'job', case when r.awarded_to = me.id then jsonb_build_object(
      'customerName', (select o.name from organizations o where o.id = r.org_id),
      'supplierPrice', j.supplier_price, 'baselineSupplierPrice', j.baseline_supplier_price, 'markupPct', j.markup_pct,
      'customerPrice', r.awarded_price,
      'startDate', r.start_date, 'finishDate', r.finish_date, 'baselineFinishDate', r.baseline_finish_date,
      'awardedAt', r.awarded_at, 'completedAt', r.completed_at, 'rating', r.rating,
      'milestones', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'position', m.position, 'label', m.label, 'status', m.status,
                                                                  'note', m.supplier_note, 'submittedAt', m.submitted_at, 'acceptedAt', m.accepted_at)
                                               order by m.position) from milestones m where m.request_id = r.id), '[]'),
      'returns', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'milestoneId', e.milestone_id, 'milestoneLabel', e.milestone_label,
                                                               'category', e.category, 'reason', e.reason, 'createdAt', e.created_at)
                                            order by e.created_at) from return_events e where e.request_id = r.id), '[]'),
      'changes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'raisedBy', c.raised_by, 'description', c.description,
                                                               'newPrice', cp.new_supplier_price, 'newFinish', c.new_finish, 'status', c.status,
                                                               'raisedAt', c.created_at, 'respondedAt', c.responded_at)
                                            order by c.created_at)
                             from change_requests c left join change_request_pricing cp on cp.change_id = c.id where c.request_id = r.id), '[]'),
      'termsAcceptance', (select jsonb_build_object('termsId', a.terms_id, 'elId', a.el_id, 'acceptedAt', a.accepted_at)
                            from request_terms_acceptances a where a.request_id = r.id)
    ) end)
  from procurement_requests r cross join me
  left join job_pricing j on j.request_id = r.id and r.awarded_to = me.id
  where me.id is not null
    and (r.awarded_to = me.id or exists (select 1 from request_invites i where i.request_id = r.id and i.supplier_id = me.id))
  order by r.created_at desc;
$$;

-- Only signed-in users can call the flow functions; the checks inside decide the rest.
do $$
declare f text;
begin
  foreach f in array array['create_rfq(uuid, jsonb)', 'order_package(uuid, uuid, boolean, boolean)', 'cancel_request(uuid)',
                           'submit_quote(uuid, numeric, date, date, text)', 'decline_quote(uuid)',
                           'award_request(uuid, uuid, boolean, boolean)', 'submit_milestone(uuid, text)', 'accept_milestone(uuid)',
                           'return_milestone(uuid, return_category, text)', 'raise_change(uuid, text, numeric, date)',
                           'respond_change(uuid, boolean)', 'sign_off(uuid, int, int, int, text)', 'supplier_work()',
                           'package_offers(text)', 'is_my_supplier(uuid)', 'is_my_job(uuid)', 'my_supplier_id()', 'is_terms_file(text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
