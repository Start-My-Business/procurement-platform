import "server-only";
import { createHash } from "node:crypto";
import { isDemoMode } from "@/lib/env";
import { ActionError } from "@/lib/procurement/errors";
import type { Session } from "@/lib/session";
import { adminClientForReminders } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { demoAudit, demoAuditCleanup, demoStaffAudits } from "./demo-store";
import { AI_FIX_SHARE, type Check, type CompanyRecord, type Finding, type FindingStatus, type Scores, type WebsiteResult } from "./domain";
import type { SourceResult } from "./sources";
import type { WpTarget } from "./wordpress";

// ---------------------------------------------------------------------------
// What the audit pages need. A Supabase implementation (below) and a demo one (demo-store.ts)
// that applies the same rules. In Supabase, row-level security and the functions in
// supabase/migrations/20261211000000_health_audit.sql enforce them.
// ---------------------------------------------------------------------------

export type AuditRecord = {
  id: string;
  createdAt: string;
  /** Signed-out audits only: when it will be deleted unless claimed by signing up. */
  expiresAt: string | null;
  company: CompanyRecord;
  website: string | null;
  websiteResult: WebsiteResult | null;
  sources: SourceResult[];
  checks: Check[];
  scores: Scores;
  summary: string;
  summaryBy: "claude" | "template";
  findings: Finding[];
};
export type AuditSummary = { id: string; createdAt: string; overall: number | null; coverage: number; companyName: string };
export type NewFinding = Omit<Finding, "id">;
export type NewAudit = Omit<AuditRecord, "id" | "createdAt" | "expiresAt" | "findings"> & { findings: NewFinding[] };
export type ConsentState = { granted: boolean; at: string } | null;

export type EvidenceKind = "accounts" | "contract" | "connection";
export type Evidence = {
  id: string;
  kind: EvidenceKind;
  data: Record<string, unknown>;
  source: "typed" | "document" | "connection" | "sample";
  fileName: string | null;
  createdAt: string;
};
export type NewEvidence = Omit<Evidence, "id" | "createdAt" | "fileName"> & { file: { name: string; type: string; bytes: ArrayBuffer } | null };

/** The owner's WordPress site, connected for SEO fixes. The password is stored apart, encrypted. */
export type WebsiteConnection = { id: string; siteUrl: string; apiUrl: string; username: string; wpUser: string | null; createdAt: string };
export type FixStatus = "proposed" | "applied" | "failed" | "undone";
export type WebsiteFix = {
  id: string;
  auditId: string | null;
  pageUrl: string;
  imageUrl: string;
  suggested: string;
  suggestedBy: "claude" | "file_name";
  appliedText: string | null;
  status: FixStatus;
  targets: WpTarget[];
  error: string | null;
  liveChecked: boolean | null;
  /** Demo mode: nothing was changed on a real website. */
  simulated: boolean;
  appliedAt: string | null;
  undoneAt: string | null;
  createdAt: string;
};
export type NewFix = Pick<WebsiteFix, "pageUrl" | "imageUrl" | "suggested" | "suggestedBy">;
export type FixPatch = Partial<Pick<WebsiteFix, "appliedText" | "status" | "targets" | "error" | "liveChecked" | "appliedAt" | "undoneAt">>;

/** Who the audit belongs to: a signed-in business, or a signed-out visitor holding a key. */
export type Owner = { kind: "business"; session: Session } | { kind: "visitor"; key: string };

