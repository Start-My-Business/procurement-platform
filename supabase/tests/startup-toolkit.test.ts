// Security tests for the Startup Toolkit (20261213000000_startup_toolkit.sql).
// What matters: a business's roadmap is its own (members read and write it, staff read it,
// other businesses and suppliers see nothing); only customers start one; a request can only be
// linked to the roadmap of the business that raised it. Tests run in order and build on each other.
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, DENIED, type Db, type Row } from "./harness";

const OWNER = "00000000-0000-4000-8000-0000000000e1";
const OTHER = "00000000-0000-4000-8000-0000000000e2";
const STAFF = "00000000-0000-4000-8000-0000000000e3";
const SUPPLIER = "00000000-0000-4000-8000-0000000000e4";

let as: Db["as"];
let admin: Db["admin"];
let signUp: Db["signUp"];
const org: Record<string, string> = {};
const ids: Record<string, string> = {};
const one = async <T extends Row = Row>(p: Promise<T[]>) => (await p)[0];

const start = (who: string, orgId: string) =>
  as(who, "insert into startup_journeys (org_id, idea, sector, start_point, employees, vat, created_by) values ($1, 'A coffee cart', 'Food & hospitality', 'idea', 'no', 'no', $2)", [orgId, who]);
const request = async (orgId: string, who: string) =>
  (await one(admin<{ id: string }>("insert into procurement_requests (org_id, created_by, title, category, need, scope) values ($1, $2, 'Company formation', 'Company formation', 'x', '{}') returning id", [orgId, who]))).id;
const link = (who: string, orgId: string, requestId: string) =>
  as(who, "insert into roadmap_requests (request_id, org_id, stage_id, service_key, created_by) values ($1, $2, 'formation', 'formation', $3)", [requestId, orgId, who]);

beforeAll(async () => {
  ({ as, admin, signUp } = await createDb());
  org.owner = await signUp(OWNER, "owner@example.test", { business_name: "Alpha Cafe" });
  org.other = await signUp(OTHER, "other@example.test", { business_name: "Beta Bakery" });
  org.supplier = await signUp(SUPPLIER, "sup@example.test", { account_type: "supplier", business_name: "Sup Ltd", categories: ["Company formation"] });
  await signUp(STAFF, "staff@example.test", {});
  await admin("insert into memberships (org_id, user_id, role) select id, $1, 'member' from organizations where type = 'smb'", [STAFF]);
}, 60_000);

describe("starting a journey", () => {
  it("a customer starts their own", async () => {
    await start(OWNER, org.owner);
    expect(await as(OWNER, "select idea from startup_journeys")).toEqual([{ idea: "A coffee cart" }]);
  });
  it("nobody starts one for another business, and suppliers and visitors can't start one", async () => {
    await expect(start(OTHER, org.owner)).rejects.toThrow(/duplicate|unique|row-level|permission/);
    await expect(start(STAFF, org.other)).rejects.toThrow(DENIED);
    await expect(start(SUPPLIER, org.supplier)).rejects.toThrow(DENIED);
    await expect(as("anon", "insert into startup_journeys (org_id, idea, sector, start_point, employees, vat) values ($1, 'x', 'Other', 'idea', 'no', 'no')", [org.other])).rejects.toThrow(DENIED);
  });
  it("only valid answers are stored", async () => {
    await expect(as(OTHER, "insert into startup_journeys (org_id, idea, sector, start_point, employees, vat, created_by) values ($1, 'x', 'Other', 'idea', 'maybe', 'no', $2)", [org.other, OTHER])).rejects.toThrow(/check/);
    await expect(as(OWNER, "update startup_journeys set structure = 'plc'")).rejects.toThrow(/check/);
  });
  it("only a limited company or LLP has a jurisdiction", async () => {
    await expect(as(OWNER, "update startup_journeys set structure = 'sole', jurisdiction = 'uk'")).rejects.toThrow(/check/);
    await as(OWNER, "update startup_journeys set structure = 'limited', jurisdiction = 'uk'");
  });
});

describe("who sees a roadmap", () => {
  it("members and staff see it; other businesses, suppliers and visitors don't", async () => {
    await as(OWNER, "insert into roadmap_items (org_id, stage_id, checks) values ($1, 'idea', '{0,2}')", [org.owner]);
    expect(await as(STAFF, "select org_id from startup_journeys")).toHaveLength(1);
    expect(await as(STAFF, "select stage_id from roadmap_items")).toEqual([{ stage_id: "idea" }]);
    for (const who of [OTHER, SUPPLIER]) {
      expect(await as(who, "select 1 from startup_journeys")).toEqual([]);
      expect(await as(who, "select 1 from roadmap_items")).toEqual([]);
    }
    await expect(as("anon", "select 1 from startup_journeys")).rejects.toThrow(DENIED);
  });
  it("nobody else changes it", async () => {
    expect(await as(OTHER, "update startup_journeys set idea = 'hijack' returning org_id")).toEqual([]);
    expect(await as(STAFF, "update roadmap_items set done = true returning stage_id")).toEqual([]);
    await expect(as(OTHER, "insert into roadmap_items (org_id, stage_id) values ($1, 'validate')", [org.owner])).rejects.toThrow(DENIED);
    expect(await as(OTHER, "delete from startup_journeys returning org_id")).toEqual([]);
  });
  it("checks stay within range", async () => {
    await expect(as(OWNER, "update roadmap_items set checks = '{-1}' where stage_id = 'idea'")).rejects.toThrow(/check/);
    await expect(as(OWNER, "update roadmap_items set checks = '{25}' where stage_id = 'idea'")).rejects.toThrow(/check/);
  });
});

describe("linking requests", () => {
  it("links a request the business raised", async () => {
    ids.req = await request(org.owner, OWNER);
    await link(OWNER, org.owner, ids.req);
    expect(await as(OWNER, "select stage_id, service_key from roadmap_requests")).toEqual([{ stage_id: "formation", service_key: "formation" }]);
  });
  it("can't link another business's request, or link to another business's roadmap", async () => {
    const theirs = await request(org.other, OTHER);
    await expect(link(OWNER, org.owner, theirs)).rejects.toThrow(DENIED);
    await expect(link(OTHER, org.owner, theirs)).rejects.toThrow(DENIED);
    await expect(link(SUPPLIER, org.supplier, theirs)).rejects.toThrow(DENIED);
  });
  it("links can't be rewritten, and other businesses and suppliers don't see them", async () => {
    await expect(as(OWNER, "update roadmap_requests set stage_id = 'brand'")).rejects.toThrow(DENIED);
    expect(await as(OTHER, "select 1 from roadmap_requests")).toEqual([]);
    expect(await as(SUPPLIER, "select 1 from roadmap_requests")).toEqual([]);
    expect(await as(STAFF, "select 1 from roadmap_requests")).toHaveLength(1);
  });
});

describe("history and reset", () => {
  it("changes are in the event log for the business", async () => {
    const rows = await admin<{ entity_type: string }>("select distinct entity_type from event_log where org_id = $1", [org.owner]);
    expect(rows.map((r) => r.entity_type)).toEqual(expect.arrayContaining(["startup_journeys", "roadmap_items", "roadmap_requests"]));
  });
  it("resetting the journey clears ticked items but keeps request links", async () => {
    await as(OWNER, "delete from startup_journeys");
    expect(await as(OWNER, "select 1 from roadmap_items")).toEqual([]);
    expect(await as(OWNER, "select 1 from roadmap_requests")).toHaveLength(1);
  });
});
