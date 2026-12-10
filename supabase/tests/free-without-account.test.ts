// Security tests for 20261214000000_free_without_account.sql: a signed-out visitor deepens their
// audit, connects WordPress and makes the free SEO fixes, reaching only their own rows through
// their key; consent comes first; withdrawing deletes it; their first order moves everything into
// the new business; and it's all deleted 12 months after their last visit.
// Tests in this file run in order and build on each other.
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, DENIED, type Db, type Row } from "./harness";

const K1 = "a".repeat(24) + "-visitor-one-0123456789abcdef";
const K2 = "b".repeat(24) + "-visitor-two-0123456789abcdef";
const K3 = "c".repeat(24) + "-visitor-three-0123456789abcd";
const NEW = "00000000-0000-4000-8000-0000000000d1";
const HAS_SITE = "00000000-0000-4000-8000-0000000000d2";
const STAFF = "00000000-0000-4000-8000-0000000000d3";
const BOX = "v1:aXY=:dGFn:Y3Q=";

let as: Db["as"];
let admin: Db["admin"];
let signUp: Db["signUp"];
const org: Record<string, string> = {};
const ids: Record<string, string> = {};
const one = async <T extends Row = Row>(p: Promise<T[]>) => (await p)[0];
const val = async <T,>(sql: string, params: unknown[] = []) => (await one(as<{ v: T }>("anon", sql, params))).v;

const payload = JSON.stringify({
  company: { name: "Alpha Cafe Ltd", number: "01234567", source: "sample" }, website: "https://alpha.example", websiteResult: null,
  sources: [], checks: [], scores: [], overall: 62, coverage: 3, summary: "x", summaryBy: "template",
  findings: [{ ruleId: "web_spf", pillar: "digital", title: "No SPF", detail: "x", severity: "high", type: "risk", action: "x", timeline: "Now", category: "SEO", value: null, source: "public", sample: false }],
});
const agree = (k: string, granted = true) => as("anon", "select public.visitor_record_consent($1, $2, 'Your data, your choice', 'audit-2.0')", [k, granted]);
const audit = async (k: string) => (await one(as<{ id: string }>("anon", "select public.visitor_save_audit($1, $2) as id", [k, payload]))).id;
const addAccounts = (k: string) => as("anon", `select public.visitor_add_evidence($1, 'accounts', '{"figures":[]}'::jsonb, 'typed')`, [k]);
const connect = (k: string) => as("anon", "select public.visitor_connect_website($1, 'https://alpha.example', 'https://alpha.example/wp-json/', 'editor', 'Ed', $2)", [k, BOX]);
const suggest = (k: string, auditId: string, image = "https://alpha.example/a.jpg") =>
  as("anon", "select public.visitor_suggest_fixes($1, $2, $3::jsonb)", [k, auditId, JSON.stringify([{ page_url: "https://alpha.example/", image_url: image, suggested: "A cafe counter", suggested_by: "claude" }])]);
const fixes = (k: string, auditId: string) => val<Row[]>("select public.visitor_fixes($1, $2) as v", [k, auditId]);

beforeAll(async () => {
  ({ as, admin, signUp } = await createDb());
  await signUp(STAFF, "staff@example.test", {});
  await admin("insert into memberships (org_id, user_id, role) select id, $1, 'member' from organizations where type = 'smb'", [STAFF]);
}, 60_000);

describe("consent comes first", () => {
  it("no evidence, connection or fixes before agreeing", async () => {
    await expect(addAccounts(K1)).rejects.toThrow(/Agree to the data notice/);
    await expect(connect(K1)).rejects.toThrow(/Agree to the data notice/);
    await agree(K1);
    ids.a1 = await audit(K1);
    await agree(K2);
    ids.a2 = await audit(K2);
  });
});

