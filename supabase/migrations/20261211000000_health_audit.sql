-- SMB platform, Phase 3: business health audit
--
-- Adds
--   health_checks     one row per audit run: the company record, what each of the 18 sources
--                     returned, every check, the pillar scores and the summary. Earlier runs are
--                     kept, so progress can be compared.
--   health_findings   the issues an audit found, each with a status (open, in progress, done,
--                     dismissed) and the procurement request raised to fix it, if any. A finding
--                     is marked done when that request is signed off.
--   audit_evidence    what the owner adds to deepen the audit: figures from their accounts,
--                     their review of a contract, a connected accounting or bank feed. Files sit
--                     in the existing "contracts" bucket under "<organisation id>/audit/...".
--   rate_limits       counts lookups and audits per (hashed) address, to stop abuse of the free,
--                     signed-out audit.
--
-- Signed-out audits (docs/DECISIONS.md, P3-2): a visitor can consent and run an audit without an
-- account. Their browser holds a random key in an httpOnly cookie; the database stores only its
-- sha256 hash, and visitors reach their rows only through the visitor_* functions below, which
-- take the key. Signed-out audits expire after 30 days (placeholder, P3-11) unless claimed: when
-- the visitor signs up, claim_visitor_audit moves the audit and their consent into the new
-- business.
--
-- Consent (BUILD_SPEC Phase 3): no audit can be saved, and no evidence added, without a current
-- "gdpr_audit" consent. Declining or withdrawing deletes any audits and evidence. Procurement
-- doesn't depend on it.
--
-- Changes
--   consent_records: org_id may be null for a signed-out visitor's consent, which then carries
--   visitor_key_hash instead.
--
-- Tested in supabase/tests/health-audit.test.ts.

-- ---------------------------------------------------------------------------
-- Consent records for signed-out visitors
-- ---------------------------------------------------------------------------
alter table public.consent_records
  alter column org_id drop not null,
  add column visitor_key_hash text check (visitor_key_hash ~ '^[0-9a-f]{64}$'),
  add constraint consent_records_owner check (org_id is not null or visitor_key_hash is not null);
create index on public.consent_records (visitor_key_hash, kind, recorded_at desc) where visitor_key_hash is not null;

-- The visitor key is never stored; only this hash of it.
create function public.visitor_hash(vkey text) returns text
language plpgsql immutable as $$
begin
  if vkey is null or length(vkey) < 32 or length(vkey) > 200 then
    raise exception 'Your audit session has expired. Start again.' using errcode = '42501';
  end if;
  return encode(sha256(convert_to(vkey, 'UTF8')), 'hex');
end;
$$;

