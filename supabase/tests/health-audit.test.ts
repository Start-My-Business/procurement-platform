// Phase 3 security and flow tests: the business health audit.
// What matters most: no audit without consent (and declining still allows procurement); a
// visitor's audit is reachable only with their key, and moves into their business on sign-up;
// one business can never see another's audit; a finding is closed when its job is signed off.
// Tests in this file run in order and build on each other.
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, DENIED as BASE_DENIED, type Db, type Row } from "./harness";

const DENIED = new RegExp(BASE_DENIED.source + "|Only the business itself", "i");

const OWNER = "00000000-0000-4000-8000-0000000000e1";
const OTHER = "00000000-0000-4000-8000-0000000000e2";
const STAFF = "00000000-0000-4000-8000-0000000000e3";
const SUPPLIER = "00000000-0000-4000-8000-0000000000e4";
const VKEY = "v".repeat(20) + "-visitor-key-0123456789abcdef";
const VKEY2 = "w".repeat(20) + "-visitor-key-0123456789abcdef";

let as: Db["as"];
let admin: Db["admin"];
let signUp: Db["signUp"];
let approveSupplier: Db["approveSupplier"];
const org: Record<string, string> = {};
const ids: Record<string, string> = {};
const one = async <T extends Row = Row>(p: Promise<T[]>) => (await p)[0];

const finding = (ruleId: string, o: Row = {}) => ({
  ruleId, pillar: "digital", title: "No SPF record", detail: "Anyone can send email as you.", severity: "high", type: "risk",
  action: "Add an SPF record.", timeline: "Now", category: "IT support & cybersecurity", value: null, source: "public", sample: false, ...o,
});
const payload = (findings: object[] = [finding("web_spf"), finding("web_dmarc", { title: "No DMARC" })], o: Row = {}) =>
  JSON.stringify({
    company: { name: "Alpha Cafe Ltd", number: "01234567", source: "sample" }, website: "https://alpha.example", websiteResult: null,
    sources: [], checks: [], scores: [], overall: 62, coverage: 3, summary: "Alpha Cafe scores 62/100.", summaryBy: "template", findings, ...o,
  });
const consent = (who: string, orgId: string, granted: boolean) =>
  as(who, "insert into consent_records (org_id, user_id, kind, granted, wording, wording_version) values ($1, $2, 'gdpr_audit', $3, 'Your data, your choice', 'v1')", [orgId, who, granted]);

beforeAll(async () => {
  ({ as, admin, signUp, approveSupplier } = await createDb());
  org.owner = await signUp(OWNER, "owner@example.test", { business_name: "Alpha Cafe" });
  org.other = await signUp(OTHER, "other@example.test", { business_name: "Beta Bakery" });
  org.supplier = await signUp(SUPPLIER, "sup@example.test", { account_type: "supplier", business_name: "Sup Ltd", categories: ["IT support & cybersecurity"] });
  await signUp(STAFF, "staff@example.test", {});
  await admin("insert into memberships (org_id, user_id, role) select id, $1, 'member' from organizations where type = 'smb'", [STAFF]);
}, 60_000);