export interface AuditRepo {
  /** Who this is, for limits and one-time codes: "org:<id>" or "visitor:<key hash>". Never the key itself. */
  readonly ownerTag: string;
  consent(): Promise<ConsentState>;
  recordConsent(granted: boolean, wording: string, version: string): Promise<void>;
  latest(): Promise<AuditRecord | null>;
  get(id: string): Promise<AuditRecord | null>;
  history(): Promise<AuditSummary[]>;
  save(a: NewAudit): Promise<string>;
  /** False when over the limit. */
  rateLimit(bucket: string, subjectHash: string, max: number, windowSecs: number): Promise<boolean>;
  /** Free without an account (P3-26): marking findings, deepening the audit, and SEO fixes. */
  setFindingStatus(findingId: string, status: Exclude<FindingStatus, "in_progress">): Promise<void>;
  evidence(): Promise<Evidence[]>;
  /** Visitors' files are never kept: only what was read from them. */
  addEvidence(e: NewEvidence): Promise<void>;
  removeEvidence(id: string): Promise<void>;
  websiteConnection(): Promise<WebsiteConnection | null>;
  connectWebsite(c: Omit<WebsiteConnection, "id" | "createdAt">, ciphertext: string): Promise<void>;
  /** The encrypted password (demo mode: none is kept). */
  connectionSecret(): Promise<string | null>;
  disconnectWebsite(): Promise<void>;
  fixes(auditId: string): Promise<WebsiteFix[]>;
  suggestFixes(auditId: string, fixes: NewFix[]): Promise<void>;
  updateFix(id: string, patch: FixPatch): Promise<void>;
  /** The share of SEO issues the connector may fix (staff setting). */
  fixShare(): Promise<number>;
}
/** Only for a signed-in business: what needs an order or an account. */
export interface BusinessAuditRepo extends AuditRepo {
  linkRequest(findingId: string, requestId: string): Promise<void>;
  finding(findingId: string): Promise<(Finding & { auditId: string; sample: boolean }) | null>;
  /** Move a visitor's audit, evidence, website connection and fixes into this business. Returns how many audits moved. */
  claim(visitorKey: string): Promise<number>;
}
export type StaffAuditRow = AuditSummary & { orgId: string; orgName: string; open: number; inProgress: number; done: number; high: number };
export interface StaffAuditRepo {
  list(): Promise<StaffAuditRow[]>;
  fixShare(): Promise<number>;
  setFixShare(share: number): Promise<void>;
}

export function getAuditRepo(owner: Owner & { kind: "business" }): Promise<BusinessAuditRepo>;
export function getAuditRepo(owner: Owner): Promise<AuditRepo>;
export async function getAuditRepo(owner: Owner): Promise<AuditRepo> {
  if (isDemoMode) return demoAudit(owner);
  return owner.kind === "business" ? supabaseBusiness(owner.session) : supabaseVisitor(owner.key);
}
export async function getStaffAuditRepo(session: Session): Promise<StaffAuditRepo> {
  if (!session.isStaff) throw new ActionError("Staff only.");
  return isDemoMode ? demoStaffAudits(session) : supabaseStaff(session);
}
/** The daily clean-up of expired signed-out audits. Null without the secret key. */
export async function cleanUpAudits(): Promise<Record<string, number> | null> {
  if (isDemoMode) return demoAuditCleanup();
  const db = adminClientForReminders();
  if (!db) return null;
  const { data, error } = await db.rpc("audit_cleanup");
  if (error) throw new Error(error.message);
  return data as Record<string, number>;
}

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;
type DbError = { message: string; code?: string } | null;

function check<T>(res: { data: T; error: DbError }): T {
  if (!res.error) return res.data;
  if (res.error.code === "P0001") throw new ActionError(res.error.message);
  if (res.error.code === "42501") throw new ActionError(/agree|not found|only the business|expired/i.test(res.error.message) ? res.error.message : "You can’t do that.");
  console.error("audit db error", res.error);
  throw new Error(res.error.message);
}

export const toFinding = (r: Row): Finding & { sample: boolean } => ({
  id: r.id as string,
  ruleId: r.rule_id as string,
  pillar: r.pillar as Finding["pillar"],
  title: r.title as string,
  detail: r.detail as string,
  severity: r.severity as Finding["severity"],
  type: r.type as Finding["type"],
  action: r.action as string,
  timeline: r.timeline as Finding["timeline"],
  category: (r.category as string) ?? null,
  value: (r.value as string) ?? null,
  source: r.source as Finding["source"],
  sample: Boolean(r.sample),
  status: r.status as FindingStatus,
  requestId: (r.request_id as string) ?? null,
});

const toAudit = (r: Row, findings: Row[]): AuditRecord => ({
  id: r.id as string,
  createdAt: r.created_at as string,
  expiresAt: (r.expires_at as string) ?? null,
  company: r.company as CompanyRecord,
  website: (r.website as string) ?? null,
  websiteResult: (r.website_result as WebsiteResult) ?? null,
  sources: r.sources as SourceResult[],
  checks: r.checks as Check[],
  scores: r.scores as Scores,
  summary: r.summary as string,
  summaryBy: r.summary_by as AuditRecord["summaryBy"],
  findings: findings.map(toFinding),
});

