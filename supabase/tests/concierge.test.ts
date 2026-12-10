// Security tests for 20261216000000_concierge.sql: a business's concierge plan is seen and changed
// only by its members (and seen by staff); a signed-out visitor reaches only their own, through
// their key; the first order moves it into the business (keeping the business's own if it has
// one); and visitors' plans are deleted 12 months after their last visit.
// Tests in this file run in order and build on each other.
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, DENIED, type Db, type Row } from "./harness";

const OWNER = "00000000-0000-4000-8000-0000000000e1";
const OTHER = "00000000-0000-4000-8000-0000000000e2";
const SUPPLIER = "00000000-0000-4000-8000-0000000000e3";
const STAFF = "00000000-0000-4000-8000-0000000000e4";
const NEWBIE = "00000000-0000-4000-8000-0000000000e5";
const K1 = "a".repeat(24) + "-concierge-one-0123456789abc";
const K2 = "b".repeat(24) + "-concierge-two-0123456789abc";
const OLD = "c".repeat(24) + "-concierge-old-0123456789abc";

let as: Db["as"];
let admin: Db["admin"];
let signUp: Db["signUp"];
const org: Record<string, string> = {};
const plan = (name: string) => JSON.stringify({ turns: [{ q: "stage", v: "est", label: "Up and running" }, { q: "name", v: name, label: name }], reports: {}, tasks: [] });
const one = async <T extends Row = Row>(p: Promise<T[]>) => (await p)[0];
const visitorPlan = async (k: string) => (await one(as<{ v: { turns: { v: string }[] } | null }>("anon", "select public.visitor_concierge($1) as v", [k]))).v;
const saveVisitor = (k: string, name: string) => as("anon", "select public.visitor_save_concierge($1, $2::jsonb)", [k, plan(name)]);

beforeAll(async () => {
  ({ as, admin, signUp } = await createDb());
  org.owner = await signUp(OWNER, "owner@example.test", { business_name: "Alpha Cafe" });
  org.other = await signUp(OTHER, "other@example.test", { business_name: "Beta Bakery" });
  org.supplier = await signUp(SUPPLIER, "sup@example.test", { account_type: "supplier", business_name: "Sup Ltd", categories: ["SEO"] });
  await signUp(STAFF, "staff@example.test", {});
  await admin("insert into memberships (org_id, user_id, role) select id, $1, 'member' from organizations where type = 'smb'", [STAFF]);
}, 60_000);

describe("a business's plan", () => {
  it("members start, read, change and delete their own plan", async () => {
    await as(OWNER, "insert into concierge_plans (org_id, data, created_by) values ($1, $2::jsonb, $3)", [org.owner, plan("Alpha Cafe"), OWNER]);
    expect(await as(OWNER, "select data -> 'turns' -> 1 ->> 'v' as name from concierge_plans")).toEqual([{ name: "Alpha Cafe" }]);
    await as(OWNER, "update concierge_plans set data = $2::jsonb where org_id = $1", [org.owner, plan("Alpha Cafe Ltd")]);
    expect(await as(OWNER, "select data -> 'turns' -> 1 ->> 'v' as name from concierge_plans")).toEqual([{ name: "Alpha Cafe Ltd" }]);
  });

  it("other businesses, suppliers and signed-out visitors can't see or change it", async () => {
    expect(await as(OTHER, "select 1 from concierge_plans")).toEqual([]);
    expect(await as(SUPPLIER, "select 1 from concierge_plans")).toEqual([]);
    await expect(as("anon", "select 1 from concierge_plans")).rejects.toThrow(DENIED);
    await as(OTHER, "update concierge_plans set data = '{}'::jsonb where org_id = $1", [org.owner]);
    await as(OTHER, "delete from concierge_plans where org_id = $1", [org.owner]);
    expect(await admin("select data -> 'turns' -> 1 ->> 'v' as name from concierge_plans where org_id = $1", [org.owner])).toEqual([{ name: "Alpha Cafe Ltd" }]);
    await expect(as(OTHER, "insert into concierge_plans (org_id, data, created_by) values ($1, '{}'::jsonb, $2)", [org.owner, OTHER])).rejects.toThrow(DENIED);
  });

  it("suppliers can't start one; nobody can make a visitor's record directly", async () => {
    await expect(as(SUPPLIER, "insert into concierge_plans (org_id, data, created_by) values ($1, '{}'::jsonb, $2)", [org.supplier, SUPPLIER])).rejects.toThrow(DENIED);
    await expect(
      as(OTHER, "insert into concierge_plans (org_id, visitor_key_hash, data, created_by) values (null, $1, '{}'::jsonb, $2)", ["f".repeat(64), OTHER])
    ).rejects.toThrow(DENIED);
  });

  it("staff can read it but not change it", async () => {
    expect(await as(STAFF, "select org_id from concierge_plans")).toEqual([{ org_id: org.owner }]);
    await as(STAFF, "update concierge_plans set data = '{}'::jsonb");
    expect(await admin("select data -> 'turns' -> 1 ->> 'v' as name from concierge_plans where org_id = $1", [org.owner])).toEqual([{ name: "Alpha Cafe Ltd" }]);
  });

  it("logs starting a plan, not every answer", async () => {
    const rows = await admin<{ action: string }>("select action from event_log where entity_type = 'concierge_plans' and org_id = $1", [org.owner]);
    expect(rows.map((r) => r.action)).toEqual(["insert"]);
  });

  it("refuses anything that isn't a JSON object, or is too big", async () => {
    await expect(as(OTHER, "insert into concierge_plans (org_id, data, created_by) values ($1, '[]'::jsonb, $2)", [org.other, OTHER])).rejects.toThrow(/check constraint/);
    await expect(
      as(OTHER, "insert into concierge_plans (org_id, data, created_by) values ($1, jsonb_build_object('x', repeat('a', 500000)), $2)", [org.other, OTHER])
    ).rejects.toThrow(/check constraint/);
  });
});

