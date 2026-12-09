-- SMB platform, Phase 2: supplier portal and compliance
--
-- Adds
--   compliance_rules       the documents each service needs, with minimum cover
--                          (docs/reference/supplier-compliance.html; src/lib/compliance/requirements.ts
--                          holds the same list and a test keeps the two in step).
--   compliance_documents   every upload: insurance certificates, registration numbers, policies.
--                          Never edited: a re-upload is a new row. Only staff review them.
--   code_acceptances       the Supplier Code of Conduct, accepted per version, with the signatory.
--   supplier_notes         staff notes on a supplier (audit trail).
--   compliance_reminders   expiry reminders sent, so each is sent once.
--
--   supplier_private       per supplier, staff and the supplier only: contact email, invitation,
--                          suspension reason, last reviewed. (Customers can read approved
--                          suppliers' rows, so none of this goes on public.suppliers.)
--
-- Changes
--   suppliers: tier and suspended_at. Staff-added suppliers are linked to the account when their
--   contact email signs up as a supplier.
--
-- The matching rule (public.supplier_eligible): a supplier can be sent new work for a service only
-- when approved with a tier, not suspended, the current Code accepted, and every required
-- document for that service (and the universal ones) verified, in date and with enough cover.
-- It is checked against today's date every time, so an expired certificate stops new work the
-- day it expires. Triggers apply it to invites (RFQs), quotes and awards (including package
-- orders), so no path can get round it. Work already underway carries on.
--
-- Security model
--   Suppliers read and add their own documents and Code acceptance; staff read everything and
--   are the only ones who can verify or reject. Customers can't read any compliance record.
-- Tested in supabase/tests/compliance.test.ts.

-- ---------------------------------------------------------------------------
-- Suppliers: tier, suspension, contact
-- ---------------------------------------------------------------------------
alter table public.suppliers
  add column tier text check (tier in ('critical', 'high', 'standard')),
  add column suspended_at timestamptz;

create table public.supplier_private (
  supplier_id uuid primary key references public.suppliers (id) on delete cascade,
  contact_email text check (length(contact_email) <= 200),
  invited_at timestamptz,
  suspended_reason text check (length(suspended_reason) <= 500),
  last_reviewed_on date
);
create index on public.supplier_private (lower(contact_email));
alter table public.supplier_private enable row level security;
create policy "staff manage supplier details" on public.supplier_private
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "suppliers read their own details" on public.supplier_private
  for select to authenticated using (public.is_my_supplier(supplier_id));
create trigger log_supplier_private after insert or update on public.supplier_private
  for each row execute function public.log_row_change('staff');

-- Every supplier has a row, so staff updates always find one.
insert into public.supplier_private (supplier_id) select id from public.suppliers;
create function public.add_supplier_private() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into supplier_private (supplier_id) values (new.id) on conflict do nothing;
  return null;
end;
$$;
create trigger add_supplier_private after insert on public.suppliers
  for each row execute function public.add_supplier_private();

-- ---------------------------------------------------------------------------
-- What each service needs. category '*' = every supplier.
-- ---------------------------------------------------------------------------
create table public.compliance_rules (
  category text not null,
  requirement text not null check (requirement in ('pi', 'pl', 'employers', 'cyber', 'sra', 'ipr', 'icaew', 'fca', 'ce',
                                                   'ch_agent', 'cipp', 'gdpr_policy', 'ico_reg', 'modern_slavery')),
  kind text not null check (kind in ('insurance', 'registration', 'policy')),
  required boolean not null,
  min_cover numeric(14,2),
  tier text not null check (tier in ('critical', 'high', 'standard')),
  placeholder boolean not null default false,
  primary key (category, requirement)
);
alter table public.compliance_rules enable row level security;
revoke insert, update, delete, truncate on public.compliance_rules from anon, authenticated;
create policy "signed-in users read compliance rules" on public.compliance_rules for select to authenticated using (true);

insert into public.compliance_rules (category, requirement, kind, required, min_cover, tier, placeholder) values
  ('*', 'gdpr_policy', 'policy', true, null, 'standard', false),
  ('*', 'ico_reg', 'registration', true, null, 'standard', false),
  ('*', 'modern_slavery', 'policy', false, null, 'standard', false),
  ('Legal assistance & contracts', 'pi', 'insurance', true, 2000000, 'critical', false),
  ('Legal assistance & contracts', 'pl', 'insurance', true, 1000000, 'critical', false),
  ('Legal assistance & contracts', 'sra', 'registration', true, null, 'critical', false),
  ('Trade mark', 'pi', 'insurance', true, 2000000, 'critical', false),
  ('Trade mark', 'ipr', 'registration', true, null, 'critical', false),
  ('Bookkeeping & accounting', 'pi', 'insurance', true, 1000000, 'critical', false),
  ('Bookkeeping & accounting', 'pl', 'insurance', false, 1000000, 'critical', false),
  ('Bookkeeping & accounting', 'icaew', 'registration', true, null, 'critical', false),
  ('SEIS & EIS', 'pi', 'insurance', true, 2000000, 'critical', false),
  ('SEIS & EIS', 'fca', 'registration', true, null, 'critical', false),
  ('Startup funding', 'pi', 'insurance', true, 2000000, 'critical', false),
  ('Startup funding', 'fca', 'registration', false, null, 'critical', false),
  ('IT & cyber', 'pi', 'insurance', true, 2000000, 'critical', false),
  ('IT & cyber', 'pl', 'insurance', true, 1000000, 'critical', false),
  ('IT & cyber', 'cyber', 'insurance', true, 1000000, 'critical', false),
  ('IT & cyber', 'ce', 'registration', true, null, 'critical', false),
  ('HR & payroll', 'pi', 'insurance', true, 1000000, 'high', false),
  ('HR & payroll', 'pl', 'insurance', true, 1000000, 'high', false),
  ('HR & payroll', 'employers', 'insurance', false, 5000000, 'high', false),
  ('HR & payroll', 'cipp', 'registration', false, null, 'high', false),
  ('Company formation', 'pi', 'insurance', true, 2000000, 'critical', false),
  ('Company formation', 'ch_agent', 'registration', true, null, 'critical', false),
  ('Business banking setup', 'pi', 'insurance', true, 1000000, 'high', false),
  ('Office presence', 'pl', 'insurance', true, 5000000, 'standard', false),
  ('Website design & creation', 'pi', 'insurance', true, 500000, 'standard', false),
  ('Website design & creation', 'pl', 'insurance', true, 1000000, 'standard', false),
  ('SEO', 'pi', 'insurance', true, 500000, 'standard', false),
  ('Social media marketing', 'pi', 'insurance', true, 500000, 'standard', false),
  ('Content writing', 'pi', 'insurance', true, 250000, 'standard', false),
  ('Logo design', 'pi', 'insurance', true, 250000, 'standard', false),
  ('Business plans', 'pi', 'insurance', true, 500000, 'standard', false),
  ('Pitch deck', 'pi', 'insurance', true, 250000, 'standard', false),
  ('Startup mentoring', 'pi', 'insurance', true, 500000, 'standard', false),
  ('MVP development', 'pi', 'insurance', true, 2000000, 'high', false),
  ('MVP development', 'pl', 'insurance', true, 1000000, 'high', false),
  ('Small business software tools', 'pi', 'insurance', true, 500000, 'standard', false),
  -- PLACEHOLDERS: services the prototype doesn't cover (docs/DECISIONS.md P2-4).
  ('Software development', 'pi', 'insurance', true, 2000000, 'high', true),
  ('Software development', 'pl', 'insurance', true, 1000000, 'high', true),
  ('Mobile app development', 'pi', 'insurance', true, 2000000, 'high', true),
  ('Mobile app development', 'pl', 'insurance', true, 1000000, 'high', true),
  ('Insurance', 'pi', 'insurance', true, 1000000, 'critical', true),
  ('Insurance', 'fca', 'registration', true, null, 'critical', true),
  ('Property & facilities', 'pl', 'insurance', true, 5000000, 'standard', true),
  ('Something else', 'pi', 'insurance', true, 500000, 'standard', true);

-- ---------------------------------------------------------------------------
-- Documents
-- ---------------------------------------------------------------------------
create type public.doc_status as enum ('pending', 'verified', 'rejected');

create table public.compliance_documents (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  requirement text not null check (requirement in ('pi', 'pl', 'employers', 'cyber', 'sra', 'ipr', 'icaew', 'fca', 'ce',
                                                   'ch_agent', 'cipp', 'gdpr_policy', 'ico_reg', 'modern_slavery')),
  file_path text check (length(file_path) <= 300),       -- in the compliance-docs bucket, or
  file_name text check (length(file_name) <= 200),
  value text check (length(value) between 1 and 100),    -- a registration or membership number
  cover numeric(14,2) check (cover >= 0),
  expires_on date,
  status public.doc_status not null default 'pending',
  reject_reason text check (length(reject_reason) <= 500),
  uploaded_by uuid references auth.users (id) on delete set null default auth.uid(),
  uploaded_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  check (file_path is not null or value is not null)
);
create index on public.compliance_documents (supplier_id, requirement, uploaded_at desc);

alter table public.compliance_documents enable row level security;
revoke update, delete, truncate on public.compliance_documents from anon, authenticated;
create policy "suppliers upload their own documents" on public.compliance_documents
  for insert to authenticated
  with check (public.is_my_supplier(supplier_id) and uploaded_by = auth.uid() and status = 'pending'
              and reviewed_by is null and reviewed_at is null and reject_reason is null
              and (file_path is null or public.path_org(file_path) = (select s.org_id from public.suppliers s where s.id = supplier_id)));
create policy "suppliers and staff read documents" on public.compliance_documents
  for select to authenticated using (public.is_my_supplier(supplier_id) or public.is_staff());

-- Supplier history is staff-only in the event log, except on the supplier's own organisation.
create function public.supplier_org(sup uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from suppliers where id = sup;
$$;

create function public.log_supplier_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb := to_jsonb(new);
begin
  insert into event_log (actor_id, org_id, entity_type, entity_id, action, before, after)
  values (auth.uid(), supplier_org((r ->> 'supplier_id')::uuid), tg_table_name, r ->> 'id', lower(tg_op),
          case when tg_op = 'UPDATE' then to_jsonb(old) end, r);
  return null;
end;
$$;
create trigger log_compliance_documents after insert or update on public.compliance_documents
  for each row execute function public.log_supplier_row();

-- A new upload replaces any earlier one for the same requirement that's still waiting for review,
-- so staff only ever check the latest.
create function public.supersede_pending_documents() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  update compliance_documents
     set status = 'rejected', reject_reason = 'Replaced by a newer upload', reviewed_at = now()
   where supplier_id = new.supplier_id and requirement = new.requirement and status = 'pending' and id <> new.id;
  return null;
end;
$fn$;
revoke execute on function public.supersede_pending_documents from public, anon, authenticated;
create trigger supersede_pending_documents after insert on public.compliance_documents
  for each row execute function public.supersede_pending_documents();

-- Files: kept for the audit trail once a document points at them.
create function public.is_compliance_file(path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from compliance_documents where file_path = path);
$$;
create policy "smb: compliance files are kept" on storage.objects
  as restrictive for update to authenticated
  using (not (bucket_id = 'compliance-docs' and public.is_compliance_file(name)));
create policy "smb: compliance files are never removed" on storage.objects
  as restrictive for delete to authenticated
  using (not (bucket_id = 'compliance-docs' and public.is_compliance_file(name)));

-- Staff verify (setting the expiry and cover they've checked) or reject with a reason.
create function public.review_document(doc uuid, approve boolean, expires date default null,
                                       cover_amount numeric default null, reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  d compliance_documents;
  k text;
begin
  if not is_staff() then raise exception 'Staff only' using errcode = '42501'; end if;
  select * into d from compliance_documents where id = doc;
  if not found then raise exception 'Document not found'; end if;
  if d.status <> 'pending' then raise exception 'This document has already been reviewed'; end if;
  select r.kind into k from compliance_rules r where r.requirement = d.requirement limit 1;
  if approve then
    if k = 'insurance' and (coalesce(expires, d.expires_on) is null or coalesce(cover_amount, d.cover) is null) then
      raise exception 'Enter the expiry date and cover shown on the certificate';
    end if;
    update compliance_documents
       set status = 'verified', expires_on = coalesce(expires, d.expires_on), cover = coalesce(cover_amount, d.cover),
           reviewed_by = auth.uid(), reviewed_at = now()
     where id = doc;
  else
    if nullif(btrim(reason), '') is null then raise exception 'Give a reason so the supplier knows what to fix'; end if;
    update compliance_documents
       set status = 'rejected', reject_reason = left(btrim(reason), 500), reviewed_by = auth.uid(), reviewed_at = now()
     where id = doc;
  end if;
  update supplier_private set last_reviewed_on = current_date where supplier_id = d.supplier_id;
end;
$$;
revoke execute on function public.review_document from public, anon;

-- ---------------------------------------------------------------------------
-- Supplier Code of Conduct (section 15). One row per acceptance; the newest counts.
-- ---------------------------------------------------------------------------
create function public.current_code_version() returns text
language sql immutable as $$ select '1.0' $$;   -- must match SUPPLIER_CODE_VERSION in src/content

create table public.code_acceptances (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  version text not null,
  wording text not null check (length(wording) between 1 and 2000),
  legal_name text not null check (length(legal_name) between 1 and 200),
  company_number text check (length(company_number) <= 20),
  address text not null check (length(address) between 1 and 400),
  signatory_name text not null check (length(signatory_name) between 1 and 120),
  signatory_title text not null check (length(signatory_title) between 1 and 120),
  signature text not null check (length(signature) between 1 and 120),
  accepted_by uuid references auth.users (id) on delete set null default auth.uid(),
  accepted_at timestamptz not null default now()
);
create index on public.code_acceptances (supplier_id, accepted_at desc);
alter table public.code_acceptances enable row level security;
revoke update, delete, truncate on public.code_acceptances from anon, authenticated;
create policy "suppliers accept the code" on public.code_acceptances
  for insert to authenticated
  with check (public.is_my_supplier(supplier_id) and accepted_by = auth.uid() and version = public.current_code_version());
create policy "suppliers and staff read acceptances" on public.code_acceptances
  for select to authenticated using (public.is_my_supplier(supplier_id) or public.is_staff());
create trigger log_code_acceptances after insert on public.code_acceptances
  for each row execute function public.log_supplier_row();

-- ---------------------------------------------------------------------------
-- Staff notes and reminders
-- ---------------------------------------------------------------------------
create table public.supplier_notes (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  body text not null check (length(body) between 1 and 2000),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.supplier_notes enable row level security;
revoke update, delete, truncate on public.supplier_notes from anon, authenticated;
create policy "staff add notes" on public.supplier_notes for insert to authenticated with check (public.is_staff() and created_by = auth.uid());
create policy "staff read notes" on public.supplier_notes for select to authenticated using (public.is_staff());

create table public.compliance_reminders (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.compliance_documents (id) on delete cascade,
  stage text not null check (stage in ('60', '30', '14', 'expired')),
  sent_at timestamptz not null default now(),
  unique (document_id, stage)
);
alter table public.compliance_reminders enable row level security;
revoke update, delete, truncate on public.compliance_reminders from anon, authenticated;
create policy "staff record reminders" on public.compliance_reminders for insert to authenticated with check (public.is_staff());
create policy "staff and the supplier read reminders" on public.compliance_reminders
  for select to authenticated
  using (public.is_staff() or exists (select 1 from public.compliance_documents d where d.id = document_id and public.is_my_supplier(d.supplier_id)));

-- ---------------------------------------------------------------------------
-- The matching rule
-- ---------------------------------------------------------------------------
-- A verified, in-date document with enough cover for every required rule of the service.
create function public.supplier_documents_complete(sup uuid, cat text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from code_acceptances a where a.supplier_id = sup and a.version = current_code_version())
     and not exists (
       select 1 from compliance_rules r
        where r.required
          and (r.category = '*' or r.category = coalesce((select c.category from compliance_rules c where c.category = cat limit 1), 'Something else'))
          and not exists (
            select 1 from compliance_documents d
             where d.supplier_id = sup and d.requirement = r.requirement and d.status = 'verified'
               and (d.expires_on is null or d.expires_on >= current_date)
               and (r.kind <> 'insurance' or r.min_cover is null or coalesce(d.cover, 0) >= r.min_cover)));
$$;

create function public.supplier_eligible(sup uuid, cat text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from suppliers s
     where s.id = sup and s.approved and s.tier is not null and s.suspended_at is null and cat = any (s.categories)
       and supplier_documents_complete(s.id, cat));
$$;

-- For customers and staff: which approved suppliers can be matched today, and for what.
create function public.matchable_suppliers()
returns table (supplier_id uuid, categories text[])
language sql stable security definer set search_path = public as $$
  select s.id, coalesce(array_agg(c) filter (where supplier_eligible(s.id, c)), '{}')
    from suppliers s cross join lateral unnest(s.categories) c
   where s.approved and (has_org_type('customer') or is_staff())
   group by s.id;
$$;

-- For a supplier: the services they can be sent new work for today.
create function public.my_matchable_categories() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(c) filter (where supplier_eligible(s.id, c)), '{}')
    from suppliers s cross join lateral unnest(s.categories) c
   where s.id = my_supplier_id();
$$;

-- Approval needs a tier, the Code accepted and every required document for every service.
create function public.guard_supplier_approval() returns trigger
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if new.approved and (tg_op = 'INSERT' or not old.approved) then
    if new.tier is null then raise exception 'Assign a tier before approving'; end if;
    if coalesce(array_length(new.categories, 1), 0) = 0 then raise exception 'The supplier has no services yet'; end if;
    foreach c in array new.categories loop
      if not supplier_documents_complete(new.id, c) then
        raise exception 'Every required document must be verified, and the Code of Conduct accepted, before approval';
      end if;
    end loop;
  end if;
  return new;
end;
$$;
create trigger guard_supplier_approval before insert or update of approved on public.suppliers
  for each row execute function public.guard_supplier_approval();

-- Enforce the rule wherever new work reaches a supplier.
create function public.guard_invite() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not supplier_eligible(new.supplier_id, (select category from procurement_requests where id = new.request_id)) then
    raise exception 'Every supplier must be approved for this service, and picked once (one of them can’t take new work for it right now)';
  end if;
  return new;
end;
$$;
create trigger guard_invite before insert on public.request_invites
  for each row execute function public.guard_invite();

create function public.guard_quote() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not supplier_eligible(new.supplier_id, (select category from procurement_requests where id = new.request_id)) then
    raise exception 'You can’t send quotes for this service until your compliance documents are up to date. See Compliance documents.';
  end if;
  return new;
end;
$$;
create trigger guard_quote before insert or update on public.quotes
  for each row execute function public.guard_quote();

create function public.guard_award() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.awarded_to is not null and (tg_op = 'INSERT' or old.awarded_to is distinct from new.awarded_to)
     and not supplier_eligible(new.awarded_to, new.category) then
    raise exception 'This supplier can’t take on new work right now: their compliance documents need updating. Choose another quote, or try again later.';
  end if;
  return new;
end;
$$;
create trigger guard_award before insert or update of awarded_to on public.procurement_requests
  for each row execute function public.guard_award();

-- Packages from suppliers who can't take new work aren't offered.
create or replace function public.package_offers(cat text default null)
returns table (id uuid, category text, name text, summary text, deliverables text[], acceptance text[],
               turnaround_days int, customer_price numeric, sample boolean, supplier_id uuid, supplier_name text)
language sql stable security definer set search_path = public as $$
  select p.id, p.category, p.name, p.summary, p.deliverables, p.acceptance, p.turnaround_days,
         with_markup(p.supplier_price, markup_for(p.supplier_id, p.category)), not p.price_confirmed, s.id, s.name
    from standard_packages p join suppliers s on s.id = p.supplier_id
   where p.active and s.approved and supplier_eligible(s.id, p.category) and (cat is null or p.category = cat)
     and (has_org_type('customer') or is_staff())
   order by 8, p.name;
$$;

-- A supplier sets their own services while they're an applicant. Once approved, staff change them.
create function public.set_my_services(cats text[]) returns void
language plpgsql security definer set search_path = public as $$
declare sup suppliers;
begin
  select * into sup from suppliers where id = my_supplier_id();
  if sup.id is null then raise exception 'We couldn’t find your supplier details' using errcode = '42501'; end if;
  if sup.approved then raise exception 'You’re approved, so ask SMB to change your services (new services need new documents)'; end if;
  if coalesce(array_length(cats, 1), 0) not between 1 and 20 then raise exception 'Choose at least one service'; end if;
  if exists (select 1 from unnest(cats) c where not exists (select 1 from compliance_rules r where r.category = c)) then
    raise exception 'Choose services from the list';
  end if;
  update suppliers set categories = (select array_agg(distinct c) from unnest(cats) c) where id = sup.id;
end;
$$;
revoke execute on function public.set_my_services from public, anon;

-- ---------------------------------------------------------------------------
-- Sign-up: a supplier added by staff is linked when that email signs up as a supplier.
-- ---------------------------------------------------------------------------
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
  invited suppliers;
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, left(meta ->> 'full_name', 120));

  if kind = 'supplier' then
    select s.* into invited from suppliers s join supplier_private p on p.supplier_id = s.id
     where s.org_id is null and p.invited_at is not null and lower(p.contact_email) = lower(new.email)
     order by p.invited_at desc limit 1;
    if invited.id is not null then org_name := invited.name; end if;
  end if;

  insert into organizations (name, type) values (org_name, kind) returning id into new_org;
  insert into memberships (org_id, user_id, role) values (new_org, new.id, 'owner');

  if kind = 'customer' then
    insert into customer_profiles (org_id, business_stage, stage_answered_at)
    values (new_org, stage, case when stage is not null then now() end);
  elsif invited.id is not null then
    update suppliers set org_id = new_org where id = invited.id;
  else
    select coalesce(array_agg(left(c, 80)), '{}') into cats
      from (select jsonb_array_elements_text(case when jsonb_typeof(meta -> 'categories') = 'array'
                                                  then meta -> 'categories' else '[]'::jsonb end) as c
             limit 20) x;
    insert into suppliers (org_id, name, categories, approved) values (new_org, org_name, cats, false);
    update supplier_private set contact_email = new.email
     where supplier_id = (select id from suppliers where org_id = new_org);
  end if;
  return new;
end;
$$;
