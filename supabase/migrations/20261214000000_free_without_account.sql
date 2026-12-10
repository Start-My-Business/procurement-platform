-- Everything free works without an account (docs/DECISIONS.md P3-26 to P3-28, product owner,
-- 9 Dec 2026). A signed-out visitor can now deepen their audit, connect WordPress and make the
-- free SEO fixes, not just run the audit. As before, the visitor's browser holds a random key in
-- an httpOnly cookie; the database stores only its sha256 hash, and visitors reach their rows only
-- through the visitor_* functions below, which take the key. Their data is kept while they keep
-- visiting and deleted 12 months after their last visit (placeholder). Contact details are asked
-- for only when they order through SMB; claim_visitor_audit then moves everything into the business.

-- ---------------------------------------------------------------------------
-- When each visitor was last seen, for the 12-month clean-up
-- ---------------------------------------------------------------------------
create table public.visitor_keys (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  last_seen_at timestamptz not null default now()
);
alter table public.visitor_keys enable row level security;
revoke all on public.visitor_keys from anon, authenticated;   -- only the functions below touch it

-- How long a visitor's data is kept after their last visit (placeholder, P3-27).
create function public.visitor_keep() returns interval language sql immutable as $$ select interval '365 days' $$;

-- Record a visit: keeps everything for another 12 months.
create function public.visitor_touch(h text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into visitor_keys (key_hash, last_seen_at) values (h, now())
    on conflict (key_hash) do update set last_seen_at = now() where visitor_keys.last_seen_at < now() - interval '1 hour';
  update health_checks set expires_at = now() + visitor_keep()
   where visitor_key_hash = h and expires_at < now() + visitor_keep() - interval '1 day';
end;
$$;
revoke execute on function public.visitor_touch from public, anon, authenticated;

-- A visitor's audit is kept for 12 months from now (was 30 days).
create function public.visitor_audit_expiry() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.visitor_key_hash is not null then new.expires_at := now() + visitor_keep(); end if;
  return new;
end;
$$;
create trigger visitor_audit_expiry before insert on public.health_checks
  for each row execute function public.visitor_audit_expiry();

-- Reading the audit counts as a visit.
create or replace function public.visitor_audit(vkey text, audit uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey); r jsonb;
begin
  select to_jsonb(c) - 'visitor_key_hash' || jsonb_build_object('findings', coalesce((
           select jsonb_agg(to_jsonb(f) order by f.rule_id) from health_findings f where f.check_id = c.id), '[]'::jsonb))
    into r
    from health_checks c
   where c.visitor_key_hash = h and c.expires_at > now() and (audit is null or c.id = audit)
   order by c.created_at desc limit 1;
  if r is not null then perform visitor_touch(h); end if;
  return r;
end;
$$;

-- No "sign up" in the limit message any more, and more audits in all now they're kept for a year.
create or replace function public.visitor_save_audit(vkey text, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey);
begin
  if not audit_consented(null, h) then
    raise exception 'Agree to the data notice before running the audit' using errcode = '42501';
  end if;
  if (select count(*) from health_checks where visitor_key_hash = h and created_at > now() - interval '1 hour') >= 5
     or (select count(*) from health_checks where visitor_key_hash = h) >= 50 then
    raise exception 'You''ve run a lot of audits. Try again later.';
  end if;
  perform visitor_touch(h);
  return insert_audit(null, h, p);
end;
$$;

-- A visitor marks a finding done, dismissed or open again.
create function public.visitor_set_finding_status(vkey text, finding uuid, st public.finding_status) returns void
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey);
begin
  if st = 'in_progress' or not exists (
    select 1 from health_findings f join health_checks c on c.id = f.check_id
     where f.id = finding and c.visitor_key_hash = h and c.expires_at > now()) then
    raise exception 'Finding not found' using errcode = '42501';
  end if;
  update health_findings set status = st, updated_at = now() where id = finding;
end;
$$;

-- ---------------------------------------------------------------------------
-- Evidence (accounts, contracts, connections) for visitors. Files are never kept for visitors.
-- ---------------------------------------------------------------------------
alter table public.audit_evidence
  alter column org_id drop not null,
  add column visitor_key_hash text check (visitor_key_hash ~ '^[0-9a-f]{64}$'),
  add constraint audit_evidence_owner check ((org_id is null) <> (visitor_key_hash is null)),
  add constraint audit_evidence_visitor_file check (visitor_key_hash is null or file_path is null);
create index on public.audit_evidence (visitor_key_hash) where visitor_key_hash is not null;

create function public.visitor_evidence(vkey text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'data', data, 'source', source, 'file_name', file_name, 'created_at', created_at)
                            order by created_at desc), '[]'::jsonb)
    from audit_evidence where visitor_key_hash = visitor_hash(vkey);
$$;

