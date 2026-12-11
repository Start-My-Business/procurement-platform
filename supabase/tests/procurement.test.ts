// Phase 1 security and flow tests: procurement end to end, as each role.
// The rule that matters most: a customer can never read a supplier price or the markup.
// Tests in this file run in order and build on each other (one request moves through the flow).
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, DENIED, type Db, type Row } from "./harness";

const CUST = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000a2";
const SUP1 = "00000000-0000-4000-8000-0000000000b1";
const SUP2 = "00000000-0000-4000-8000-0000000000b2";
const PENDING = "00000000-0000-4000-8000-0000000000b3";
const STAFF = "00000000-0000-4000-8000-0000000000c1";

let as: Db["as"];
let admin: Db["admin"];
const org: Record<string, string> = {};
const sup: Record<string, string> = {};
const ids: Record<string, string> = {};

const one = async <T extends Row = Row>(p: Promise<T[]>) => (await p)[0];
const SUPPLIER_PRICE_TABLES = ["quote_pricing", "job_pricing", "change_request_pricing", "markup_rules", "standard_packages"];

beforeAll(async () => {
  let signUp: Db["signUp"];
  let approveSupplier: Db["approveSupplier"];
  ({ as, admin, signUp, approveSupplier } = await createDb());
  org.cust = await signUp(CUST, "cust@example.test", { business_name: "Alpha Cafe", business_stage: "trading" });
  org.other = await signUp(OTHER, "other@example.test", { business_name: "Beta Florist" });
  org.sup1 = await signUp(SUP1, "s1@example.test", { account_type: "supplier", business_name: "Gamma Design", categories: ["Logo design", "Legal assistance & contracts"] });
  org.sup2 = await signUp(SUP2, "s2@example.test", { account_type: "supplier", business_name: "Delta Studio", categories: ["Logo design"] });
  org.pending = await signUp(PENDING, "s3@example.test", { account_type: "supplier", business_name: "Pending Ltd", categories: ["Logo design"] });
  await signUp(STAFF, "staff@example.test", {});
  await admin("insert into memberships (org_id, user_id, role) select id, $1, 'member' from organizations where type = 'smb'", [STAFF]);
  for (const k of ["sup1", "sup2", "pending"]) sup[k] = (await one(admin<{ id: string }>("select id from suppliers where org_id = $1", [org[k]]))).id;
  await approveSupplier(sup.sup1);
  await approveSupplier(sup.sup2);
}, 60_000);

describe("markup", () => {
  it("starts at the 30% default (B1) and only staff can change it", async () => {
    const [r] = await as(STAFF, "select percent::float as p, is_placeholder from markup_rules where supplier_id is null and category is null");
    expect(r).toEqual({ p: 30, is_placeholder: false });
    await expect(as(SUP1, "update markup_rules set percent = 0")).resolves.toHaveLength(0);
    expect(await as(SUP1, "update markup_rules set percent = 0 returning id")).toHaveLength(0);
    await expect(as(SUP1, "insert into markup_rules (supplier_id, percent) values ($1, 1)", [sup.sup1])).rejects.toThrow(DENIED);
  });

  it("is never readable by customers, directly or through a function", async () => {
    expect(await as(CUST, "select * from markup_rules")).toHaveLength(0);
    await expect(as(CUST, "select public.markup_for($1, 'Logo design')", [sup.sup1])).rejects.toThrow(DENIED);
  });

  it("is shown to the supplier it applies to, and staff can set one for them", async () => {
    await as(STAFF, "insert into markup_rules (supplier_id, percent) values ($1, 20)", [sup.sup2]);
    expect((await as(SUP2, "select percent::float as p from markup_rules order by p")).map((r) => r.p)).toEqual([20, 30]);
    expect((await as(SUP1, "select percent::float as p from markup_rules")).map((r) => r.p)).toEqual([30]);
  });
});

