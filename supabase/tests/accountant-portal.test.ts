// Security tests for 20261217000000_accountant_portal.sql. The Phase 7 acceptance criteria:
// no health check is saved for a client without their consent record (including after they
// withdraw), and referred revenue is credited to the practice. Also: nothing happens before the
// B6 switch, one practice never sees another's clients, a client reaches only their own record
// through their link, and accountants can't record consent for a client.
// Tests in this file run in order and build on each other.
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, DENIED, type Db, type Row } from "./harness";

const STAFF = "00000000-0000-4000-8000-0000000000f1";
const ACC = "00000000-0000-4000-8000-0000000000f2"; // accountant at Ledger & Co
const ACC2 = "00000000-0000-4000-8000-0000000000f3"; // accountant at Other & Co
const CUST = "00000000-0000-4000-8000-0000000000f4"; // an unrelated customer
const SUP = "00000000-0000-4000-8000-0000000000f5";
const CLIENT = "00000000-0000-4000-8000-0000000000f6"; // the client, once they join
const LATE = "00000000-0000-4000-8000-0000000000f7"; // an accountant whose invitation is wrong

const tok = (s: string) => (s + "_".repeat(43)).slice(0, 43);
const h = (t: string) => createHash("sha256").update(t).digest("hex");
const T = { acc: tok("acc-invite"), acc2: tok("acc2-invite"), late: tok("late-invite"), c1: tok("client-one"), c1b: tok("client-one-results"), c2: tok("client-two") };

let as: Db["as"];
let admin: Db["admin"];
let signUp: Db["signUp"];
const org: Record<string, string> = {};
const client: Record<string, string> = {};
const one = async <T extends Row = Row>(p: Promise<T[]>) => (await p)[0];
const payload = (overall: number) =>
  JSON.stringify({
    company: { name: "Acme Trading Ltd", number: "01234567", source: "companies_house" },
    website: null, websiteResult: null, sources: [], checks: [], scores: { overall, coverage: 2, pillars: [] }, overall, coverage: 2,
    summary: "Two things to fix.", summaryBy: "template",
    findings: [
      { ruleId: "accounts-due", pillar: "compliance", title: "Accounts due soon", detail: "Due in 20 days.", severity: "high", type: "compliance", action: "File them", timeline: "Now", category: null, value: null, source: "public", sample: false, status: "open", requestId: null },
      { ruleId: "no-site", pillar: "digital", title: "No website", detail: "None found.", severity: "low", type: "growth", action: "Get one", timeline: "90 days", category: null, value: null, source: "public", sample: false, status: "open", requestId: null },
    ],
  });
const addClient = (who: string, practice: string, name: string, number: string | null, email: string | null = null) =>
  one<{ id: string; elsewhere: boolean }>(
    as(who, "insert into practice_clients (practice_id, name, company_number, contact_email, created_by) values ($1, $2, $3, $4, $5) returning id, elsewhere", [practice, name, number, email, who])
  );

beforeAll(async () => {
  ({ as, admin, signUp } = await createDb());
  await signUp(STAFF, "staff@example.test", {});
  await admin("insert into memberships (org_id, user_id, role) select id, $1, 'member' from organizations where type = 'smb'", [STAFF]);
  org.cust = await signUp(CUST, "cust@example.test", { business_name: "Cust Ltd" });
  org.sup = await signUp(SUP, "sup@example.test", { account_type: "supplier", business_name: "Sup Ltd", categories: ["SEO"] });
}, 60_000);

describe("before legal sign-off (B6)", () => {
  it("staff can't add a practice", async () => {
    await expect(as(STAFF, "select public.staff_add_practice('Ledger & Co', 'acc@ledger.test', $1)", [h(T.acc)])).rejects.toThrow(/legal sign-off/);
  });

  it("only a database admin switches it on; staff can read it", async () => {
    expect(await as(STAFF, "select signed_off from practice_settings")).toEqual([{ signed_off: false }]);
    await as(STAFF, "update practice_settings set signed_off = true").catch(() => undefined);
    expect(await admin("select signed_off from practice_settings")).toEqual([{ signed_off: false }]);
    expect(await as(CUST, "select signed_off from practice_settings")).toEqual([]);
    await admin("update practice_settings set signed_off = true");
  });
});

