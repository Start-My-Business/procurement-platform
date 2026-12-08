-- Try every role with your own sign-ins. For development and test projects only.
--
-- 1. In the app, sign up three times with three email addresses you can receive
--    (Gmail-style "you+customer@..." addresses work):
--      customer  answer the front-door question on the home page, then sign up
--      supplier  "I'm a supplier" on the home page
--      staff     sign up as a customer (this script then adds them to SMB staff)
-- 2. Put the addresses below, then run this whole file in the Supabase SQL editor.
--    It's safe to run more than once.

do $$
declare
  staff_email    text := 'you+staff@example.com';     -- becomes SMB staff
  supplier_email text := 'you+supplier@example.com';  -- their application is approved (optional: set to null)
  customer_email text := 'you+customer@example.com';  -- gets a sample request (optional: set to null)
  smb_org uuid := (select id from public.organizations where type = 'smb');
  staff_id uuid := (select id from auth.users where lower(email) = lower(staff_email));
  customer_org uuid;
  req uuid;
begin
  if staff_id is null then
    raise exception 'No account for %. Sign up with it first.', staff_email;
  end if;
  insert into public.memberships (org_id, user_id, role) values (smb_org, staff_id, 'member')
  on conflict do nothing;
  raise notice '% is now SMB staff.', staff_email;

  if supplier_email is not null then
    update public.suppliers s set approved = true
      from public.memberships m join auth.users u on u.id = m.user_id
     where m.org_id = s.org_id and lower(u.email) = lower(supplier_email) and not s.approved;
    raise notice 'Approved the supplier application from % (if there was one).', supplier_email;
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
      select req, id, 'Invited', 80, 'Sample invite' from public.suppliers where name = 'Brightside Studio';
      raise notice 'Added a sample request for %.', customer_email;
    end if;
  end if;
end $$;
