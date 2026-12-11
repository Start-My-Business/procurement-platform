-- Supplier database, stage U2 of docs/UPDATE_SUPPLIERS.md: file import.
--
-- Staff upload a file (spreadsheet, PDF, Word document, photo or saved email). The app reads it,
-- with Claude where the file isn't a plain table, and shows a preview. Nothing reaches the supplier
-- table until staff confirm, and then every ticked row is saved in one transaction by
-- staff_import_supplier_rows(), recorded in the history as "file import" with the file name.
--
-- Staff only, like the supplier table (U1). The original file is kept in the private
-- supplier-imports bucket as evidence of where each price came from (docs/DECISIONS.md U2-2).

-- ---------------------------------------------------------------------------
-- One row per uploaded file
-- ---------------------------------------------------------------------------
create table public.supplier_imports (
  id uuid primary key default gen_random_uuid(),
  file_name text not null check (length(btrim(file_name)) between 1 and 200),
  file_path text check (length(file_path) <= 400),          -- in the supplier-imports bucket
  file_type text check (length(file_type) <= 20),            -- csv, xlsx, pdf, docx, image, eml, msg
  size_bytes integer check (size_bytes between 0 and 20971520),
  read_by text check (read_by in ('rules', 'claude')),
  status text not null default 'uploaded' check (status in ('uploaded', 'previewed', 'imported')),
  rows_found integer check (rows_found >= 0),
  rows_added integer check (rows_added >= 0),
  rows_updated integer check (rows_updated >= 0),
  -- What was read from the file, before staff edited or unticked anything.
  extracted jsonb,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  imported_at timestamptz,
  imported_by uuid references auth.users (id) on delete set null
);
create index on public.supplier_imports (created_at desc);

alter table public.supplier_imports enable row level security;
create policy "staff manage supplier imports" on public.supplier_imports
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.supplier_imports from anon;

-- A row added by an import points at it, so its page can link to the original file.
alter table public.supplier_services
  add column source_import uuid references public.supplier_imports (id) on delete set null;

-- ---------------------------------------------------------------------------
-- The original files: private, staff only, up to 20 MB
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit) values
  ('supplier-imports', 'supplier-imports', false, 20971520)
on conflict (id) do nothing;

create policy "smb: staff read supplier import files" on storage.objects
  for select to authenticated using (bucket_id = 'supplier-imports' and public.is_staff());
create policy "smb: staff add supplier import files" on storage.objects
  for insert to authenticated with check (bucket_id = 'supplier-imports' and public.is_staff());
create policy "smb: staff remove supplier import files" on storage.objects
  for delete to authenticated using (bucket_id = 'supplier-imports' and public.is_staff());

