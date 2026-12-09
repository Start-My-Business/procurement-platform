-- Sample data for development. These suppliers are PLACEHOLDERS, not real firms.
-- Runs automatically with `supabase db reset`; otherwise paste into the SQL editor after the
-- migrations. To try each role (customer, supplier, staff) with your own sign-ins, see
-- supabase/dev-roles.sql.
--
-- The SMB staff organisation ("Start My Business", type smb) is created by the migrations.

-- A sample panel, so customers have someone to invite. No logins: staff manage them.
-- They're approved further down, once their sample compliance documents are in place.
insert into public.suppliers (name, categories, quality, on_time_pct, csat, jobs, typical_days, price_band, location, notes, regulated_by, approved) values
  ('Ledgerline Accountants', '{"Bookkeeping & accounting","SEIS & EIS"}', 4.6, 94, 4.7, 128, 10, '££', 'London', 'Sample supplier (placeholder). Xero partners; startups and e-commerce.', 'ICAEW', false),
  ('Northbook Bookkeeping', '{"Bookkeeping & accounting"}', 4.1, 88, 4.3, 64, 7, '£', 'Manchester', 'Sample supplier (placeholder). Monthly bookkeeping for sole traders and small companies.', 'ACCA', false),
  ('Harbour Legal', '{"Legal assistance & contracts","Trade mark"}', 4.8, 91, 4.6, 97, 14, '£££', 'Bristol', 'Sample supplier (placeholder). Commercial contracts, shareholder agreements, IP.', 'SRA', false),
  ('Clearmark IP', '{"Trade mark"}', 4.4, 96, 4.5, 51, 21, '££', 'Leeds', 'Sample supplier (placeholder). UK and EU trade mark filings and oppositions.', 'IPReg', false),
  ('Pixel & Post', '{"Website design & creation","Logo design","Content writing"}', 4.3, 82, 4.4, 143, 21, '££', 'Brighton', 'Sample supplier (placeholder). WordPress and Webflow sites for service businesses.', null, false),
  ('Brightside Studio', '{"Logo design","Social media marketing"}', 4.0, 90, 4.2, 76, 10, '£', 'Remote', 'Sample supplier (placeholder). Brand identities and launch campaigns.', null, false),
  ('Rankwise SEO', '{"SEO","Content writing"}', 4.2, 85, 4.0, 58, 30, '££', 'Birmingham', 'Sample supplier (placeholder). Technical SEO audits and local search.', null, false),
  ('Stackforge Dev', '{"MVP development","Software development","Mobile app development"}', 4.5, 79, 4.4, 34, 60, '£££', 'London', 'Sample supplier (placeholder). React, Node and Flutter MVPs for early-stage startups.', null, false),
  ('Kestrel Formations', '{"Company formation","Business banking setup"}', 4.5, 97, 4.6, 212, 2, '£', 'Cardiff', 'Sample supplier (placeholder). Company formation, registered office and bank account introductions.', 'HMRC AML supervised', false);

-- Sample standard packages (Phase 1). PLACEHOLDERS: SMB hasn't set real packages or prices yet
-- (docs/DECISIONS.md B2). Prices are supplier prices; customers see them with markup added and a
-- "Sample price" label until SMB staff confirm them.
insert into public.standard_packages (supplier_id, category, name, summary, deliverables, acceptance, turnaround_days, supplier_price)
select s.id, p.category, p.name, p.summary, p.deliverables, p.acceptance, p.days, p.price
  from (values
    ('Brightside Studio', 'Logo design', 'Starter logo', 'Sample package (placeholder). A simple logo for a new business.',
     '{"Three logo concepts","Two rounds of changes","Final logo in colour and mono"}'::text[], '{"Files supplied as SVG and PNG"}'::text[], 10, 400),
    ('Pixel & Post', 'Website design & creation', 'Five-page website', 'Sample package (placeholder). A mobile-friendly site on Webflow.',
     '{"Homepage, About, Services, FAQ and Contact pages","Mobile-friendly design in your brand colours","Contact form","Basic SEO set-up"}'::text[],
     '{"All pages pass Google''s mobile-friendly test","Contact form delivers to your inbox"}'::text[], 21, 2200),
    ('Ledgerline Accountants', 'Bookkeeping & accounting', 'Monthly bookkeeping', 'Sample package (placeholder). Up to 50 transactions a month in Xero.',
     '{"Bank feeds and chart of accounts set up","Monthly reconciliation","Monthly management summary"}'::text[],
     '{"Books reconciled by the 10th of each month"}'::text[], 30, 180),
    -- Phase 4: the startup toolkit's Formation stage (docs/DECISIONS.md P4-3).
    ('Kestrel Formations', 'Company formation', 'Company formation: essentials', 'Sample package (placeholder). Register a UK private limited company.',
     '{"Company name check","Companies House filing","Certificate of incorporation","Standard articles of association","Share certificates"}'::text[],
     '{"Company shows on the Companies House register","Certificate and share certificates sent to you"}'::text[], 2, 90),
    ('Kestrel Formations', 'Company formation', 'Company formation: all-inclusive', 'Sample package (placeholder). Formation plus a registered office for 12 months.',
     '{"Everything in essentials","Registered office address for 12 months","Director service address","First board minutes","Business bank account introduction"}'::text[],
     '{"Company shows on the Companies House register with the registered office address","Certificate and share certificates sent to you"}'::text[], 3, 250),
    ('Kestrel Formations', 'Business banking setup', 'Business bank account setup', 'Sample package (placeholder). Help choosing and opening a business account.',
     '{"Comparison of three suitable accounts","Application checked before it’s sent","Follow-up with the bank until the account is open"}'::text[],
     '{"Account open and details sent to you"}'::text[], 10, 120)
  ) as p(supplier, category, name, summary, deliverables, acceptance, days, price)
  join public.suppliers s on s.name = p.supplier;

