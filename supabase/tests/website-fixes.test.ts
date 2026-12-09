// Security tests for the SEO fixes connector (20261212000000_website_fixes.sql).
// What matters most: only the business itself connects its website and makes fixes; the
// encrypted password is readable by its members only (not staff, not other businesses, not
// the event log); what a fix is about can't be rewritten; staff alone change the fix share.
// Tests in this file run in order and build on each other.
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, DENIED as BASE_DENIED, type Db, type Row } from "./harness";

const DENIED = new RegExp(BASE_DENIED.source + "|Only a fix", "i");

const OWNER = "00000000-0000-4000-8000-0000000000f1";
const OTHER = "00000000-0000-4000-8000-0000000000f2";
const STAFF = "00000000-0000-4000-8000-0000000000f3";
const SUPPLIER = "00000000-0000-4000-8000-0000000000f4";
const BOX = "v1:aXY=:dGFn:Y3Q=";

let as: Db["as"];
let admin: Db["admin"];
let signUp: Db["signUp"];
const org: Record<string, string> = {};
const ids: Record<string, string> = {};
const one = async <T extends Row = Row>(p: Promise<T[]>) => (await p)[0];

const consent = (who: string, orgId: string, granted: boolean) =>
  as(who, "insert into consent_records (org_id, user_id, kind, granted, wording, wording_version) values ($1, $2, 'gdpr_audit', $3, 'Your data', 'v1')", [orgId, who, granted]);
const payload = JSON.stringify({
  company: { name: "Alpha Cafe Ltd", number: "01234567", source: "sample" }, website: "https://alpha.example", websiteResult: null,
  sources: [], checks: [], scores: [], overall: 62, coverage: 3, summary: "x", summaryBy: "template", findings: [],
});
const connect = (who: string, orgId: string) =>
  one(as<{ id: string }>(who, "insert into website_connections (org_id, site_url, api_url, username, created_by) values ($1, 'https://alpha.example', 'https://alpha.example/wp-json/', 'editor', $2) returning id", [orgId, who]));
const suggest = (who: string, orgId: string, auditId: string, image = "https://alpha.example/a.jpg") =>
  one(as<{ id: string }>(who, "insert into website_fixes (org_id, audit_id, page_url, image_url, suggested, suggested_by, created_by) values ($1, $2, 'https://alpha.example/', $3, 'A cafe counter', 'claude', $4) returning id", [orgId, auditId, image, who]));

beforeAll(async () => {
  ({ as, admin, signUp } = await createDb());
  org.owner = await signUp(OWNER, "owner@example.test", { business_name: "Alpha Cafe" });
  org.other = await signUp(OTHER, "other@example.test", { business_name: "Beta Bakery" });
  org.supplier = await signUp(SUPPLIER, "sup@example.test", { account_type: "supplier", business_name: "Sup Ltd", categories: ["SEO"] });
  await signUp(STAFF, "staff@example.test", {});
  await admin("insert into memberships (org_id, user_id, role) select id, $1, 'member' from organizations where type = 'smb'", [STAFF]);
  await consent(OTHER, org.other, true);
  ids.otherAudit = (await one(as<{ id: string }>(OTHER, "select public.save_audit($1, $2) as id", [org.other, payload]))).id;
}, 60_000);

describe("fix share setting", () => {
  it("everyone signed in reads it; the default is the 10% placeholder", async () => {
    expect(Number((await one(as<{ ai_fix_share: string }>(OWNER, "select ai_fix_share from audit_settings"))).ai_fix_share)).toBe(0.1);
    expect(await as("anon", "select 1 from audit_settings").catch((e) => e)).toBeInstanceOf(Error);
  });
  it("only staff change it, within 0 to 100%", async () => {
    expect(await as(OWNER, "update audit_settings set ai_fix_share = 1, updated_by = $1 returning id", [OWNER])).toEqual([]);
    await as(STAFF, "update audit_settings set ai_fix_share = 0.2, updated_by = $1", [STAFF]);
    expect(Number((await one(admin<{ ai_fix_share: string }>("select ai_fix_share from audit_settings"))).ai_fix_share)).toBe(0.2);
    await expect(as(STAFF, "update audit_settings set ai_fix_share = 1.5, updated_by = $1", [STAFF])).rejects.toThrow(/check/);
    await expect(as(STAFF, "insert into audit_settings (id) values (true)")).rejects.toThrow(DENIED);
  });
});

