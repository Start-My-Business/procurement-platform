// Security tests for the customer dashboard (20261215000000_customer_dashboard.sql).
// What matters: a business's dashboard figures are its own (members read them, staff read them,
// other businesses, suppliers and visitors see nothing); they're written only through
// save_metric_snapshots by a member of a customer business; source ids are well-formed; and the
// figures never carry supplier prices or the markup (the app builds them from customer prices).
// Tests run in order and build on each other.
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, DENIED, type Db } from "./harness";

const REFUSED = /You can’t do that|permission denied/;

const OWNER = "00000000-0000-4000-8000-0000000000f1";
const OTHER = "00000000-0000-4000-8000-0000000000f2";
const STAFF = "00000000-0000-4000-8000-0000000000f3";
const SUPPLIER = "00000000-0000-4000-8000-0000000000f4";
const REQ = "11111111-2222-4333-8444-555555555555";

let as: Db["as"];
let admin: Db["admin"];
let signUp: Db["signUp"];
const org: Record<string, string> = {};

const figures = (display: string, sources: string[] = [`request:${REQ}`]) =>
  JSON.stringify([
    { section: "cost", key: "tile", kind: "tile", position: 0, label: "Cost", value: 1650, display, note: "Committed in the last 12 months · 1 job", tone: null, sources },
    { section: "cost", key: "flag", kind: "flag", position: 1, label: "Savings", value: null, display: "Run the free audit to look for savings", note: null, tone: "neutral", sources: [] },
    { section: "overview", key: "health", kind: "health", position: 0, label: "Business health score", value: 64, display: "64", note: null, tone: null, sources: [`audit:${REQ}`] },
  ]);
const save = (who: string, orgId: string, display = "£1,650", sources?: string[], hash = "abcdef0123456789") =>
  as(who, "select public.save_metric_snapshots($1, $2, $3::jsonb)", [orgId, hash, figures(display, sources)]);

beforeAll(async () => {
  ({ as, admin, signUp } = await createDb());
  org.owner = await signUp(OWNER, "owner@example.test", { business_name: "Alpha Cafe" });
  org.other = await signUp(OTHER, "other@example.test", { business_name: "Beta Bakery" });
  org.supplier = await signUp(SUPPLIER, "sup@example.test", { account_type: "supplier", business_name: "Sup Ltd", categories: ["SEO"] });
  await signUp(STAFF, "staff@example.test", {});
  await admin("insert into memberships (org_id, user_id, role) select id, $1, 'member' from organizations where type = 'smb'", [STAFF]);
}, 60_000);

describe("saving the figures", () => {
  it("a member saves their own business's figures, with the records behind each one", async () => {
    await save(OWNER, org.owner);
    const rows = await as(OWNER, "select section, kpi, display, source_ids from metric_snapshots order by section, position");
    expect(rows).toEqual([
      { section: "cost", kpi: "tile", display: "£1,650", source_ids: [`request:${REQ}`] },
      { section: "cost", kpi: "flag", display: "Run the free audit to look for savings", source_ids: [] },
      { section: "overview", kpi: "health", display: "64", source_ids: [`audit:${REQ}`] },
    ]);
  });
  it("saving again replaces the whole set", async () => {
    await save(OWNER, org.owner, "£1,995", undefined, "0123456789abcdef");
    const rows = await as(OWNER, "select display, set_hash from metric_snapshots where kpi = 'tile'");
    expect(rows).toEqual([{ display: "£1,995", set_hash: "0123456789abcdef" }]);
    expect(await as(OWNER, "select count(*)::int as n from metric_snapshots")).toEqual([{ n: 3 }]);
  });
  it("nobody can save another business's figures", async () => {
    await expect(save(OTHER, org.owner)).rejects.toThrow(REFUSED);
    await expect(save(SUPPLIER, org.owner)).rejects.toThrow(REFUSED);
    await expect(save(STAFF, org.owner)).rejects.toThrow(REFUSED);
    await expect(as("anon", "select public.save_metric_snapshots($1, 'abcdef0123456789', '[]'::jsonb)", [org.owner])).rejects.toThrow(REFUSED);
  });
  it("a supplier can't save figures for its own business: the dashboard is for customers", async () => {
    await expect(save(SUPPLIER, org.supplier)).rejects.toThrow(REFUSED);
  });
  it("the table can't be written directly", async () => {
    await expect(as(OWNER, "insert into metric_snapshots (org_id, section, kpi, kind, position, label, display, set_hash) values ($1, 'cost', 'x', 'kpi', 3, 'x', 'x', 'abcdef01')", [org.owner])).rejects.toThrow(DENIED);
    await expect(as(OWNER, "update metric_snapshots set display = '£0'")).rejects.toThrow(DENIED);
    await expect(as(OWNER, "delete from metric_snapshots")).rejects.toThrow(DENIED);
  });
  it("source ids must be well-formed, and the set can't be huge", async () => {
    await expect(save(OWNER, org.owner, "£1", ["request:not-a-uuid"])).rejects.toThrow(/check/);
    await expect(save(OWNER, org.owner, "£1", [`quote:${REQ}`])).rejects.toThrow(/check/);
    const many = JSON.stringify(Array.from({ length: 201 }, (_, i) => ({ section: "cost", key: `k${i}`, kind: "kpi", position: 2, label: "x", value: 1, display: "1", sources: [] })));
    await expect(as(OWNER, "select public.save_metric_snapshots($1, 'abcdef0123456789', $2::jsonb)", [org.owner, many])).rejects.toThrow(/Too many/);
    expect(await as(OWNER, "select display from metric_snapshots where kpi = 'tile'")).toEqual([{ display: "£1,995" }]); // unchanged
  });
});

describe("reading the figures", () => {
  it("staff read every business's figures", async () => {
    expect(await as(STAFF, "select count(*)::int as n from metric_snapshots where org_id = $1", [org.owner])).toEqual([{ n: 3 }]);
  });
  it("other businesses, suppliers and visitors see nothing", async () => {
    expect(await as(OTHER, "select * from metric_snapshots")).toEqual([]);
    expect(await as(SUPPLIER, "select * from metric_snapshots")).toEqual([]);
    await expect(as("anon", "select * from metric_snapshots")).rejects.toThrow(DENIED);
  });
  it("go when the business is deleted", async () => {
    await save(OTHER, org.other);
    await admin("delete from organizations where id = $1", [org.other]);
    expect(await admin("select 1 from metric_snapshots where org_id = $1", [org.other])).toEqual([]);
  });
});

describe("customers still can't read supplier prices or the markup", () => {
  it("the pricing tables and markup rules stay closed to customers", async () => {
    for (const t of ["quote_pricing", "job_pricing", "change_request_pricing", "markup_rules"]) {
      const rows = await as(OWNER, `select * from ${t}`).catch((e: Error) => (expect(e.message).toMatch(DENIED), []));
      expect(rows).toEqual([]);
    }
  });
});