-- Has this business (or this visitor) agreed to the audit, and not withdrawn since?
create function public.audit_consented(org uuid, vhash text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select (org is null or is_member(org) or is_staff()) and coalesce((
    select granted from consent_records
     where kind = 'gdpr_audit'
       and ((org is not null and org_id = org) or (org is null and vhash is not null and visitor_key_hash = vhash))
     order by recorded_at desc, id desc
     limit 1), false);
$$;
revoke execute on function public.audit_consented from public, anon;
grant execute on function public.audit_consented to authenticated;

-- ---------------------------------------------------------------------------
-- Audits and findings
-- ---------------------------------------------------------------------------
create table public.health_checks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations (id) on delete cascade,
  visitor_key_hash text check (visitor_key_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users (id) on delete set null,
  company jsonb not null,             -- CompanyRecord (src/lib/audit/domain.ts)
  website text,
  website_result jsonb,               -- WebsiteResult, or null if no website was given
  sources jsonb not null,             -- the 18 sources and what happened with each
  checks jsonb not null,              -- every check, green ones included
  scores jsonb not null,              -- per pillar; null = not scored (no data)
  overall int check (overall between 0 and 100),
  coverage int not null check (coverage between 0 and 8),
  summary text not null,
  summary_by text not null check (summary_by in ('claude', 'template')),
  expires_at timestamptz,             -- signed-out audits only
  created_at timestamptz not null default now(),
  constraint health_checks_owner check ((org_id is null) <> (visitor_key_hash is null)),
  constraint health_checks_expiry check ((visitor_key_hash is null) = (expires_at is null))
);
create index on public.health_checks (org_id, created_at desc);
create index on public.health_checks (visitor_key_hash, created_at desc) where visitor_key_hash is not null;

create type public.finding_status as enum ('open', 'in_progress', 'done', 'dismissed');

create table public.health_findings (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references public.health_checks (id) on delete cascade,
  org_id uuid references public.organizations (id) on delete cascade,   -- copied from the audit
  rule_id text not null check (length(rule_id) between 1 and 80),
  pillar text not null check (pillar in ('governance', 'spend', 'contracts', 'compliance', 'digital', 'techops', 'financial', 'exit')),
  title text not null check (length(title) between 1 and 200),
  detail text not null check (length(detail) <= 2000),
  severity text not null check (severity in ('high', 'medium', 'low')),
  type text not null check (type in ('savings', 'risk', 'compliance', 'growth')),
  action text not null check (length(action) <= 500),
  timeline text not null check (timeline in ('Now', '30 days', '60 days', '90 days', '6 months')),
  category text,                      -- the procurement service that fixes it
  value text check (length(value) <= 200),
  source text not null check (source in ('public', 'accounts', 'contracts', 'connection')),
  sample boolean not null default false,
  status public.finding_status not null default 'open',
  request_id uuid references public.procurement_requests (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (check_id, rule_id)
);
create index on public.health_findings (org_id, status);
create index on public.health_findings (request_id) where request_id is not null;

alter table public.health_checks enable row level security;
alter table public.health_findings enable row level security;
revoke all on public.health_checks, public.health_findings from anon;
revoke insert, update, delete, truncate on public.health_checks, public.health_findings from authenticated;
create policy "members and staff read audits" on public.health_checks
  for select to authenticated using (org_id is not null and (public.is_member(org_id) or public.is_staff()));
create policy "members and staff read findings" on public.health_findings
  for select to authenticated using (org_id is not null and (public.is_member(org_id) or public.is_staff()));

-- ---------------------------------------------------------------------------
-- Evidence the owner adds (signed-in only)
-- ---------------------------------------------------------------------------
create type public.evidence_kind as enum ('accounts', 'contract', 'connection');

create table public.audit_evidence (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  kind public.evidence_kind not null,
  -- accounts: Figures; contract: ContractReview; connection: {provider, subscriptions[]}
  data jsonb not null check (octet_length(data::text) <= 20000),
  source text not null check (source in ('typed', 'document', 'connection', 'sample')),
  file_path text check (file_path is null or public.path_org(file_path) = org_id),
  file_name text check (length(file_name) <= 200),
  created_at timestamptz not null default now()
);
create index on public.audit_evidence (org_id, kind, created_at desc);

alter table public.audit_evidence enable row level security;
revoke all on public.audit_evidence from anon;
revoke update, truncate on public.audit_evidence from authenticated;
create policy "members and staff read evidence" on public.audit_evidence
  for select to authenticated using (public.is_member(org_id) or public.is_staff());
create policy "members add evidence" on public.audit_evidence
  for insert to authenticated
  with check (created_by = auth.uid() and public.is_member(org_id) and public.org_is(org_id, 'customer')
              and public.audit_consented(org_id));
create policy "members remove evidence" on public.audit_evidence
  for delete to authenticated using (public.is_member(org_id));

create trigger log_audit_evidence after insert or delete on public.audit_evidence
  for each row execute function public.log_row_change('org_id');
create trigger log_health_findings after update on public.health_findings
  for each row execute function public.log_row_change('org_id');

-- ---------------------------------------------------------------------------
-- Saving an audit. p is built by src/lib/audit/run.ts:
--   {company, website, websiteResult, sources, checks, scores, overall, coverage, summary,
--    summaryBy, findings: [{ruleId, pillar, title, detail, severity, type, action, timeline,
--    category, value, source, sample, status, requestId}]}
-- ---------------------------------------------------------------------------
create function public.insert_audit(org uuid, vhash text, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  hc uuid;
  f jsonb;
begin
  if octet_length(p::text) > 400000 then raise exception 'This audit is too large to save'; end if;
  if jsonb_typeof(p -> 'findings') <> 'array' or jsonb_array_length(p -> 'findings') > 200 then
    raise exception 'Findings must be a list';
  end if;
  insert into health_checks (org_id, visitor_key_hash, created_by, company, website, website_result, sources, checks, scores,
                             overall, coverage, summary, summary_by, expires_at)
  values (org, vhash, auth.uid(), p -> 'company', left(nullif(p ->> 'website', ''), 300), nullif(p -> 'websiteResult', 'null'::jsonb),
          p -> 'sources', p -> 'checks', p -> 'scores', nullif(p ->> 'overall', '')::int, (p ->> 'coverage')::int,
          left(p ->> 'summary', 3000), p ->> 'summaryBy',
          case when vhash is not null then now() + interval '30 days' end)   -- P3-11 placeholder
  returning id into hc;

  for f in select * from jsonb_array_elements(p -> 'findings') loop
    insert into health_findings (check_id, org_id, rule_id, pillar, title, detail, severity, type, action, timeline,
                                 category, value, source, sample, status, request_id)
    values (hc, org, f ->> 'ruleId', f ->> 'pillar', f ->> 'title', f ->> 'detail', f ->> 'severity', f ->> 'type',
            f ->> 'action', f ->> 'timeline', f ->> 'category', f ->> 'value', f ->> 'source', coalesce((f ->> 'sample')::boolean, false),
            -- A visitor's findings always start open; a business may carry status over from its last run,
            -- but only link requests that are its own.
            case when org is null then 'open' else coalesce(f ->> 'status', 'open') end::finding_status,
            case when org is not null then (select r.id from procurement_requests r where r.id::text = f ->> 'requestId' and r.org_id = org) end);
  end loop;

  insert into event_log (actor_id, org_id, entity_type, entity_id, action, after)
  values (auth.uid(), org, 'health_checks', hc::text, 'audit run',
          jsonb_build_object('company', p -> 'company' ->> 'name', 'number', p -> 'company' ->> 'number',
                             'overall', p -> 'overall', 'coverage', p -> 'coverage', 'findings', jsonb_array_length(p -> 'findings'),
                             'visitor', vhash is not null));
  return hc;
end;
$$;
revoke execute on function public.insert_audit from public, anon, authenticated;

create function public.save_audit(org uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not (is_member(org) and org_is(org, 'customer')) then
    raise exception 'Only the business itself can run its audit' using errcode = '42501';
  end if;
  if not audit_consented(org) then
    raise exception 'Agree to the data notice before running the audit' using errcode = '42501';
  end if;
  return insert_audit(org, null, p);
end;
$$;
revoke execute on function public.save_audit from public, anon;
grant execute on function public.save_audit to authenticated;

-- ---------------------------------------------------------------------------
-- Signed-out visitors: everything goes through these, with the key from their cookie.
-- ---------------------------------------------------------------------------
create function public.visitor_record_consent(vkey text, granted boolean, wording text, version text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into consent_records (org_id, user_id, visitor_key_hash, kind, granted, wording, wording_version)
  values (null, null, visitor_hash(vkey), 'gdpr_audit', granted, wording, version);
end;
$$;

create function public.visitor_consent(vkey text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('granted', granted, 'at', recorded_at)
    from consent_records
   where kind = 'gdpr_audit' and visitor_key_hash = visitor_hash(vkey)
   order by recorded_at desc, id desc limit 1;
$$;

create function public.visitor_save_audit(vkey text, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey);
begin
  if not audit_consented(null, h) then
    raise exception 'Agree to the data notice before running the audit' using errcode = '42501';
  end if;
  if (select count(*) from health_checks where visitor_key_hash = h and created_at > now() - interval '1 hour') >= 5
     or (select count(*) from health_checks where visitor_key_hash = h) >= 20 then
    raise exception 'You''ve run a lot of audits. Sign up to keep going, or try again later.';
  end if;
  return insert_audit(null, h, p);
end;
$$;

-- The visitor's audit (latest, or a given one) with its findings, or null.
create function public.visitor_audit(vkey text, audit uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(c) - 'visitor_key_hash' || jsonb_build_object('findings', coalesce((
           select jsonb_agg(to_jsonb(f) order by f.rule_id) from health_findings f where f.check_id = c.id), '[]'::jsonb))
    from health_checks c
   where c.visitor_key_hash = visitor_hash(vkey) and c.expires_at > now() and (audit is null or c.id = audit)
   order by c.created_at desc limit 1;
$$;

revoke execute on function public.visitor_record_consent, public.visitor_consent, public.visitor_save_audit, public.visitor_audit from public;
grant execute on function public.visitor_record_consent, public.visitor_consent, public.visitor_save_audit, public.visitor_audit to anon, authenticated;

-- After sign-up: move the visitor's unexpired audits and their consent into the business.
create function public.claim_visitor_audit(vkey text, org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  h text := visitor_hash(vkey);
  n int;
begin
  if not (is_member(org) and org_is(org, 'customer')) then
    raise exception 'Only the business itself can keep this audit' using errcode = '42501';
  end if;
  update consent_records set org_id = org, user_id = auth.uid(), visitor_key_hash = null
   where visitor_key_hash = h;
  delete from health_checks where visitor_key_hash = h and expires_at <= now();
  update health_checks set org_id = org, visitor_key_hash = null, expires_at = null, created_by = auth.uid()
   where visitor_key_hash = h;
  get diagnostics n = row_count;
  update health_findings f set org_id = org from health_checks c where f.check_id = c.id and c.org_id = org and f.org_id is null;
  if n > 0 then
    insert into event_log (actor_id, org_id, entity_type, entity_id, action, after)
    values (auth.uid(), org, 'health_checks', org::text, 'claimed after sign-up', jsonb_build_object('audits', n));
  end if;
  return n;
end;
$$;
revoke execute on function public.claim_visitor_audit from public, anon;
grant execute on function public.claim_visitor_audit to authenticated;

-- ---------------------------------------------------------------------------
-- Declining or withdrawing consent removes the audit data
-- ---------------------------------------------------------------------------
create function public.forget_audit_on_withdrawal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'gdpr_audit' and not new.granted then
    if new.org_id is not null then
      delete from health_checks where org_id = new.org_id;
      delete from audit_evidence where org_id = new.org_id;
    else
      delete from health_checks where visitor_key_hash = new.visitor_key_hash;
    end if;
  end if;
  return null;
end;
$$;
create trigger forget_audit_on_withdrawal after insert on public.consent_records
  for each row execute function public.forget_audit_on_withdrawal();

-- ---------------------------------------------------------------------------
-- Findings: status, and the request raised to fix one
-- ---------------------------------------------------------------------------
create function public.set_finding_status(finding uuid, st public.finding_status) returns void
language plpgsql security definer set search_path = public as $$
declare f health_findings;
begin
  select * into f from health_findings where id = finding;
  if f.id is null or f.org_id is null or not is_member(f.org_id) then
    raise exception 'Finding not found' using errcode = '42501';
  end if;
  update health_findings set status = st, updated_at = now() where id = finding;
end;
$$;

create function public.link_finding_request(finding uuid, req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare f health_findings;
begin
  select * into f from health_findings where id = finding;
  if f.id is null or f.org_id is null or not is_member(f.org_id) then
    raise exception 'Finding not found' using errcode = '42501';
  end if;
  if not exists (select 1 from procurement_requests where id = req and org_id = f.org_id) then
    raise exception 'Request not found' using errcode = '42501';
  end if;
  update health_findings set request_id = req, status = 'in_progress', updated_at = now() where id = finding;
end;
$$;
revoke execute on function public.set_finding_status, public.link_finding_request from public, anon;
grant execute on function public.set_finding_status, public.link_finding_request to authenticated;

-- A finding is fixed when the job raised for it is signed off.
create function public.close_findings_on_sign_off() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update health_findings set status = 'done', updated_at = now()
   where request_id = new.id and status in ('open', 'in_progress');
  return null;
end;
$$;
create trigger close_findings_on_sign_off after update of status on public.procurement_requests
  for each row when (new.status = 'completed' and old.status is distinct from 'completed')
  execute function public.close_findings_on_sign_off();

-- ---------------------------------------------------------------------------
-- Abuse limits for the free audit (placeholders, P3-12)
-- ---------------------------------------------------------------------------
create table public.rate_limits (
  id bigint generated always as identity primary key,
  bucket text not null check (length(bucket) <= 40),
  subject text not null check (subject ~ '^[0-9a-f]{64}$'),   -- sha256 of the caller's address
  at timestamptz not null default now()
);
create index on public.rate_limits (bucket, subject, at desc);
alter table public.rate_limits enable row level security;   -- no policies: functions only
revoke all on public.rate_limits from anon, authenticated;

-- Count one use; false if that's over the limit for the window.
create function public.rate_limit_hit(bucket text, subject text, max_hits int, window_secs int) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if max_hits not between 1 and 1000 or window_secs not between 1 and 86400 then raise exception 'Bad limit'; end if;
  select count(*) into n from rate_limits r
   where r.bucket = rate_limit_hit.bucket and r.subject = rate_limit_hit.subject and r.at > now() - make_interval(secs => window_secs);
  if n >= max_hits then return false; end if;
  insert into rate_limits (bucket, subject) values (rate_limit_hit.bucket, rate_limit_hit.subject);
  return true;
end;
$$;
revoke execute on function public.rate_limit_hit from public;
grant execute on function public.rate_limit_hit to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Daily clean-up (called by /api/cron/compliance with the secret key)
-- ---------------------------------------------------------------------------
create function public.audit_cleanup() returns jsonb
language plpgsql security definer set search_path = public as $$
declare a int; c int; r int;
begin
  delete from health_checks where visitor_key_hash is not null and expires_at <= now();
  get diagnostics a = row_count;
  delete from consent_records where org_id is null and recorded_at < now() - interval '30 days';
  get diagnostics c = row_count;
  delete from rate_limits where at < now() - interval '1 day';
  get diagnostics r = row_count;
  return jsonb_build_object('audits', a, 'consents', c, 'rateLimits', r);
end;
$$;
revoke execute on function public.audit_cleanup from public, anon, authenticated;
grant execute on function public.audit_cleanup to service_role;
