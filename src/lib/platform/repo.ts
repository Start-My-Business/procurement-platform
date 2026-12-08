import "server-only";
import { isDemoMode } from "@/lib/env";
import { demoSupplierList } from "@/lib/procurement/demo-store";
import type { Supplier } from "@/lib/procurement/domain";
import type { Session } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { demoEvents, demoLog } from "./demo-events";
import { demoOrg, demoState } from "./demo-store";
import { parseStage, type BusinessStage, type EventEntry, type OrgType } from "./domain";

export type CustomerProfile = { orgId: string; stage: BusinessStage | null; answeredAt: string | null };
export type PanelEntry = Supplier & { orgId: string | null };
export type OrgSummary = { id: string; name: string; type: OrgType; createdAt: string; stage: BusinessStage | null; members: number };
export type ConsentKind = "gdpr_audit" | "accountant_data_sharing" | "supplier_code_of_conduct" | "platform_terms";
export type NewConsent = { kind: ConsentKind; granted: boolean; wording: string; wordingVersion: string };
export type NamedEvent = { entityType: string; entityId: string; action: string; after?: Record<string, unknown> };

/** Platform data for the signed-in person's organisation, plus the staff console's lists. */
export interface PlatformRepo {
  getCustomerProfile(): Promise<CustomerProfile | null>;
  setBusinessStage(stage: BusinessStage): Promise<void>;
  /** A supplier's own panel entry, approved or not. */
  getOwnSupplier(): Promise<PanelEntry | null>;
  recordConsent(c: NewConsent): Promise<void>;
  /** Named events (e.g. "email sent"). Row changes are logged by the database itself. */
  logEvent(e: NamedEvent): Promise<void>;
  /** Whether this organisation's log already has a named event, e.g. an email sent once. */
  hasEvent(entityType: string, entityId: string): Promise<boolean>;
  // Staff console. Row-level security returns nothing to anyone else.
  listOrganisations(): Promise<OrgSummary[]>;
  listPanel(): Promise<PanelEntry[]>;
  listEvents(limit?: number): Promise<EventEntry[]>;
}

export async function getPlatformRepo(session: Session): Promise<PlatformRepo> {
  return isDemoMode ? demoRepo(session) : supabaseRepo(session);
}

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;
const num = (v: unknown) => (v == null ? null : Number(v));
function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

const toPanelEntry = (r: Row): PanelEntry => ({
  id: r.id as string,
  orgId: (r.org_id as string) ?? null,
  name: r.name as string,
  categories: (r.categories as string[]) ?? [],
  quality: num(r.quality),
  onTimePct: num(r.on_time_pct),
  csat: num(r.csat),
  jobs: Number(r.jobs ?? 0),
  typicalDays: num(r.typical_days),
  priceBand: (r.price_band as string) ?? null,
  location: (r.location as string) ?? null,
  notes: (r.notes as string) ?? null,
  regulatedBy: (r.regulated_by as string) ?? null,
  approved: Boolean(r.approved),
});