describe("consent gate (signed in)", () => {
  it("no audit can be saved before the owner agrees", async () => {
    await expect(as(OWNER, "select public.save_audit($1, $2)", [org.owner, payload()])).rejects.toThrow(/Agree to the data notice/);
  });
  it("declining blocks the audit but procurement still works", async () => {
    await consent(OWNER, org.owner, false);
    await expect(as(OWNER, "select public.save_audit($1, $2)", [org.owner, payload()])).rejects.toThrow(/Agree to the data notice/);
    const brightside = (await one(admin<{ id: string }>("select id from suppliers where name = 'Brightside Studio'"))).id;
    await approveSupplier(brightside);
    const rfq = { title: "Logo", category: "Logo design", need: "A logo", quoteDeadline: "2099-01-01", invites: [{ supplierId: brightside, fit: 80, reason: "Test" }],
                  scope: { summary: "Logo", deliverables: ["Logo files"], acceptance: [], assumptions: [], questions: [] } };
    const { id } = await one(as<{ id: string }>(OWNER, "select public.create_rfq($1, $2) as id", [org.owner, JSON.stringify(rfq)]));
    ids.request = id;
    expect(id).toBeTruthy();
  });
  it("evidence can't be added without consent either", async () => {
    await expect(
      as(OWNER, "insert into audit_evidence (org_id, created_by, kind, data, source) values ($1, $2, 'accounts', '{}', 'typed')", [org.owner, OWNER])
    ).rejects.toThrow(DENIED);
  });
  it("once agreed, the owner can run the audit", async () => {
    await consent(OWNER, org.owner, true);
    ids.audit = (await one(as<{ id: string }>(OWNER, "select public.save_audit($1, $2) as id", [org.owner, payload()]))).id;
    expect(await as(OWNER, "select id from health_findings where check_id = $1", [ids.audit])).toHaveLength(2);
  });
  it("only the business itself can save its audit, and only customers", async () => {
    await expect(as(OTHER, "select public.save_audit($1, $2)", [org.owner, payload()])).rejects.toThrow(DENIED);
    await expect(as(SUPPLIER, "select public.save_audit($1, $2)", [org.supplier, payload()])).rejects.toThrow(DENIED);
    await expect(as("anon", "select public.save_audit($1, $2)", [org.owner, payload()])).rejects.toThrow(DENIED);
  });
  it("nobody writes audits or findings directly", async () => {
    await expect(as(OWNER, "insert into health_checks (org_id, company, sources, checks, scores, coverage, summary, summary_by) values ($1, '{}', '[]', '[]', '[]', 0, 'x', 'template')", [org.owner])).rejects.toThrow(DENIED);
    await expect(as(OWNER, "update health_findings set status = 'done'")).rejects.toThrow(DENIED);
  });
  it("a business can't probe another's consent", async () => {
    expect((await one(as<{ c: boolean }>(OTHER, "select public.audit_consented($1) as c", [org.owner]))).c).toBe(false);
  });
});

describe("who sees an audit", () => {
  it("the business and staff; not another business, a supplier, or a visitor", async () => {
    expect(await as(OWNER, "select id from health_checks")).toHaveLength(1);
    expect(await as(STAFF, "select id from health_checks where id = $1", [ids.audit])).toHaveLength(1);
    expect(await as(OTHER, "select id from health_checks")).toHaveLength(0);
    expect(await as(OTHER, "select id from health_findings")).toHaveLength(0);
    expect(await as(SUPPLIER, "select id from health_findings")).toHaveLength(0);
    await expect(as("anon", "select id from health_checks")).rejects.toThrow(DENIED);
  });
});

describe("findings and procurement", () => {
  it("a finding is linked to the request raised for it, then closed when the job is signed off", async () => {
    const f = await one(as<{ id: string }>(OWNER, "select id from health_findings where rule_id = 'web_spf' and check_id = $1", [ids.audit]));
    ids.finding = f.id;
    await expect(as(OTHER, "select public.link_finding_request($1, $2)", [f.id, ids.request])).rejects.toThrow(DENIED);
    await as(OWNER, "select public.link_finding_request($1, $2)", [f.id, ids.request]);
    expect(await one(as(OWNER, "select status, request_id from health_findings where id = $1", [f.id]))).toEqual({ status: "in_progress", request_id: ids.request });
    await admin("update procurement_requests set status = 'underway' where id = $1", [ids.request]);
    await admin("update procurement_requests set status = 'completed', completed_at = now() where id = $1", [ids.request]);
    expect((await one(as<{ status: string }>(OWNER, "select status from health_findings where id = $1", [f.id]))).status).toBe("done");
  });
  it("can't be linked to someone else's request", async () => {
    const [{ id }] = await admin<{ id: string }>(`insert into procurement_requests (org_id, created_by, title, category, need, scope) values ($1, $2, 'X', 'SEO', 'x', '{}') returning id`, [org.other, OTHER]);
    const f = await one(as<{ id: string }>(OWNER, "select id from health_findings where rule_id = 'web_dmarc' and check_id = $1", [ids.audit]));
    await expect(as(OWNER, "select public.link_finding_request($1, $2)", [f.id, id])).rejects.toThrow(DENIED);
    // ...nor smuggled in through a re-run's carried-over status
    const rerun = (await one(as<{ id: string }>(OWNER, "select public.save_audit($1, $2) as id", [org.owner, payload([finding("web_dmarc", { status: "in_progress", requestId: id })])]))).id;
    expect(await one(as(OWNER, "select status, request_id from health_findings where check_id = $1", [rerun]))).toEqual({ status: "in_progress", request_id: null });
  });
  it("the owner can dismiss a finding; staff and others can't change it", async () => {
    await as(OWNER, "select public.set_finding_status($1, 'dismissed')", [ids.finding]);
    await expect(as(OTHER, "select public.set_finding_status($1, 'open')", [ids.finding])).rejects.toThrow(DENIED);
    await expect(as(STAFF, "select public.set_finding_status($1, 'open')", [ids.finding])).rejects.toThrow(DENIED);
  });
  it("re-runs keep earlier audits", async () => {
    expect(await as(OWNER, "select id from health_checks")).toHaveLength(2);
  });
});