describe("practices and accountants", () => {
  it("only staff add a practice and invite accountants", async () => {
    await expect(as(CUST, "select public.staff_add_practice('Fake & Co', 'x@fake.test', $1)", [h(tok("x"))])).rejects.toThrow(/Staff only/);
    org.p1 = (await one<{ id: string }>(as(STAFF, "select public.staff_add_practice('Ledger & Co', 'ACC@ledger.test', $1) as id", [h(T.acc)]))).id;
    org.p2 = (await one<{ id: string }>(as(STAFF, "select public.staff_add_practice('Other & Co', 'acc2@other.test', $1) as id", [h(T.acc2)]))).id;
    await as(STAFF, "select public.staff_invite_accountant($1, 'late@ledger.test', $2)", [org.p1, h(T.late)]);
    expect(await admin("select type from organizations where id = $1", [org.p1])).toEqual([{ type: "practice" }]);
  });

  it("anyone with the link sees which practice and email it's for", async () => {
    expect(await one(as("anon", "select public.practice_invite_view($1) as v", [T.acc]))).toEqual({ v: { practice: "Ledger & Co", email: "acc@ledger.test", expired: false, accepted: false } });
    expect(await one(as("anon", "select public.practice_invite_view($1) as v", [tok("nope")]))).toEqual({ v: null });
  });

  it("an invited accountant who signs up joins the practice, with no business of their own", async () => {
    await admin("insert into auth.users (id, email, raw_user_meta_data) values ($1, 'acc@ledger.test', $2)", [ACC, JSON.stringify({ account_type: "accountant", practice_invite: T.acc })]);
    expect(await admin("select o.name, o.type, m.role from memberships m join organizations o on o.id = m.org_id where m.user_id = $1", [ACC])).toEqual([
      { name: "Ledger & Co", type: "practice", role: "owner" },
    ]);
    await admin("insert into auth.users (id, email, raw_user_meta_data) values ($1, 'acc2@other.test', $2)", [ACC2, JSON.stringify({ account_type: "accountant", practice_invite: T.acc2 })]);
  });

  it("an invitation only works once, for its own email; without one you get a customer account", async () => {
    await admin("insert into auth.users (id, email, raw_user_meta_data) values ($1, 'someone@else.test', $2)", [LATE, JSON.stringify({ account_type: "accountant", practice_invite: T.late })]);
    expect(await admin("select o.type from memberships m join organizations o on o.id = m.org_id where m.user_id = $1", [LATE])).toEqual([{ type: "customer" }]);
    await expect(as(LATE, "select public.accept_practice_invite($1)", [T.late])).rejects.toThrow(/different email/);
    await expect(as(ACC2, "select public.accept_practice_invite($1)", [T.acc])).rejects.toThrow(/already been used/);
  });

  it("someone already signed in accepts with the right email", async () => {
    await admin("update auth.users set email = 'late@ledger.test' where id = $1", [LATE]);
    await as(LATE, "select public.accept_practice_invite($1)", [T.late]);
    expect(await admin("select role from memberships where user_id = $1 and org_id = $2", [LATE, org.p1])).toEqual([{ role: "member" }]);
  });
});

