// Stage U1 (docs/UPDATE_SUPPLIERS.md): the staff supplier table.
// The rules that matter most: only staff can read or change it, and every change is saved with a
// new timestamp and a history line that nobody can edit.
// Tests in this file run in order and build on each other.
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, DENIED, type Db, type Row } from "./harness";

const CUST = "00000000-0000-4000-8000-0000000000a1";
const SUP = "00000000-0000-4000-8000-0000000000b1";
const ACC = "00000000-0000-4000-8000-0000000000d1";
const STAFF = "00000000-0000-4000-8000-0000000000c1";
const OUTSIDERS: [string, string][] = [["a customer", CUST], ["a supplier", SUP], ["an accountant", ACC], ["a signed-out visitor", "anon"]];

let as: Db["as"];
let admin: Db["admin"];
const ids: Record<string, string> = {};
const one = async <T extends Row = Row>(p: Promise<T[]>) => (await p)[0];

beforeAll(async () => {
  let signUp: Db["signUp"];
  ({ as, admin, signUp } = await createDb());
  await signUp(CUST, "cust@example.test", { business_name: "Alpha Cafe", business_stage: "trading" });
  const supOrg = await signUp(SUP, "s1@example.test", { account_type: "supplier", business_name: "Gamma Design", categories: ["Logo design", "SEO"] });
  ids.sup = (await one(admin<{ id: string }>("select id from suppliers where org_id = $1", [supOrg]))).id;
  await signUp(STAFF, "staff@example.test", {});
  await admin("insert into memberships (org_id, user_id, role) select id, $1, 'member' from organizations where type = 'smb'", [STAFF]);
  await signUp(ACC, "acc@example.test", {});
  const [practice] = await admin<{ id: string }>("insert into organizations (name, type) values ('Ledger & Co', 'practice') returning id");
  await admin("insert into memberships (org_id, user_id, role) values ($1, $2, 'owner')", [practice.id, ACC]);
}, 60_000);

describe("rows already on the platform", () => {
  it("every supplier's packages and services are in the table, with nothing priced twice", async () => {
    const rows = await as(STAFF, "select s.service_name, s.service_type, s.price::float as price, s.package_id is not null as pkg from supplier_services s join suppliers p on p.id = s.supplier_id where p.name = 'Brightside Studio' order by 1");
    // Brightside's Logo design comes from its package (priced), so there's no unpriced Logo design row.
    expect(rows.filter((r) => r.service_type === "Logo design")).toEqual([{ service_name: "Starter logo", service_type: "Logo design", price: 400, pkg: true }]);
    expect(rows.find((r) => r.service_type === "Social media marketing")).toMatchObject({ price: null, pkg: false });
  });

  it("a self-registered supplier's services are labelled Self-registered, with no price yet", async () => {
    const rows = await as(STAFF, "select service_type, source, price, markup_pct::float as m from supplier_services where supplier_id = $1 order by 1", [ids.sup]);
    expect(rows).toEqual([
      { service_type: "Logo design", source: "self_registered", price: null, m: 30 },
      { service_type: "SEO", source: "self_registered", price: null, m: 30 },
    ]);
  });

  it("the platform markup default is now 30%, not a placeholder (B1)", async () => {
    expect(await as(STAFF, "select percent::float as p, is_placeholder from markup_rules where supplier_id is null and category is null")).toEqual([{ p: 30, is_placeholder: false }]);
  });
});