describe("evidence", () => {
  it("the owner adds figures; staff can read them; another business can't", async () => {
    await as(OWNER, "insert into audit_evidence (org_id, created_by, kind, data, source) values ($1, $2, 'accounts', '{\"turnover\": 1}', 'typed')", [org.owner, OWNER]);
    expect(await as(STAFF, "select id from audit_evidence")).toHaveLength(1);
    expect(await as(OTHER, "select id from audit_evidence")).toHaveLength(0);
    await expect(as(OTHER, "insert into audit_evidence (org_id, created_by, kind, data, source) values ($1, $2, 'accounts', '{}', 'typed')", [org.owner, OTHER])).rejects.toThrow(DENIED);
  });
  it("a file must sit in the business's own folder", async () => {
    await expect(
      as(OWNER, "insert into audit_evidence (org_id, created_by, kind, data, source, file_path) values ($1, $2, 'contract', '{}', 'document', $3)", [org.owner, OWNER, `${org.other}/audit/x.pdf`])
    ).rejects.toThrow(/check constraint/);
  });
});

describe("signed-out visitors", () => {
  it("need consent first, and declining stops the audit", async () => {
    await expect(as("anon", "select public.visitor_save_audit($1, $2)", [VKEY, payload()])).rejects.toThrow(/Agree to the data notice/);
    await as("anon", "select public.visitor_record_consent($1, false, 'Your data, your choice', 'v1')", [VKEY]);
    await expect(as("anon", "select public.visitor_save_audit($1, $2)", [VKEY, payload()])).rejects.toThrow(/Agree to the data notice/);
    expect((await one(as<{ c: { granted: boolean } }>("anon", "select public.visitor_consent($1) as c", [VKEY]))).c.granted).toBe(false);
  });
  it("can run an audit after agreeing, and read it back only with their key", async () => {
    await as("anon", "select public.visitor_record_consent($1, true, 'Your data, your choice', 'v1')", [VKEY]);
    ids.visitorAudit = (await one(as<{ id: string }>("anon", "select public.visitor_save_audit($1, $2) as id", [VKEY, payload([finding("web_spf", { status: "done", requestId: ids.request })])]))).id;
    const a = (await one(as<{ a: Row & { findings: Row[] } }>("anon", "select public.visitor_audit($1) as a", [VKEY]))).a;
    expect(a.id).toBe(ids.visitorAudit);
    expect(a.visitor_key_hash).toBeUndefined();
    expect(a.findings[0]).toMatchObject({ status: "open", request_id: null }); // visitors can't set status or link requests
    expect((await one(as<{ a: unknown }>("anon", "select public.visitor_audit($1) as a", [VKEY2]))).a).toBeNull();
    await expect(as("anon", "select public.visitor_audit('short')")).rejects.toThrow(/expired/);
  });
  it("the key itself is never stored", async () => {
    const rows = await admin("select visitor_key_hash from health_checks where id = $1", [ids.visitorAudit]);
    expect(JSON.stringify(rows)).not.toContain(VKEY);
    expect(rows[0].visitor_key_hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it("are kept 12 months from the last visit (placeholder)", async () => {
    const [{ days }] = await admin<{ days: number }>("select round(extract(epoch from expires_at - created_at) / 86400) as days from health_checks where id = $1", [ids.visitorAudit]);
    expect(Number(days)).toBe(365);
  });
  it("are limited in how many audits they can run", async () => {
    await as("anon", "select public.visitor_record_consent($1, true, 'Your data, your choice', 'v1')", [VKEY2]);
    for (let i = 0; i < 5; i++) await as("anon", "select public.visitor_save_audit($1, $2)", [VKEY2, payload([])]);
    await expect(as("anon", "select public.visitor_save_audit($1, $2)", [VKEY2, payload([])])).rejects.toThrow(/a lot of audits/);
  });
  it("withdrawing consent deletes their audits", async () => {
    await as("anon", "select public.visitor_record_consent($1, false, 'Your data, your choice', 'v1')", [VKEY2]);
    expect(await admin("select id from health_checks where visitor_key_hash = public.visitor_hash($1)", [VKEY2])).toHaveLength(0);
  });
  it("on sign-up, the audit and consent move into the new business", async () => {
    const NEW = "00000000-0000-4000-8000-0000000000e5";
    org.newbie = await signUp(NEW, "newbie@example.test", { business_name: "Gamma Garage" });
    await expect(as(OTHER, "select public.claim_visitor_audit($1, $2)", [VKEY, org.newbie])).rejects.toThrow(DENIED);
    expect((await one(as<{ n: number }>(NEW, "select public.claim_visitor_audit($1, $2) as n", [VKEY, org.newbie]))).n).toBe(1);
    const a = await one(as(NEW, "select id, expires_at, visitor_key_hash from health_checks"));
    expect(a).toEqual({ id: ids.visitorAudit, expires_at: null, visitor_key_hash: null });
    expect(await as(NEW, "select id from health_findings")).toHaveLength(1);
    expect((await one(as<{ c: boolean }>(NEW, "select public.audit_consented($1) as c", [org.newbie]))).c).toBe(true);
    expect((await one(as<{ a: unknown }>("anon", "select public.visitor_audit($1) as a", [VKEY]))).a).toBeNull();
    // claiming again does nothing
    expect((await one(as<{ n: number }>(NEW, "select public.claim_visitor_audit($1, $2) as n", [VKEY, org.newbie]))).n).toBe(0);
  });
});

describe("withdrawing consent (signed in)", () => {
  it("deletes the business's audits and evidence, but not its requests", async () => {
    await consent(OWNER, org.owner, false);
    expect(await as(OWNER, "select id from health_checks")).toHaveLength(0);
    expect(await as(OWNER, "select id from audit_evidence")).toHaveLength(0);
    expect(await as(OWNER, "select id from procurement_requests where id = $1", [ids.request])).toHaveLength(1);
  });
});

describe("rate limits and clean-up", () => {
  const SUBJ = "a".repeat(64);
  it("allow up to the limit, then refuse", async () => {
    const hits = [];
    for (let i = 0; i < 4; i++) hits.push((await one(as<{ ok: boolean }>("anon", "select public.rate_limit_hit('lookup', $1, 3, 3600) as ok", [SUBJ]))).ok);
    expect(hits).toEqual([true, true, true, false]);
    await expect(as("anon", "select * from rate_limits")).rejects.toThrow(DENIED);
  });
  it("clean-up removes expired visitor audits and is not callable by users", async () => {
    await as("anon", "select public.visitor_record_consent($1, true, 'Your data, your choice', 'v1')", [VKEY2]);
    await as("anon", "select public.visitor_save_audit($1, $2)", [VKEY2, payload([])]).catch(() => null);
    await admin("update health_checks set expires_at = now() - interval '1 minute', created_at = now() - interval '31 days' where visitor_key_hash is not null");
    await expect(as(OWNER, "select public.audit_cleanup()")).rejects.toThrow(DENIED);
    await expect(as("anon", "select public.audit_cleanup()")).rejects.toThrow(DENIED);
    await admin("select public.audit_cleanup()");
    expect(await admin("select id from health_checks where visitor_key_hash is not null")).toHaveLength(0);
  });
  it("customers still can't read supplier prices", async () => {
    for (const t of ["quote_pricing", "job_pricing", "markup_rules"]) expect(await as(OWNER, `select * from ${t}`).catch(() => [])).toEqual([]);
  });
});