describe("standard packages", () => {
  it("seeded samples are all shown with a sample price, then cleared for these tests", async () => {
    const seeded = await as(CUST, "select name, sample from package_offers()");
    expect(seeded.length).toBeGreaterThanOrEqual(3);
    expect(seeded.every((p) => p.sample)).toBe(true);
    await admin("delete from standard_packages");
  });

  it("are created by suppliers, unconfirmed, and can't be confirmed by them", async () => {
    const [p] = await as<{ id: string; price_confirmed: boolean }>(
      SUP1,
      `insert into standard_packages (supplier_id, category, name, deliverables, acceptance, turnaround_days, supplier_price, price_confirmed)
       values ($1, 'Logo design', 'Starter logo', '{"Three concepts","Final files"}', '{"SVG and PNG supplied"}', 7, 400, true)
       returning id, price_confirmed`,
      [sup.sup1]
    );
    ids.pkg = p.id;
    expect(p.price_confirmed).toBe(false);
    expect(await as(SUP1, "update standard_packages set price_confirmed = true where id = $1 returning price_confirmed", [ids.pkg])).toEqual([
      { price_confirmed: false },
    ]);
  });

  it("can't be created or changed for another supplier", async () => {
    await expect(
      as(SUP2, "insert into standard_packages (supplier_id, category, name, deliverables, turnaround_days, supplier_price) values ($1, 'Logo design', 'x', '{a}', 1, 1)", [sup.sup1])
    ).rejects.toThrow(DENIED);
    expect(await as(SUP2, "update standard_packages set supplier_price = 1 where id = $1 returning id", [ids.pkg])).toHaveLength(0);
    expect(await as(SUP2, "select * from standard_packages")).toHaveLength(0);
  });

  it("are shown to customers at the customer price, labelled as a sample price, never with the supplier price", async () => {
    expect(await as(CUST, "select * from standard_packages")).toHaveLength(0);
    const offers = await as(CUST, "select * from package_offers('Logo design')");
    expect(offers).toHaveLength(1);
    expect(Number(offers[0].customer_price)).toBe(520);
    expect(offers[0].sample).toBe(true);
    expect(offers[0].supplier_name).toBe("Gamma Design");
    expect(Object.keys(offers[0])).not.toContain("supplier_price");
    expect(await as(SUP1, "select * from package_offers()")).toHaveLength(0);
  });

  it("lose the sample label when staff confirm the price, and get it back if the supplier changes it", async () => {
    const [c] = await as(STAFF, "update standard_packages set price_confirmed = true where id = $1 returning price_confirmed, price_confirmed_by", [ids.pkg]);
    expect(c).toEqual({ price_confirmed: true, price_confirmed_by: STAFF });
    expect((await one(as(CUST, "select sample from package_offers()"))).sample).toBe(false);
    await as(SUP1, "update standard_packages set supplier_price = 420 where id = $1", [ids.pkg]);
    expect(await one(as(SUP1, "select price_confirmed from standard_packages where id = $1", [ids.pkg]))).toEqual({ price_confirmed: false });
    await as(STAFF, "update standard_packages set price_confirmed = true where id = $1", [ids.pkg]);
  });

  it("from a pending supplier are never offered", async () => {
    await as(PENDING, "insert into standard_packages (supplier_id, category, name, deliverables, turnaround_days, supplier_price) values ($1, 'Logo design', 'Hidden', '{a}', 1, 10)", [sup.pending]);
    expect((await as(CUST, "select name from package_offers()")).map((r) => r.name)).toEqual(["Starter logo"]);
  });
});