describe("who can read and change it", () => {
  it.each(OUTSIDERS)("%s reads nothing from the table or its history", async (_, who) => {
    for (const t of ["supplier_services", "supplier_service_history"]) {
      const rows = await as(who, `select * from ${t}`).catch((e: Error) => (DENIED.test(e.message) ? [] : Promise.reject(e)));
      expect(rows).toEqual([]);
    }
  });

  it.each(OUTSIDERS)("%s can't add, change or remove a row", async (_, who) => {
    await expect(as(who, "insert into supplier_services (supplier_id, service_name) values ($1, 'Sneaky')", [ids.sup])).rejects.toThrow(DENIED);
    await expect(as(who, "select public.staff_add_supplier_service(null, 'Sneaky Ltd', null, null, '{\"service_name\":\"SEO\"}')")).rejects.toThrow(/Only SMB staff|permission denied/);
    const changed = await as(who, "update supplier_services set price = 1 returning id").catch(() => []);
    const removed = await as(who, "delete from supplier_services returning id").catch(() => []);
    expect([changed, removed]).toEqual([[], []]);
    expect(await admin("select count(*)::int as n from supplier_services where price = 1")).toEqual([{ n: 0 }]);
  });

  it("customers still can't read a supplier's own price, markup or contact details anywhere", async () => {
    await admin("update supplier_private set phone = '020 7946 0000' where supplier_id = $1", [ids.sup]);
    for (const t of ["supplier_private", "markup_rules", "standard_packages", "supplier_services"]) {
      expect(await as(CUST, `select * from ${t}`).catch(() => [])).toEqual([]);
    }
    await expect(as(CUST, "select public.markup_for($1, 'SEO')", [ids.sup])).rejects.toThrow(DENIED);
    await expect(as(CUST, "select public.current_change_via()")).rejects.toThrow(DENIED);
  });

  it("customers see none of it in the event log", async () => {
    expect(await as(CUST, "select * from event_log where entity_type in ('supplier_services', 'supplier_private')")).toEqual([]);
    expect((await as(STAFF, "select count(*)::int as n from event_log where entity_type = 'supplier_services'"))[0].n).toBeGreaterThan(0);
  });
});

