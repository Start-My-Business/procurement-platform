-- Try every role with your own sign-ins. For development and test projects only.
--
-- 1. In the app, sign up three times with three email addresses you can receive
--    (Gmail-style "you+customer@..." addresses work):
--      customer  answer the front-door question on the home page, then sign up
--      supplier  "I'm a supplier" on the home page
--      staff     sign up as a customer (this script then adds them to SMB staff)
-- 2. Put the addresses below, then run this whole file in the Supabase SQL editor.
--    It needs seed.sql to have been run first (for the sample compliance documents).
--    It's safe to run more than once.

do $$
declare
  staff_email    text := 'you+staff@example.com';     -- becomes SMB staff
  supplier_email text := 'you+supplier@example.com';  -- their application is approved (optional: set to null)
  customer_email text := 'you+customer@example.com';  -- gets a sample request (optional: set to null)
  smb_org uuid := (select id from public.organizations where type = 'smb');
  staff_id uuid := (select id from auth.users where lower(email) = lower(staff_email));
  customer_org uuid;
  dev_supplier uuid;
  req uuid;
begin
  if staff_id is null then
    raise exception 'No account for %. Sign up with it first.', staff_email;
  end if;
  insert into public.memberships (org_id, user_id, role) values (smb_org, staff_id, 'member')
  on conflict do nothing;
  raise notice '% is now SMB staff.', staff_email;

  if supplier_email is not null then
    select s.id into dev_supplier
      from public.suppliers s join public.memberships m on m.org_id = s.org_id join auth.users u on u.id = m.user_id
     where lower(u.email) = lower(supplier_email)
     limit 1;
    if dev_supplier is not null then
      -- Make sure they offer logo design so the sample request can reach them, give them sample
      -- (placeholder) compliance documents, then approve them.
      update public.suppliers
         set categories = case when 'Logo design' = any (categories) then categories else categories || '{"Logo design"}'::text[] end
       where id = dev_supplier;
      perform public.dev_sample_compliance(dev_supplier);
      update public.suppliers set tier = coalesce(tier, 'standard'), approved = true where id = dev_supplier;
      if not exists (select 1 from public.standard_packages where supplier_id = dev_supplier) then
        insert into public.standard_packages (supplier_id, category, name, summary, deliverables, acceptance, turnaround_days, supplier_price)
        values (dev_supplier, 'Logo design', 'Sample: logo refresh', 'Sample package (placeholder) for trying the supplier portal.',
                '{"Two logo concepts","Final files"}', '{"Files supplied as SVG and PNG"}', 7, 300);
      end if;
      raise notice 'Approved the supplier % and gave them a sample package.', supplier_email;
    end if;
  end if;

  if customer_email is not null then
    select m.org_id into customer_org
      from public.memberships m join auth.users u on u.id = m.user_id join public.organizations o on o.id = m.org_id
     where lower(u.email) = lower(customer_email) and o.type = 'customer'
     limit 1;
    if customer_org is not null and not exists (select 1 from public.procurement_requests where org_id = customer_org and title like 'Sample:%') then
      insert into public.procurement_requests (org_id, title, category, need, budget, needed_by, scope, quote_deadline)
      values (customer_org, 'Sample: logo for a new coffee brand', 'Logo design',
              'A simple logo and colour palette for our coffee subscription brand.', 800, current_date + 30,
              '{"summary":"Design a logo and colour palette for a coffee subscription brand.","deliverables":["Three logo concepts","Final logo in colour and mono","Colour palette"],"acceptance":["Files supplied as SVG and PNG"],"assumptions":[],"questions":[]}',
              current_date + 5)
      returning id into req;
      insert into public.request_invites (request_id, supplier_id, status, fit, reason)
      select req, id, 'Invited', 80, 'Sample invite' from public.suppliers
       where name = 'Brightside Studio' or (id = dev_supplier and approved);
      raise notice 'Added a sample request for %.', customer_email;
    end if;
  end if;
end $$;
