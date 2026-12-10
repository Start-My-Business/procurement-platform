-- Phase 6: the AI concierge. docs/DECISIONS.md P6-1 onwards.
-- One record per owner holds the conversation (the answers, from which the app rebuilds the chat),
-- the free reports and the task plan, as JSON the app validates (src/lib/concierge/repo.ts).
-- The owner is a customer business, or a signed-out visitor: as for the health audit, the browser
-- holds a random key in an httpOnly cookie, the database stores only its sha256 hash, and
-- visitors reach their record only through the visitor_* functions below, which take the key.
-- A visitor's record is kept while they keep visiting and deleted 12 months after their last
-- visit (placeholder, P3-27); it moves into their business when they first order through SMB.

create table public.concierge_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid unique references public.organizations (id) on delete cascade,
  visitor_key_hash text unique check (visitor_key_hash ~ '^[0-9a-f]{64}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 400000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint concierge_plans_owner check ((org_id is null) <> (visitor_key_hash is null))
);

alter table public.concierge_plans enable row level security;
revoke all on public.concierge_plans from anon;
revoke truncate on public.concierge_plans from authenticated;
create policy "members and staff see the concierge plan" on public.concierge_plans
  for select to authenticated using (org_id is not null and (public.is_member(org_id) or public.is_staff()));
create policy "members start a concierge plan" on public.concierge_plans
  for insert to authenticated
  with check (visitor_key_hash is null and created_by = auth.uid() and public.is_member(org_id) and public.org_is(org_id, 'customer'));
create policy "members update their concierge plan" on public.concierge_plans
  for update to authenticated
  using (org_id is not null and public.is_member(org_id))
  with check (visitor_key_hash is null and public.is_member(org_id));
create policy "members delete their concierge plan" on public.concierge_plans
  for delete to authenticated using (org_id is not null and public.is_member(org_id));

-- The record changes on every answer, so the event log notes a business starting and deleting
-- one, not each answer. Visitors' records aren't logged.
create trigger log_concierge_plans_insert after insert on public.concierge_plans
  for each row when (new.org_id is not null) execute function public.log_row_change('org_id');
create trigger log_concierge_plans_delete after delete on public.concierge_plans
  for each row when (old.org_id is not null) execute function public.log_row_change('org_id');

-- ---------------------------------------------------------------------------
-- Visitors, by key
-- ---------------------------------------------------------------------------
create function public.visitor_concierge(vkey text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey); d jsonb;
begin
  select data into d from concierge_plans where visitor_key_hash = h;
  if d is not null then perform visitor_touch(h); end if;
  return d;
end;
$$;

create function public.visitor_save_concierge(vkey text, d jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey);
begin
  insert into concierge_plans (visitor_key_hash, data) values (h, d)
    on conflict (visitor_key_hash) do update set data = excluded.data, updated_at = now();
  perform visitor_touch(h);
end;
$$;

create function public.visitor_forget_concierge(vkey text) returns void
language sql security definer set search_path = public as $$
  delete from concierge_plans where visitor_key_hash = visitor_hash(vkey);
$$;

revoke execute on function public.visitor_concierge, public.visitor_save_concierge, public.visitor_forget_concierge from public;
grant execute on function public.visitor_concierge, public.visitor_save_concierge, public.visitor_forget_concierge to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Ordering through SMB: the visitor's concierge moves into their business. If the business
-- already has one, the business's own is kept and the visitor's is deleted.
-- ---------------------------------------------------------------------------
create function public.claim_visitor_concierge(vkey text, org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare h text := visitor_hash(vkey); n int;
begin
  if not (is_member(org) and org_is(org, 'customer')) then
    raise exception 'Only the business itself can keep this plan' using errcode = '42501';
  end if;
  if exists (select 1 from concierge_plans where org_id = org) then
    delete from concierge_plans where visitor_key_hash = h;
    return 0;
  end if;
  update concierge_plans set org_id = org, visitor_key_hash = null, created_by = auth.uid(), updated_at = now()
   where visitor_key_hash = h;
  get diagnostics n = row_count;
  if n > 0 then
    insert into event_log (actor_id, org_id, entity_type, entity_id, action, after)
    values (auth.uid(), org, 'concierge_plans', org::text, 'claimed on first order', null);
  end if;
  return n;
end;
$$;
revoke execute on function public.claim_visitor_concierge from public, anon;
grant execute on function public.claim_visitor_concierge to authenticated;

-- ---------------------------------------------------------------------------
-- Daily clean-up: as before (20261214000000_free_without_account.sql), plus the concierge
-- records of visitors not seen for 12 months.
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
  delete from consent_records cr where cr.org_id is null and cr.recorded_at < now() - visitor_keep()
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
