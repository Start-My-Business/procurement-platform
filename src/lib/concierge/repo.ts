import "server-only";
import { createHash } from "node:crypto";
import * as z from "zod/v4";
import type { Owner } from "@/lib/audit/repo";
import { isDemoMode } from "@/lib/env";
import { demoLog } from "@/lib/platform/demo-events";
import { ActionError } from "@/lib/procurement/errors";
import type { Session } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { MAX_TASKS, MAX_TURNS, TASK_CATEGORIES, isGoal, type GoalId, type Report, type Task, type Turn } from "./domain";

// ---------------------------------------------------------------------------
// The concierge's conversation, reports and plan: one record per owner, a signed-in business or a
// signed-out visitor holding the same browser key as the health audit (docs/DECISIONS.md P6-2).
// In Supabase, row-level security and the visitor_* functions in
// supabase/migrations/20261216000000_concierge.sql decide who reaches it; in demo mode, server memory.
// ---------------------------------------------------------------------------

export type Plan = { turns: Turn[]; reports: Record<string, Report>; tasks: Task[] };
export const emptyPlan = (): Plan => ({ turns: [], reports: {}, tasks: [] });

const text = (max: number) => z.string().max(max);
const goal = z.string().refine(isGoal) as unknown as z.ZodType<GoalId>;
const category = z.enum(TASK_CATEGORIES);
const ReportSchema = z.object({
  goal,
  goalText: text(500).nullable(),
  intro: text(600),
  headline: text(600),
  findings: z.array(text(600)).max(8),
  competitors: z.array(z.object({ type: text(200), note: text(400) })).max(5),
  quickFixes: z.array(z.object({ title: text(200), why: text(400) })).max(8),
  added: z.number().int().min(0).max(MAX_TASKS),
  by: z.enum(["claude", "template"]),
  note: text(300).nullable(),
  nameCheck: z
    .object({ query: text(160), sample: z.boolean(), matches: z.array(z.object({ name: text(200), number: text(20), status: text(40).nullable() })).max(10) })
    .nullable(),
  createdAt: text(40),
});
const TaskSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{6,40}$/),
  category,
  title: z.string().min(1).max(140),
  quick: z.boolean(),
  done: z.boolean(),
  star: z.boolean(),
  goal: goal.nullable(),
  ref: text(30).nullable(),
  href: text(200).nullable(),
  requestId: text(64).nullable(),
  createdAt: text(40),
});
export const PlanSchema = z.object({
  turns: z.array(z.object({ q: text(30), v: z.string().min(1).max(500), label: z.string().min(1).max(500) })).max(MAX_TURNS),
  reports: z.record(z.string().regex(/^\d{1,3}$/), ReportSchema),
  tasks: z.array(TaskSchema).max(MAX_TASKS),
});

export interface ConciergeRepo {
  /** "org:<id>" or "visitor:<key hash>", for limits. Never the key itself. */
  readonly ownerTag: string;
  readonly business: boolean;
  get(): Promise<Plan | null>;
  save(p: Plan): Promise<void>;
  /** Start over: deletes the conversation, reports and plan. */
  reset(): Promise<void>;
  /** An hourly limit on reports (Claude and Companies House calls). True if under it. */
  underLimit(max: number): Promise<boolean>;
}

export async function getConciergeRepo(owner: Owner): Promise<ConciergeRepo> {
  if (owner.kind === "business" && owner.session.orgType !== "customer") throw new ActionError("The concierge is for businesses.");
  if (isDemoMode) return demoConcierge(owner);
  return owner.kind === "business" ? supabaseBusiness(owner.session) : supabaseVisitor(owner.key);
}

/** Moves a visitor's concierge into the business they've just signed in to. Business's own wins. */
export async function claimConcierge(session: Session, key: string): Promise<boolean> {
  if (isDemoMode) return demoClaim(session, key);
  const db = await createClient();
  const { data, error } = await db.rpc("claim_visitor_concierge", { vkey: key, org: session.orgId });
  if (error) throw new Error(error.message);
  return Number(data) > 0;
}