describe("deepening the audit without an account", () => {
  it("a visitor adds and lists their own evidence; nobody else sees it", async () => {
    await addAccounts(K1);
    expect(await val<Row[]>("select public.visitor_evidence($1) as v", [K1])).toHaveLength(1);
    expect(await val<Row[]>("select public.visitor_evidence($1) as v", [K2])).toEqual([]);
    await expect(as("anon", "select * from audit_evidence")).rejects.toThrow(DENIED);
  });
  it("another key can't remove it", async () => {
    const [e] = await val<{ id: string }[]>("select public.visitor_evidence($1) as v", [K1]);
    ids.ev = e.id;
    await as("anon", "select public.visitor_remove_evidence($1, $2)", [K2, ids.ev]);
    expect(await val<Row[]>("select public.visitor_evidence($1) as v", [K1])).toHaveLength(1);
  });
  it("a visitor's files are never kept", async () => {
    const [{ h }] = await admin<{ h: string }>("select public.visitor_hash($1) as h", [K1]);
    await expect(admin("insert into audit_evidence (visitor_key_hash, kind, data, source, file_path) values ($1, 'contract', '{}', 'document', 'x/audit/y.pdf')", [h])).rejects.toThrow(/check|violates/);
  });
  it("findings: a visitor marks their own done, not another's, and never 'in progress'", async () => {
    const [{ id }] = await admin<{ id: string }>("select id from health_findings where check_id = $1", [ids.a1]);
    ids.f1 = id;
    await as("anon", "select public.visitor_set_finding_status($1, $2, 'done')", [K1, ids.f1]);
    await expect(as("anon", "select public.visitor_set_finding_status($1, $2, 'open')", [K2, ids.f1])).rejects.toThrow(/not found/);
    await expect(as("anon", "select public.visitor_set_finding_status($1, $2, 'in_progress')", [K1, ids.f1])).rejects.toThrow(/not found/);
    expect((await one(admin<{ status: string }>("select status from health_findings where id = $1", [ids.f1]))).status).toBe("done");
  });
});

describe("WordPress and SEO fixes without an account", () => {
  it("a visitor connects their site; the encrypted password is theirs alone", async () => {
    await connect(K1);
    const c = await val<Row>("select public.visitor_website_connection($1) as v", [K1]);
    expect(c).toMatchObject({ site_url: "https://alpha.example", username: "editor" });
    expect(JSON.stringify(c)).not.toContain(BOX);
    expect(await val("select public.visitor_connection_secret($1) as v", [K1])).toBe(BOX);
    expect(await val("select public.visitor_connection_secret($1) as v", [K2])).toBeNull();
    expect(await val("select public.visitor_website_connection($1) as v", [K2])).toBeNull();
    await expect(as("anon", "select * from website_connection_secrets")).rejects.toThrow(DENIED);
    expect(await as(STAFF, "select 1 from website_connection_secrets")).toEqual([]);
  });
  it("only HTTPS addresses, and connecting again replaces the old connection", async () => {
    await expect(as("anon", "select public.visitor_connect_website($1, 'http://alpha.example', 'http://alpha.example/wp-json/', 'x', null, $2)", [K1, BOX])).rejects.toThrow(/check/);
    await connect(K1);
    const [{ n }] = await admin<{ n: number }>("select count(*)::int as n from website_connections where visitor_key_hash = public.visitor_hash($1)", [K1]);
    expect(n).toBe(1);
  });
  it("fixes only on the visitor's own audit", async () => {
    await suggest(K1, ids.a1);
    await expect(suggest(K2, ids.a1)).rejects.toThrow(/Audit not found/);
    expect(await fixes(K1, ids.a1)).toHaveLength(1);
    expect(await fixes(K2, ids.a1)).toEqual([]);
  });
  it("only status and outcome change, and only by the owner", async () => {
    const [f] = (await fixes(K1, ids.a1)) as { id: string }[];
    ids.fix = f.id;
    await as("anon", "select public.visitor_update_fix($1, $2, $3::jsonb)", [K1, ids.fix, JSON.stringify({ status: "applied", applied_text: "A cafe counter", applied_at: new Date().toISOString(), suggested: "hijacked" })]);
    await expect(as("anon", "select public.visitor_update_fix($1, $2, '{\"status\":\"undone\"}'::jsonb)", [K2, ids.fix])).rejects.toThrow(/not found/);
    const [row] = (await fixes(K1, ids.a1)) as { status: string; suggested: string }[];
    expect(row).toMatchObject({ status: "applied", suggested: "A cafe counter" });
  });
});

describe("keeping it 12 months after the last visit", () => {
  it("opening the audit renews it", async () => {
    await admin("update health_checks set expires_at = now() + interval '2 days' where id = $1", [ids.a1]);
    await admin("update visitor_keys set last_seen_at = now() - interval '2 hours'");
    await as("anon", "select public.visitor_audit($1)", [K1]);
    const [{ days }] = await admin<{ days: number }>("select round(extract(epoch from expires_at - now()) / 86400) as days from health_checks where id = $1", [ids.a1]);
    expect(Number(days)).toBe(365);
  });
  it("visitor_keys is not readable by anyone but the functions", async () => {
    await expect(as("anon", "select * from visitor_keys")).rejects.toThrow(DENIED);
    await expect(as(STAFF, "select * from visitor_keys")).rejects.toThrow(DENIED);
  });
});

