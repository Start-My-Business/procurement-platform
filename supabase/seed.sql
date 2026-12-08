-- Sample data for development. These suppliers are PLACEHOLDERS, not real firms.
-- Runs automatically with `supabase db reset`; otherwise paste into the SQL editor after the
-- migrations. To try each role (customer, supplier, staff) with your own sign-ins, see
-- supabase/dev-roles.sql.
--
-- The SMB staff organisation ("Start My Business", type smb) is created by the migrations.

-- An approved panel, so customers have someone to invite. No logins: staff manage them.
insert into public.suppliers (name, categories, quality, on_time_pct, csat, jobs, typical_days, price_band, location, notes, regulated_by, approved) values
  ('Ledgerline Accountants', '{"Bookkeeping & accounting","SEIS & EIS"}', 4.6, 94, 4.7, 128, 10, '££', 'London', 'Sample supplier (placeholder). Xero partners; startups and e-commerce.', 'ICAEW', true),
  ('Northbook Bookkeeping', '{"Bookkeeping & accounting"}', 4.1, 88, 4.3, 64, 7, '£', 'Manchester', 'Sample supplier (placeholder). Monthly bookkeeping for sole traders and small companies.', 'ACCA', true),
  ('Harbour Legal', '{"Legal assistance & contracts","Trade mark"}', 4.8, 91, 4.6, 97, 14, '£££', 'Bristol', 'Sample supplier (placeholder). Commercial contracts, shareholder agreements, IP.', 'SRA', true),
  ('Clearmark IP', '{"Trade mark"}', 4.4, 96, 4.5, 51, 21, '££', 'Leeds', 'Sample supplier (placeholder). UK and EU trade mark filings and oppositions.', 'IPReg', true),
  ('Pixel & Post', '{"Website design & creation","Logo design","Content writing"}', 4.3, 82, 4.4, 143, 21, '££', 'Brighton', 'Sample supplier (placeholder). WordPress and Webflow sites for service businesses.', null, true),
  ('Brightside Studio', '{"Logo design","Social media marketing"}', 4.0, 90, 4.2, 76, 10, '£', 'Remote', 'Sample supplier (placeholder). Brand identities and launch campaigns.', null, true),
  ('Rankwise SEO', '{"SEO","Content writing"}', 4.2, 85, 4.0, 58, 30, '££', 'Birmingham', 'Sample supplier (placeholder). Technical SEO audits and local search.', null, true),
  ('Stackforge Dev', '{"MVP development","Software development","Mobile app development"}', 4.5, 79, 4.4, 34, 60, '£££', 'London', 'Sample supplier (placeholder). React, Node and Flutter MVPs for early-stage startups.', null, true);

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
     '{"Books reconciled by the 10th of each month"}'::text[], 30, 180)
  ) as p(supplier, category, name, summary, deliverables, acceptance, days, price)
  join public.suppliers s on s.name = p.supplier;
