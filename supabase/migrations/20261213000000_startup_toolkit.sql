-- Phase 4: the Startup Toolkit. docs/DECISIONS.md P4-1 onwards.
-- A founder's roadmap: their onboarding answers and choices (startup_journeys), what they've
-- ticked on each stage (roadmap_items), and the procurement requests raised from a stage
-- (roadmap_requests). The stages themselves live in the app (src/lib/toolkit/domain.ts); a
-- signed-off request ticks the checks it covers there, so nothing here needs updating when a job ends.
-- Visitors' roadmaps live in a cookie until they sign up, then are saved here.

-- ---------------------------------------------------------------------------
-- The journey: one per business
-- ---------------------------------------------------------------------------
create table public.startup_journeys (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  idea text not null check (length(idea) between 1 and 500),
  sector text not null check (length(sector) between 1 and 60),
  start_point text not null check (start_point in ('idea', 'validated', 'registered', 'trading')),
  employees text not null check (employees in ('no', 'soon', 'yes')),
  vat text not null check (vat in ('no', 'yes')),
  structure text check (structure in ('sole', 'limited', 'llp', 'partnership')),
  jurisdiction text check (jurisdiction in ('uk', 'ireland', 'usa', 'other')),
  current_stage text not null default 'idea' check (current_stage ~ '^[a-z]{2,20}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Only a limited company or LLP chooses where to register.
  check (jurisdiction is null or structure in ('limited', 'llp'))
);

alter table public.startup_journeys enable row level security;
revoke all on public.startup_journeys from anon;
revoke truncate on public.startup_journeys from authenticated;
create policy "members and staff see the journey" on public.startup_journeys
  for select to authenticated using (public.is_member(org_id) or public.is_staff());
create policy "members start their journey" on public.startup_journeys
  for insert to authenticated
  with check (created_by = auth.uid() and public.is_member(org_id) and public.org_is(org_id, 'customer'));
create policy "members update their journey" on public.startup_journeys
  for update to authenticated using (public.is_member(org_id)) with check (public.is_member(org_id));
create policy "members reset their journey" on public.startup_journeys
  for delete to authenticated using (public.is_member(org_id));
create trigger log_startup_journeys after insert or update or delete on public.startup_journeys
  for each row execute function public.log_row_change('org_id');

-- ---------------------------------------------------------------------------
-- What the founder has ticked on each stage
-- ---------------------------------------------------------------------------
create table public.roadmap_items (
  org_id uuid not null references public.startup_journeys (org_id) on delete cascade,
  stage_id text not null check (stage_id ~ '^[a-z]{2,20}$'),
  checks smallint[] not null default '{}' check (cardinality(checks) <= 20 and 0 <= all (checks) and 20 > all (checks)),
  done boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (org_id, stage_id)
);

alter table public.roadmap_items enable row level security;
revoke all on public.roadmap_items from anon;
revoke truncate on public.roadmap_items from authenticated;
create policy "members and staff see roadmap items" on public.roadmap_items
  for select to authenticated using (public.is_member(org_id) or public.is_staff());
create policy "members tick roadmap items" on public.roadmap_items
  for insert to authenticated with check (public.is_member(org_id));
create policy "members change roadmap items" on public.roadmap_items
  for update to authenticated using (public.is_member(org_id)) with check (public.is_member(org_id));
create policy "members clear roadmap items" on public.roadmap_items
  for delete to authenticated using (public.is_member(org_id));
create trigger log_roadmap_items after insert or update or delete on public.roadmap_items
  for each row execute function public.log_row_change('org_id');

-- ---------------------------------------------------------------------------
-- Requests raised from a stage's service
-- ---------------------------------------------------------------------------
create table public.roadmap_requests (
  request_id uuid primary key references public.procurement_requests (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  stage_id text not null check (stage_id ~ '^[a-z]{2,20}$'),
  service_key text not null check (service_key ~ '^[a-z-]{2,30}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.roadmap_requests (org_id);

alter table public.roadmap_requests enable row level security;
revoke all on public.roadmap_requests from anon;
revoke update, truncate on public.roadmap_requests from authenticated;
create policy "members and staff see roadmap requests" on public.roadmap_requests
  for select to authenticated using (public.is_member(org_id) or public.is_staff());
-- Only a request the business raised itself can be linked to its roadmap.
create policy "members link their own requests" on public.roadmap_requests
  for insert to authenticated
  with check (created_by = auth.uid() and public.is_member(org_id) and public.org_is(org_id, 'customer')
              and exists (select 1 from public.procurement_requests r where r.id = request_id and r.org_id = roadmap_requests.org_id));
create policy "members unlink requests" on public.roadmap_requests
  for delete to authenticated using (public.is_member(org_id));
create trigger log_roadmap_requests after insert or delete on public.roadmap_requests
  for each row execute function public.log_row_change('org_id');
