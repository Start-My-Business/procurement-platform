-- Sample approved suppliers so the Procurement module has someone to invite.
-- Runs automatically with `supabase db reset`; otherwise paste into the SQL editor.
insert into public.suppliers (name, categories, quality, on_time_pct, csat, jobs, typical_days, price_band, location, notes, regulated_by) values
  ('Ledgerline Accountants', '{"Bookkeeping & accounting","SEIS & EIS"}', 4.6, 94, 4.7, 128, 10, '££', 'London', 'Xero partners; startups and e-commerce.', 'ICAEW'),
  ('Northbook Bookkeeping', '{"Bookkeeping & accounting"}', 4.1, 88, 4.3, 64, 7, '£', 'Manchester', 'Monthly bookkeeping for sole traders and small companies.', 'ACCA'),
  ('Harbour Legal', '{"Legal assistance & contracts","Trade mark"}', 4.8, 91, 4.6, 97, 14, '£££', 'Bristol', 'Commercial contracts, shareholder agreements, IP.', 'SRA'),
  ('Clearmark IP', '{"Trade mark"}', 4.4, 96, 4.5, 51, 21, '££', 'Leeds', 'UK and EU trade mark filings and oppositions.', 'IPReg'),
  ('Pixel & Post', '{"Website design & creation","Logo design","Content writing"}', 4.3, 82, 4.4, 143, 21, '££', 'Brighton', 'WordPress and Webflow sites for service businesses.', null),
  ('Brightside Studio', '{"Logo design","Social media marketing"}', 4.0, 90, 4.2, 76, 10, '£', 'Remote', 'Brand identities and launch campaigns.', null),
  ('Rankwise SEO', '{"SEO","Content writing"}', 4.2, 85, 4.0, 58, 30, '££', 'Birmingham', 'Technical SEO audits and local search.', null),
  ('Stackforge Dev', '{"MVP development","Software development","Mobile app development"}', 4.5, 79, 4.4, 34, 60, '£££', 'London', 'React, Node and Flutter MVPs for early-stage startups.', null);
