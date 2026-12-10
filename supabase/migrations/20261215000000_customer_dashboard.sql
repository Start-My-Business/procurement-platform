-- Phase 5: the customer dashboard. docs/DECISIONS.md P5-1 onwards.
-- metric_snapshots holds every figure the dashboard shows (tiles, flags, KPIs, chart bars, the
-- health score) with the ids of the records behind it, so a click opens exactly those records
-- (BUILD_SPEC section 4). The figures are worked out in the app (src/lib/dashboard/domain.ts) from
-- records the customer can already read, in customer prices only: never a supplier price or the
-- markup. The set is replaced whenever its figures change (set_hash), through save_metric_snapshots,
-- which checks the caller belongs to the business. Members and staff can read it.

create or replace function public.valid_source_ids(ids text[]) returns boolean
language sql immutable as $$
  select coalesce(bool_and(s ~ '^(request|finding|evidence|audit):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'), true)
  from unnest(ids) as s;
$$;

create table public.metric_snapshots (
  org_id uuid not null references public.organizations (id) on delete cascade,
  section text not null check (section in ('overview', 'cost', 'time', 'quality', 'satisfaction', 'pipeline', 'risk')),
  kpi text not null check (kpi ~ '^[a-z0-9-]{1,40}$'),
  kind text not null check (kind in ('health', 'tile', 'flag', 'kpi', 'bar')),
  position smallint not null check (position between 0 and 100),
  label text not null check (length(label) between 1 and 200),
  value numeric(14, 2),
  display text not null check (length(display) between 1 and 200),
  note text check (length(note) <= 300),
  tone text check (tone in ('neutral', 'good', 'warn', 'bad')),
  source_ids text[] not null default '{}' check (cardinality(source_ids) <= 1000 and public.valid_source_ids(source_ids)),
  set_hash text not null check (set_hash ~ '^[0-9a-f]{8,40}$'),
  as_of timestamptz not null default now(),
  primary key (org_id, section, kpi)
);

alter table public.metric_snapshots enable row level security;
revoke all on public.metric_snapshots from anon;
revoke insert, update, delete, truncate on public.metric_snapshots from authenticated;
create policy "members and staff see the dashboard figures" on public.metric_snapshots
  for select to authenticated using (public.is_member(org_id) or public.is_staff());
-- No insert, update or delete policies: figures are written only by save_metric_snapshots.
-- Not in the event log: they're derived from records whose changes are already logged there.

/** Replaces a business's dashboard figures with a new set. Members of a customer business only. */
create or replace function public.save_metric_snapshots(org uuid, hash text, figures jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(org) or not public.org_is(org, 'customer') then
    raise exception 'You can’t do that.' using errcode = '42501';
  end if;
  if jsonb_typeof(figures) <> 'array' or jsonb_array_length(figures) > 200 then
    raise exception 'Too many figures.';
  end if;
  delete from public.metric_snapshots where org_id = org;
  insert into public.metric_snapshots (org_id, section, kpi, kind, position, label, value, display, note, tone, source_ids, set_hash)
  select org, f.section, f.key, f.kind, f.position, f.label, f.value, f.display, f.note, f.tone, coalesce(f.sources, '{}'), hash
  from jsonb_to_recordset(figures) as f(section text, key text, kind text, position smallint, label text, value numeric, display text, note text, tone text, sources text[]);
end;
$$;
revoke all on function public.save_metric_snapshots(uuid, text, jsonb) from public, anon;
grant execute on function public.save_metric_snapshots(uuid, text, jsonb) to authenticated;
