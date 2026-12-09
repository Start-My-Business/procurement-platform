// Phase 2 security and flow tests: supplier compliance.
// What matters most: an unverified, expired, under-insured or suspended supplier can't receive
// RFQs or new work; staff can take a new supplier from sign-up to the matching pool; customers
// never see compliance records. Tests in this file run in order and build on each other.
import { beforeAll, describe, expect, it } from "vitest";
import { CATEGORY_RULES, REQUIREMENTS, UNIVERSAL_RULES } from "../../src/lib/compliance/requirements";
import { createDb, DENIED, type Db, type Row } from "./harness";

const CUST = "00000000-0000-4000-8000-0000000000d1";
const NEWSUP = "00000000-0000-4000-8000-0000000000d2";
const OTHERSUP = "00000000-0000-4000-8000-0000000000d3";
const INVITED = "00000000-0000-4000-8000-0000000000d4";
const STAFF = "00000000-0000-4000-8000-0000000000d5";

let as: Db["as"];
let admin: Db["admin"];
let signUp: Db["signUp"];
const org: Record<string, string> = {};
const sup: Record<string, string> = {};
const ids: Record<string, string> = {};

const one = async <T extends Row = Row>(p: Promise<T[]>) => (await p)[0];
const CODE = `insert into code_acceptances (supplier_id, version, wording, legal_name, address, signatory_name, signatory_title, signature)
              values ($1, $2, 'I accept', 'New Supplier Ltd', '1 High St', 'Sam Smith', 'Director', 'Sam Smith') returning id`;
const upload = (who: string, supplierId: string, requirement: string, extra: Row = {}) =>
  one(
    as<{ id: string; status: string }>(
      who,
      `insert into compliance_documents (supplier_id, requirement, file_path, file_name, value, cover, expires_on, status)
       values ($1, $2, $3, $4, $5, $6, $7, coalesce($8, 'pending')::doc_status) returning id, status`,
      [supplierId, requirement, extra.file_path ?? null, extra.file_name ?? null, extra.value ?? "SAMPLE", extra.cover ?? null, extra.expires_on ?? null, extra.status ?? null]
    )
  );
const verify = (docId: string, expires: string | null = null, cover: number | null = null) =>
  as(STAFF, "select public.review_document($1, true, $2, $3)", [docId, expires, cover]);
const rfq = (category: string, invite: string[]) =>
  JSON.stringify({
    title: "Logo", category, need: "A logo", scope: { summary: "Logo", deliverables: ["Logo files"], acceptance: [], assumptions: [], questions: [] },
    quoteDeadline: "2099-01-01", invites: invite.map((supplierId) => ({ supplierId, fit: 80, reason: "Test" })),
  });
const eligible = async (id: string, cat = "Logo design") => (await one(admin<{ e: boolean }>("select public.supplier_eligible($1, $2) as e", [id, cat]))).e;

beforeAll(async () => {
  ({ as, admin, signUp } = await createDb());
  org.cust = await signUp(CUST, "cust@example.test", { business_name: "Alpha Cafe" });
  org.newsup = await signUp(NEWSUP, "new@example.test", { account_type: "supplier", business_name: "New Supplier Ltd", categories: ["Logo design"] });
  org.othersup = await signUp(OTHERSUP, "other@example.test", { account_type: "supplier", business_name: "Other Ltd", categories: ["SEO"] });
  await signUp(STAFF, "staff@example.test", {});
  await admin("insert into memberships (org_id, user_id, role) select id, $1, 'member' from organizations where type = 'smb'", [STAFF]);
  for (const k of ["newsup", "othersup"]) sup[k] = (await one(admin<{ id: string }>("select id from suppliers where org_id = $1", [org[k]]))).id;
  sup.brightside = (await one(admin<{ id: string }>("select id from suppliers where name = 'Brightside Studio'"))).id;
  sup.northbook = (await one(admin<{ id: string }>("select id from suppliers where name = 'Northbook Bookkeeping'"))).id;
}, 60_000);

