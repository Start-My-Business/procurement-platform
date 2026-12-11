// Stage U2 (docs/UPDATE_SUPPLIERS.md): importing suppliers from a file.
// What matters most: only staff can import, nothing is saved until staff confirm, every saved row
// says it came from the file, old prices stay in the history, and a row someone changed after the
// preview is never overwritten.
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
const denied = (p: Promise<unknown>) => expect(p).rejects.toThrow(DENIED);
const newImport = async (file: string) =>
  (await one(as<{ id: string }>(STAFF, "insert into supplier_imports (file_name, file_type, status) values ($1, 'csv', 'previewed') returning id", [file]))).id;
const runImport = (who: string, importId: string, rows: unknown[]) =>
  as<{ r: { added: number; updated: number; skipped: { row: number; reason: string }[] } }>(who, "select public.staff_import_supplier_rows($1, $2) as r", [importId, JSON.stringify(rows)]).then((x) => x[0].r);
const stampOf = async (id: string) => (await one(admin<{ t: string }>("select updated_at::text as t from supplier_services where id = $1", [id]))).t;
const svc = (o: object) => ({ service_name: "Service", service_type: null, description: null, price: null, currency: "GBP", timeline: null, markup_pct: 30, ...o });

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
  ids.gammaSeo = (await one(admin<{ id: string }>("select id from supplier_services where supplier_id = $1 and service_type = 'SEO'", [ids.sup]))).id;
  ids.package = (await one(admin<{ id: string }>("select s.id from supplier_services s join suppliers p on p.id = s.supplier_id where p.name = 'Brightside Studio' and s.package_id is not null"))).id;
}, 60_000);

describe("who can import", () => {
  it("staff record an uploaded file, and keep it in the private bucket", async () => {
    ids.imp = await newImport("rates-2027.csv");
    await as(STAFF, "insert into storage.objects (bucket_id, name) values ('supplier-imports', $1)", [`${ids.imp}/rates-2027.csv`]);
    expect(await as(STAFF, "select name from storage.objects where bucket_id = 'supplier-imports'")).toEqual([{ name: `${ids.imp}/rates-2027.csv` }]);
    expect(await admin("select public, file_size_limit::int as max from storage.buckets where id = 'supplier-imports'")).toEqual([{ public: false, max: 20971520 }]);
  });

  it.each(OUTSIDERS)("%s can't read, add or upload imports", async (_, who) => {
    const read = await as(who, "select * from supplier_imports").catch((e: Error) => (DENIED.test(e.message) ? [] : Promise.reject(e)));
    expect(read).toEqual([]);
    await denied(as(who, "insert into supplier_imports (file_name) values ('x.csv')"));
    expect(await as(who, "select name from storage.objects where bucket_id = 'supplier-imports'")).toEqual([]);
    await denied(as(who, "insert into storage.objects (bucket_id, name) values ('supplier-imports', 'x/y.csv')"));
  });

  it.each(OUTSIDERS)("%s can't save rows into the supplier table through an import", async (_, who) => {
    await expect(runImport(who, ids.imp, [{ action: "add", supplier_id: ids.sup, service: svc({ service_name: "Sneaky" }) }])).rejects.toThrow(/Only SMB staff|permission denied/);
    expect(await admin("select 1 from supplier_services where service_name = 'Sneaky'")).toEqual([]);
  });
});

