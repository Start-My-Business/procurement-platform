-- SMB platform, Phase 7: the accountant portal
--
-- Adds
--   practice_settings   one row. signed_off stays false until SMB has legal sign-off on the
--                       lawful basis for practice data and on referral-fee disclosure
--                       (docs/DECISIONS.md B6). Until then no practice can be added and no
--                       client list imported. Only a database admin switches it on.
--   practice_invites    SMB staff invite an accountant to a practice by email. The link carries a
--                       random token; only its sha256 hash is stored. Accepting it (at sign-up, or
--                       signed in) makes them a member of the practice; the first to join owns
--                       it. Nobody can sign up as a practice on their own.
--   practice_clients    a practice's client book, imported from a CSV. A company number is held
--                       by one practice only: the first to bring it in (P7-2). Others may list it,
--                       marked "elsewhere", but can't ask for consent, check it or be credited.
--                       The client's own link (a token, hash stored) lets them consent, see their
--                       results and join SMB without an account.
--   practice_audits     the health check run for a consenting client: the same payload as
--                       health_checks, kept apart until the client joins, when it moves into
--                       their business. Only the latest is kept.
--
-- Consent (BUILD_SPEC Phase 7: "no audit runs for a client without a consent record"): a client
-- consents only through their own link, never the accountant for them (P7-1). The record is an
-- "accountant_data_sharing" consent_records row tied to the client. practice_save_audit refuses
-- unless the client's latest answer is yes. Withdrawing deletes the health check at once.
--
-- Referral attribution (P7-3, P7-4): practice_referrals totals the customer price
-- (procurement_requests.awarded_price, never the supplier's price or the markup) of jobs a
-- referred client awarded after joining, in progress and completed. A practice sees a client's
-- figures only while that client's consent stands; staff always see them.
--
-- Changes
--   consent_records: practice_client_id for a client's consent; the owner check allows it;
--     practices read their clients' records; nobody can insert one directly.
--   handle_new_user: an accountant signing up with a valid invitation joins that practice
--     instead of getting a business of their own.
--   audit_cleanup: no longer removes client consents along with signed-out visitors' ones.
--
-- Tested in supabase/tests/accountant-portal.test.ts.

-- ---------------------------------------------------------------------------
-- The B6 switch
-- ---------------------------------------------------------------------------
create table public.practice_settings (
  id boolean primary key default true check (id),
  signed_off boolean not null default false,
  note text check (length(note) <= 500),
  updated_at timestamptz not null default now()
);
insert into public.practice_settings (id) values (true);
alter table public.practice_settings enable row level security;
revoke all on public.practice_settings from anon;
revoke insert, update, delete, truncate on public.practice_settings from authenticated;
create policy "staff read the practice settings" on public.practice_settings
  for select to authenticated using (public.is_staff());

create function public.practice_data_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select signed_off from practice_settings where id), false);
$$;

-- A token from a link: never stored, only its hash.
create function public.token_hash(token text) returns text
language plpgsql immutable as $$
begin
  if token is null or token !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'This link isn''t valid. Check you copied all of it.' using errcode = '42501';
  end if;
  return encode(sha256(convert_to(token, 'UTF8')), 'hex');
end;
$$;

-- ---------------------------------------------------------------------------
-- Inviting accountants
-- ---------------------------------------------------------------------------
create table public.practice_invites (
  id uuid primary key default gen_random_uuid(),
  practice_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (length(email) <= 200 and email ~ '^[^\s@]+@[^\s@]+$'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',   -- placeholder
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null
);
create index on public.practice_invites (practice_id, created_at desc);
alter table public.practice_invites enable row level security;
revoke all on public.practice_invites from anon;
revoke insert, update, delete, truncate on public.practice_invites from authenticated;
create policy "staff and the practice see invitations" on public.practice_invites
  for select to authenticated using (public.is_staff() or public.is_member(practice_id));

-- The first accountant to join a practice owns it; the rest are members.
create function public.practice_role(practice uuid) returns member_role
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from memberships where org_id = practice) then 'member' else 'owner' end::member_role;
$$;

-- Staff add a practice and invite its first accountant.
create function public.staff_add_practice(name text, email text, token_hash text) returns uuid
language plpgsql security definer set search_path = public as $$
declare p uuid;
begin
  if not is_staff() then raise exception 'Staff only' using errcode = '42501'; end if;
  if not practice_data_allowed() then
    raise exception 'Practices can''t be added until SMB has legal sign-off for practice data' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(name, ''))) < 2 then raise exception 'Enter the practice name' using errcode = 'P0001'; end if;
  insert into organizations (name, type) values (left(btrim(name), 120), 'practice') returning id into p;
  insert into practice_invites (practice_id, email, token_hash, invited_by)
  values (p, lower(btrim(email)), staff_add_practice.token_hash, auth.uid());
  return p;