describe("compliance rules", () => {
  it("in the database match src/lib/compliance/requirements.ts", async () => {
    const rows = await admin<{ category: string; requirement: string; kind: string; required: boolean; min_cover: string | null; tier: string; placeholder: boolean }>(
      "select category, requirement, kind, required, min_cover, tier, placeholder from compliance_rules order by category, requirement"
    );
    const expected = [
      ...UNIVERSAL_RULES.map((r) => ({ category: "*", requirement: r.id, kind: REQUIREMENTS[r.id].kind, required: r.required, min_cover: r.minCover, tier: "standard", placeholder: false })),
      ...Object.entries(CATEGORY_RULES).flatMap(([category, c]) =>
        c.items.map((r) => ({ category, requirement: r.id, kind: REQUIREMENTS[r.id].kind, required: r.required, min_cover: r.minCover, tier: c.tier, placeholder: Boolean(c.placeholder) }))
      ),
    ];
    const norm = (x: { category: string; requirement: string; min_cover: string | number | null }) => ({ ...x, min_cover: x.min_cover == null ? null : Number(x.min_cover) });
    const key = (x: { category: string; requirement: string }) => `${x.category}|${x.requirement}`;
    expect(rows.map(norm).sort((a, b) => key(a).localeCompare(key(b)))).toEqual(expected.map(norm).sort((a, b) => key(a).localeCompare(key(b))));
  });

  it("the seeded sample panel is matchable, except the supplier whose insurance has expired", async () => {
    expect(await eligible(sup.brightside)).toBe(true);
    expect(await eligible(sup.northbook, "Bookkeeping & accounting")).toBe(false);
    const names = (await as(CUST, "select s.name from matchable_suppliers() m join suppliers s on s.id = m.supplier_id where cardinality(m.categories) > 0")).map((r) => r.name);
    expect(names).toContain("Brightside Studio");
    expect(names).not.toContain("Northbook Bookkeeping");
  });
});

describe("a new supplier's documents", () => {
  it("start with an empty checklist, a contact email and no tier", async () => {
    expect(await as(NEWSUP, "select contact_email, invited_at from supplier_private")).toEqual([{ contact_email: "new@example.test", invited_at: null }]);
    expect(await one(as(NEWSUP, "select approved, tier from suppliers"))).toEqual({ approved: false, tier: null });
    expect(await as(NEWSUP, "select * from compliance_documents")).toHaveLength(0);
  });

  it("can be uploaded by the supplier, always as pending, and only for themselves", async () => {
    const pi = await upload(NEWSUP, sup.newsup, "pi", { file_path: `${org.newsup}/compliance/pi.pdf`, file_name: "pi.pdf", value: null, cover: 250000, expires_on: "2099-01-01" });
    ids.pi = pi.id;
    expect(pi.status).toBe("pending");
    await expect(upload(NEWSUP, sup.newsup, "gdpr_policy", { status: "verified" })).rejects.toThrow(DENIED);
    await expect(upload(NEWSUP, sup.othersup, "gdpr_policy")).rejects.toThrow(DENIED);
    await expect(upload(NEWSUP, sup.newsup, "gdpr_policy", { file_path: `${org.othersup}/compliance/x.pdf`, file_name: "x.pdf" })).rejects.toThrow(DENIED);
    await expect(upload(CUST, sup.newsup, "gdpr_policy")).rejects.toThrow(DENIED);
  });

  it("can't be edited, verified or deleted by the supplier", async () => {
    expect(await as(NEWSUP, "update compliance_documents set status = 'verified' where id = $1 returning id", [ids.pi]).catch(() => [])).toHaveLength(0);
    await expect(as(NEWSUP, "delete from compliance_documents where id = $1", [ids.pi])).rejects.toThrow(DENIED);
    await expect(as(NEWSUP, "select public.review_document($1, true, '2099-01-01', 250000)", [ids.pi])).rejects.toThrow(/staff only/i);
  });

  it("are never readable by customers or other suppliers", async () => {
    for (const t of ["compliance_documents", "code_acceptances", "supplier_private", "supplier_notes", "compliance_reminders"]) {
      expect(await as(CUST, `select * from ${t}`), t).toHaveLength(0);
    }
    expect(await as(OTHERSUP, "select * from compliance_documents where supplier_id = $1", [sup.newsup])).toHaveLength(0);
    expect(await as(CUST, "select * from event_log where entity_type = 'compliance_documents'")).toHaveLength(0);
    // The supplier sees their own upload in their log.
    expect((await as(NEWSUP, "select * from event_log where entity_type = 'compliance_documents'")).length).toBeGreaterThan(0);
  });

  it("files can't be read by customers, or removed once a document points at them", async () => {
    const path = `${org.newsup}/compliance/pi.pdf`;
    await admin("insert into storage.objects (bucket_id, name, owner) values ('compliance-docs', $1, $2)", [path, NEWSUP]);
    expect(await as(CUST, "select name from storage.objects where bucket_id = 'compliance-docs'")).toHaveLength(0);
    expect(await as(STAFF, "select name from storage.objects where bucket_id = 'compliance-docs'")).toEqual([{ name: path }]);
    expect(await as(NEWSUP, "delete from storage.objects where name = $1 returning name", [path])).toHaveLength(0);
    expect(await as(NEWSUP, "update storage.objects set name = name || 'x' where name = $1 returning name", [path])).toHaveLength(0);
  });

  it("services can be changed by the supplier while applying", async () => {
    await as(NEWSUP, "select public.set_my_services($1)", [["Logo design", "Content writing"]]);
    await expect(as(NEWSUP, "select public.set_my_services($1)", [["Not a service"]])).rejects.toThrow(/from the list/);
    await as(NEWSUP, "select public.set_my_services($1)", [["Logo design"]]);
    expect((await one(as(NEWSUP, "select categories from suppliers"))).categories).toEqual(["Logo design"]);
  });
});