create function public.visitor_add_evidence(vkey text, k public.evidence_kind, d jsonb, src text) returns void
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey);
begin
  if not audit_consented(null, h) then
    raise exception 'Agree to the data notice before adding to your audit' using errcode = '42501';
  end if;
  if (select count(*) from audit_evidence where visitor_key_hash = h) >= 50 then
    raise exception 'You’ve added a lot already. Remove something first.';
  end if;
  insert into audit_evidence (org_id, visitor_key_hash, kind, data, source) values (null, h, k, d, src);
  perform visitor_touch(h);
end;
$$;

create function public.visitor_remove_evidence(vkey text, evidence uuid) returns void
language sql security definer set search_path = public as $$
  delete from audit_evidence where id = evidence and visitor_key_hash = visitor_hash(vkey);
$$;

-- ---------------------------------------------------------------------------
-- The WordPress connection and SEO fixes for visitors
-- ---------------------------------------------------------------------------
alter table public.website_connections
  alter column org_id drop not null,
  add column visitor_key_hash text unique check (visitor_key_hash ~ '^[0-9a-f]{64}$'),
  add constraint website_connections_owner check ((org_id is null) <> (visitor_key_hash is null));
alter table public.website_connection_secrets
  alter column org_id drop not null,
  add column visitor_key_hash text check (visitor_key_hash ~ '^[0-9a-f]{64}$'),
  add constraint website_connection_secrets_owner check ((org_id is null) <> (visitor_key_hash is null));
alter table public.website_fixes
  alter column org_id drop not null,
  add column visitor_key_hash text check (visitor_key_hash ~ '^[0-9a-f]{64}$'),
  add constraint website_fixes_owner check ((org_id is null) <> (visitor_key_hash is null));
create index on public.website_fixes (visitor_key_hash) where visitor_key_hash is not null;

create function public.visitor_website_connection(vkey text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'site_url', site_url, 'api_url', api_url, 'username', username, 'wp_user', wp_user, 'created_at', created_at)
    from website_connections where visitor_key_hash = visitor_hash(vkey);
$$;

-- The password is encrypted by the app before it gets here (AES-256-GCM, key only on the server).
create function public.visitor_connect_website(vkey text, site text, api text, uname text, wpuser text, box text) returns void
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey); cid uuid;
begin
  if not audit_consented(null, h) then
    raise exception 'Agree to the data notice before connecting your website' using errcode = '42501';
  end if;
  delete from website_connections where visitor_key_hash = h;
  insert into website_connections (org_id, visitor_key_hash, site_url, api_url, username, wp_user)
  values (null, h, site, api, uname, wpuser) returning id into cid;
  insert into website_connection_secrets (connection_id, org_id, visitor_key_hash, ciphertext) values (cid, null, h, box);
  perform visitor_touch(h);
end;
$$;

create function public.visitor_connection_secret(vkey text) returns text
language sql stable security definer set search_path = public as $$
  select ciphertext from website_connection_secrets where visitor_key_hash = visitor_hash(vkey);
$$;

create function public.visitor_disconnect_website(vkey text) returns void
language sql security definer set search_path = public as $$
  delete from website_connections where visitor_key_hash = visitor_hash(vkey);
$$;

create function public.visitor_fixes(vkey text, audit uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(f) - 'visitor_key_hash' order by f.created_at), '[]'::jsonb)
    from website_fixes f where f.visitor_key_hash = visitor_hash(vkey) and f.audit_id = audit;
$$;

-- fixes: [{page_url, image_url, suggested, suggested_by}]
create function public.visitor_suggest_fixes(vkey text, audit uuid, fixes jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey);
begin
  if not audit_consented(null, h) then
    raise exception 'Agree to the data notice first' using errcode = '42501';
  end if;
  if not exists (select 1 from health_checks where id = audit and visitor_key_hash = h and expires_at > now()) then
    raise exception 'Audit not found' using errcode = '42501';
  end if;
  if jsonb_typeof(fixes) <> 'array' or jsonb_array_length(fixes) > 50 then raise exception 'Bad fixes'; end if;
  insert into website_fixes (org_id, visitor_key_hash, audit_id, page_url, image_url, suggested, suggested_by)
  select null, h, audit, x ->> 'page_url', x ->> 'image_url', x ->> 'suggested', x ->> 'suggested_by'
    from jsonb_array_elements(fixes) x
  on conflict (audit_id, image_url) do nothing;
end;
$$;

