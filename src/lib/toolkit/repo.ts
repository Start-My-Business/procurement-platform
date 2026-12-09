import "server-only";
import { randomUUID } from "node:crypto";
import * as z from "zod/v4";
import { isDemoMode } from "@/lib/env";
import { demoLog } from "@/lib/platform/demo-events";
import { demoRequestOrg, demoRequestStatus, demoRequestTitle } from "@/lib/procurement/demo-store";
import { ActionError } from "@/lib/procurement/errors";
import type { Session } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { EMPLOYEES, SECTORS, START_POINTS, VAT, serviceOf, stageById, type Choices, type Profile, type Progress, type RequestStatus, type RoadmapLink } from "./domain";

// ---------------------------------------------------------------------------
// A founder's roadmap. Saved against the business once signed in (Supabase, or server memory in
// demo mode); before that, in an httpOnly cookie (visitor.ts). Row-level security in
// supabase/migrations/20261213000000_startup_toolkit.sql enforces who reads and changes it.
// ---------------------------------------------------------------------------

export type Journey = { profile: Profile; choices: Choices; currentStage: string; progress: Progress };

const stageId = z.string().regex(/^[a-z]{2,20}$/).refine((id) => Boolean(stageById(id)));
const ids = <T extends readonly { id: string }[]>(list: T) => list.map((x) => x.id) as [T[number]["id"], ...T[number]["id"][]];
export const ProfileSchema = z.object({
  idea: z.string().trim().min(1).max(500),
  sector: z.enum(SECTORS),
  start: z.enum(ids(START_POINTS)),
  employees: z.enum(ids(EMPLOYEES)),
  vat: z.enum(ids(VAT)),
});
export const JourneySchema = z.object({
  profile: ProfileSchema,
  choices: z.object({
    structure: z.enum(["sole", "limited", "llp", "partnership"]).nullish(),
    jurisdiction: z.enum(["uk", "ireland", "usa", "other"]).nullish(),
  }),
  currentStage: stageId,
  progress: z.record(stageId, z.object({ checks: z.array(z.number().int().min(0).max(19)).max(20), done: z.boolean() })),
});

export interface JourneyRepo {
  get(): Promise<Journey | null>;
  /** Saves the whole journey: it's small, and this keeps every change one call. */
  save(j: Journey): Promise<void>;
  reset(): Promise<void>;
  links(): Promise<RoadmapLink[]>;
  /** Links a request the business raised to the stage service it came from. */
  link(requestId: string, stageId: string, serviceKey: string): Promise<void>;
}

/** Only customers have a roadmap. */
export async function getJourneyRepo(session: Session): Promise<JourneyRepo> {
  if (session.orgType !== "customer") throw new ActionError("The startup toolkit is for businesses.");
  return isDemoMode ? demoJourneys(session) : supabaseJourneys(session);
}

const validLink = (stage: string, key: string) => {
  if (!serviceOf(stage, key)) throw new ActionError("That service isn’t on the roadmap.");
};

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;
type DbError = { message: string; code?: string } | null;
function check<T>(res: { data: T; error: DbError }): T {
  if (!res.error) return res.data;
  if (res.error.code === "42501") throw new ActionError("You can’t do that.");
  console.error("toolkit db error", res.error);
  throw new Error(res.error.message);
}