describe("staff editing a cell", () => {
  it("staff add a service for a new supplier: not approved, with the type added to their services", async () => {
    const [{ id }] = await as<{ id: string }>(STAFF, "select public.staff_add_supplier_service(null, 'Rankwise', 'hello@rankwise.test', '0161 496 0000', $1) as id", [
      JSON.stringify({ service_name: "SEO audit", service_type: "SEO", price: 800, currency: "GBP", timeline: "10 working days", description: "Technical SEO audit." }),
    ]);
    ids.row = id;
    const r = await one(as(STAFF, "select s.source, s.price::float as price, s.customer_price::float as cp, s.markup_pct::float as m, s.updated_by, s.updated_via, p.approved, p.categories, x.contact_email, x.phone from supplier_services s join suppliers p on p.id = s.supplier_id join supplier_private x on x.supplier_id = p.id where s.id = $1", [id]));
    expect(r).toEqual({ source: "staff", price: 800, cp: 1040, m: 30, updated_by: STAFF, updated_via: "staff", approved: false, categories: ["SEO"], contact_email: "hello@rankwise.test", phone: "0161 496 0000" });
    // Not approved, so never matched for work (S7).
    expect(await as(STAFF, "select public.supplier_eligible(supplier_id, 'SEO') as ok from supplier_services where id = $1", [id])).toEqual([{ ok: false }]);
    // No duplicate unpriced SEO row appeared when SEO was added to their services.
    expect(await as(STAFF, "select count(*)::int as n from supplier_services where supplier_id = (select supplier_id from supplier_services where id = $1)", [id])).toEqual([{ n: 1 }]);
  });

  it("saves the change with a new timestamp and one history line per field", async () => {
    const before = await one(as<{ t: string }>(STAFF, "select updated_at::text as t from supplier_services where id = $1", [ids.row]));
    await new Promise((r) => setTimeout(r, 5));
    await as(STAFF, "update supplier_services set price = 900, timeline = '12 working days' where id = $1", [ids.row]);
    const after = await one(as<{ t: string; cp: number }>(STAFF, "select updated_at::text as t, customer_price::float as cp from supplier_services where id = $1", [ids.row]));
    expect(after.t > before.t).toBe(true);
    expect(after.cp).toBe(1170);
    const h = await as(STAFF, "select field, old_value, new_value, changed_by, via, service_label from supplier_service_history where service_id = $1 and field <> 'created' order by field", [ids.row]);
    expect(h).toEqual([
      { field: "price", old_value: "800.00", new_value: "900.00", changed_by: STAFF, via: "staff", service_label: "Rankwise: SEO audit" },
      { field: "timeline", old_value: "10 working days", new_value: "12 working days", changed_by: STAFF, via: "staff", service_label: "Rankwise: SEO audit" },
    ]);
  });

  it("a save that changes nothing keeps the timestamp and adds no history", async () => {
    const t = (await one(as<{ t: string }>(STAFF, "select updated_at::text as t from supplier_services where id = $1", [ids.row]))).t;
    await as(STAFF, "update supplier_services set price = 900 where id = $1", [ids.row]);
    expect((await one(as<{ t: string }>(STAFF, "select updated_at::text as t from supplier_services where id = $1", [ids.row]))).t).toBe(t);
    expect(await as(STAFF, "select count(*)::int as n from supplier_service_history where service_id = $1", [ids.row])).toEqual([{ n: 3 }]);
  });

  it("each kind of cell can be changed: markup, currency, type, description and name", async () => {
    await as(STAFF, "update supplier_services set markup_pct = 25, currency = 'EUR', service_type = 'Content writing', description = 'Audit and fixes.', service_name = 'SEO audit and fixes' where id = $1", [ids.row]);
    const r = await one(as(STAFF, "select markup_pct::float as m, currency, customer_price::float as cp, service_type from supplier_services where id = $1", [ids.row]));
    expect(r).toEqual({ m: 25, currency: "EUR", cp: 1125, service_type: "Content writing" });
    const fields = (await as<{ field: string }>(STAFF, "select field from supplier_service_history where service_id = $1 order by id", [ids.row])).map((x) => x.field);
    expect(fields.slice(3).sort()).toEqual(["currency", "description", "markup_pct", "service_name", "service_type"]);
    // The supplier now offers Content writing too (so it needs that service's documents).
    expect(await as(STAFF, "select categories from suppliers where name = 'Rankwise'")).toEqual([{ categories: ["SEO", "Content writing"] }]);
    // Retyping the row doesn't bring back an empty row for the type it had before.
    expect(await as(STAFF, "select service_type from supplier_services where supplier_id = (select supplier_id from supplier_services where id = $1)", [ids.row])).toEqual([{ service_type: "Content writing" }]);
  });

  it("a service newly added on the Suppliers page gets a row; services already offered don't come back", async () => {
    await as(STAFF, "update suppliers set categories = categories || '{Insurance}' where name = 'Rankwise'");
    const types = (await as<{ service_type: string }>(STAFF, "select service_type from supplier_services where supplier_id = (select id from suppliers where name = 'Rankwise') order by 1")).map((r) => r.service_type);
    expect(types).toEqual(["Content writing", "Insurance"]);
  });

  it("refuses values that don't make sense", async () => {
    for (const set of ["price = -1", "markup_pct = 101", "currency = 'pounds'", "service_name = ' '"]) {
      await expect(as(STAFF, `update supplier_services set ${set} where id = $1`, [ids.row])).rejects.toThrow(/check constraint/);
    }
  });

  it("supplier name, email and phone changes are kept in the history too", async () => {
    await as(STAFF, "update suppliers set name = 'Rankwise SEO' where name = 'Rankwise'");
    await as(STAFF, "update supplier_private set phone = '0161 496 0001', contact_email = 'team@rankwise.test' where supplier_id = (select supplier_id from supplier_services where id = $1)", [ids.row]);
    const h = await as(STAFF, "select field, old_value, new_value from supplier_service_history where service_id is null and old_value is not null and supplier_id = (select supplier_id from supplier_services where id = $1) order by field", [ids.row]);
    expect(h).toEqual([
      { field: "email", old_value: "hello@rankwise.test", new_value: "team@rankwise.test" },
      { field: "phone", old_value: "0161 496 0000", new_value: "0161 496 0001" },
      { field: "supplier_name", old_value: "Rankwise", new_value: "Rankwise SEO" },
    ]);
  });

  it("the history can't be changed or deleted, even by staff", async () => {
    expect(await as(STAFF, "update supplier_service_history set new_value = 'x' returning id").catch(() => [])).toEqual([]);
    expect(await as(STAFF, "delete from supplier_service_history returning id").catch(() => [])).toEqual([]);
    await expect(as(STAFF, "insert into supplier_service_history (field, via) values ('price', 'staff')")).rejects.toThrow(DENIED);
    expect(await admin("select count(*)::int as n from supplier_service_history where new_value = 'x'")).toEqual([{ n: 0 }]);
  });

  it("removing a row is recorded, and its history stays", async () => {
    await as(STAFF, "delete from supplier_services where id = $1", [ids.row]);
    const h = await as(STAFF, "select field, old_value, service_label from supplier_service_history where service_id = $1 order by id desc limit 1", [ids.row]);
    expect(h).toEqual([{ field: "removed", old_value: "SEO audit and fixes", service_label: "Rankwise SEO: SEO audit and fixes" }]);
  });
});