end;
$$;

-- Another accountant for a practice.
create function public.staff_invite_accountant(practice uuid, email text, token_hash text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Staff only' using errcode = '42501'; end if;
  if not org_is(practice, 'practice') then raise exception 'Practice not found' using errcode = '42501'; end if;
  insert into practice_invites (practice_id, email, token_hash, invited_by)
  values (practice, lower(btrim(email)), staff_invite_accountant.token_hash, auth.uid());
end;
$$;
revoke execute on function public.staff_add_practice, public.staff_invite_accountant from public, anon;
grant execute on function public.staff_add_practice, public.staff_invite_accountant to authenticated;

-- What the invitation page shows: which practice, for which email, and whether it still works.
create function public.practice_invite_view(token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('practice', o.name, 'email', i.email, 'expired', i.expires_at <= now(), 'accepted', i.accepted_at is not null)
    from practice_invites i join organizations o on o.id = i.practice_id
   where i.token_hash = token_hash(token);
$$;

-- Someone already signed in accepts: they're added to the practice (as well as anything else they belong to).
create function public.accept_practice_invite(token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare i practice_invites;
begin
  select * into i from practice_invites where token_hash = token_hash(token);
  if i.id is null then raise exception 'This invitation wasn''t found' using errcode = '42501'; end if;
  if i.accepted_at is not null then
    if i.accepted_by = auth.uid() then return i.practice_id; end if;
    raise exception 'This invitation has already been used' using errcode = '42501';
  end if;
  if i.expires_at <= now() then raise exception 'This invitation has expired. Ask SMB to send a new one.' using errcode = '42501'; end if;
  if lower((select email from auth.users where id = auth.uid())) <> i.email then
    raise exception 'This invitation is for a different email address' using errcode = '42501';
  end if;
  insert into memberships (org_id, user_id, role) values (i.practice_id, auth.uid(), practice_role(i.practice_id)) on conflict do nothing;
  update practice_invites set accepted_at = now(), accepted_by = auth.uid() where id = i.id;
  return i.practice_id;
end;
$$;
revoke execute on function public.practice_invite_view, public.accept_practice_invite from public;
grant execute on function public.practice_invite_view to anon, authenticated;
grant execute on function public.accept_practice_invite to authenticated;

-- ---------------------------------------------------------------------------
-- The client book
-- ---------------------------------------------------------------------------
create table public.practice_clients (
  id uuid primary key default gen_random_uuid(),
  practice_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  company_number text check (company_number ~ '^([0-9]{8}|[A-Z]{2}[0-9]{6})$'),
  contact_name text check (length(contact_name) <= 120),
  contact_email text check (length(contact_email) <= 200 and contact_email ~ '^[^\s@]+@[^\s@]+$'),
  website text check (length(website) <= 300 and website ~* '^https?://'),
  ch_name text check (length(ch_name) <= 200),        -- as Companies House has it
  ch_status text check (length(ch_status) <= 60),
  ch_sample boolean not null default false,           -- sample data: no Companies House key
  elsewhere boolean not null default false,           -- another practice holds this company
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  consent_asked_at timestamptz,
  invite_token_hash text unique check (invite_token_hash ~ '^[0-9a-f]{64}$'),
  results_sent_at timestamptz,
  joined_org_id uuid references public.organizations (id) on delete set null,
  joined_at timestamptz,
  unique (practice_id, company_number)
);
create index on public.practice_clients (practice_id, created_at);
create index on public.practice_clients (joined_org_id) where joined_org_id is not null;
-- One practice holds each company: the first to bring it in.
create unique index practice_clients_holder on public.practice_clients (company_number) where company_number is not null and not elsewhere;

create function public.is_practice_client(client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from practice_clients c where c.id = client and is_member(c.practice_id));
$$;

-- Set by the database, never by the importer: who holds the company, and every step's stamp.
create function public.prepare_practice_client() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not practice_data_allowed() then
    raise exception 'Client lists can''t be imported until SMB has legal sign-off for practice data' using errcode = 'P0001';
  end if;
  new.elsewhere := new.company_number is not null and exists (
    select 1 from practice_clients c where c.company_number = new.company_number and c.practice_id <> new.practice_id and not c.elsewhere);
  new.created_at := now();
  new.consent_asked_at := null;
  new.invite_token_hash := null;
  new.results_sent_at := null;
  new.joined_org_id := null;
  new.joined_at := null;
  return new;
end;
$$;
create trigger prepare_practice_client before insert on public.practice_clients
  for each row execute function public.prepare_practice_client();

alter table public.practice_clients enable row level security;
revoke all on public.practice_clients from anon;
revoke update, truncate on public.practice_clients from authenticated;
create policy "practice members and staff read clients" on public.practice_clients
  for select to authenticated using (public.is_member(practice_id) or public.is_staff());
create policy "practice members import clients" on public.practice_clients
  for insert to authenticated
  with check (created_by = auth.uid() and public.is_member(practice_id) and public.org_is(practice_id, 'practice'));
create policy "practice members remove clients" on public.practice_clients
  for delete to authenticated using (public.is_member(practice_id));

-- The change log, without the link's hash.
create function public.log_practice_client() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  b jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) - 'invite_token_hash' end;
  a jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) - 'invite_token_hash' end;
begin
  if tg_op = 'UPDATE' and b = a then return null; end if;
  insert into event_log (actor_id, org_id, entity_type, entity_id, action, before, after)
  values (auth.uid(), coalesce(new.practice_id, old.practice_id), 'practice_clients', coalesce(new.id, old.id)::text, lower(tg_op), b, a);
  return null;
end;
$$;
create trigger log_practice_clients after insert or update or delete on public.practice_clients
  for each row execute function public.log_practice_client();

-- Of these company numbers, which another practice already holds (without saying which).
create function public.practice_numbers_elsewhere(practice uuid, numbers text[]) returns text[]
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_member(practice) and org_is(practice, 'practice')) then raise exception 'Practice members only' using errcode = '42501'; end if;
  if cardinality(numbers) > 1000 then raise exception 'Too many numbers' using errcode = 'P0001'; end if;
  return coalesce((select array_agg(distinct c.company_number) from practice_clients c
                    where c.company_number = any (numbers) and c.practice_id <> practice and not c.elsewhere), '{}');
