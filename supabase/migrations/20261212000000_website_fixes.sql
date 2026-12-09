-- Phase 3 addition: the SEO crawl's safe fixes, made through the owner's own WordPress site.
-- docs/DECISIONS.md P3-18 to P3-24. The owner connects WordPress with an application password
-- (encrypted by the app before it's stored), Claude suggests alt text for images that have none,
-- the owner edits and ticks which to apply, and every applied fix can be undone.

-- ---------------------------------------------------------------------------
-- Settings staff can change
-- ---------------------------------------------------------------------------
create table public.audit_settings (
  id boolean primary key default true check (id),            -- one row only
  ai_fix_share numeric(4, 3) not null default 0.100           -- P3-20 placeholder: up to 10% of SEO issues
    check (ai_fix_share between 0 and 1),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.audit_settings default values;

alter table public.audit_settings enable row level security;
revoke all on public.audit_settings from anon;
revoke insert, delete, truncate on public.audit_settings from authenticated;
create policy "anyone signed in reads audit settings" on public.audit_settings
  for select to authenticated using (true);
create policy "staff change audit settings" on public.audit_settings
  for update to authenticated using (public.is_staff()) with check (public.is_staff() and updated_by = auth.uid());
create trigger log_audit_settings after update on public.audit_settings
  for each row execute function public.log_row_change('staff');   -- a platform setting: no organisation

-- ---------------------------------------------------------------------------
-- The owner's website connection (one per business)
-- ---------------------------------------------------------------------------
create table public.website_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null unique references public.organizations (id) on delete cascade,
  kind text not null default 'wordpress' check (kind in ('wordpress')),
  site_url text not null check (site_url ~ '^https://' and length(site_url) <= 300),
  api_url text not null check (api_url ~ '^https://' and length(api_url) <= 400),
  username text not null check (length(username) between 1 and 120),
  wp_user text check (length(wp_user) <= 200),               -- the WordPress display name, to show the owner
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.website_connections enable row level security;
revoke all on public.website_connections from anon;
revoke update, truncate on public.website_connections from authenticated;
create policy "members and staff see the website connection" on public.website_connections
  for select to authenticated using (public.is_member(org_id) or public.is_staff());
create policy "members connect their website" on public.website_connections
  for insert to authenticated
  with check (created_by = auth.uid() and public.is_member(org_id) and public.org_is(org_id, 'customer')
              and public.audit_consented(org_id));
create policy "members disconnect their website" on public.website_connections
  for delete to authenticated using (public.is_member(org_id));
create trigger log_website_connections after insert or delete on public.website_connections
  for each row execute function public.log_row_change('org_id');

-- The password, encrypted by the app (AES-256-GCM, key only on the server). Members only: not
-- even staff read it, and it's never written to the event log.
create table public.website_connection_secrets (
  connection_id uuid primary key references public.website_connections (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  ciphertext text not null check (ciphertext ~ '^v1:' and length(ciphertext) <= 1000)
);

alter table public.website_connection_secrets enable row level security;
revoke all on public.website_connection_secrets from anon;
revoke update, truncate on public.website_connection_secrets from authenticated;
create policy "members read their website password" on public.website_connection_secrets
  for select to authenticated using (public.is_member(org_id));
create policy "members save their website password" on public.website_connection_secrets
  for insert to authenticated
  with check (public.is_member(org_id)
              and exists (select 1 from public.website_connections c where c.id = connection_id and c.org_id = website_connection_secrets.org_id));
create policy "members remove their website password" on public.website_connection_secrets
  for delete to authenticated using (public.is_member(org_id));

-- ---------------------------------------------------------------------------
-- Fixes: suggested, applied, undone
-- ---------------------------------------------------------------------------
create table public.website_fixes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  audit_id uuid references public.health_checks (id) on delete set null,
  kind text not null default 'alt_text' check (kind in ('alt_text')),     -- the only safe fix for now (P3-19)
  page_url text not null check (page_url ~ '^https?://' and length(page_url) <= 1000),
  image_url text not null check (image_url ~ '^https?://' and length(image_url) <= 1000),
  suggested text not null check (length(suggested) <= 125),
  suggested_by text not null check (suggested_by in ('claude', 'file_name')),
  applied_text text check (length(applied_text) <= 125),                  -- what the owner approved
  status text not null default 'proposed' check (status in ('proposed', 'applied', 'failed', 'undone')),
  -- Exactly what was changed on the site, so it can be undone: [{type, id, before, after}].
  targets jsonb not null default '[]' check (jsonb_typeof(targets) = 'array' and octet_length(targets::text) <= 20000),
  error text check (length(error) <= 500),
  live_checked boolean,                                                   -- the live page now shows the alt text
  simulated boolean not null default false,                               -- demo mode: nothing was changed on a real site
  created_by uuid references auth.users (id) on delete set null,
  applied_by uuid references auth.users (id) on delete set null,
  applied_at timestamptz,
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  unique (audit_id, image_url),
  check (status <> 'applied' or (applied_text is not null and applied_at is not null))
);
create index on public.website_fixes (org_id, created_at desc);

alter table public.website_fixes enable row level security;
revoke all on public.website_fixes from anon;
revoke delete, truncate on public.website_fixes from authenticated;
create policy "members and staff see fixes" on public.website_fixes
  for select to authenticated using (public.is_member(org_id) or public.is_staff());
create policy "members suggest fixes" on public.website_fixes
  for insert to authenticated
  with check (created_by = auth.uid() and status = 'proposed' and public.is_member(org_id)
              and public.org_is(org_id, 'customer') and public.audit_consented(org_id)
              and exists (select 1 from public.health_checks h where h.id = audit_id and h.org_id = website_fixes.org_id));
create policy "members apply and undo fixes" on public.website_fixes
  for update to authenticated
  using (public.is_member(org_id))
  with check (public.is_member(org_id) and public.audit_consented(org_id));

-- What a fix is about can't change after it's suggested: only its status and outcome.
create function public.website_fix_immutable() returns trigger
language plpgsql set search_path = public as $$
begin
  if (new.org_id, new.audit_id, new.kind, new.page_url, new.image_url, new.suggested, new.suggested_by, new.created_by, new.created_at, new.simulated)
     is distinct from (old.org_id, old.audit_id, old.kind, old.page_url, old.image_url, old.suggested, old.suggested_by, old.created_by, old.created_at, old.simulated)
     and current_user = 'authenticated' then
    raise exception 'Only a fix’s status and outcome can change' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger website_fix_immutable before update on public.website_fixes
  for each row execute function public.website_fix_immutable();
create trigger log_website_fixes after insert or update on public.website_fixes
  for each row execute function public.log_row_change('org_id');

-- Withdrawing audit consent also disconnects the website and drops fixes not yet made. Fixes
-- already made (or undone) stay, as the record of what was changed on the owner's site.
create function public.forget_website_on_withdrawal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'gdpr_audit' and not new.granted and new.org_id is not null then
    delete from website_connections where org_id = new.org_id;
    delete from website_fixes where org_id = new.org_id and status in ('proposed', 'failed');
  end if;
  return null;
end;
$$;
create trigger forget_website_on_withdrawal after insert on public.consent_records
  for each row execute function public.forget_website_on_withdrawal();