describe("terms of business", () => {
  it("are added by the supplier as new versions that can't be edited or deleted", async () => {
    await as(SUP1, "insert into supplier_terms (supplier_id, kind, version, body) values ($1, 'terms', '1.0', 'Payment within 30 days.')", [sup.sup1]);
    await as(SUP1, "insert into supplier_terms (supplier_id, kind, version, body) values ($1, 'engagement_letter', '2.1', 'We act for you on…')", [sup.sup1]);
    await expect(as(SUP1, "update supplier_terms set body = 'changed'")).rejects.toThrow(DENIED);
    await expect(as(SUP1, "delete from supplier_terms")).rejects.toThrow(DENIED);
  });

  it("can't be added for another supplier, or point at another organisation's file", async () => {
    await expect(as(SUP2, "insert into supplier_terms (supplier_id, kind, version, body) values ($1, 'terms', '9', 'x')", [sup.sup1])).rejects.toThrow(DENIED);
    await expect(
      as(SUP2, "insert into supplier_terms (supplier_id, kind, version, file_path) values ($1, 'terms', '1', $2)", [sup.sup2, `${org.sup1}/terms.pdf`])
    ).rejects.toThrow(DENIED);
  });

  it("as PDFs can be read by customers but never replaced or removed", async () => {
    const path = `${org.sup2}/terms/v1.pdf`;
    await as(SUP2, "insert into storage.objects (bucket_id, name) values ('contracts', $1)", [path]);
    await as(SUP2, "insert into supplier_terms (supplier_id, kind, version, file_path, file_name) values ($1, 'terms', '1', $2, 'terms.pdf')", [sup.sup2, path]);
    expect(await as(CUST, "select name from storage.objects where name = $1", [path])).toHaveLength(1);
    expect(await as(SUP2, "delete from storage.objects where name = $1 returning name", [path])).toHaveLength(0);
    expect(await as(SUP2, "update storage.objects set owner = null where name = $1 returning name", [path])).toHaveLength(0);
  });
});