function parse(data: unknown): Plan | null {
  if (!data) return null;
  const p = PlanSchema.safeParse(data);
  if (!p.success) console.error("concierge: stored plan doesn't parse", p.error);
  return p.success ? (p.data as Plan) : null;
}
const hash = (key: string) => createHash("sha256").update(key).digest("hex");

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
type DbError = { message: string; code?: string } | null;
function check<T>(res: { data: T; error: DbError }): T {
  if (!res.error) return res.data;
  if (res.error.code === "42501") throw new ActionError("You can’t do that.");
  console.error("concierge db error", res.error);
  throw new Error(res.error.message);
}

async function limit(db: Awaited<ReturnType<typeof createClient>>, subject: string, max: number) {
  const { data, error } = await db.rpc("rate_limit_hit", { bucket: "concierge", subject, max_hits: max, window_secs: 3600 });
  if (error) {
    console.error("concierge rate limit", error);
    return false;
  }
  return Boolean(data);
}

async function supabaseBusiness(session: Session): Promise<ConciergeRepo> {
  const db = await createClient();
  const org = session.orgId;
  return {
    ownerTag: `org:${org}`,
    business: true,
    async get() {
      const row = check(await db.from("concierge_plans").select("data").eq("org_id", org).maybeSingle()) as { data: unknown } | null;
      return parse(row?.data);
    },
    async save(p) {
      const data = PlanSchema.parse(p);
      const exists = check(await db.from("concierge_plans").select("id").eq("org_id", org).maybeSingle());
      if (exists) check(await db.from("concierge_plans").update({ data, updated_at: new Date().toISOString() }).eq("org_id", org));
      else check(await db.from("concierge_plans").insert({ org_id: org, data, created_by: session.userId }));
    },
    async reset() {
      check(await db.from("concierge_plans").delete().eq("org_id", org));
    },
    underLimit: (max) => limit(db, `org:${org}`, max),
  };
}

async function supabaseVisitor(key: string): Promise<ConciergeRepo> {
  const db = await createClient();
  const tag = `visitor:${hash(key)}`;
  return {
    ownerTag: tag,
    business: false,
    async get() {
      return parse(check(await db.rpc("visitor_concierge", { vkey: key })));
    },
    async save(p) {
      check(await db.rpc("visitor_save_concierge", { vkey: key, d: PlanSchema.parse(p) }));
    },
    async reset() {
      check(await db.rpc("visitor_forget_concierge", { vkey: key }));
    },
    underLimit: (max) => limit(db, tag, max),
  };
}

// ---------------------------------------------------------------------------
// Demo mode: server memory, same rules
// ---------------------------------------------------------------------------
type DStore = { plans: Record<string, Plan>; hits: Record<string, number[]> };
const g = globalThis as unknown as { __smbDemoConcierge?: DStore };
const store = () => (g.__smbDemoConcierge ??= { plans: {}, hits: {} });

function demoConcierge(owner: Owner): ConciergeRepo {
  const s = store();
  const tag = owner.kind === "business" ? `org:${owner.session.orgId}` : `visitor:${hash(owner.key)}`;
  const log = (action: string) =>
    owner.kind === "business" &&
    demoLog({ actorId: owner.session.userId, actorLabel: owner.session.email, orgId: owner.session.orgId, entityType: "concierge_plans", entityId: owner.session.orgId, action, before: null, after: null });
  return {
    ownerTag: tag,
    business: owner.kind === "business",
    async get() {
      const p = s.plans[tag];
      return p ? structuredClone(p) : null;
    },
    async save(p) {
      const before = s.plans[tag];
      s.plans[tag] = structuredClone(PlanSchema.parse(p) as Plan);
      if (!before) log("insert");
    },
    async reset() {
      delete s.plans[tag];
      log("delete");
    },
    async underLimit(max) {
      const now = Date.now();
      const recent = (s.hits[tag] ?? []).filter((t) => t > now - 3_600_000);
      if (recent.length >= max) return false;
      s.hits[tag] = [...recent, now];
      return true;
    },
  };
}

function demoClaim(session: Session, key: string): boolean {
  const s = store();
  const from = `visitor:${hash(key)}`;
  const to = `org:${session.orgId}`;
  const p = s.plans[from];
  if (!p) return false;
  delete s.plans[from];
  if (s.plans[to]) return false;
  s.plans[to] = p;
  demoLog({ actorId: session.userId, actorLabel: session.email, orgId: session.orgId, entityType: "concierge_plans", entityId: session.orgId, action: "claimed on first order", before: null, after: { tasks: p.tasks.length } });
  return true;
}