/** What save_audit takes. Also used for a practice client's health check (src/lib/practice/repo.ts). */
export const toPayload = (a: NewAudit) => ({
  company: a.company, website: a.website, websiteResult: a.websiteResult, sources: a.sources, checks: a.checks, scores: a.scores,
  overall: a.scores.overall, coverage: a.scores.coverage, summary: a.summary, summaryBy: a.summaryBy,
  findings: a.findings.map((f) => ({ ...f, sample: Boolean(f.sample) })),
});

const AUDIT_COLS = "id, created_at, expires_at, company, website, website_result, sources, checks, scores, summary, summary_by";

async function supabaseVisitor(key: string): Promise<AuditRepo> {
  const db = await createClient();
  const get = async (id: string | null) => {
    const r = check(await db.rpc("visitor_audit", { vkey: key, audit: id })) as (Row & { findings: Row[] }) | null;
    return r ? toAudit(r, r.findings) : null;
  };
  return {
    ownerTag: `visitor:${createHash("sha256").update(key).digest("hex")}`,
    async consent() {
      const c = check(await db.rpc("visitor_consent", { vkey: key })) as { granted: boolean; at: string } | null;
      return c ?? null;
    },
    async recordConsent(granted, wording, version) {
      check(await db.rpc("visitor_record_consent", { vkey: key, granted, wording, version }));
    },
    latest: () => get(null),
    get: (id) => get(id),
    async history() {
      const a = await get(null);
      return a ? [{ id: a.id, createdAt: a.createdAt, overall: a.scores.overall, coverage: a.scores.coverage, companyName: a.company.name }] : [];
    },
    async save(a) {
      return check(await db.rpc("visitor_save_audit", { vkey: key, p: toPayload(a) })) as string;
    },
    rateLimit: (bucket, subject, max, windowSecs) => supabaseRateLimit(bucket, subject, max, windowSecs),
    async setFindingStatus(id, status) {
      check(await db.rpc("visitor_set_finding_status", { vkey: key, finding: id, st: status }));
    },
    async evidence() {
      return ((check(await db.rpc("visitor_evidence", { vkey: key })) as Row[]) ?? []).map(toEvidence);
    },
    async addEvidence(e) {
      check(await db.rpc("visitor_add_evidence", { vkey: key, k: e.kind, d: e.data, src: e.source }));
    },
    async removeEvidence(id) {
      check(await db.rpc("visitor_remove_evidence", { vkey: key, evidence: id }));
    },
    async websiteConnection() {
      const r = check(await db.rpc("visitor_website_connection", { vkey: key })) as Row | null;
      return r ? toConnection(r) : null;
    },
    async connectWebsite(c, ciphertext) {
      check(await db.rpc("visitor_connect_website", { vkey: key, site: c.siteUrl, api: c.apiUrl, uname: c.username, wpuser: c.wpUser, box: ciphertext }));
    },
    async connectionSecret() {
      return (check(await db.rpc("visitor_connection_secret", { vkey: key })) as string | null) ?? null;
    },
    async disconnectWebsite() {
      check(await db.rpc("visitor_disconnect_website", { vkey: key }));
    },
    async fixes(auditId) {
      return ((check(await db.rpc("visitor_fixes", { vkey: key, audit: auditId })) as Row[]) ?? []).map(toFix);
    },
    async suggestFixes(auditId, list) {
      if (!list.length) return;
      check(await db.rpc("visitor_suggest_fixes", { vkey: key, audit: auditId, fixes: list.map((f) => ({ page_url: f.pageUrl, image_url: f.imageUrl, suggested: f.suggested, suggested_by: f.suggestedBy })) }));
    },
    async updateFix(id, p) {
      check(await db.rpc("visitor_update_fix", { vkey: key, fix: id, p: fixPatchRow(p) }));
    },
    fixShare: supabaseFixShare,
  };
}

const toEvidence = (r: Row): Evidence => ({ id: r.id as string, kind: r.kind as EvidenceKind, data: r.data as Record<string, unknown>, source: r.source as Evidence["source"], fileName: (r.file_name as string) ?? null, createdAt: r.created_at as string });
const toConnection = (r: Row): WebsiteConnection => ({ id: r.id as string, siteUrl: r.site_url as string, apiUrl: r.api_url as string, username: r.username as string, wpUser: (r.wp_user as string) ?? null, createdAt: r.created_at as string });
const fixPatchRow = (p: FixPatch) => ({
  ...(p.appliedText !== undefined && { applied_text: p.appliedText }),
  ...(p.status !== undefined && { status: p.status }),
  ...(p.targets !== undefined && { targets: p.targets }),
  ...(p.error !== undefined && { error: p.error }),
  ...(p.liveChecked !== undefined && { live_checked: p.liveChecked }),
  ...(p.appliedAt !== undefined && { applied_at: p.appliedAt }),
  ...(p.undoneAt !== undefined && { undone_at: p.undoneAt }),
});