-- Sample compliance documents (Phase 2). PLACEHOLDERS: no real certificates or registration
-- numbers. dev_sample_compliance() gives a supplier a verified, in-date document for everything
-- its services require, and accepts the Supplier Code of Conduct for it. For development and
-- tests only (dev-roles.sql and supabase/tests use it); it can't be called from the app.
create or replace function public.dev_sample_compliance(sup uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into compliance_documents (supplier_id, requirement, file_name, value, cover, expires_on, status, uploaded_by, uploaded_at, reviewed_at)
  select sup, r.requirement,
         case when r.kind <> 'registration' then 'Sample ' || r.requirement || ' document (placeholder).pdf' end,
         case when r.kind = 'registration' then 'SAMPLE-' || upper(r.requirement) || '-0001' else 'Sample document (placeholder)' end,
         case when r.kind = 'insurance' then max(r.min_cover) end,
         case when r.kind = 'insurance' then current_date + 300 end,
         'verified', null, now() - interval '30 days', now() - interval '29 days'
    from compliance_rules r join suppliers s on s.id = sup
   where r.required and (r.category = '*' or r.category = any (s.categories))
     and not exists (select 1 from compliance_documents d where d.supplier_id = sup and d.requirement = r.requirement)
   group by r.requirement, r.kind;
  insert into code_acceptances (supplier_id, version, wording, legal_name, address, signatory_name, signatory_title, signature, accepted_by)
  select sup, current_code_version(), 'Sample acceptance (placeholder).', s.name, 'Sample address (placeholder)', 'Sample signatory', 'Director', 'Sample signatory', null
    from suppliers s where s.id = sup
     and not exists (select 1 from code_acceptances a where a.supplier_id = sup and a.version = current_code_version());
end;
$$;
revoke execute on function public.dev_sample_compliance from public, anon, authenticated;

select public.dev_sample_compliance(id) from public.suppliers where org_id is null;
-- Tier suggested from the services (the highest of them), then approved.
update public.suppliers s
   set tier = (select case when bool_or(r.tier = 'critical') then 'critical' when bool_or(r.tier = 'high') then 'high' else 'standard' end
                 from public.compliance_rules r where r.category = any (s.categories)),
       approved = true
 where s.org_id is null and not s.approved;

-- Examples of each state, for trying the staff dashboard:
--   Northbook Bookkeeping: insurance expired, so it's out of the matching pool.
--   Harbour Legal: insurance expires in 20 days, so a reminder is due.
--   Rankwise SEO: a new document waiting for review.
update public.compliance_documents set expires_on = current_date - 8
 where requirement = 'pi' and supplier_id = (select id from public.suppliers where name = 'Northbook Bookkeeping');
update public.compliance_documents set expires_on = current_date + 20
 where requirement = 'pi' and supplier_id = (select id from public.suppliers where name = 'Harbour Legal');
insert into public.compliance_documents (supplier_id, requirement, file_name, value, uploaded_by)
select id, 'modern_slavery', 'Sample modern slavery statement (placeholder).pdf', 'Sample document (placeholder)', null
  from public.suppliers where name = 'Rankwise SEO';
