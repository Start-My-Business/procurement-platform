// Row-level security tests. Applies every migration (and seed.sql) to an in-memory Postgres
// (PGlite) with stand-ins for Supabase's auth and storage schemas, then checks what each role
// can read and change. Runs as part of `npm test` and `npm run check`.
//
// Add tests here for every new table: what its owners, other customers, suppliers, staff and
// signed-out visitors can and can't do.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const dir = join(process.cwd(), "supabase");
const read = (...p: string[]) => readFileSync(join(dir, ...p), "utf8");

// People. Each signs up through the real sign-up trigger.
const CUST_A = "00000000-0000-4000-8000-00000000000a";
const CUST_B = "00000000-0000-4000-8000-00000000000b";
const SUP = "00000000-0000-4000-8000-00000000000c";
const FORGED = "00000000-0000-4000-8000-00000000000d";
const STAFF = "00000000-0000-4000-8000-00000000000e";
const REQ = "00000000-0000-4000-8000-0000000000f1";

type Row = Record<string, unknown>;
let db: PGlite;
const org: Record<string, string> = {};

/** Run one statement as a signed-in user (or signed out), the way PostgREST would. */
async function as<T extends Row = Row>(who: string | "anon", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [who === "anon" ? "" : JSON.stringify({ sub: who, role: "authenticated" })]);
    await tx.exec(who === "anon" ? "set local role anon" : "set local role authenticated");
    return (await tx.query<T>(sql, params)).rows;
  });
}
const admin = async <T extends Row = Row>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const DENIED = /permission denied|row-level security|not allowed|append-only/i;