describe("connecting a website", () => {
  it("needs audit consent first", async () => {
    await expect(connect(OWNER, org.owner)).rejects.toThrow(DENIED);
    await consent(OWNER, org.owner, true);
    ids.audit = (await one(as<{ id: string }>(OWNER, "select public.save_audit($1, $2) as id", [org.owner, payload]))).id;
    ids.conn = (await connect(OWNER, org.owner)).id;
    expect(ids.conn).toBeTruthy();
  });
  it("only the business itself, and only customers, connect", async () => {
    await expect(connect(OTHER, org.owner)).rejects.toThrow(DENIED);
    await expect(connect(SUPPLIER, org.supplier)).rejects.toThrow(DENIED);
    await expect(connect(STAFF, org.owner)).rejects.toThrow(DENIED);
    await expect(as("anon", "insert into website_connections (org_id, site_url, api_url, username) values ($1, 'https://a.example', 'https://a.example/wp-json/', 'x')", [org.owner])).rejects.toThrow(DENIED);
  });
  it("only HTTPS addresses, and one connection per business", async () => {
    await expect(as(OWNER, "insert into website_connections (org_id, site_url, api_url, username, created_by) values ($1, 'http://alpha.example', 'http://alpha.example/wp-json/', 'x', $2)", [org.owner, OWNER])).rejects.toThrow(/check|unique|duplicate/);
    await expect(connect(OWNER, org.owner)).rejects.toThrow(/duplicate|unique/);
  });
  it("the password is stored for its own connection only, and read by members only", async () => {
    await expect(as(OTHER, "insert into website_connection_secrets (connection_id, org_id, ciphertext) values ($1, $2, $3)", [ids.conn, org.other, BOX])).rejects.toThrow(DENIED);
    await expect(as(OWNER, "insert into website_connection_secrets (connection_id, org_id, ciphertext) values ($1, $2, 'plain text')", [ids.conn, org.owner])).rejects.toThrow(/check/);
    await as(OWNER, "insert into website_connection_secrets (connection_id, org_id, ciphertext) values ($1, $2, $3)", [ids.conn, org.owner, BOX]);
    expect(await as(OWNER, "select ciphertext from website_connection_secrets")).toEqual([{ ciphertext: BOX }]);
    expect(await as(STAFF, "select ciphertext from website_connection_secrets")).toEqual([]);
    expect(await as(OTHER, "select ciphertext from website_connection_secrets")).toEqual([]);
    expect(await as(OTHER, "select id from website_connections")).toEqual([]);
    expect(await as(STAFF, "select id from website_connections")).toHaveLength(1);
    await expect(as(OWNER, "update website_connection_secrets set ciphertext = $1", [BOX])).rejects.toThrow(DENIED);
  });
  it("the password never reaches the event log", async () => {
    expect(await admin("select 1 from event_log where after::text like '%v1:aXY%' or before::text like '%v1:aXY%'")).toEqual([]);
    expect(await admin("select 1 from event_log where entity_type = 'website_connections'")).toHaveLength(1);
  });
});

describe("fixes", () => {
  it("members suggest fixes for their own audits only", async () => {
    ids.fix = (await suggest(OWNER, org.owner, ids.audit)).id;
    await expect(suggest(OWNER, org.owner, ids.otherAudit, "https://alpha.example/b.jpg")).rejects.toThrow(DENIED);
    await expect(suggest(OTHER, org.owner, ids.audit, "https://alpha.example/c.jpg")).rejects.toThrow(DENIED);
    await expect(as(OWNER, "insert into website_fixes (org_id, audit_id, page_url, image_url, suggested, suggested_by, created_by, status, applied_text, applied_at) values ($1, $2, 'https://alpha.example/', 'https://alpha.example/d.jpg', 'x', 'claude', $3, 'applied', 'x', now())", [org.owner, ids.audit, OWNER])).rejects.toThrow(DENIED);
  });
  it("other businesses can't see or change them; staff can see but not change", async () => {
    expect(await as(OTHER, "select id from website_fixes")).toEqual([]);
    expect(await as(OTHER, "update website_fixes set status = 'undone' returning id")).toEqual([]);
    expect(await as(STAFF, "select id from website_fixes")).toHaveLength(1);
    expect(await as(STAFF, "update website_fixes set status = 'undone' returning id")).toEqual([]);
  });
  it("the owner applies and undoes, recording what changed", async () => {
    await expect(as(OWNER, "update website_fixes set status = 'applied' where id = $1", [ids.fix])).rejects.toThrow(/check/);
    const targets = JSON.stringify([{ type: "media", id: 7, before: "", after: "A cafe counter" }]);
    await as(OWNER, "update website_fixes set status = 'applied', applied_text = 'A cafe counter', applied_at = now(), applied_by = $2, targets = $3 where id = $1", [ids.fix, OWNER, targets]);
    await as(OWNER, "update website_fixes set status = 'undone', undone_at = now() where id = $1", [ids.fix]);
    expect((await one(admin<{ status: string }>("select status from website_fixes where id = $1", [ids.fix]))).status).toBe("undone");
  });
  it("what a fix is about can't be rewritten, and fixes can't be deleted", async () => {
    await expect(as(OWNER, "update website_fixes set image_url = 'https://evil.example/x.jpg' where id = $1", [ids.fix])).rejects.toThrow(DENIED);
    await expect(as(OWNER, "update website_fixes set org_id = $2 where id = $1", [ids.fix, org.other])).rejects.toThrow(DENIED);
    await expect(as(OWNER, "delete from website_fixes")).rejects.toThrow(DENIED);
  });
});

describe("withdrawing consent", () => {
  it("disconnects the website and drops pending fixes, but keeps the record of changes made", async () => {
    ids.pending = (await suggest(OWNER, org.owner, ids.audit, "https://alpha.example/e.jpg")).id;
    await consent(OWNER, org.owner, false);
    expect(await admin("select id from website_connections where org_id = $1", [org.owner])).toEqual([]);
    expect(await admin("select 1 from website_connection_secrets where org_id = $1", [org.owner])).toEqual([]);
    expect(await admin<{ id: string; audit_id: string | null }>("select id, audit_id from website_fixes where org_id = $1", [org.owner])).toEqual([{ id: ids.fix, audit_id: null }]);
  });
  it("without consent, nothing new can be suggested", async () => {
    await expect(connect(OWNER, org.owner)).rejects.toThrow(DENIED);
  });
});