describe("the client book", () => {
  it("practice members import clients; the database stamps every step itself", async () => {
    const c = await one<{ id: string; consent_asked_at: string | null }>(
      as(ACC, "insert into practice_clients (practice_id, name, company_number, contact_email, created_by, consent_asked_at, joined_at) values ($1, 'Acme Trading', '01234567', 'jo@acme.test', $2, now(), now()) returning id, consent_asked_at", [org.p1, ACC])
    );
    client.acme = c.id;
    expect(c.consent_asked_at).toBeNull();
    client.beta = (await addClient(ACC, org.p1, "Beta Bakes", "07654321", "bo@beta.test")).id;
    client.nonum = (await addClient(ACC, org.p1, "Sole Trader Sam", null, "sam@sam.test")).id;
  });

  it("one practice holds each company; another can list it but is told it's elsewhere", async () => {
    expect(await one(as(ACC2, "select public.practice_numbers_elsewhere($1, array['01234567', '09999999']) as n", [org.p2]))).toEqual({ n: ["01234567"] });
    const dup = await addClient(ACC2, org.p2, "Acme (their copy)", "01234567", "jo@acme.test");
    client.acmeElsewhere = dup.id;
    expect(dup.elsewhere).toBe(true);
    await expect(as(ACC, "insert into practice_clients (practice_id, name, company_number, created_by) values ($1, 'Acme again', '01234567', $2)", [org.p1, ACC])).rejects.toThrow(/duplicate key/);
    await expect(as(ACC, "select public.practice_numbers_elsewhere($1, array['01234567'])", [org.p2])).rejects.toThrow(/Practice members only/);
  });

  it("a practice never sees another's clients; customers, suppliers and visitors see none", async () => {
    expect((await as(ACC, "select name from practice_clients order by name")).map((r) => r.name)).toEqual(["Acme Trading", "Beta Bakes", "Sole Trader Sam"]);
    expect((await as(ACC2, "select name from practice_clients")).map((r) => r.name)).toEqual(["Acme (their copy)"]);
    expect(await as(CUST, "select 1 from practice_clients")).toEqual([]);
    expect(await as(SUP, "select 1 from practice_clients")).toEqual([]);
    await expect(as("anon", "select 1 from practice_clients")).rejects.toThrow(DENIED);
    expect((await as(STAFF, "select 1 from practice_clients")).length).toBe(4);
  });

  it("nobody else can add to or remove from a practice's list, and nobody can change a row directly", async () => {
    await expect(as(CUST, "insert into practice_clients (practice_id, name, created_by) values ($1, 'Mine', $2)", [org.p1, CUST])).rejects.toThrow(DENIED);
    await expect(as(CUST, "insert into practice_clients (practice_id, name, created_by) values ($1, 'Mine', $2)", [org.cust, CUST])).rejects.toThrow(DENIED);
    await as(ACC2, "delete from practice_clients where id = $1", [client.beta]);
    await expect(as(ACC, "update practice_clients set joined_org_id = $2 where id = $1", [client.acme, org.cust])).rejects.toThrow(DENIED);
    expect(await admin("select count(*)::int as n from practice_clients where practice_id = $1", [org.p1])).toEqual([{ n: 3 }]);
  });

  it("logs changes without the link's hash", async () => {
    const r = await admin<{ after: Row }>("select after from event_log where entity_type = 'practice_clients' and entity_id = $1 and action = 'insert'", [client.acme]);
    expect(r[0].after.name).toBe("Acme Trading");
    expect("invite_token_hash" in r[0].after).toBe(false);
  });
});