async function supabaseJourneys(session: Session): Promise<JourneyRepo> {
  const db = await createClient();
  const org = session.orgId;
  return {
    async get() {
      const j = check(await db.from("startup_journeys").select("*").eq("org_id", org).maybeSingle()) as Row | null;
      if (!j) return null;
      const items = check(await db.from("roadmap_items").select("stage_id, checks, done").eq("org_id", org)) as Row[];
      const parsed = JourneySchema.safeParse({
        profile: { idea: j.idea, sector: j.sector, start: j.start_point, employees: j.employees, vat: j.vat },
        choices: { structure: j.structure ?? null, jurisdiction: j.jurisdiction ?? null },
        currentStage: j.current_stage,
        progress: Object.fromEntries(items.filter((i) => stageById(i.stage_id as string)).map((i) => [i.stage_id, { checks: i.checks, done: i.done }])),
      });
      if (!parsed.success) console.error("toolkit: stored journey doesn't parse", parsed.error);
      return parsed.success ? parsed.data : null;
    },
    async save(j) {
      const row = {
        org_id: org,
        idea: j.profile.idea, sector: j.profile.sector, start_point: j.profile.start, employees: j.profile.employees, vat: j.profile.vat,
        structure: j.choices.structure ?? null, jurisdiction: j.choices.jurisdiction ?? null, current_stage: j.currentStage,
        updated_at: new Date().toISOString(),
      };
      const exists = check(await db.from("startup_journeys").select("org_id").eq("org_id", org).maybeSingle());
      if (exists) check(await db.from("startup_journeys").update(row).eq("org_id", org));
      else check(await db.from("startup_journeys").insert({ ...row, created_by: session.userId }));
      const items = Object.entries(j.progress).map(([stage_id, p]) => ({ org_id: org, stage_id, checks: p.checks, done: p.done, updated_at: new Date().toISOString() }));
      if (items.length) check(await db.from("roadmap_items").upsert(items, { onConflict: "org_id,stage_id" }));
    },
    async reset() {
      check(await db.from("startup_journeys").delete().eq("org_id", org));
    },
    async links() {
      const rows = check(await db.from("roadmap_requests").select("request_id, stage_id, service_key, procurement_requests(title, status)").eq("org_id", org).order("created_at")) as Row[];
      return rows.flatMap((r) => {
        const req = r.procurement_requests as { title: string; status: RequestStatus } | null;
        return req ? [{ requestId: r.request_id as string, stageId: r.stage_id as string, serviceKey: r.service_key as string, title: req.title, status: req.status }] : [];
      });
    },
    async link(requestId, stage, key) {
      validLink(stage, key);
      check(await db.from("roadmap_requests").insert({ request_id: requestId, org_id: org, stage_id: stage, service_key: key, created_by: session.userId }));
    },
  };
}

// ---------------------------------------------------------------------------
// Demo mode: server memory, same rules
// ---------------------------------------------------------------------------
type DLink = { orgId: string; requestId: string; stageId: string; serviceKey: string };
type DStore = { journeys: Record<string, Journey>; links: DLink[] };
const g = globalThis as unknown as { __smbDemoToolkit?: DStore };
const store = () => (g.__smbDemoToolkit ??= { journeys: {}, links: [] });

function demoJourneys(session: Session): JourneyRepo {
  const s = store();
  const org = session.orgId;
  const actor = { actorId: session.userId, actorLabel: session.email, orgId: org };
  return {
    async get() {
      const j = s.journeys[org];
      return j ? structuredClone(j) : null;
    },
    async save(j) {
      const before = s.journeys[org] ?? null;
      s.journeys[org] = structuredClone(JourneySchema.parse(j));
      demoLog({ ...actor, entityType: "startup_journeys", entityId: org, action: before ? "update" : "insert", before: before && { ...before.choices, current_stage: before.currentStage }, after: { ...j.choices, current_stage: j.currentStage } });
    },
    async reset() {
      delete s.journeys[org];
      demoLog({ ...actor, entityType: "startup_journeys", entityId: org, action: "delete", before: null, after: null });
    },
    async links() {
      return s.links
        .filter((l) => l.orgId === org)
        .map((l) => ({ requestId: l.requestId, stageId: l.stageId, serviceKey: l.serviceKey, title: demoRequestTitle(l.requestId) ?? "Request", status: (demoRequestStatus(l.requestId) ?? "cancelled") as RequestStatus }));
    },
    async link(requestId, stage, key) {
      validLink(stage, key);
      if (demoRequestOrg(requestId) !== org) throw new ActionError("You can’t do that.");
      if (s.links.some((l) => l.requestId === requestId)) return;
      s.links.push({ orgId: org, requestId, stageId: stage, serviceKey: key });
      demoLog({ ...actor, entityType: "roadmap_requests", entityId: randomUUID(), action: "insert", before: null, after: { request_id: requestId, stage_id: stage, service_key: key } });
    },
  };
}