end;
$$;
revoke execute on function public.practice_numbers_elsewhere from public, anon;
grant execute on function public.practice_numbers_elsewhere to authenticated;

-- ---------------------------------------------------------------------------
-- The client's consent
-- ---------------------------------------------------------------------------
alter table public.consent_records
  add column practice_client_id uuid references public.practice_clients (id) on delete cascade,
  drop constraint consent_records_owner,
  add constraint consent_records_owner check (org_id is not null or visitor_key_hash is not null or practice_client_id is not null);
create index on public.consent_records (practice_client_id, kind, recorded_at desc) where practice_client_id is not null;

create policy "practices read their clients' consents" on public.consent_records
  for select to authenticated using (practice_client_id is not null and public.is_practice_client(practice_client_id));
-- Only the client, through their own link, records it (invite_consent below).
create policy "client consents come from the client's link" on public.consent_records
  as restrictive for insert to authenticated with check (practice_client_id is null);

-- The client's latest answer is yes.
create function public.client_consented(client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select granted from consent_records
                    where practice_client_id = client and kind = 'accountant_data_sharing'
                    order by recorded_at desc, id desc limit 1), false);
$$;
revoke execute on function public.client_consented from public, anon;
grant execute on function public.client_consented to authenticated;

-- The practice asks: a fresh link for the client (the last one stops working).
create function public.practice_ask_consent(client uuid, link_hash text) returns void
language plpgsql security definer set search_path = public as $$
declare c practice_clients;
begin
  select * into c from practice_clients where id = client;
  if c.id is null or not is_member(c.practice_id) then raise exception 'Client not found' using errcode = '42501'; end if;
  if c.elsewhere then raise exception 'Another practice already works with this client on SMB' using errcode = '42501'; end if;
  if c.contact_email is null then raise exception 'Add a contact email first' using errcode = 'P0001'; end if;
  if c.joined_org_id is not null then raise exception 'This client has already joined SMB' using errcode = 'P0001'; end if;
  if client_consented(client) then raise exception 'This client has already agreed' using errcode = 'P0001'; end if;
  update practice_clients set invite_token_hash = link_hash, consent_asked_at = now() where id = client;
end;
$$;
revoke execute on function public.practice_ask_consent from public, anon;
grant execute on function public.practice_ask_consent to authenticated;