-- ---------------------------------------------------------------------------
-- Saving the rows staff ticked
-- ---------------------------------------------------------------------------
-- rows: a JSON array. Each item is either
--   {"action": "add", "supplier_id": uuid or null, "new_supplier": text or null,
--    "email": text or null, "phone": text or null,
--    "service": {"service_name", "service_type", "description", "price", "currency", "timeline", "markup_pct"}}
-- or
--   {"action": "update", "service_id": uuid, "stamp": the row's updated_at when the preview was made,
--    "email": text or null, "phone": text or null,
--    "fields": {any of "service_name", "service_type", "description", "price", "currency", "timeline"}}
--
-- A row changed since the preview, removed since, or mirroring a self-registered supplier's own
-- package (they manage that price, U2-1) is skipped, not overwritten. The result lists the skips.
-- New suppliers are added unapproved, so they get no jobs until staff approve them (S7).
create function public.staff_import_supplier_rows(import_id uuid, rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  imp supplier_imports;
  item jsonb;
  svc jsonb;
  f jsonb;
  sid uuid;
  key text;
  created jsonb := '{}'::jsonb;   -- new supplier name (lower case) -> id, so a file's rows share one
  cur supplier_services;
  added integer := 0;
  updated integer := 0;
  skipped jsonb := '[]'::jsonb;
  n integer := 0;
begin
  if not is_staff() then raise exception 'Only SMB staff can import suppliers' using errcode = '42501'; end if;
  select * into imp from supplier_imports where id = import_id for update;
  if imp.id is null then raise exception 'Import not found'; end if;
  if imp.status = 'imported' then raise exception 'This file has already been imported'; end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) = 0 then raise exception 'Tick at least one row to import'; end if;
  if jsonb_array_length(rows) > 2000 then raise exception 'Too many rows in one import'; end if;

  perform set_config('smb.change_via', 'import', true);
  perform set_config('smb.change_ref', imp.file_name, true);

  for item in select value from jsonb_array_elements(rows) loop
    n := n + 1;
    if item ->> 'action' = 'add' then
      svc := item -> 'service';
      sid := nullif(item ->> 'supplier_id', '')::uuid;
      if sid is null then
        key := lower(btrim(coalesce(item ->> 'new_supplier', '')));
        if length(key) not between 1 and 120 then raise exception 'Row %: give the supplier a name', n; end if;
        sid := (created ->> key)::uuid;
        if sid is null then
          insert into suppliers (name, approved) values (btrim(item ->> 'new_supplier'), false) returning id into sid;
          created := created || jsonb_build_object(key, sid);
        end if;
      elsif not exists (select 1 from suppliers where id = sid) then
        raise exception 'Row %: that supplier no longer exists', n;
      end if;
      update supplier_private
         set contact_email = coalesce(nullif(btrim(item ->> 'email'), ''), contact_email),
             phone = coalesce(nullif(btrim(item ->> 'phone'), ''), supplier_private.phone)
       where supplier_id = sid
         and (nullif(btrim(item ->> 'email'), '') is distinct from null or nullif(btrim(item ->> 'phone'), '') is distinct from null);
      insert into supplier_services (supplier_id, service_name, service_type, description, price, currency, timeline,
                                     markup_pct, source, source_ref, source_import)
      values (sid, svc ->> 'service_name', nullif(svc ->> 'service_type', ''), nullif(svc ->> 'description', ''),
              (svc ->> 'price')::numeric, coalesce(nullif(svc ->> 'currency', ''), 'GBP'), nullif(svc ->> 'timeline', ''),
              coalesce((svc ->> 'markup_pct')::numeric, 30), 'file_import', imp.file_name, imp.id);
      added := added + 1;

    elsif item ->> 'action' = 'update' then
      select * into cur from supplier_services where id = (item ->> 'service_id')::uuid for update;
      if cur.id is null then
        skipped := skipped || jsonb_build_object('row', n, 'reason', 'removed');
        continue;
      end if;
      if cur.package_id is not null then
        skipped := skipped || jsonb_build_object('row', n, 'reason', 'supplier_managed');
        continue;
      end if;
      if cur.updated_at is distinct from (item ->> 'stamp')::timestamptz then
        skipped := skipped || jsonb_build_object('row', n, 'reason', 'changed');
        continue;
      end if;
      f := coalesce(item -> 'fields', '{}'::jsonb);
      update supplier_services set
        service_name = case when f ? 'service_name' then f ->> 'service_name' else service_name end,
        service_type = case when f ? 'service_type' then nullif(f ->> 'service_type', '') else service_type end,
        description  = case when f ? 'description' then nullif(f ->> 'description', '') else description end,
        price        = case when f ? 'price' then (f ->> 'price')::numeric else price end,
        currency     = case when f ? 'currency' then f ->> 'currency' else currency end,
        timeline     = case when f ? 'timeline' then nullif(f ->> 'timeline', '') else timeline end
       where id = cur.id;
      update supplier_private
         set contact_email = coalesce(nullif(btrim(item ->> 'email'), ''), contact_email),
             phone = coalesce(nullif(btrim(item ->> 'phone'), ''), supplier_private.phone)
       where supplier_id = cur.supplier_id
         and (nullif(btrim(item ->> 'email'), '') is distinct from null or nullif(btrim(item ->> 'phone'), '') is distinct from null);
      updated := updated + 1;
    else
      raise exception 'Row %: unknown action', n;
    end if;
  end loop;

  update supplier_imports
     set status = 'imported', rows_added = added, rows_updated = updated, imported_at = now(), imported_by = auth.uid()
   where id = imp.id;

  perform set_config('smb.change_via', '', true);
  perform set_config('smb.change_ref', '', true);
  return jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped);
end;
$$;
revoke execute on function public.staff_import_supplier_rows from public, anon;
grant execute on function public.staff_import_supplier_rows to authenticated;