describe("a self-registered supplier's own changes", () => {
  it("a new package replaces the unpriced row for that service and keeps the 30% default", async () => {
    await as(SUP, "insert into standard_packages (supplier_id, category, name, summary, deliverables, acceptance, turnaround_days, supplier_price) values ($1, 'SEO', 'Local SEO', 'Google Business Profile and local pages.', '{\"Audit\"}', '{\"Report\"}', 14, 600)", [ids.sup]);
    const rows = await as(STAFF, "select service_name, price::float as price, customer_price::float as cp, timeline, source, updated_via from supplier_services where supplier_id = $1 and service_type = 'SEO'", [ids.sup]);
    expect(rows).toEqual([{ service_name: "Local SEO", price: 600, cp: 780, timeline: "14 days", source: "self_registered", updated_via: "supplier" }]);
  });

  it("their price change updates the row and the history says it came from the supplier", async () => {
    await as(SUP, "update standard_packages set supplier_price = 650 where supplier_id = $1 and name = 'Local SEO'", [ids.sup]);
    const h = await as(STAFF, "select h.old_value, h.new_value, h.via from supplier_service_history h join supplier_services s on s.id = h.service_id where s.supplier_id = $1 and h.field = 'price'", [ids.sup]);
    expect(h).toEqual([{ old_value: "600.00", new_value: "650.00", via: "supplier" }]);
  });

  it("a staff edit on that row stays on the row and doesn't change the supplier's package", async () => {
    await as(STAFF, "update supplier_services set markup_pct = 20, price = 700 where supplier_id = $1 and service_type = 'SEO'", [ids.sup]);
    expect(await as(SUP, "select supplier_price::float as p from standard_packages where supplier_id = $1", [ids.sup])).toEqual([{ p: 650 }]);
    expect(await as(STAFF, "select customer_price::float as cp, updated_via from supplier_services where supplier_id = $1 and service_type = 'SEO'", [ids.sup])).toEqual([{ cp: 840, updated_via: "staff" }]);
  });

  it("the supplier still can't read the table, even their own rows", async () => {
    expect(await as(SUP, "select * from supplier_services where supplier_id = $1", [ids.sup])).toEqual([]);
  });
});

describe("how a change was made", () => {
  it("an import or email (U2, U3) is recorded as such, with the file name or mailbox", async () => {
    const id = (await one(as<{ id: string }>(STAFF, "select id from supplier_services where supplier_id = $1 and service_type = 'Logo design'", [ids.sup]))).id;
    await admin(`do $$ begin
      perform set_config('smb.change_via', 'import', true);
      perform set_config('smb.change_ref', 'rates-2027.xlsx', true);
      update supplier_services set price = 350 where id = '${id}';
    end $$`);
    expect(await as(STAFF, "select via, source_ref, new_value from supplier_service_history where service_id = $1 and field = 'price'", [id])).toEqual([{ via: "import", source_ref: "rates-2027.xlsx", new_value: "350.00" }]);
    expect(await as(STAFF, "select updated_via from supplier_services where id = $1", [id])).toEqual([{ updated_via: "import" }]);
  });
});