-- ---------------------------------------------------------------------------
-- Health checks for consenting clients only
-- ---------------------------------------------------------------------------
create table public.practice_audits (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.practice_clients (id) on delete cascade,
  practice_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  overall int check (overall between 0 and 100),
  coverage int not null check (coverage between 0 and 8),
  high int not null default 0,
  findings int not null default 0,
  sample boolean not null default false,
  -- the same shape save_audit takes (src/lib/audit/repo.ts toPayload)
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 400000)
);
create index on public.practice_audits (client_id, created_at desc);
alter table public.practice_audits enable row level security;
revoke all on public.practice_audits from anon;
revoke insert, update, delete, truncate on public.practice_audits from authenticated;
create policy "practice members and staff read client checks" on public.practice_audits
  for select to authenticated using (public.is_member(practice_id) or public.is_staff());

create function public.practice_save_audit(client uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c practice_clients;
  a uuid;
begin
  select * into c from practice_clients where id = client;
  if c.id is null or not (is_member(c.practice_id) and org_is(c.practice_id, 'practice')) then
    raise exception 'Client not found' using errcode = '42501';
  end if;
  if c.elsewhere then raise exception 'Another practice already works with this client on SMB' using errcode = '42501'; end if;
  if not client_consented(client) then
    raise exception 'This client hasn''t agreed to the health check' using errcode = '42501';
  end if;
  if c.company_number is null then raise exception 'The health check needs a company number' using errcode = 'P0001'; end if;
  if jsonb_typeof(p -> 'findings') <> 'array' or jsonb_array_length(p -> 'findings') > 200 then
    raise exception 'Findings must be a list' using errcode = 'P0001';
  end if;
  delete from practice_audits where client_id = client;   -- only the latest is kept
  insert into practice_audits (client_id, practice_id, created_by, overall, coverage, high, findings, sample, payload)
  values (client, c.practice_id, auth.uid(), nullif(p ->> 'overall', '')::int, coalesce((p ->> 'coverage')::int, 0),
          (select count(*) from jsonb_array_elements(p -> 'findings') f where f ->> 'severity' = 'high'),
          jsonb_array_length(p -> 'findings'), coalesce(p -> 'company' ->> 'source', '') = 'sample', p)
  returning id into a;
  insert into event_log (actor_id, org_id, entity_type, entity_id, action, after)
  values (auth.uid(), c.practice_id, 'practice_audits', client::text, 'health check run',
          jsonb_build_object('client', c.name, 'number', c.company_number, 'overall', p -> 'overall', 'findings', jsonb_array_length(p -> 'findings')));
  return a;
end;
$$;
revoke execute on function public.practice_save_audit from public, anon;
grant execute on function public.practice_save_audit to authenticated;

-- The practice sends the results: a fresh link that now shows them.
create function public.practice_send_results(client uuid, link_hash text) returns void
language plpgsql security definer set search_path = public as $$
declare c practice_clients;
begin
  select * into c from practice_clients where id = client;
  if c.id is null or not is_member(c.practice_id) then raise exception 'Client not found' using errcode = '42501'; end if;
  if c.elsewhere or not client_consented(client) then raise exception 'This client hasn''t agreed to the health check' using errcode = '42501'; end if;
  if not exists (select 1 from practice_audits where client_id = client) then raise exception 'Run the health check first' using errcode = 'P0001'; end if;
  if c.contact_email is null then raise exception 'Add a contact email first' using errcode = 'P0001'; end if;
  if c.joined_org_id is not null then raise exception 'This client has already joined SMB' using errcode = 'P0001'; end if;
  update practice_clients set invite_token_hash = link_hash, results_sent_at = now() where id = client;
end;
$$;
revoke execute on function public.practice_send_results from public, anon;
grant execute on function public.practice_send_results to authenticated;

-- Declining or withdrawing deletes the client's health check.
create function public.forget_client_audit_on_withdrawal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'accountant_data_sharing' and new.practice_client_id is not null and not new.granted then
    delete from practice_audits where client_id = new.practice_client_id;
    update practice_clients set results_sent_at = null where id = new.practice_client_id and results_sent_at is not null;
  end if;
  return null;
end;
$$;
create trigger forget_client_audit_on_withdrawal after insert on public.consent_records
  for each row execute function public.forget_client_audit_on_withdrawal();

-- ---------------------------------------------------------------------------
-- The client's own link (no account needed)
-- ---------------------------------------------------------------------------
create function public.invite_view(token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c practice_clients;
  a practice_audits;
  cr consent_records;
begin
  select * into c from practice_clients where invite_token_hash = token_hash(token);
  if c.id is null or c.elsewhere then return null; end if;
  select * into cr from consent_records where practice_client_id = c.id and kind = 'accountant_data_sharing'
   order by recorded_at desc, id desc limit 1;
  if cr.granted and c.results_sent_at is not null then
    select * into a from practice_audits where client_id = c.id order by created_at desc limit 1;
  end if;
  return jsonb_build_object(
    'client', c.name,
    'practice', (select name from organizations where id = c.practice_id),
    'consent', case when cr.id is not null then jsonb_build_object('granted', cr.granted, 'at', cr.recorded_at) end,
    'joined', c.joined_org_id is not null,
    'results', case when a.id is not null then jsonb_build_object(
      'at', a.created_at, 'overall', a.overall, 'coverage', a.coverage, 'sample', a.sample,
      'company', a.payload -> 'company' ->> 'name', 'summary', a.payload ->> 'summary', 'scores', a.payload -> 'scores',
      'findings', (select coalesce(jsonb_agg(jsonb_build_object('title', f ->> 'title', 'detail', f ->> 'detail', 'severity', f ->> 'severity',
                                                                 'action', f ->> 'action', 'sample', coalesce((f ->> 'sample')::boolean, false))), '[]'::jsonb)
                     from jsonb_array_elements(a.payload -> 'findings') f)) end);
end;
$$;

create function public.invite_consent(token text, granted boolean, wording text, version text) returns void
language plpgsql security definer set search_path = public as $$
declare c practice_clients;
begin
  select * into c from practice_clients where invite_token_hash = token_hash(token);
  if c.id is null or c.elsewhere then raise exception 'This link isn''t valid any more' using errcode = '42501'; end if;
  insert into consent_records (org_id, user_id, practice_client_id, kind, granted, wording, wording_version)
  values (null, auth.uid(), c.id, 'accountant_data_sharing', granted, wording, version);
  insert into event_log (actor_id, org_id, entity_type, entity_id, action, after)
  values (auth.uid(), c.practice_id, 'consent_records', c.id::text, case when granted then 'client agreed' else 'client said no' end,
          jsonb_build_object('client', c.name, 'version', version));
end;
$$;

-- After sign-up through the link: the client's new business is credited to the practice, and
-- their health check (with the consent it was run under) moves into it.
create function public.claim_practice_invite(token text, org uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c practice_clients;
  a practice_audits;
  cr consent_records;
  moved boolean := false;
begin
  if not (is_member(org) and org_is(org, 'customer')) then
    raise exception 'Only the business itself can accept this invitation' using errcode = '42501';
  end if;
  select * into c from practice_clients where invite_token_hash = token_hash(token);
  if c.id is null or c.elsewhere then raise exception 'This link isn''t valid any more' using errcode = '42501'; end if;
  if c.joined_org_id is not null then
    if c.joined_org_id = org then return jsonb_build_object('moved', false, 'practice', (select name from organizations where id = c.practice_id)); end if;
    raise exception 'This invitation has already been used' using errcode = '42501';
  end if;
  select * into cr from consent_records where practice_client_id = c.id and kind = 'accountant_data_sharing'
   order by recorded_at desc, id desc limit 1;
  if not coalesce(cr.granted, false) then
    raise exception 'Agree to share your health check with your accountant first' using errcode = '42501';
  end if;
  update practice_clients set joined_org_id = org, joined_at = now() where id = c.id;

  select * into a from practice_audits where client_id = c.id order by created_at desc limit 1;
  if a.id is not null then
    if not audit_consented(org) then
      insert into consent_records (org_id, user_id, kind, granted, wording, wording_version)
      values (org, auth.uid(), 'gdpr_audit', true,
              left('Carried over from the consent you gave on ' || to_char(cr.recorded_at at time zone 'Europe/London', 'FMDD Mon YYYY')
                   || ' through your accountant''s invitation:' || E'\n\n' || cr.wording, 10000),
              'practice-carried-v1');
    end if;
    perform insert_audit(org, null, a.payload);
    moved := true;
  end if;
  insert into event_log (actor_id, org_id, entity_type, entity_id, action, after)
  values (auth.uid(), c.practice_id, 'practice_clients', c.id::text, 'client joined SMB', jsonb_build_object('client', c.name)),
         (auth.uid(), org, 'organizations', org::text, 'joined through an accountant', jsonb_build_object('health check', moved));
  return jsonb_build_object('moved', moved, 'practice', (select name from organizations where id = c.practice_id));
end;
$$;
revoke execute on function public.invite_view, public.invite_consent, public.claim_practice_invite from public;
grant execute on function public.invite_view, public.invite_consent to anon, authenticated;
grant execute on function public.claim_practice_invite to authenticated;

-- ---------------------------------------------------------------------------
-- Referred revenue
-- ---------------------------------------------------------------------------
-- Per referred client: the customer price of jobs awarded after joining. One practice (members
-- and staff), or every practice (staff). A practice sees only clients whose consent stands.
create function public.practice_referrals(practice uuid default null)
returns table (practice_id uuid, client_id uuid, in_progress numeric, completed numeric, jobs int)
language plpgsql stable security definer set search_path = public as $$
begin
  if practice is null and not is_staff() then raise exception 'Staff only' using errcode = '42501'; end if;
  if practice is not null and not (is_member(practice) or is_staff()) then raise exception 'Practice members only' using errcode = '42501'; end if;
  return query
    select c.practice_id, c.id,
           coalesce(sum(r.awarded_price) filter (where r.status = 'underway'), 0),
           coalesce(sum(r.awarded_price) filter (where r.status = 'completed'), 0),
           count(r.id)::int
      from practice_clients c
      left join procurement_requests r
        on r.org_id = c.joined_org_id and r.status in ('underway', 'completed')
       and r.awarded_price is not null and r.awarded_at >= c.joined_at
     where c.joined_org_id is not null and not c.elsewhere
       and (practice is null or c.practice_id = practice)
       and (is_staff() or client_consented(c.id))
     group by c.practice_id, c.id;
end;
$$;
revoke execute on function public.practice_referrals from public, anon;
grant execute on function public.practice_referrals to authenticated;

-- ---------------------------------------------------------------------------
-- Sign-up: an invited accountant joins their practice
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
  pinv practice_invites;
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, left(meta ->> 'full_name', 120));

  -- An accountant with a valid invitation for this email joins that practice, and nothing else.
  -- Without one, they get an ordinary customer account, as anyone else would.
  if meta ->> 'account_type' = 'accountant' and coalesce(meta ->> 'practice_invite', '') ~ '^[A-Za-z0-9_-]{43}$' then
    select * into pinv from practice_invites
     where token_hash = token_hash(meta ->> 'practice_invite') and accepted_at is null and expires_at > now()
       and email = lower(new.email);
    if pinv.id is not null then
      insert into memberships (org_id, user_id, role) values (pinv.practice_id, new.id, practice_role(pinv.practice_id));
      update practice_invites set accepted_at = now(), accepted_by = new.id where id = pinv.id;
      return new;
    end if;
  end if;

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

-- ---------------------------------------------------------------------------
-- The daily clean-up keeps client consents (they belong to a practice's client, not a visitor)
-- ---------------------------------------------------------------------------
create or replace function public.audit_cleanup() returns jsonb
language plpgsql security definer set search_path = public as $$
declare a int; c int; r int; v int; k int;
begin
  create temp table gone on commit drop as
    select key_hash from visitor_keys where last_seen_at < now() - visitor_keep();
  delete from health_checks where visitor_key_hash is not null and expires_at <= now();
  get diagnostics a = row_count;
  delete from audit_evidence where visitor_key_hash in (select key_hash from gone);
  delete from website_connections where visitor_key_hash in (select key_hash from gone);
  delete from website_fixes where visitor_key_hash in (select key_hash from gone);
  delete from concierge_plans where visitor_key_hash in (select key_hash from gone);
  get diagnostics k = row_count;
  -- A visitor's consent goes with their data: when they've gone, or when nothing of theirs is left.
  delete from consent_records cr where cr.org_id is null and cr.practice_client_id is null and cr.recorded_at < now() - visitor_keep()
     and not exists (select 1 from visitor_keys vk where vk.key_hash = cr.visitor_key_hash and vk.last_seen_at >= now() - visitor_keep());
  get diagnostics c = row_count;
  delete from visitor_keys where key_hash in (select key_hash from gone);
  get diagnostics v = row_count;
  delete from rate_limits where at < now() - interval '1 day';
  get diagnostics r = row_count;
  return jsonb_build_object('audits', a, 'concierge', k, 'consents', c, 'visitors', v, 'rateLimits', r);
end;
$$;
revoke execute on function public.audit_cleanup from public, anon, authenticated;
grant execute on function public.audit_cleanup to service_role;