async function supabaseRateLimit(bucket: string, subject: string, max: number, windowSecs: number) {
  const db = await createClient();
  return Boolean(check(await db.rpc("rate_limit_hit", { bucket, subject, max_hits: max, window_secs: windowSecs })));
}

async function supabaseBusiness(session: Session): Promise<BusinessAuditRepo> {
  const db = await createClient();
  const org = session.orgId;
  const withFindings = async (r: Row | null) => {
    if (!r) return null;
    const f = check(await db.from("health_findings").select("*").eq("check_id", r.id as string)) ?? [];
    return toAudit(r, f as Row[]);
  };
  return {
    ownerTag: `org:${org}`,
    async consent() {
      const r = check(await db.from("consent_records").select("granted, recorded_at").eq("org_id", org).eq("kind", "gdpr_audit").order("recorded_at", { ascending: false }).limit(1).maybeSingle());
      return r ? { granted: r.granted as boolean, at: r.recorded_at as string } : null;
    },
    async recordConsent(granted, wording, version) {
      check(await db.from("consent_records").insert({ org_id: org, user_id: session.userId, kind: "gdpr_audit", granted, wording, wording_version: version }));
    },
    async latest() {
      return withFindings(check(await db.from("health_checks").select(AUDIT_COLS).eq("org_id", org).order("created_at", { ascending: false }).limit(1).maybeSingle()) as Row | null);
    },
    async get(id) {
      return withFindings(check(await db.from("health_checks").select(AUDIT_COLS).eq("org_id", org).eq("id", id).maybeSingle()) as Row | null);
    },
    async history() {
      const rows = check(await db.from("health_checks").select("id, created_at, overall, coverage, company").eq("org_id", org).order("created_at", { ascending: false }).limit(20)) ?? [];
      return (rows as Row[]).map((r) => ({ id: r.id as string, createdAt: r.created_at as string, overall: (r.overall as number) ?? null, coverage: r.coverage as number, companyName: (r.company as CompanyRecord).name }));
    },
    async save(a) {
      return check(await db.rpc("save_audit", { org, p: toPayload(a) })) as string;
    },
    rateLimit: (bucket, subject, max, windowSecs) => supabaseRateLimit(bucket, subject, max, windowSecs),
    async setFindingStatus(id, status) {
      check(await db.rpc("set_finding_status", { finding: id, st: status }));
    },
    async linkRequest(findingId, requestId) {
      check(await db.rpc("link_finding_request", { finding: findingId, req: requestId }));
    },
    async finding(id) {
      const r = check(await db.from("health_findings").select("*").eq("id", id).eq("org_id", org).maybeSingle()) as Row | null;
      return r ? { ...toFinding(r), auditId: r.check_id as string } : null;
    },
    async evidence() {
      const rows = check(await db.from("audit_evidence").select("id, kind, data, source, file_name, created_at").eq("org_id", org).order("created_at", { ascending: false })) ?? [];
      return (rows as Row[]).map(toEvidence);
    },
    async addEvidence(e) {
      let path: string | null = null;
      if (e.file) {
        path = `${org}/audit/${crypto.randomUUID()}.pdf`;
        const up = await db.storage.from("contracts").upload(path, e.file.bytes, { contentType: e.file.type || "application/pdf" });
        if (up.error) throw new ActionError("Couldn’t upload the file. Try again.");
      }
      check(await db.from("audit_evidence").insert({ org_id: org, created_by: session.userId, kind: e.kind, data: e.data, source: e.source, file_path: path, file_name: e.file?.name.slice(0, 200) ?? null }));
    },
    async removeEvidence(id) {
      check(await db.from("audit_evidence").delete().eq("id", id).eq("org_id", org));
    },
    async claim(key) {
      return Number(check(await db.rpc("claim_visitor_audit", { vkey: key, org })) ?? 0);
    },
    async websiteConnection() {
      const r = check(await db.from("website_connections").select("id, site_url, api_url, username, wp_user, created_at").eq("org_id", org).maybeSingle()) as Row | null;
      return r ? toConnection(r) : null;
    },
    async connectWebsite(c, ciphertext) {
      check(await db.from("website_connections").delete().eq("org_id", org));
      const r = check(await db.from("website_connections").insert({ org_id: org, site_url: c.siteUrl, api_url: c.apiUrl, username: c.username, wp_user: c.wpUser, created_by: session.userId }).select("id").single()) as Row;
      check(await db.from("website_connection_secrets").insert({ connection_id: r.id, org_id: org, ciphertext }));
    },
    async connectionSecret() {
      const r = check(await db.from("website_connection_secrets").select("ciphertext").eq("org_id", org).maybeSingle()) as Row | null;
      return (r?.ciphertext as string) ?? null;
    },
    async disconnectWebsite() {
      check(await db.from("website_connections").delete().eq("org_id", org));
    },
    async fixes(auditId) {
      const rows = check(await db.from("website_fixes").select("*").eq("org_id", org).eq("audit_id", auditId).order("created_at")) ?? [];
      return (rows as Row[]).map(toFix);
    },
    async suggestFixes(auditId, list) {
      if (!list.length) return;
      check(await db.from("website_fixes").upsert(
        list.map((f) => ({ org_id: org, audit_id: auditId, page_url: f.pageUrl, image_url: f.imageUrl, suggested: f.suggested, suggested_by: f.suggestedBy, created_by: session.userId })),
        { onConflict: "audit_id,image_url", ignoreDuplicates: true }
      ));
    },
    async updateFix(id, p) {
      check(await db.from("website_fixes").update({ ...fixPatchRow(p), ...(p.appliedAt !== undefined && { applied_by: p.appliedAt ? session.userId : null }) }).eq("id", id).eq("org_id", org));
    },
    fixShare: supabaseFixShare,
  };
}