describe("Path A: ordering a standard package", () => {
  it("needs the supplier's terms accepted when they have some", async () => {
    await expect(as(CUST, "select public.order_package($1, $2)", [org.cust, ids.pkg])).rejects.toThrow(/accept the supplier's terms/);
  });

  it("is direct award at the customer price, with milestones from the package", async () => {
    const [{ id }] = await as<{ id: string }>(CUST, "select public.order_package($1, $2, true, false) as id", [org.cust, ids.pkg]);
    ids.order = id;
    const r = await one(as(CUST, "select status, scope_type, awarded_price::float as price, baseline_price::float as base, finish_date - start_date as days from procurement_requests where id = $1", [id]));
    expect(r).toEqual({ status: "underway", scope_type: "standard", price: 546, base: 546, days: 7 });
    expect(await as(CUST, "select label from milestones where request_id = $1 order by position", [id])).toEqual([{ label: "Three concepts" }, { label: "Final files" }]);
    const acc = await one(as(CUST, "select wording from request_terms_acceptances where request_id = $1", [id]));
    expect(acc.wording).toBe("I confirm I have read and accept the supplier's terms of business (v1.0)");
  });

  it("can't be placed for another business", async () => {
    await expect(as(OTHER, "select public.order_package($1, $2, true, true)", [org.cust, ids.pkg])).rejects.toThrow(/Only customers/);
    await expect(as(SUP1, "select public.order_package($1, $2, true, true)", [org.sup1, ids.pkg])).rejects.toThrow(/Only customers/);
  });

  it("gives the supplier the job in supplier prices, and the customer never sees them", async () => {
    const work = await as<{ w: Row }>(SUP1, "select w from supplier_work() w");
    const job = work.find((x) => x.w.id === ids.order)!.w.job as Row;
    expect(job).toMatchObject({ customerName: "Alpha Cafe", supplierPrice: 420, customerPrice: 546, markupPct: 30 });
    expect(await as(CUST, "select * from job_pricing")).toHaveLength(0);
  });
});

describe("Paths B and C: requests for quotes", () => {
  const rfq = (invites: string[], extra: object = {}) =>
    JSON.stringify({
      title: "Logo for the cafe",
      category: "Logo design",
      need: "A logo",
      budget: 900,
      neededBy: null,
      scope: { summary: "A logo", deliverables: ["Three concepts", "Final files", "Brand colours"], acceptance: ["SVG and PNG supplied"], assumptions: [], questions: [] },
      weights: { time: 25, cost: 35, quality: 25, satisfaction: 15 },
      quoteDeadline: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10),
      message: "Please quote",
      invites: invites.map((supplierId) => ({ supplierId, fit: 80, reason: "Good fit" })),
      ...extra,
    });

  it("only invite approved suppliers who cover the service", async () => {
    await expect(as(CUST, "select public.create_rfq($1, $2)", [org.cust, rfq([sup.pending])])).rejects.toThrow(/approved/);
    await expect(as(CUST, "select public.create_rfq($1, $2)", [org.cust, rfq([sup.sup1, sup.sup1])])).rejects.toThrow(/approved/);
    await expect(as(OTHER, "select public.create_rfq($1, $2)", [org.cust, rfq([sup.sup1])])).rejects.toThrow(/Only customers/);
  });

  it("start from a package (Path B) and keep it as the base for the changes", async () => {
    const [{ id }] = await as<{ id: string }>(CUST, "select public.create_rfq($1, $2) as id", [org.cust, rfq([sup.sup1, sup.sup2], { packageId: ids.pkg })]);
    ids.req = id;
    const r = await one(as(CUST, "select status, scope_type, base from procurement_requests where id = $1", [id]));
    expect(r.status).toBe("quotes");
    expect(r.scope_type).toBe("custom");
    expect(r.base).toMatchObject({ name: "Starter logo", price: 546 });
  });

  it("are seen only by the invited suppliers, without the budget", async () => {
    const work = (await as<{ w: Row }>(SUP2, "select w from supplier_work() w")).map((x) => x.w);
    const r = work.find((w) => w.id === ids.req)!;
    expect(r.status).toBe("quotes");
    expect(r.title).toBe("Logo for the cafe");
    expect(JSON.stringify(r)).not.toContain("900");
    expect(r.job).toBeNull();
    expect((await as<{ w: Row }>(PENDING, "select w from supplier_work() w"))).toHaveLength(0);
    for (const t of ["procurement_requests", "request_invites", "milestones"]) expect(await as(SUP2, `select * from ${t}`), t).toHaveLength(0);
  });

  it("can only be quoted by invited suppliers, with their terms attached", async () => {
    await expect(as(PENDING, "select public.submit_quote($1, 500, current_date, current_date + 5)", [ids.req])).rejects.toThrow(DENIED);
    await as(SUP1, "select public.submit_quote($1, 500, current_date, current_date + 10, 'Includes two rounds of changes')", [ids.req]);
    await as(SUP2, "select public.submit_quote($1, 450, current_date, current_date + 6)", [ids.req]);
    const q1 = await one(as(SUP1, "select q.terms_id is not null as terms, q.el_id is null as no_el, p.supplier_price::float as sp from quotes q join quote_pricing p on p.quote_id = q.id where q.request_id = $1", [ids.req]));
    expect(q1).toEqual({ terms: true, no_el: true, sp: 500 }); // Logo design doesn't need an engagement letter
  });

  it("show customers the customer price (with each supplier's markup) and never the supplier price", async () => {
    const quotes = await as(CUST, "select * from quotes where request_id = $1 order by customer_price", [ids.req]);
    expect(quotes.map((q) => Number(q.customer_price))).toEqual([540, 650]); // 450 + 20%, 500 + 30%
    for (const q of quotes) expect(Object.keys(q).join()).not.toMatch(/supplier_price|markup/);
    for (const t of SUPPLIER_PRICE_TABLES) expect(await as(CUST, `select * from ${t}`), t).toHaveLength(0);
  });

  it("never put a supplier price in the customer's event log", async () => {
    const events = await as(CUST, "select entity_type, before, after from event_log");
    expect(events.length).toBeGreaterThan(0);
    expect(events.map((e) => e.entity_type)).not.toContain("quote_pricing");
    const text = JSON.stringify(events);
    expect(text).not.toMatch(/supplier_price|markup_pct/);
  });

  it("don't let a supplier see another supplier's quote", async () => {
    expect(await as(SUP2, "select * from quotes where request_id = $1", [ids.req])).toHaveLength(1);
    expect((await as(SUP2, "select * from quote_pricing")).map((p) => Number(p.supplier_price))).toEqual([450]);
  });

  it("can't be awarded by another business, or without accepting the terms that came with the quote", async () => {
    await expect(as(OTHER, "select public.award_request($1, $2, true, true)", [ids.req, sup.sup1])).rejects.toThrow(DENIED);
    await expect(as(SUP1, "select public.award_request($1, $2, true, true)", [ids.req, sup.sup1])).rejects.toThrow(DENIED);
    await expect(as(CUST, "select public.award_request($1, $2)", [ids.req, sup.sup1])).rejects.toThrow(/terms of business/);
  });

  it("award one quote: baselines set, the others not selected, the job starts", async () => {
    await as(CUST, "select public.award_request($1, $2, true, false)", [ids.req, sup.sup1]);
    const r = await one(as(CUST, "select status, awarded_price::float as p, baseline_price::float as b, finish_date = baseline_finish_date as same from procurement_requests where id = $1", [ids.req]));
    expect(r).toEqual({ status: "underway", p: 650, b: 650, same: true });
    expect((await as(CUST, "select status from request_invites where request_id = $1 order by status", [ids.req])).map((i) => i.status)).toEqual(["Awarded", "Not selected"]);
    expect(await as(CUST, "select * from milestones where request_id = $1", [ids.req])).toHaveLength(3);
    await expect(as(CUST, "select public.award_request($1, $2, true, true)", [ids.req, sup.sup2])).rejects.toThrow(/not open/);
    const lost = (await as<{ w: Row }>(SUP2, "select w from supplier_work() w")).map((x) => x.w).find((w) => w.id === ids.req)!;
    expect(lost.status).toBe("not_selected");
    expect(lost.job).toBeNull();
    await expect(as(SUP2, "select public.submit_quote($1, 1, current_date, current_date)", [ids.req])).rejects.toThrow(/no longer taking quotes/);
  });

  it("need the engagement letter acknowledged for regulated services", async () => {
    const [{ id }] = await as<{ id: string }>(CUST, "select public.create_rfq($1, $2) as id", [
      org.cust,
      rfq([sup.sup1], { category: "Legal assistance & contracts", title: "Shareholder agreement" }),
    ]);
    await as(SUP1, "select public.submit_quote($1, 1200, current_date, current_date + 14)", [id]);
    expect(await one(as(CUST, "select el_id is not null as el from quotes where request_id = $1", [id]))).toEqual({ el: true });
    await expect(as(CUST, "select public.award_request($1, $2, true, false)", [id, sup.sup1])).rejects.toThrow(/engagement letter/);
    await as(CUST, "select public.award_request($1, $2, true, true)", [id, sup.sup1]);
    const acc = await one(as(CUST, "select wording from request_terms_acceptances where request_id = $1", [id]));
    expect(acc.wording).toContain("letter of engagement (v2.1)");
  });

  it("can be cancelled by the customer while taking quotes, and declined by suppliers", async () => {
    const [{ id }] = await as<{ id: string }>(CUST, "select public.create_rfq($1, $2) as id", [org.cust, rfq([sup.sup2])]);
    await as(SUP2, "select public.decline_quote($1)", [id]);
    expect(await one(as(CUST, "select status, responded_at is not null as r from request_invites where request_id = $1", [id]))).toEqual({ status: "Declined", r: true });
    await expect(as(OTHER, "select public.cancel_request($1)", [id])).rejects.toThrow(DENIED);
    await as(CUST, "select public.cancel_request($1)", [id]);
    expect(await one(as(CUST, "select status from procurement_requests where id = $1", [id]))).toEqual({ status: "cancelled" });
  });
});