async function supabaseRepo(session: Session): Promise<PlatformRepo> {
  const db = await createClient();
  return {
    async getCustomerProfile() {
      const r = check(await db.from("customer_profiles").select("*").eq("org_id", session.orgId).maybeSingle());
      return r ? { orgId: r.org_id, stage: parseStage(r.business_stage), answeredAt: r.stage_answered_at ?? null } : null;
    },
    async setBusinessStage(stage) {
      // The database stamps the time and writes the event log entry.
      const rows = check(await db.from("customer_profiles").update({ business_stage: stage }).eq("org_id", session.orgId).select("org_id"));
      if (!rows?.length) throw new Error("Couldn't save your answer.");
    },
    async getOwnSupplier() {
      const r = check(await db.from("suppliers").select("*").eq("org_id", session.orgId).maybeSingle());
      return r ? toPanelEntry(r) : null;
    },
    async recordConsent(c) {
      check(
        await db.from("consent_records").insert({
          org_id: session.orgId, user_id: session.userId, kind: c.kind, granted: c.granted, wording: c.wording, wording_version: c.wordingVersion,
        })
      );
    },
    async logEvent(e) {
      check(await db.rpc("log_event", { p_org: session.orgId, p_entity_type: e.entityType, p_entity_id: e.entityId, p_action: e.action, p_after: e.after ?? null }));
    },
    async hasEvent(entityType, entityId) {
      const rows = check(await db.from("event_log").select("id").eq("org_id", session.orgId).eq("entity_type", entityType).eq("entity_id", entityId).limit(1));
      return Boolean(rows?.length);
    },
    async listOrganisations() {
      const rows = check(
        await db.from("organizations").select("id, name, type, created_at, customer_profiles(business_stage), memberships(count)").order("created_at", { ascending: false })
      );
      return (rows ?? []).map((r: Row) => ({
        id: r.id as string,
        name: r.name as string,
        type: r.type as OrgType,
        createdAt: r.created_at as string,
        stage: parseStage(one(r.customer_profiles as Row | Row[])?.business_stage),
        members: Number(one(r.memberships as Row | Row[])?.count ?? 0),
      }));
    },
    async listPanel() {
      const rows = check(await db.from("suppliers").select("*").order("approved").order("created_at", { ascending: false }));
      return (rows ?? []).map(toPanelEntry);
    },
    async listEvents(limit = 100) {
      const rows = (check(await db.from("event_log").select("*").order("id", { ascending: false }).limit(limit)) ?? []) as Row[];
      const ids = (key: string) => [...new Set(rows.map((r) => r[key]).filter(Boolean) as string[])];
      const [people, orgs] = await Promise.all([
        ids("actor_id").length ? check(await db.from("profiles").select("id, email").in("id", ids("actor_id"))) : [],
        ids("org_id").length ? check(await db.from("organizations").select("id, name").in("id", ids("org_id"))) : [],
      ]);
      const email = new Map((people ?? []).map((p) => [p.id, p.email]));
      const orgName = new Map((orgs ?? []).map((o) => [o.id, o.name]));
      return rows.map((r) => ({
        id: String(r.id),
        at: r.at as string,
        actorId: (r.actor_id as string) ?? null,
        actorLabel: r.actor_id ? (email.get(r.actor_id) ?? "Unknown user") : "System",
        orgId: (r.org_id as string) ?? null,
        orgName: r.org_id ? (orgName.get(r.org_id) ?? null) : null,
        entityType: r.entity_type as string,
        entityId: r.entity_id as string,
        action: r.action as string,
        before: (r.before as Row) ?? null,
        after: (r.after as Row) ?? null,
      }));
    },
  };
}

// ---------------------------------------------------------------------------
// Demo mode. Staff-only lists check the role here, standing in for row-level security.
// ---------------------------------------------------------------------------
function demoRepo(session: Session): PlatformRepo {
  const staffOnly = <T,>(v: () => T, empty: T): T => (session.isStaff ? v() : empty);
  const actor = { actorId: session.userId, actorLabel: session.email };
  return {
    async getCustomerProfile() {
      const o = demoOrg(session.orgId);
      return o?.type === "customer" ? { orgId: o.id, stage: o.stage, answeredAt: null } : null;
    },
    async setBusinessStage(stage) {
      const o = demoOrg(session.orgId);
      if (o?.type !== "customer") throw new Error("Couldn't save your answer.");
      if (o.stage === stage) return;
      demoLog({ ...actor, orgId: o.id, entityType: "customer_profiles", entityId: o.id, action: "update", before: { business_stage: o.stage }, after: { business_stage: stage } });
      o.stage = stage;
    },
    async getOwnSupplier() {
      const o = demoOrg(session.orgId);
      const s = o?.supplierId ? demoSupplierList().find((x) => x.id === o.supplierId) : null;
      return s ? { ...structuredClone(s), orgId: o!.id } : null;
    },
    async recordConsent(c) {
      demoLog({ ...actor, orgId: session.orgId, entityType: "consent_records", entityId: crypto.randomUUID(), action: "insert", before: null, after: { kind: c.kind, granted: c.granted, wording_version: c.wordingVersion } });
    },
    async logEvent(e) {
      demoLog({ ...actor, orgId: session.orgId, entityType: e.entityType, entityId: e.entityId, action: e.action, before: null, after: e.after ?? null });
    },
    async hasEvent(entityType, entityId) {
      return demoEvents().some((e) => e.orgId === session.orgId && e.entityType === entityType && e.entityId === entityId);
    },
    async listOrganisations() {
      return staffOnly(
        () =>
          [...demoState().orgs]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map((o) => ({ id: o.id, name: o.name, type: o.type, createdAt: o.createdAt, stage: o.stage, members: demoState().personas.filter((p) => p.orgId === o.id).length })),
        []
      );
    },
    async listPanel() {
      const orgFor = new Map(demoState().orgs.filter((o) => o.supplierId).map((o) => [o.supplierId!, o.id]));
      return staffOnly(
        () => structuredClone(demoSupplierList()).sort((a, b) => Number(a.approved) - Number(b.approved)).map((s) => ({ ...s, orgId: orgFor.get(s.id) ?? null })),
        []
      );
    },
    async listEvents(limit = 100) {
      const names = new Map(demoState().orgs.map((o) => [o.id, o.name]));
      return staffOnly(() => demoEvents().slice(0, limit).map((e) => ({ ...e, orgName: e.orgId ? (names.get(e.orgId) ?? null) : null })), []);
    },
  };
}