describe("staff take the supplier from sign-up to the matching pool", () => {
  it("can't approve before the documents are verified, the Code accepted and a tier set", async () => {
    await expect(as(STAFF, "update suppliers set approved = true where id = $1", [sup.newsup])).rejects.toThrow(/tier/);
    await expect(as(STAFF, "update suppliers set tier = 'standard', approved = true where id = $1", [sup.newsup])).rejects.toThrow(/verified/);
  });

  it("reject with a reason, which the supplier sees; the supplier uploads again", async () => {
    const gdpr = await upload(NEWSUP, sup.newsup, "gdpr_policy", { value: "policy" });
    await expect(as(STAFF, "select public.review_document($1, false, null, null, '  ')", [gdpr.id])).rejects.toThrow(/reason/);
    await as(STAFF, "select public.review_document($1, false, null, null, 'This is a draft. Upload the signed policy.')", [gdpr.id]);
    expect(await one(as(NEWSUP, "select status, reject_reason from compliance_documents where id = $1", [gdpr.id]))).toEqual({
      status: "rejected", reject_reason: "This is a draft. Upload the signed policy.",
    });
    await expect(verify(gdpr.id)).rejects.toThrow(/already been reviewed/);
    ids.gdpr = (await upload(NEWSUP, sup.newsup, "gdpr_policy", { value: "signed policy" })).id;
  });

  it("a new upload replaces an earlier one still waiting for review", async () => {
    const first = await upload(NEWSUP, sup.newsup, "modern_slavery", { value: "draft statement" });
    const second = await upload(NEWSUP, sup.newsup, "modern_slavery", { value: "final statement" });
    const rows = await as(NEWSUP, "select id, status, reject_reason from compliance_documents where requirement = 'modern_slavery' and supplier_id = $1", [sup.newsup]);
    expect(rows.find((r) => r.id === first.id)).toMatchObject({ status: "rejected", reject_reason: "Replaced by a newer upload" });
    expect(rows.find((r) => r.id === second.id)).toMatchObject({ status: "pending" });
    // Other suppliers' and other requirements' pending uploads are untouched.
    expect(await one(as(NEWSUP, "select status from compliance_documents where id = $1", [ids.gdpr]))).toEqual({ status: "pending" });
  });

  it("verify insurance only with the expiry and cover from the certificate", async () => {
    const ico = await upload(NEWSUP, sup.newsup, "ico_reg", { value: "ZA123456" });
    await verify(ico.id);
    await verify(ids.gdpr);
    expect((await one(as(NEWSUP, "select last_reviewed_on from supplier_private"))).last_reviewed_on).not.toBeNull();
    const noExpiry = await upload(NEWSUP, sup.newsup, "pl", { value: "certificate" });
    await expect(verify(noExpiry.id)).rejects.toThrow(/expiry date and cover/);
    await verify(ids.pi);
  });

  it("the Code of Conduct can only be accepted in its current version, by the supplier", async () => {
    await expect(as(NEWSUP, CODE, [sup.newsup, "0.9"])).rejects.toThrow(DENIED);
    await expect(as(OTHERSUP, CODE, [sup.newsup, "1.0"])).rejects.toThrow(DENIED);
    await as(NEWSUP, CODE, [sup.newsup, "1.0"]);
  });

  it("approve with a tier; the supplier is in the matching pool and can't change services", async () => {
    expect(await eligible(sup.newsup)).toBe(false);
    await as(STAFF, "update suppliers set tier = 'standard', approved = true where id = $1", [sup.newsup]);
    expect(await eligible(sup.newsup)).toBe(true);
    expect((await one(as(NEWSUP, "select public.my_matchable_categories() as m"))).m).toEqual(["Logo design"]);
    await expect(as(NEWSUP, "select public.set_my_services($1)", [["SEO"]])).rejects.toThrow(/ask SMB/);
    // Customers see it as approved and matchable.
    const m = await one(as<{ categories: string[] }>(CUST, "select categories from matchable_suppliers() where supplier_id = $1", [sup.newsup]));
    expect(m.categories).toEqual(["Logo design"]);
    // Suppliers can't use the customer list.
    expect(await as(NEWSUP, "select * from matchable_suppliers()")).toHaveLength(0);
  });

  it("customers can invite it, and it can quote", async () => {
    ids.req = (await one(as<{ id: string }>(CUST, "select public.create_rfq($1, $2) as id", [org.cust, rfq("Logo design", [sup.newsup])]))).id;
    await as(NEWSUP, "select public.submit_quote($1, 500, '2099-01-02', '2099-01-20')", [ids.req]);
  });

  it("but not for a service it doesn't offer", async () => {
    await expect(as(CUST, "select public.create_rfq($1, $2)", [org.cust, rfq("SEO", [sup.newsup])])).rejects.toThrow(/approved/);
  });

  it("the other, unapproved supplier can't be invited at all", async () => {
    await expect(as(CUST, "select public.create_rfq($1, $2)", [org.cust, rfq("SEO", [sup.othersup])])).rejects.toThrow(/approved/);
  });
});