describe("delivery", () => {
  const ms = async (pos: number) => (await one(as<{ id: string }>(CUST, "select id from milestones where request_id = $1 and position = $2", [ids.req, pos]))).id;

  it("milestones are marked complete by the awarded supplier only", async () => {
    await expect(as(CUST, "select public.submit_milestone($1)", [await ms(0)])).rejects.toThrow(DENIED);
    await expect(as(SUP2, "select public.submit_milestone($1)", [await ms(0)])).rejects.toThrow(DENIED);
    await expect(as(CUST, "update milestones set status = 'accepted'")).rejects.toThrow(DENIED);
    await as(SUP1, "select public.submit_milestone($1, 'Concepts uploaded to the shared folder')", [await ms(0)]);
    expect(await one(as(CUST, "select status, supplier_note from milestones where id = $1", [await ms(0)]))).toEqual({
      status: "submitted",
      supplier_note: "Concepts uploaded to the shared folder",
    });
  });

  it("are accepted or returned by the customer only", async () => {
    await expect(as(SUP1, "select public.accept_milestone($1)", [await ms(0)])).rejects.toThrow(DENIED);
    await expect(as(CUST, "select public.accept_milestone($1)", [await ms(1)])).rejects.toThrow(/hasn't marked/);
    await as(CUST, "select public.accept_milestone($1)", [await ms(0)]);
    expect(await one(as(CUST, "select status from milestones where id = $1", [await ms(0)]))).toEqual({ status: "accepted" });
  });

  it("returned as a supplier error logs a rework event and goes back to the supplier", async () => {
    await as(SUP1, "select public.submit_milestone($1)", [await ms(1)]);
    await expect(as(CUST, "select public.return_milestone($1, 'supplier_error', ' ')", [await ms(1)])).rejects.toThrow(/reason/);
    await as(CUST, "select public.return_milestone($1, 'supplier_error', 'PNG files missing')", [await ms(1)]);
    expect(await one(as(CUST, "select status from milestones where id = $1", [await ms(1)]))).toEqual({ status: "returned" });
    const job = (await as<{ w: Row }>(SUP1, "select w from supplier_work() w")).map((x) => x.w).find((w) => w.id === ids.req)!.job as Row;
    expect(job.returns).toMatchObject([{ category: "supplier_error", reason: "PNG files missing" }]);
    await as(SUP1, "select public.submit_milestone($1)", [await ms(1)]);
    await as(CUST, "select public.accept_milestone($1)", [await ms(1)]);
  });

  it("returned as a client change adds an agreed change and no rework", async () => {
    await as(SUP1, "select public.submit_milestone($1)", [await ms(2)]);
    await as(CUST, "select public.return_milestone($1, 'client_change', 'We changed our brand colours')", [await ms(2)]);
    const c = await one(as(CUST, "select raised_by, status, description from change_requests where request_id = $1", [ids.req]));
    expect(c).toEqual({ raised_by: "customer", status: "approved", description: "Client returned milestone: We changed our brand colours" });
    expect(await as(CUST, "select category from return_events where request_id = $1 order by created_at", [ids.req])).toEqual([
      { category: "supplier_error" },
      { category: "client_change" },
    ]);
  });

  it("can't be signed off until every milestone is accepted", async () => {
    await expect(as(CUST, "select public.sign_off($1, 5, 5, 5)", [ids.req])).rejects.toThrow(/Accept every milestone/);
  });
});

describe("change control", () => {
  it("a supplier's change is priced for the customer with the job's markup, and only the customer answers it", async () => {
    const [{ id }] = await as<{ id: string }>(SUP1, "select public.raise_change($1, 'Extra brand guidelines page', 600, current_date + 15) as id", [ids.req]);
    ids.chg = id;
    expect(await one(as(CUST, "select new_customer_price::float as p from change_requests where id = $1", [id]))).toEqual({ p: 780 });
    await expect(as(SUP1, "select public.respond_change($1, true)", [id])).rejects.toThrow(/other side/);
    await expect(as(OTHER, "select public.respond_change($1, true)", [id])).rejects.toThrow(DENIED);
    await expect(as(SUP1, "select public.raise_change($1, 'Another', 700)", [ids.req])).rejects.toThrow(/already have/);
  });

  it("approved: the customer price, supplier price and finish date all move", async () => {
    await as(CUST, "select public.respond_change($1, true)", [ids.chg]);
    const r = await one(as(CUST, "select awarded_price::float as p, baseline_price::float as b, finish_date - current_date as d from procurement_requests where id = $1", [ids.req]));
    expect(r).toEqual({ p: 780, b: 650, d: 15 });
    expect(await one(as(SUP1, "select supplier_price::float as sp, baseline_supplier_price::float as b from job_pricing where request_id = $1", [ids.req]))).toEqual({ sp: 600, b: 500 });
  });

  it("a customer's change is shown to the supplier in supplier prices; rejecting keeps the baselines", async () => {
    const [{ id }] = await as<{ id: string }>(CUST, "select public.raise_change($1, 'Drop the colours page', 728) as id", [ids.req]);
    const job = (await as<{ w: Row }>(SUP1, "select w from supplier_work() w")).map((x) => x.w).find((w) => w.id === ids.req)!.job as Row;
    expect((job.changes as Row[]).find((c) => c.id === id)).toMatchObject({ raisedBy: "customer", newPrice: 560, status: "pending" });
    await expect(as(CUST, "select public.respond_change($1, false)", [id])).rejects.toThrow(/other side/);
    await as(SUP1, "select public.respond_change($1, false)", [id]);
    expect(await one(as(CUST, "select awarded_price::float as p from procurement_requests where id = $1", [ids.req]))).toEqual({ p: 780 });
    await expect(as(SUP1, "select public.respond_change($1, true)", [id])).rejects.toThrow(/already been answered/);
  });
});

describe("sign-off and KPIs", () => {
  it("only the customer signs off, with Time, Cost and Quality from 1 to 5", async () => {
    const last = (await one(as<{ id: string }>(CUST, "select id from milestones where request_id = $1 and status = 'returned'", [ids.req]))).id;
    await as(SUP1, "select public.submit_milestone($1)", [last]);
    await as(CUST, "select public.accept_milestone($1)", [last]);
    await expect(as(SUP1, "select public.sign_off($1, 5, 5, 5)", [ids.req])).rejects.toThrow(DENIED);
    await expect(as(CUST, "select public.sign_off($1, 6, 5, 5)", [ids.req])).rejects.toThrow(/1 to 5/);
    await as(CUST, "select public.sign_off($1, 4, 5, 3, 'Good work')", [ids.req]);
    const r = await one(as(CUST, "select status, rating from procurement_requests where id = $1", [ids.req]));
    expect(r.status).toBe("completed");
    expect(r.rating).toEqual({ time: 4, cost: 5, quality: 3, satisfaction: 4, onTime: true, comment: "Good work" });
  });

  it("update the supplier's KPIs: the supplier-error return counts against quality", async () => {
    const s = await one(as(STAFF, "select jobs, on_time_pct, csat::float, quality::float, kpi_time, kpi_quality, kpi_cost from suppliers where id = $1", [sup.sup1]));
    expect(s).toEqual({ jobs: 1, on_time_pct: 100, csat: 4, quality: 3, kpi_time: 100, kpi_quality: 0, kpi_cost: null });
  });

  it("can't be changed after sign-off", async () => {
    await expect(as(CUST, "select public.raise_change($1, 'Late change')", [ids.req])).rejects.toThrow(/underway/);
    await expect(as(CUST, "select public.sign_off($1, 1, 1, 1)", [ids.req])).rejects.toThrow(/underway/);
  });
});

describe("staff", () => {
  it("see every request, quote price and job price", async () => {
    expect((await as(STAFF, "select * from procurement_requests")).length).toBeGreaterThanOrEqual(4);
    expect((await as(STAFF, "select * from quote_pricing")).length).toBeGreaterThanOrEqual(3);
    expect((await as(STAFF, "select * from job_pricing")).length).toBeGreaterThanOrEqual(3);
  });
});

describe("signed-out visitors", () => {
  it("can't call any procurement function or read any procurement table", async () => {
    await expect(as("anon", "select * from package_offers()")).rejects.toThrow(DENIED);
    await expect(as("anon", "select * from supplier_work()")).rejects.toThrow(DENIED);
    for (const t of ["quotes", "quote_pricing", "job_pricing", "change_requests", "return_events", "supplier_terms", "standard_packages", "markup_rules"]) {
      expect(await as("anon", `select * from ${t}`), t).toHaveLength(0);
    }
  });
});