describe("withdrawing consent", () => {
  it("deletes the visitor's evidence, connection and unmade fixes", async () => {
    await agree(K3);
    ids.a3 = await audit(K3);
    await addAccounts(K3);
    await connect(K3);
    await suggest(K3, ids.a3);
    await agree(K3, false);
    expect(await val<Row[]>("select public.visitor_evidence($1) as v", [K3])).toEqual([]);
    expect(await val("select public.visitor_website_connection($1) as v", [K3])).toBeNull();
    const [{ n }] = await admin<{ n: number }>("select count(*)::int as n from website_fixes where visitor_key_hash = public.visitor_hash($1)", [K3]);
    expect(n).toBe(0);
  });
});

describe("the first order brings everything into the business", () => {
  it("moves the audit, evidence, connection, password and fixes", async () => {
    org.new = await signUp(NEW, "new@example.test", { business_name: "Alpha Cafe" });
    expect((await one(as<{ n: number }>(NEW, "select public.claim_visitor_audit($1, $2) as n", [K1, org.new]))).n).toBe(1);
    expect(await as(NEW, "select kind from audit_evidence")).toEqual([{ kind: "accounts" }]);
    expect(await as(NEW, "select site_url from website_connections")).toEqual([{ site_url: "https://alpha.example" }]);
    expect(await as(NEW, "select ciphertext from website_connection_secrets")).toEqual([{ ciphertext: BOX }]);
    expect(await as(NEW, "select status from website_fixes")).toEqual([{ status: "applied" }]);
    expect(await val("select public.visitor_website_connection($1) as v", [K1])).toBeNull();
    expect(await val<Row[]>("select public.visitor_evidence($1) as v", [K1])).toEqual([]);
    expect(await admin("select 1 from visitor_keys where key_hash = public.visitor_hash($1)", [K1])).toEqual([]);
  });
  it("keeps a business's own connection if it already has one", async () => {
    org.has = await signUp(HAS_SITE, "has@example.test", { business_name: "Beta Bakery" });
    await as(HAS_SITE, "insert into consent_records (org_id, user_id, kind, granted, wording, wording_version) values ($1, $2, 'gdpr_audit', true, 'x', 'v1')", [org.has, HAS_SITE]);
    await as(HAS_SITE, "insert into website_connections (org_id, site_url, api_url, username, created_by) values ($1, 'https://beta.example', 'https://beta.example/wp-json/', 'owner', $2)", [org.has, HAS_SITE]);
    await connect(K2);
    await as(HAS_SITE, "select public.claim_visitor_audit($1, $2)", [K2, org.has]);
    expect(await as(HAS_SITE, "select site_url from website_connections")).toEqual([{ site_url: "https://beta.example" }]);
    expect(await admin("select 1 from website_connections where visitor_key_hash is not null and site_url = 'https://alpha.example'")).toEqual([]);
  });
});

describe("clean-up", () => {
  it("deletes visitors not seen for 12 months, and nobody else's", async () => {
    const OLD = "d".repeat(24) + "-visitor-old-0123456789abcdef";
    const NOW = "e".repeat(24) + "-visitor-now-0123456789abcdef";
    for (const k of [OLD, NOW]) {
      await agree(k);
      await audit(k);
      await addAccounts(k);
      await connect(k);
    }
    await admin("update visitor_keys set last_seen_at = now() - interval '400 days' where key_hash = public.visitor_hash($1)", [OLD]);
    await admin("update health_checks set expires_at = now() - interval '1 day' where visitor_key_hash = public.visitor_hash($1)", [OLD]);
    await admin("update consent_records set recorded_at = now() - interval '400 days' where visitor_key_hash = public.visitor_hash($1)", [OLD]);
    await expect(as("anon", "select public.audit_cleanup()")).rejects.toThrow(DENIED);
    await admin("select public.audit_cleanup()");
    expect(await val<Row[]>("select public.visitor_evidence($1) as v", [OLD])).toEqual([]);
    expect(await val("select public.visitor_website_connection($1) as v", [OLD])).toBeNull();
    expect(await admin("select 1 from consent_records where visitor_key_hash = public.visitor_hash($1)", [OLD])).toEqual([]);
    expect(await val<Row[]>("select public.visitor_evidence($1) as v", [NOW])).toHaveLength(1);
    expect(await val("select public.visitor_website_connection($1) as v", [NOW])).not.toBeNull();
    expect(await as(NEW, "select 1 from website_connections")).toHaveLength(1); // businesses untouched
  });
});
