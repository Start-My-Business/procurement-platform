// Shared set-up for the database tests: an in-memory Postgres (PGlite) with stand-ins for
// Supabase's auth and storage schemas, every migration and seed.sql applied, and helpers to run
// SQL as a signed-in user, the way PostgREST would.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(process.cwd(), "supabase");
export const read = (...p: string[]) => readFileSync(join(dir, ...p), "utf8");

export type Row = Record<string, unknown>;
export const DENIED = /permission denied|row-level security|not allowed|append-only|not found/i;

export type Db = {
  db: PGlite;
  /** Run one statement as a signed-in user (or signed out). */
  as<T extends Row = Row>(who: string | "anon", sql: string, params?: unknown[]): Promise<T[]>;
  /** Run as the database owner, bypassing row-level security. */
  admin<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Create a user through the real sign-up trigger; returns their new organisation's id. */
  signUp(id: string, email: string, meta: object): Promise<string>;
  /** Give a supplier verified sample documents and the Code (seed.sql), a tier, and approve it. */
  approveSupplier(supplierId: string): Promise<void>;
};

export async function createDb(): Promise<Db> {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(read("tests", "stubs.sql"));
  for (const f of readdirSync(join(dir, "migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(read("migrations", f));
  }
  await db.exec(read("seed.sql"));

  const as: Db["as"] = (who, sql, params = []) =>
    db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [who === "anon" ? "" : JSON.stringify({ sub: who, role: "authenticated" })]);
      await tx.exec(who === "anon" ? "set local role anon" : "set local role authenticated");
      return (await tx.query(sql, params)).rows as never;
    });
  const admin: Db["admin"] = async (sql, params = []) => (await db.query(sql, params)).rows as never;
  const signUp: Db["signUp"] = async (id, email, meta) => {
    await admin("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [id, email, JSON.stringify(meta)]);
    const [r] = await admin<{ id: string }>(
      "select o.id from organizations o join memberships m on m.org_id = o.id where m.user_id = $1 and o.type <> 'smb'",
      [id]
    );
    return r.id;
  };
  const approveSupplier: Db["approveSupplier"] = async (supplierId) => {
    await admin("select public.dev_sample_compliance($1)", [supplierId]);
    await admin("update suppliers set tier = coalesce(tier, 'standard'), approved = true where id = $1", [supplierId]);
  };
  return { db, as, admin, signUp, approveSupplier };
}