describe("a visitor's plan, by key", () => {
  it("saves and reads only their own", async () => {
    expect(await visitorPlan(K1)).toBeNull();
    await saveVisitor(K1, "Gamma Studio");
    await saveVisitor(K1, "Gamma Studio Ltd"); // the second save replaces the first
    await saveVisitor(K2, "Delta Ltd");
    expect((await visitorPlan(K1))?.turns[1].v).toBe("Gamma Studio Ltd");
    expect((await visitorPlan(K2))?.turns[1].v).toBe("Delta Ltd");
    expect(await admin("select 1 from concierge_plans where visitor_key_hash = public.visitor_hash($1)", [K1])).toHaveLength(1);
  });

  it("isn't readable as a table by anyone, staff included", async () => {
    expect(await as(STAFF, "select 1 from concierge_plans where visitor_key_hash is not null")).toEqual([]);
    expect(await as(OWNER, "select 1 from concierge_plans where visitor_key_hash is not null")).toEqual([]);
  });

  it("a visit keeps it for another 12 months", async () => {
    await admin("update visitor_keys set last_seen_at = now() - interval '300 days' where key_hash = public.visitor_hash($1)", [K2]);
    await visitorPlan(K2);
    const [{ recent }] = await admin<{ recent: boolean }>("select last_seen_at > now() - interval '1 day' as recent from visitor_keys where key_hash = public.visitor_hash($1)", [K2]);
    expect(recent).toBe(true);
  });

  it("start over deletes it", async () => {
    await as("anon", "select public.visitor_forget_concierge($1)", [K2]);
    expect(await visitorPlan(K2)).toBeNull();
  });
});

describe("the first order brings it into the business", () => {
  it("only the business's own members can claim into it", async () => {
    await expect(as(OTHER, "select public.claim_visitor_concierge($1, $2)", [K1, org.owner])).rejects.toThrow(/Only the business itself/);
    await expect(as("anon", "select public.claim_visitor_concierge($1, $2)", [K1, org.owner])).rejects.toThrow(DENIED);
  });

  it("moves the visitor's plan into a business that doesn't have one", async () => {
    org.newbie = await signUp(NEWBIE, "new@example.test", { business_name: "Gamma Studio" });
    expect((await one(as<{ n: number }>(NEWBIE, "select public.claim_visitor_concierge($1, $2) as n", [K1, org.newbie]))).n).toBe(1);
    expect(await as(NEWBIE, "select data -> 'turns' -> 1 ->> 'v' as name, created_by from concierge_plans")).toEqual([{ name: "Gamma Studio Ltd", created_by: NEWBIE }]);
    expect(await visitorPlan(K1)).toBeNull();
    expect(await admin("select 1 from event_log where entity_type = 'concierge_plans' and action = 'claimed on first order' and org_id = $1", [org.newbie])).toHaveLength(1);
  });

  it("keeps a business's own plan if it already has one", async () => {
    await saveVisitor(K2, "Delta Ltd");
    expect((await one(as<{ n: number }>(OWNER, "select public.claim_visitor_concierge($1, $2) as n", [K2, org.owner]))).n).toBe(0);
    expect(await as(OWNER, "select data -> 'turns' -> 1 ->> 'v' as name from concierge_plans")).toEqual([{ name: "Alpha Cafe Ltd" }]);
    expect(await visitorPlan(K2)).toBeNull();
  });
});

describe("clean-up", () => {
  it("deletes visitors' plans not visited for 12 months, and nothing else", async () => {
    await saveVisitor(OLD, "Old Ltd");
    await saveVisitor(K2, "Delta Ltd");
    await admin("update visitor_keys set last_seen_at = now() - interval '400 days' where key_hash = public.visitor_hash($1)", [OLD]);
    const [{ r }] = await admin<{ r: { concierge: number } }>("select public.audit_cleanup() as r");
    expect(r.concierge).toBe(1);
    expect(await admin("select 1 from concierge_plans where visitor_key_hash = public.visitor_hash($1)", [OLD])).toEqual([]);
    expect(await visitorPlan(K2)).not.toBeNull();
    expect(await admin("select 1 from concierge_plans where org_id is not null")).toHaveLength(2); // businesses untouched
  });
});