async function signUp(id: string, email: string, meta: object) {
  await admin("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [id, email, JSON.stringify(meta)]);
  const [r] = await admin<{ id: string }>(
    "select o.id from organizations o join memberships m on m.org_id = o.id where m.user_id = $1 and o.type <> 'smb'",
    [id]
  );
  return r.id;
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(read("tests", "stubs.sql"));
  for (const f of readdirSync(join(dir, "migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(read("migrations", f));
  }
  await db.exec(read("seed.sql"));

  org.a = await signUp(CUST_A, "a@example.test", { business_name: "Alpha Cafe", business_stage: "trading" });
  org.b = await signUp(CUST_B, "b@example.test", { business_name: "Beta Florist" });
  org.sup = await signUp(SUP, "sup@example.test", { account_type: "supplier", business_name: "Gamma Design", categories: ["Logo design", "SEO"] });
  org.forged = await signUp(FORGED, "x@example.test", { account_type: "smb", business_name: "Sneaky", business_stage: "nonsense" });
  org.staffOwn = await signUp(STAFF, "staff@example.test", { business_name: "Staff member's own" });
  org.smb = (await admin<{ id: string }>("select id from organizations where type = 'smb'"))[0].id;
  // How staff are added: by a database admin (see supabase/dev-roles.sql).
  await admin("insert into memberships (org_id, user_id, role) values ($1, $2, 'member')", [org.smb, STAFF]);

  // A procurement request for Alpha Cafe, with a seeded panel supplier invited and quoting.
  await admin(
    `insert into procurement_requests (id, org_id, title, category, need, scope)
     values ($1, $2, 'Sample logo', 'Logo design', 'A logo for the cafe', '{"deliverables":["Logo"]}')`,
    [REQ, org.a]
  );
  await admin("insert into request_invites (request_id, supplier_id) select $1, id from suppliers where name = 'Brightside Studio'", [REQ]);
  await admin(
    "insert into quotes (request_id, supplier_id, price, start_date, finish_date) select $1, id, 900, current_date, current_date + 10 from suppliers where name = 'Brightside Studio'",
    [REQ]
  );
  await admin("insert into milestones (request_id, position, label) values ($1, 0, 'Logo')", [REQ]);

  await admin("insert into storage.objects (bucket_id, name) values ('compliance-docs', $1), ('contracts', $2)", [
    `${org.sup}/pi-insurance.pdf`,
    `${org.a}/supplier-terms.pdf`,
  ]);
}, 60_000);

describe("sign-up", () => {
  it("creates a customer business with the front-door answer", async () => {
    const [o] = await admin("select name, type from organizations where id = $1", [org.a]);
    expect(o).toEqual({ name: "Alpha Cafe", type: "customer" });
    const [p] = await admin<{ business_stage: string; stage_answered_at: Date | null }>(
      "select business_stage, stage_answered_at from customer_profiles where org_id = $1",
      [org.a]
    );
    expect(p.business_stage).toBe("trading");
    expect(p.stage_answered_at).not.toBeNull();
  });

  it("leaves the answer empty when the visitor didn't give one", async () => {
    const [p] = await admin("select business_stage from customer_profiles where org_id = $1", [org.b]);
    expect(p.business_stage).toBeNull();
  });

  it("creates a supplier organisation with a pending panel entry", async () => {
    const [o] = await admin("select type from organizations where id = $1", [org.sup]);
    expect(o.type).toBe("supplier");
    const [s] = await admin("select name, approved, categories from suppliers where org_id = $1", [org.sup]);
    expect(s).toEqual({ name: "Gamma Design", approved: false, categories: ["Logo design", "SEO"] });
    expect(await admin("select 1 from customer_profiles where org_id = $1", [org.sup])).toHaveLength(0);
  });

  it("never creates staff or an accountant practice from sign-up data", async () => {
    const [o] = await admin("select type from organizations where id = $1", [org.forged]);
    expect(o.type).toBe("customer");
    const [p] = await admin("select business_stage from customer_profiles where org_id = $1", [org.forged]);
    expect(p.business_stage).toBeNull();
    const [s] = await as<{ s: boolean }>(FORGED, "select public.is_staff() as s");
    expect(s.s).toBe(false);
    expect(await admin("select count(*)::int as n from organizations where type = 'smb'")).toEqual([{ n: 1 }]);
  });

  it("logs sign-up as system events in the new organisation's log", async () => {
    const rows = await as(CUST_A, "select entity_type, action, actor_id from event_log where org_id = $1 order by id", [org.a]);
    expect(rows.map((r) => r.entity_type)).toEqual(expect.arrayContaining(["organizations", "memberships", "customer_profiles"]));
    expect(rows.every((r) => r.actor_id === null)).toBe(true);
  });
});

describe("customers", () => {
  it("see only their own organisation", async () => {
    const rows = await as(CUST_A, "select id from organizations");
    expect(rows.map((r) => r.id)).toEqual([org.a]);
  });

  it("see only their own customer profile", async () => {
    expect((await as(CUST_B, "select org_id from customer_profiles")).map((r) => r.org_id)).toEqual([org.b]);
  });

  it("can't read or change another business's procurement", async () => {
    expect(await as(CUST_B, "select id from procurement_requests")).toHaveLength(0);
    expect(await as(CUST_B, "select * from request_invites")).toHaveLength(0);
    expect(await as(CUST_B, "select * from quotes")).toHaveLength(0);
    expect(await as(CUST_B, "select * from milestones")).toHaveLength(0);
    expect(await as(CUST_B, "update procurement_requests set title = 'x' where id = $1 returning id", [REQ])).toHaveLength(0);
    await expect(
      as(CUST_B, "insert into procurement_requests (org_id, title, category, need, scope) values ($1, 't', 'c', 'n', '{}')", [org.a])
    ).rejects.toThrow(DENIED);
  });

  it("still see their own procurement", async () => {
    expect(await as(CUST_A, "select id from procurement_requests")).toEqual([{ id: REQ }]);
    expect(await as(CUST_A, "select * from milestones")).toHaveLength(1);
  });

  it("can answer the front-door question; the change is logged with before and after", async () => {
    const [p] = await as<{ business_stage: string; stage_answered_at: Date | null }>(
      CUST_B,
      "update customer_profiles set business_stage = 'new' where org_id = $1 returning business_stage, stage_answered_at",
      [org.b]
    );
    expect(p.business_stage).toBe("new");
    expect(p.stage_answered_at).not.toBeNull();
    const [e] = await as<{ actor_id: string; before: Row; after: Row }>(
      CUST_B,
      "select actor_id, before, after from event_log where org_id = $1 and entity_type = 'customer_profiles' and action = 'update' order by id desc limit 1",
      [org.b]
    );
    expect(e.actor_id).toBe(CUST_B);
    expect(e.before.business_stage).toBeNull();
    expect(e.after.business_stage).toBe("new");
    expect(await as(CUST_A, "select * from event_log where org_id = $1", [org.b])).toHaveLength(0);
  });

  it("can't answer for another business", async () => {
    expect(await as(CUST_B, "update customer_profiles set business_stage = 'new' where org_id = $1 returning org_id", [org.a])).toHaveLength(0);
  });

  it("can rename their business but not change its type", async () => {
    expect(await as(CUST_A, "update organizations set name = 'Alpha Café' where id = $1 returning id", [org.a])).toHaveLength(1);
    await expect(as(CUST_A, "update organizations set type = 'smb' where id = $1", [org.a])).rejects.toThrow(DENIED);
  });

  it("can't make themselves staff or join another organisation", async () => {
    await expect(as(CUST_A, "insert into memberships (org_id, user_id) values ($1, $2)", [org.smb, CUST_A])).rejects.toThrow(DENIED);
    await expect(as(CUST_A, "insert into memberships (org_id, user_id) values ($1, $2)", [org.b, CUST_A])).rejects.toThrow(DENIED);
    await expect(as(CUST_A, "insert into organizations (name, type) values ('x', 'smb')")).rejects.toThrow(DENIED);
  });

  it("see approved suppliers but not pending applications", async () => {
    const names = (await as(CUST_A, "select name from suppliers")).map((r) => r.name);
    expect(names).toContain("Brightside Studio");
    expect(names).not.toContain("Gamma Design");
  });

  it("can't read another business's files", async () => {
    expect((await as(CUST_A, "select name from storage.objects")).map((r) => r.name)).toEqual([`${org.a}/supplier-terms.pdf`]);
    expect(await as(CUST_B, "select name from storage.objects")).toHaveLength(0);
    await expect(
      as(CUST_B, "insert into storage.objects (bucket_id, name) values ('contracts', $1)", [`${org.a}/planted.pdf`])
    ).rejects.toThrow(DENIED);
  });
});

describe("suppliers", () => {
  it("see their own panel entry, even while pending, and no one else's", async () => {
    expect((await as(SUP, "select name, approved from suppliers"))).toEqual([{ name: "Gamma Design", approved: false }]);
  });

  it("see nothing from customers' procurement, quotes or profiles", async () => {
    for (const t of ["procurement_requests", "request_invites", "quotes", "milestones", "customer_profiles"]) {
      expect(await as(SUP, `select * from ${t}`), t).toHaveLength(0);
    }
    expect((await as(SUP, "select id from organizations")).map((r) => r.id)).toEqual([org.sup]);
  });

  it("can't create procurement requests", async () => {
    await expect(
      as(SUP, "insert into procurement_requests (org_id, title, category, need, scope) values ($1, 't', 'c', 'n', '{}')", [org.sup])
    ).rejects.toThrow(DENIED);
  });

  it("can't approve themselves", async () => {
    expect(await as(SUP, "update suppliers set approved = true where org_id = $1 returning id", [org.sup])).toHaveLength(0);
  });

  it("see only their own files", async () => {
    expect((await as(SUP, "select name from storage.objects")).map((r) => r.name)).toEqual([`${org.sup}/pi-insurance.pdf`]);
  });
});

describe("SMB staff", () => {
  it("see every organisation, customer profile and supplier, including pending ones", async () => {
    expect((await as(STAFF, "select id from organizations")).length).toBeGreaterThanOrEqual(6);
    expect((await as(STAFF, "select org_id from customer_profiles")).length).toBeGreaterThanOrEqual(4);
    expect((await as(STAFF, "select name from suppliers")).map((r) => r.name)).toContain("Gamma Design");
  });

  it("can approve a supplier; the supplier sees the change in their log", async () => {
    expect(await as(STAFF, "update suppliers set approved = true where org_id = $1 returning id", [org.sup])).toHaveLength(1);
    const [e] = await as<{ actor_id: string; before: Row; after: Row }>(
      SUP,
      "select actor_id, before, after from event_log where entity_type = 'suppliers' and action = 'update' order by id desc limit 1"
    );
    expect(e.actor_id).toBe(STAFF);
    expect([e.before.approved, e.after.approved]).toEqual([false, true]);
    await admin("update suppliers set approved = false where org_id = $1", [org.sup]);
  });

  it("see every event, including quote history that customers can't", async () => {
    expect((await as(STAFF, "select * from event_log where entity_type = 'quotes'")).length).toBeGreaterThan(0);
    expect(await as(CUST_A, "select * from event_log where entity_type = 'quotes'")).toHaveLength(0);
  });

  it("can read every organisation's files", async () => {
    expect(await as(STAFF, "select name from storage.objects")).toHaveLength(2);
  });
});

describe("event log", () => {
  it("can't be written to directly", async () => {
    await expect(
      as(CUST_A, "insert into event_log (org_id, entity_type, entity_id, action) values ($1, 'x', 'x', 'x')", [org.a])
    ).rejects.toThrow(DENIED);
  });

  it("can't be edited or deleted, even by staff or a database admin", async () => {
    await expect(as(STAFF, "update event_log set action = 'x'")).rejects.toThrow(DENIED);
    await expect(as(STAFF, "delete from event_log")).rejects.toThrow(DENIED);
    await expect(admin("update event_log set action = 'x'")).rejects.toThrow(/append-only/);
    await expect(admin("delete from event_log")).rejects.toThrow(/append-only/);
    await expect(admin("truncate event_log")).rejects.toThrow(/append-only/);
  });

  it("accepts named events for your own organisation, signed by you", async () => {
    await as(CUST_A, "select public.log_event($1, 'email', 'welcome', 'sent')", [org.a]);
    const [e] = await as(CUST_A, "select actor_id from event_log where entity_type = 'email' and org_id = $1", [org.a]);
    expect(e.actor_id).toBe(CUST_A);
  });

  it("refuses named events for someone else's organisation or for signed-out callers", async () => {
    await expect(as(CUST_B, "select public.log_event($1, 'email', 'x', 'sent')", [org.a])).rejects.toThrow(DENIED);
    await expect(as(CUST_B, "select public.log_event(null, 'email', 'x', 'sent')")).rejects.toThrow(DENIED);
    await expect(as("anon", "select public.log_event($1, 'email', 'x', 'sent')", [org.a])).rejects.toThrow(DENIED);
  });
});

describe("consent records", () => {
  it("record a person's own consent with its wording", async () => {
    const rows = await as(
      CUST_A,
      "insert into consent_records (org_id, user_id, kind, granted, wording, wording_version) values ($1, $2, 'gdpr_audit', true, 'I agree…', 'v1') returning id",
      [org.a, CUST_A]
    );
    expect(rows).toHaveLength(1);
    expect(await as(CUST_A, "select * from event_log where entity_type = 'consent_records'")).toHaveLength(1);
  });

  it("can't be recorded for someone else or another business", async () => {
    const sql = "insert into consent_records (org_id, user_id, kind, granted, wording, wording_version) values ($1, $2, 'gdpr_audit', true, 'x', 'v1')";
    await expect(as(CUST_A, sql, [org.a, CUST_B])).rejects.toThrow(DENIED);
    await expect(as(CUST_A, sql, [org.b, CUST_A])).rejects.toThrow(DENIED);
  });

  it("can't be changed or deleted", async () => {
    await expect(as(CUST_A, "update consent_records set granted = false")).rejects.toThrow(DENIED);
    await expect(as(CUST_A, "delete from consent_records")).rejects.toThrow(DENIED);
  });

  it("are private to the business and staff", async () => {
    expect(await as(CUST_B, "select * from consent_records")).toHaveLength(0);
    expect(await as(SUP, "select * from consent_records")).toHaveLength(0);
    expect(await as(STAFF, "select * from consent_records")).toHaveLength(1);
  });
});

describe("signed-out visitors", () => {
  it("see nothing", async () => {
    for (const t of ["organizations", "customer_profiles", "suppliers", "procurement_requests", "event_log", "consent_records"]) {
      expect(await as("anon", `select * from ${t}`), t).toHaveLength(0);
    }
    expect(await as("anon", "select * from storage.objects")).toHaveLength(0);
  });
});

describe("supabase/dev-roles.sql", () => {
  it("makes the given sign-ins staff, an approved supplier and a customer with a sample request", async () => {
    const DEV_STAFF = "00000000-0000-4000-8000-000000000101";
    const DEV_SUP = "00000000-0000-4000-8000-000000000102";
    const DEV_CUST = "00000000-0000-4000-8000-000000000103";
    await signUp(DEV_STAFF, "dev+staff@example.test", {});
    const supOrg = await signUp(DEV_SUP, "dev+supplier@example.test", { account_type: "supplier", business_name: "Dev Supplier" });
    const custOrg = await signUp(DEV_CUST, "dev+customer@example.test", { business_stage: "new" });

    const script = read("dev-roles.sql")
      .replace("you+staff@example.com", "dev+staff@example.test")
      .replace("you+supplier@example.com", "dev+supplier@example.test")
      .replace("you+customer@example.com", "dev+customer@example.test");
    await db.exec(script);
    await db.exec(script); // safe to run twice

    expect((await as<{ s: boolean }>(DEV_STAFF, "select public.is_staff() as s"))[0].s).toBe(true);
    expect((await admin("select approved from suppliers where org_id = $1", [supOrg]))[0].approved).toBe(true);
    expect(await as(DEV_CUST, "select title from procurement_requests")).toEqual([{ title: "Sample: logo for a new coffee brand" }]);
    expect(await admin("select 1 from procurement_requests where org_id = $1", [custOrg])).toHaveLength(1);
  });
});