async function supabaseFixShare(): Promise<number> {
  const db = await createClient();
  const r = check(await db.from("audit_settings").select("ai_fix_share").maybeSingle()) as Row | null;
  return r ? Number(r.ai_fix_share) : AI_FIX_SHARE;
}

const toFix = (r: Row): WebsiteFix => ({
  id: r.id as string, auditId: (r.audit_id as string) ?? null, pageUrl: r.page_url as string, imageUrl: r.image_url as string,
  suggested: r.suggested as string, suggestedBy: r.suggested_by as WebsiteFix["suggestedBy"], appliedText: (r.applied_text as string) ?? null,
  status: r.status as FixStatus, targets: (r.targets as WpTarget[]) ?? [], error: (r.error as string) ?? null, liveChecked: (r.live_checked as boolean) ?? null,
  simulated: Boolean(r.simulated), appliedAt: (r.applied_at as string) ?? null, undoneAt: (r.undone_at as string) ?? null, createdAt: r.created_at as string,
});

async function supabaseStaff(session: Session): Promise<StaffAuditRepo> {
  const db = await createClient();
  return {
    fixShare: supabaseFixShare,
    async setFixShare(share) {
      check(await db.from("audit_settings").update({ ai_fix_share: share, updated_by: session.userId, updated_at: new Date().toISOString() }).eq("id", true));
    },
    async list() {
      const rows = check(await db.from("health_checks").select("id, created_at, overall, coverage, company, org_id, organizations(name), health_findings(status, severity)").not("org_id", "is", null).order("created_at", { ascending: false }).limit(200)) ?? [];
      return (rows as Row[]).map((r) => {
        const fs = (r.health_findings as { status: FindingStatus; severity: string }[]) ?? [];
        const o = r.organizations as { name: string } | { name: string }[] | null;
        return {
          id: r.id as string, createdAt: r.created_at as string, overall: (r.overall as number) ?? null, coverage: r.coverage as number, companyName: (r.company as CompanyRecord).name,
          orgId: r.org_id as string, orgName: (Array.isArray(o) ? o[0]?.name : o?.name) ?? "",
          open: fs.filter((f) => f.status === "open").length, inProgress: fs.filter((f) => f.status === "in_progress").length, done: fs.filter((f) => f.status === "done").length,
          high: fs.filter((f) => f.severity === "high" && f.status === "open").length,
        };
      });
    },
  };
}