-- Only a fix's status and outcome change, as for businesses (website_fix_immutable).
create function public.visitor_update_fix(vkey text, fix uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey);
begin
  if not audit_consented(null, h) then
    raise exception 'Agree to the data notice first' using errcode = '42501';
  end if;
  update website_fixes set
    applied_text = case when p ? 'applied_text' then p ->> 'applied_text' else applied_text end,
    status       = case when p ? 'status' then p ->> 'status' else status end,
    targets      = case when p ? 'targets' then p -> 'targets' else targets end,
    error        = case when p ? 'error' then p ->> 'error' else error end,
    live_checked = case when p ? 'live_checked' then (p ->> 'live_checked')::boolean else live_checked end,
    applied_at   = case when p ? 'applied_at' then (p ->> 'applied_at')::timestamptz else applied_at end,
    undone_at    = case when p ? 'undone_at' then (p ->> 'undone_at')::timestamptz else undone_at end
   where id = fix and visitor_key_hash = h;
  if not found then raise exception 'Fix not found' using errcode = '42501'; end if;
end;
$$;

revoke execute on function public.visitor_set_finding_status, public.visitor_evidence, public.visitor_add_evidence,
  public.visitor_remove_evidence, public.visitor_website_connection, public.visitor_connect_website,
  public.visitor_connection_secret, public.visitor_disconnect_website, public.visitor_fixes,
  public.visitor_suggest_fixes, public.visitor_update_fix from public;
grant execute on function public.visitor_set_finding_status, public.visitor_evidence, public.visitor_add_evidence,
  public.visitor_remove_evidence, public.visitor_website_connection, public.visitor_connect_website,
  public.visitor_connection_secret, public.visitor_disconnect_website, public.visitor_fixes,
  public.visitor_suggest_fixes, public.visitor_update_fix to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Ordering through SMB: everything the visitor made moves into their new business
-- ---------------------------------------------------------------------------
create or replace function public.claim_visitor_audit(vkey text, org uuid) returns int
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
  update audit_evidence set org_id = org, visitor_key_hash = null, created_by = auth.uid() where visitor_key_hash = h;
  -- One website connection per business: keep the business's own if it already has one.
  if exists (select 1 from website_connections where org_id = org) then
    delete from website_connections where visitor_key_hash = h;
  else
    update website_connections set org_id = org, visitor_key_hash = null, created_by = auth.uid() where visitor_key_hash = h;
    update website_connection_secrets set org_id = org, visitor_key_hash = null where visitor_key_hash = h;
  end if;
  update website_fixes set org_id = org, visitor_key_hash = null where visitor_key_hash = h;
  delete from visitor_keys where key_hash = h;
  if n > 0 then
    insert into event_log (actor_id, org_id, entity_type, entity_id, action, after)
    values (auth.uid(), org, 'health_checks', org::text, 'claimed on first order', jsonb_build_object('audits', n));
  end if;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- A visitor withdrawing consent: their evidence, connection and unmade fixes go too
-- ---------------------------------------------------------------------------
create function public.forget_visitor_on_withdrawal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'gdpr_audit' and not new.granted and new.org_id is null and new.visitor_key_hash is not null then
    delete from audit_evidence where visitor_key_hash = new.visitor_key_hash;
    delete from website_connections where visitor_key_hash = new.visitor_key_hash;
    delete from website_fixes where visitor_key_hash = new.visitor_key_hash and status in ('proposed', 'failed');
  end if;
  return null;
end;
$$;
create trigger forget_visitor_on_withdrawal after insert on public.consent_records
  for each row execute function public.forget_visitor_on_withdrawal();

-- ---------------------------------------------------------------------------
-- Daily clean-up: visitors not seen for 12 months
-- ---------------------------------------------------------------------------
create or replace function public.audit_cleanup() returns jsonb
language plpgsql security definer set search_path = public as $$
declare a int; c int; r int; v int;
begin
  create temp table gone on commit drop as
    select key_hash from visitor_keys where last_seen_at < now() - visitor_keep();
  delete from health_checks where visitor_key_hash is not null and expires_at <= now();
  get diagnostics a = row_count;
  delete from audit_evidence where visitor_key_hash in (select key_hash from gone);
  delete from website_connections where visitor_key_hash in (select key_hash from gone);
  delete from website_fixes where visitor_key_hash in (select key_hash from gone);
  -- A visitor's consent goes with their data: when they've gone, or when nothing of theirs is left.
  delete from consent_records cr where cr.org_id is null and cr.recorded_at < now() - visitor_keep()
     and not exists (select 1 from visitor_keys k where k.key_hash = cr.visitor_key_hash and k.last_seen_at >= now() - visitor_keep());
  get diagnostics c = row_count;
  delete from visitor_keys where key_hash in (select key_hash from gone);
  get diagnostics v = row_count;
  delete from rate_limits where at < now() - interval '1 day';
  get diagnostics r = row_count;
  return jsonb_build_object('audits', a, 'consents', c, 'visitors', v, 'rateLimits', r);
end;
$$;
revoke execute on function public.audit_cleanup from public, anon, authenticated;
grant execute on function public.audit_cleanup to service_role;