describe("consent: no health check without it", () => {
  it("the check can't be saved before the client answers", async () => {
    await expect(as(ACC, "select public.practice_save_audit($1, $2::jsonb)", [client.acme, payload(55)])).rejects.toThrow(/hasn't agreed/);
  });

  it("an accountant can't record consent for a client, however they try", async () => {
    await expect(
      as(ACC, "insert into consent_records (org_id, user_id, practice_client_id, kind, granted, wording, wording_version) values ($1, $2, $3, 'accountant_data_sharing', true, 'x', 'v')", [org.p1, ACC, client.acme])
    ).rejects.toThrow(DENIED);
    await expect(
      as(ACC, "insert into consent_records (org_id, user_id, practice_client_id, kind, granted, wording, wording_version) values (null, $1, $2, 'accountant_data_sharing', true, 'x', 'v')", [ACC, client.acme])
    ).rejects.toThrow(DENIED);
    // Consent for the practice itself doesn't count for a client.
    await as(ACC, "insert into consent_records (org_id, user_id, kind, granted, wording, wording_version) values ($1, $2, 'accountant_data_sharing', true, 'x', 'v')", [org.p1, ACC]);
    await expect(as(ACC, "select public.practice_save_audit($1, $2::jsonb)", [client.acme, payload(55)])).rejects.toThrow(/hasn't agreed/);
  });

  it("the practice asks; only its own clients, with an email, held by it", async () => {
    await as(ACC, "select public.practice_ask_consent($1, $2)", [client.acme, h(T.c1)]);
    await as(ACC, "select public.practice_ask_consent($1, $2)", [client.nonum, h(T.c2)]);
    await expect(as(ACC2, "select public.practice_ask_consent($1, $2)", [client.acme, h(tok("steal"))])).rejects.toThrow(DENIED);
    await expect(as(ACC2, "select public.practice_ask_consent($1, $2)", [client.acmeElsewhere, h(tok("dup"))])).rejects.toThrow(/Another practice/);
    expect(await one(as(ACC, "select consent_asked_at is not null as asked from practice_clients where id = $1", [client.acme]))).toEqual({ asked: true });
  });

  it("the client sees only their own record through the link, with no account", async () => {
    expect(await one(as("anon", "select public.invite_view($1) as v", [T.c1]))).toEqual({
      v: { client: "Acme Trading", practice: "Ledger & Co", consent: null, joined: false, results: null },
    });
    expect(await one(as("anon", "select public.invite_view($1) as v", [tok("guess")]))).toEqual({ v: null });
    await expect(as("anon", "select public.invite_view('short')")).rejects.toThrow(/isn't valid/);
    expect(await as("anon", "select 1 from consent_records").catch(() => [])).toEqual([]);
  });

  it("once the client agrees, the check is saved; the practice reads the record", async () => {
    await as("anon", "select public.invite_consent($1, true, 'Ledger & Co has asked...', 'practice-sharing-v1')", [T.c1]);
    expect(await as(ACC, "select granted, wording_version from consent_records where practice_client_id = $1", [client.acme])).toEqual([{ granted: true, wording_version: "practice-sharing-v1" }]);
    expect(await as(ACC2, "select 1 from consent_records where practice_client_id = $1", [client.acme])).toEqual([]);
    await as(ACC, "select public.practice_save_audit($1, $2::jsonb)", [client.acme, payload(55)]);
    expect(await as(ACC, "select overall, high, findings, sample from practice_audits")).toEqual([{ overall: 55, high: 1, findings: 2, sample: false }]);
    expect(await as(ACC2, "select 1 from practice_audits")).toEqual([]);
    expect(await as(CUST, "select 1 from practice_audits")).toEqual([]);
  });

  it("a consenting client with no company number still isn't checked", async () => {
    await as("anon", "select public.invite_consent($1, true, 'w', 'practice-sharing-v1')", [T.c2]);
    await expect(as(ACC, "select public.practice_save_audit($1, $2::jsonb)", [client.nonum, payload(50)])).rejects.toThrow(/company number/);
  });

  it("the practice holding a client elsewhere can't check it, and another practice can't check yours", async () => {
    await expect(as(ACC2, "select public.practice_save_audit($1, $2::jsonb)", [client.acmeElsewhere, payload(50)])).rejects.toThrow(/Another practice/);
    await expect(as(ACC2, "select public.practice_save_audit($1, $2::jsonb)", [client.acme, payload(50)])).rejects.toThrow(DENIED);
    await expect(as(ACC, "insert into practice_audits (client_id, practice_id, coverage, payload) values ($1, $2, 1, '{}')", [client.acme, org.p1])).rejects.toThrow(DENIED);
  });

  it("results show on the client's link only once sent; sending makes a fresh link", async () => {
    expect((await one<{ v: { results: unknown } }>(as("anon", "select public.invite_view($1) as v", [T.c1]))).v.results).toBeNull();
    await as(ACC, "select public.practice_send_results($1, $2)", [client.acme, h(T.c1b)]);
    expect(await one(as("anon", "select public.invite_view($1) as v", [T.c1]))).toEqual({ v: null });
    const v = (await one<{ v: { results: { overall: number; findings: { title: string }[] } } }>(as("anon", "select public.invite_view($1) as v", [T.c1b]))).v;
    expect(v.results.overall).toBe(55);
    expect(v.results.findings.map((f) => f.title)).toEqual(["Accounts due soon", "No website"]);
  });

  it("withdrawing deletes the check at once, and none can be saved after", async () => {
    await as("anon", "select public.invite_consent($1, false, 'w', 'practice-sharing-v1')", [T.c1b]);
    expect(await admin("select 1 from practice_audits where client_id = $1", [client.acme])).toEqual([]);
    expect(await admin("select results_sent_at from practice_clients where id = $1", [client.acme])).toEqual([{ results_sent_at: null }]);
    await expect(as(ACC, "select public.practice_save_audit($1, $2::jsonb)", [client.acme, payload(60)])).rejects.toThrow(/hasn't agreed/);
    await expect(as(ACC, "select public.practice_send_results($1, $2)", [client.acme, h(tok("again"))])).rejects.toThrow(/hasn't agreed/);
  });

  it("every check saved had a consent record saying yes at the time", async () => {
    // Agree again, re-run, and check the audit trail.
    await as("anon", "select public.invite_consent($1, true, 'w', 'practice-sharing-v1')", [T.c1b]);
    await as(ACC, "select public.practice_save_audit($1, $2::jsonb)", [client.acme, payload(58)]);
    const orphans = await admin(
      `select a.id from practice_audits a
        where not coalesce((select granted from consent_records r where r.practice_client_id = a.client_id and r.kind = 'accountant_data_sharing'
                             and r.recorded_at <= a.created_at order by r.recorded_at desc, r.id desc limit 1), false)`
    );
    expect(orphans).toEqual([]);
  });
});

describe("joining and referred revenue", () => {
  it("only a business can accept, and only after the client has agreed", async () => {
    await expect(as(SUP, "select public.claim_practice_invite($1, $2)", [T.c1b, org.sup])).rejects.toThrow(/Only the business itself/);
    await expect(as(CUST, "select public.claim_practice_invite($1, $2)", [T.c1b, org.p1])).rejects.toThrow(/Only the business itself/);
  });

  it("the client joins: credited to the practice, with their health check and the consent it ran under", async () => {
    await as(ACC, "select public.practice_send_results($1, $2)", [client.acme, h(T.c1b)]);
    org.client = await signUp(CLIENT, "jo@acme.test", { business_name: "Acme Trading" });
    expect(await one(as(CLIENT, "select public.claim_practice_invite($1, $2) as r", [T.c1b, org.client]))).toEqual({ r: { moved: true, practice: "Ledger & Co" } });
    expect(await as(CLIENT, "select overall from health_checks")).toEqual([{ overall: 58 }]);
    expect((await as(CLIENT, "select title from health_findings order by title")).map((r) => r.title)).toEqual(["Accounts due soon", "No website"]);
    const consent = await one<{ kind: string; granted: boolean; wording: string }>(as(CLIENT, "select kind, granted, wording from consent_records where org_id = $1", [org.client]));
    expect(consent).toMatchObject({ kind: "gdpr_audit", granted: true });
    expect(consent.wording).toMatch(/^Carried over from the consent you gave on \d{1,2} [A-Z][a-z]{2} \d{4} through your accountant's invitation/);
    expect(await one(as(ACC, "select joined_at is not null as joined from practice_clients where id = $1", [client.acme]))).toEqual({ joined: true });
  });

  it("the link can't be used by another business afterwards", async () => {
    await expect(as(CUST, "select public.claim_practice_invite($1, $2)", [T.c1b, org.cust])).rejects.toThrow(/already been used/);
  });

  it("credits the customer price of jobs after joining, in progress and completed, to that practice only", async () => {
    const job = (orgId: string, status: string, price: number | null, awardedAgo: string | null) =>
      admin(
        `insert into procurement_requests (org_id, title, category, need, scope, status, awarded_price, awarded_at)
         values ($1, 'Job', 'SEO', 'n', '{}'::jsonb, $2::request_status, $3, case when $4::text is null then null else now() - $4::interval end)`,
        [orgId, status, price, awardedAgo]
      );
    await job(org.client, "underway", 1650, "0 seconds");
    await job(org.client, "completed", 345.5, "0 seconds");
    await job(org.client, "cancelled", 900, "0 seconds");
    await job(org.client, "quotes", null, null);
    await job(org.client, "underway", 400, "2 days"); // before they joined
    await job(org.cust, "completed", 5000, "0 seconds"); // not referred
    await admin("update practice_clients set joined_at = now() - interval '1 day' where id = $1", [client.acme]);
    const mine = await as(ACC, "select client_id, in_progress::float as in_progress, completed::float as completed, jobs from public.practice_referrals($1)", [org.p1]);
    expect(mine).toEqual([{ client_id: client.acme, in_progress: 1650, completed: 345.5, jobs: 2 }]);
    expect(await as(ACC2, "select * from public.practice_referrals($1)", [org.p2])).toEqual([]);
    await expect(as(ACC2, "select * from public.practice_referrals($1)", [org.p1])).rejects.toThrow(/Practice members only/);
    await expect(as(ACC, "select * from public.practice_referrals()")).rejects.toThrow(/Staff only/);
    expect((await as(STAFF, "select practice_id from public.practice_referrals()")).map((r) => r.practice_id)).toEqual([org.p1]);
  });

  it("the practice never reads the client's jobs, quotes or prices directly", async () => {
    expect(await as(ACC, "select 1 from procurement_requests")).toEqual([]);
    expect(await as(ACC, "select 1 from quotes")).toEqual([]);
    expect(await as(ACC, "select 1 from job_pricing")).toEqual([]);
    expect(await as(ACC, "select 1 from markup_rules")).toEqual([]);
    expect(await as(ACC, "select 1 from health_checks")).toEqual([]);
  });

  it("customers still can't read supplier prices or the markup", async () => {
    expect(await as(CLIENT, "select 1 from job_pricing")).toEqual([]);
    expect(await as(CLIENT, "select 1 from quote_pricing")).toEqual([]);
    expect(await as(CLIENT, "select 1 from markup_rules")).toEqual([]);
  });

  it("if the client withdraws, the practice stops seeing their figures; staff still do", async () => {
    await as("anon", "select public.invite_consent($1, false, 'w', 'practice-sharing-v1')", [T.c1b]);
    expect(await as(ACC, "select * from public.practice_referrals($1)", [org.p1])).toEqual([]);
    expect((await as(STAFF, "select client_id from public.practice_referrals($1)", [org.p1])).map((r) => r.client_id)).toEqual([client.acme]);
    // Their own business keeps its health check: it's theirs now.
    expect(await as(CLIENT, "select count(*)::int as n from health_checks")).toEqual([{ n: 1 }]);
  });
});

describe("the daily clean-up", () => {
  it("keeps client consents", async () => {
    await admin("update consent_records set recorded_at = now() - interval '400 days' where practice_client_id is not null");
    await admin("select public.audit_cleanup()");
    expect((await admin<{ n: number }>("select count(*)::int as n from consent_records where practice_client_id is not null"))[0].n).toBeGreaterThan(0);
  });
});