describe("saving the rows staff ticked", () => {
  it("adds new suppliers once, unapproved, with rows labelled File import and the file name", async () => {
    const r = await runImport(STAFF, ids.imp, [
      { action: "add", supplier_id: null, new_supplier: "Rankwise (sample)", email: "hello@rankwise.example", phone: "020 7946 0000", service: svc({ service_name: "SEO audit", service_type: "SEO", price: 800, timeline: "10 working days" }) },
      { action: "add", supplier_id: null, new_supplier: "rankwise (sample) ", email: null, phone: null, service: svc({ service_name: "Monthly SEO", service_type: "SEO", price: 450, currency: "EUR" }) },
    ]);
    expect(r).toEqual({ added: 2, updated: 0, skipped: [] });
    const sups = await as(STAFF, "select id, approved from suppliers where lower(name) = 'rankwise (sample)'");
    expect(sups).toHaveLength(1);
    expect(sups[0].approved).toBe(false);
    ids.rankwise = sups[0].id as string;
    expect(await as(STAFF, "select contact_email, phone from supplier_private where supplier_id = $1", [ids.rankwise])).toEqual([{ contact_email: "hello@rankwise.example", phone: "020 7946 0000" }]);
    const rows = await as(STAFF, "select service_name, price::float as price, currency, customer_price::float as cp, source, source_ref, source_import, updated_via from supplier_services where supplier_id = $1 order by service_name", [ids.rankwise]);
    expect(rows).toEqual([
      { service_name: "Monthly SEO", price: 450, currency: "EUR", cp: 585, source: "file_import", source_ref: "rates-2027.csv", source_import: ids.imp, updated_via: "import" },
      { service_name: "SEO audit", price: 800, currency: "GBP", cp: 1040, source: "file_import", source_ref: "rates-2027.csv", source_import: ids.imp, updated_via: "import" },
    ]);
  });

  it("logs each new row as created by file import, with the file name", async () => {
    const h = await as(STAFF, "select field, via, source_ref from supplier_service_history where supplier_id = $1 and service_id is not null order by id", [ids.rankwise]);
    expect(h).toEqual([
      { field: "created", via: "import", source_ref: "rates-2027.csv" },
      { field: "created", via: "import", source_ref: "rates-2027.csv" },
    ]);
  });

  it("marks the import done with its counts, and it can't be imported twice", async () => {
    expect(await as(STAFF, "select status, rows_added, rows_updated, imported_by from supplier_imports where id = $1", [ids.imp])).toEqual([
      { status: "imported", rows_added: 2, rows_updated: 0, imported_by: STAFF },
    ]);
    await expect(runImport(STAFF, ids.imp, [{ action: "add", supplier_id: ids.sup, service: svc({}) }])).rejects.toThrow(/already been imported/);
  });

  it("new suppliers from a file get no jobs until staff approve them (S7)", async () => {
    expect(await one(admin("select public.supplier_eligible($1, 'SEO') as ok", [ids.rankwise]))).toEqual({ ok: false });
  });

  it("a change updates the row, keeps the old price in the history and updates the contact", async () => {
    const imp = await newImport("gamma-prices.xlsx");
    const r = await runImport(STAFF, imp, [
      { action: "update", service_id: ids.gammaSeo, stamp: await stampOf(ids.gammaSeo), email: "accounts@gamma.example", phone: null, fields: { price: 500, timeline: "2 weeks" } },
    ]);
    expect(r).toEqual({ added: 0, updated: 1, skipped: [] });
    expect(await as(STAFF, "select price::float as price, timeline, source, updated_via from supplier_services where id = $1", [ids.gammaSeo])).toEqual([
      // The row keeps its source: it's still the supplier's own row, now with a price from the file.
      { price: 500, timeline: "2 weeks", source: "self_registered", updated_via: "import" },
    ]);
    const h = await as(STAFF, "select field, old_value, new_value, via, source_ref from supplier_service_history where service_id = $1 and field in ('price', 'timeline') order by field", [ids.gammaSeo]);
    expect(h).toEqual([
      { field: "price", old_value: null, new_value: "500.00", via: "import", source_ref: "gamma-prices.xlsx" },
      { field: "timeline", old_value: null, new_value: "2 weeks", via: "import", source_ref: "gamma-prices.xlsx" },
    ]);
    expect(await as(STAFF, "select new_value, via, source_ref from supplier_service_history where supplier_id = $1 and field = 'email' order by id desc limit 1", [ids.sup])).toEqual([
      { new_value: "accounts@gamma.example", via: "import", source_ref: "gamma-prices.xlsx" },
    ]);

    // A second file with a new price: the 500 stays in the history.
    const imp2 = await newImport("gamma-prices-v2.xlsx");
    await runImport(STAFF, imp2, [{ action: "update", service_id: ids.gammaSeo, stamp: await stampOf(ids.gammaSeo), fields: { price: 550 } }]);
    expect(await as(STAFF, "select old_value, new_value, source_ref from supplier_service_history where service_id = $1 and field = 'price' order by id", [ids.gammaSeo])).toEqual([
      { old_value: null, new_value: "500.00", source_ref: "gamma-prices.xlsx" },
      { old_value: "500.00", new_value: "550.00", source_ref: "gamma-prices-v2.xlsx" },
    ]);
  });

  it("skips a row someone changed after the preview, and doesn't overwrite it", async () => {
    const stale = await stampOf(ids.gammaSeo);
    await as(STAFF, "update supplier_services set price = 600 where id = $1", [ids.gammaSeo]);
    const imp = await newImport("old-prices.csv");
    const r = await runImport(STAFF, imp, [{ action: "update", service_id: ids.gammaSeo, stamp: stale, fields: { price: 100 } }]);
    expect(r).toEqual({ added: 0, updated: 0, skipped: [{ row: 1, reason: "changed" }] });
    expect(await as(STAFF, "select price::float as p from supplier_services where id = $1", [ids.gammaSeo])).toEqual([{ p: 600 }]);
  });

  it("skips a row that mirrors a self-registered supplier's own package (U2-1)", async () => {
    const imp = await newImport("brightside.pdf");
    const r = await runImport(STAFF, imp, [{ action: "update", service_id: ids.package, stamp: await stampOf(ids.package), fields: { price: 1 } }]);
    expect(r.skipped).toEqual([{ row: 1, reason: "supplier_managed" }]);
    expect(await as(STAFF, "select price::float as p from supplier_services where id = $1", [ids.package])).toEqual([{ p: 400 }]);
  });

  it("skips a row removed since the preview", async () => {
    const imp = await newImport("gone.csv");
    const r = await runImport(STAFF, imp, [{ action: "update", service_id: "00000000-0000-4000-8000-00000000dead", stamp: "2026-01-01", fields: { price: 1 } }]);
    expect(r.skipped).toEqual([{ row: 1, reason: "removed" }]);
  });

  it("saves nothing if any row breaks a rule", async () => {
    const imp = await newImport("broken.csv");
    await expect(
      runImport(STAFF, imp, [
        { action: "add", supplier_id: ids.sup, service: svc({ service_name: "Fine row", price: 10 }) },
        { action: "add", supplier_id: ids.sup, service: svc({ service_name: "Bad currency", currency: "pounds" }) },
      ])
    ).rejects.toThrow(/check constraint/);
    expect(await admin("select 1 from supplier_services where service_name in ('Fine row', 'Bad currency')")).toEqual([]);
    expect(await as(STAFF, "select status from supplier_imports where id = $1", [imp])).toEqual([{ status: "previewed" }]);
  });

  it("refuses an empty list and an add with no supplier name", async () => {
    const imp = await newImport("empty.csv");
    await expect(runImport(STAFF, imp, [])).rejects.toThrow(/Tick at least one row/);
    await expect(runImport(STAFF, imp, [{ action: "add", supplier_id: null, new_supplier: " ", service: svc({}) }])).rejects.toThrow(/give the supplier a name/);
  });

  it("the import setting doesn't leak into later changes in the same session", async () => {
    await as(STAFF, "update supplier_services set timeline = 'Three weeks' where id = $1", [ids.gammaSeo]);
    expect(await as(STAFF, "select updated_via from supplier_services where id = $1", [ids.gammaSeo])).toEqual([{ updated_via: "staff" }]);
  });
});