describe("expired, under-insured or suspended suppliers can't receive new work", () => {
  it("an expired certificate stops RFQs, quotes, award and package orders, from the day after expiry", async () => {
    await as(NEWSUP, `insert into standard_packages (supplier_id, category, name, deliverables, acceptance, turnaround_days, supplier_price)
                      values ($1, 'Logo design', 'Quick logo', '{"Logo"}', '{"Files"}', 5, 300)`, [sup.newsup]);
    ids.pkg = (await one(admin<{ id: string }>("select id from standard_packages where name = 'Quick logo'"))).id;
    expect((await as(CUST, "select name from package_offers('Logo design')")).map((r) => r.name)).toContain("Quick logo");

    await admin("update compliance_documents set expires_on = current_date where id = $1", [ids.pi]);
    expect(await eligible(sup.newsup)).toBe(true); // still valid on the day
    await admin("update compliance_documents set expires_on = current_date - 1 where id = $1", [ids.pi]);
    expect(await eligible(sup.newsup)).toBe(false);

    await expect(as(CUST, "select public.create_rfq($1, $2)", [org.cust, rfq("Logo design", [sup.newsup])])).rejects.toThrow(/approved/);
    await expect(as(NEWSUP, "select public.submit_quote($1, 450, '2099-01-02', '2099-01-20')", [ids.req])).rejects.toThrow(/compliance documents/);
    await expect(as(CUST, "select public.award_request($1, $2)", [ids.req, sup.newsup])).rejects.toThrow(/can’t take on new work/);
    expect((await as(CUST, "select name from package_offers('Logo design')")).map((r) => r.name)).not.toContain("Quick logo");
    await expect(as(CUST, "select public.order_package($1, $2, true, true)", [org.cust, ids.pkg])).rejects.toThrow(/can’t take on new work/);
    const m = await one(as<{ categories: string[] }>(CUST, "select categories from matchable_suppliers() where supplier_id = $1", [sup.newsup]));
    expect(m.categories).toEqual([]);
  });

  it("a renewed certificate, once verified, lets it back in; a pending one doesn't", async () => {
    const renewal = await upload(NEWSUP, sup.newsup, "pi", { value: "renewal", cover: 250000, expires_on: "2099-06-30" });
    expect(await eligible(sup.newsup)).toBe(false);
    await verify(renewal.id);
    expect(await eligible(sup.newsup)).toBe(true);
    ids.pi = renewal.id;
  });

  it("cover below the minimum for the service doesn't count", async () => {
    await admin("update compliance_documents set cover = 100000 where id = $1", [ids.pi]);
    expect(await eligible(sup.newsup)).toBe(false);
    await admin("update compliance_documents set cover = 250000 where id = $1", [ids.pi]);
    expect(await eligible(sup.newsup)).toBe(true);
  });

  it("staff can suspend and reinstate; suspension blocks award, and the reason stays private", async () => {
    await as(STAFF, "update suppliers set suspended_at = now() where id = $1", [sup.newsup]);
    await as(STAFF, "update supplier_private set suspended_reason = 'Complaint under review' where supplier_id = $1", [sup.newsup]);
    expect(await eligible(sup.newsup)).toBe(false);
    await expect(as(CUST, "select public.award_request($1, $2)", [ids.req, sup.newsup])).rejects.toThrow(/can’t take on new work/);
    expect(await as(CUST, "select * from supplier_private")).toHaveLength(0);
    await as(STAFF, "update suppliers set suspended_at = null where id = $1", [sup.newsup]);
    expect(await eligible(sup.newsup)).toBe(true);
    await as(CUST, "select public.award_request($1, $2)", [ids.req, sup.newsup]);
  });

  it("work already underway carries on when a document later expires", async () => {
    await admin("update compliance_documents set expires_on = current_date - 1 where requirement = 'pi' and supplier_id = $1", [sup.newsup]);
    const [m] = await admin<{ id: string }>("select id from milestones where request_id = $1", [ids.req]);
    await as(NEWSUP, "select public.submit_milestone($1, 'Done')", [m.id]);
    await as(CUST, "select public.accept_milestone($1)", [m.id]);
  });

  it("suppliers can't suspend, reinstate or approve themselves", async () => {
    expect(await as(NEWSUP, "update suppliers set suspended_at = null, tier = 'critical' returning id")).toHaveLength(0);
    expect(await as(NEWSUP, "update supplier_private set suspended_reason = null returning supplier_id")).toHaveLength(0);
  });
});

describe("notes and reminders", () => {
  it("notes are staff-only", async () => {
    await as(STAFF, "insert into supplier_notes (supplier_id, body) values ($1, 'Called about renewal')", [sup.newsup]);
    expect(await as(NEWSUP, "select * from supplier_notes")).toHaveLength(0);
    await expect(as(NEWSUP, "insert into supplier_notes (supplier_id, body) values ($1, 'x')", [sup.newsup])).rejects.toThrow(DENIED);
  });

  it("each reminder stage is recorded once, by staff; the supplier can see their own", async () => {
    await as(STAFF, "insert into compliance_reminders (document_id, stage) values ($1, '14')", [ids.pi]);
    await expect(as(STAFF, "insert into compliance_reminders (document_id, stage) values ($1, '14')", [ids.pi])).rejects.toThrow(/duplicate|unique/);
    await expect(as(NEWSUP, "insert into compliance_reminders (document_id, stage) values ($1, '30')", [ids.pi])).rejects.toThrow(DENIED);
    expect(await as(NEWSUP, "select stage from compliance_reminders")).toEqual([{ stage: "14" }]);
    expect(await as(OTHERSUP, "select stage from compliance_reminders")).toHaveLength(0);
  });
});

describe("suppliers added by staff", () => {
  it("are linked to the account when the invited email signs up as a supplier", async () => {
    const [s] = await as<{ id: string }>(STAFF, "insert into suppliers (name, categories) values ('Invited Ltd', '{\"SEO\"}') returning id");
    await as(STAFF, "update supplier_private set contact_email = 'invited@example.test', invited_at = now() where supplier_id = $1", [s.id]);
    expect((await one(as(STAFF, "select approved from suppliers where id = $1", [s.id]))).approved).toBe(false);
    const newOrg = await signUp(INVITED, "Invited@Example.test", { account_type: "supplier", business_name: "Some Other Name", categories: ["Logo design"] });
    expect(await as(INVITED, "select id, name, categories from suppliers")).toEqual([{ id: s.id, name: "Invited Ltd", categories: ["SEO"] }]);
    expect((await one(admin("select name from organizations where id = $1", [newOrg]))).name).toBe("Invited Ltd");
    expect(await admin("select 1 from suppliers where name = 'Some Other Name'")).toHaveLength(0);
  });

  it("can't be approved straight in without documents", async () => {
    await expect(as(STAFF, "insert into suppliers (name, categories, tier, approved) values ('Shortcut Ltd', '{\"SEO\"}', 'standard', true)")).rejects.toThrow(/verified/);
  });
});
