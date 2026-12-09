import "server-only";
import { SUPPLIER_CODE_VERSION } from "@/content/supplier-code-v1";
import { isDemoMode } from "@/lib/env";
import { ActionError } from "@/lib/procurement/errors";
import type { Session } from "@/lib/session";
import { adminClientForReminders } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { demoCompliance } from "./demo-store";
import type { CodeAcceptance, ComplianceDoc, ComplianceProfile, ReminderStage } from "./domain";
import { REQUIREMENTS, TIER_LABEL, type RequirementId, type Tier } from "./requirements";

// ---------------------------------------------------------------------------
// What the pages need. A Supabase implementation (below) and a demo one (demo-store.ts) that
// applies the same rules. In Supabase, row-level security and database functions enforce them.
// ---------------------------------------------------------------------------

export type Upload = {
  requirement: RequirementId;
  file: { name: string; type: string; bytes: ArrayBuffer } | null;
  value: string | null;
  cover: number | null;
  expiresOn: string | null;
};
export type CodeInput = Omit<CodeAcceptance, "version" | "acceptedAt"> & { wording: string };
export type HistoryEntry = { at: string; actor: string; text: string };
export type Note = { id: string; body: string; at: string; by: string };
export type ComplianceFile = { name: string; type: string; bytes: ArrayBuffer };

/** The supplier's own compliance: their documents, the Code, their services while applying. */
export interface SupplierComplianceRepo {
  profile(): Promise<ComplianceProfile | null>;
  upload(u: Upload): Promise<void>;
  acceptCode(c: CodeInput): Promise<void>;
  setServices(categories: string[]): Promise<void>;
}

/** Staff: review documents, tiers, approval, suspension, notes, invitations and reminders. */
export interface StaffComplianceRepo {
  listProfiles(): Promise<ComplianceProfile[]>;
  getProfile(supplierId: string): Promise<ComplianceProfile | null>;
  review(docId: string, approve: boolean, d: { expiresOn: string | null; cover: number | null; reason: string | null }): Promise<ComplianceDoc>;
  setServices(supplierId: string, categories: string[]): Promise<void>;
  setTier(supplierId: string, tier: Tier): Promise<void>;
  approve(supplierId: string, tier: Tier): Promise<void>;
  suspend(supplierId: string, reason: string): Promise<void>;
  reinstate(supplierId: string): Promise<void>;
  addNote(supplierId: string, body: string): Promise<void>;
  notes(supplierId: string): Promise<Note[]>;
  history(supplierId: string): Promise<HistoryEntry[]>;
  /** A panel entry added by staff; the supplier is linked when that email signs up. */
  addSupplier(s: { name: string; email: string; categories: string[] }): Promise<string>;
  markInvited(supplierId: string): Promise<void>;
  remindersSent(): Promise<{ documentId: string; stage: ReminderStage }[]>;
  recordReminder(documentId: string, stage: ReminderStage): Promise<void>;
}

export async function getSupplierComplianceRepo(session: Session): Promise<SupplierComplianceRepo> {
  return isDemoMode ? demoCompliance(session).supplier() : supabaseSupplier(session);
}
export async function getStaffComplianceRepo(session: Session): Promise<StaffComplianceRepo> {
  return isDemoMode ? demoCompliance(session).staff() : supabaseStaff();
}
/** What the reminder run needs. Staff use their own session; the scheduled run uses adminReminderSource. */
export type ReminderSource = Pick<StaffComplianceRepo, "listProfiles" | "remindersSent" | "recordReminder">;

/** The scheduled run has no signed-in user, so it reads with the server-only secret key. Null without one. */
export function adminReminderSource(): ReminderSource | null {
  if (isDemoMode) return demoCompliance({ userId: "system", email: "system", orgId: "demo-smb", orgName: "Start My Business", orgType: "smb", role: "member", memberships: [], isStaff: true }).staff();
  const db = adminClientForReminders();
  if (!db) return null;
  return {
    async listProfiles() {
      return (check(await db.from("suppliers").select(PROFILE_SELECT)) ?? []).map((r) => toProfile(r as Row));
    },
    async remindersSent() {
      return (check(await db.from("compliance_reminders").select("document_id, stage")) ?? []).map((r: Row) => ({ documentId: r.document_id as string, stage: r.stage as ReminderStage }));
    },
    async recordReminder(documentId, stage) {
      const res = await db.from("compliance_reminders").insert({ document_id: documentId, stage });
      if (res.error && res.error.code !== "23505") check(res);
    },
  };
}

/** A compliance file, if the signed-in person may read it (the supplier who uploaded it, or staff). */
export async function getComplianceFile(session: Session, docId: string): Promise<ComplianceFile | null> {
  return isDemoMode ? demoCompliance(session).file(docId) : supabaseFile(docId);
}

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;
type DbError = { message: string; code?: string } | null;
const num = (v: unknown) => (v == null ? null : Number(v));
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

function check<T>(res: { data: T; error: DbError }): T {
  if (!res.error) return res.data;
  if (res.error.code === "P0001") throw new ActionError(res.error.message);
  if (res.error.code === "42501") throw new ActionError(/not found|staff only|couldn/i.test(res.error.message) ? res.error.message : "You can’t do that.");
  console.error("compliance db error", res.error);
  throw new Error(res.error.message);
}

const toDoc = (r: Row): ComplianceDoc => ({
  id: r.id as string,
  supplierId: r.supplier_id as string,
  requirement: r.requirement as RequirementId,
  fileName: (r.file_name as string) ?? null,
  hasFile: Boolean(r.file_path),
  value: r.file_path ? null : ((r.value as string) ?? null),
  cover: num(r.cover),
  expiresOn: (r.expires_on as string) ?? null,
  status: r.status as ComplianceDoc["status"],
  rejectReason: (r.reject_reason as string) ?? null,
  uploadedAt: r.uploaded_at as string,
  reviewedAt: (r.reviewed_at as string) ?? null,
});

const toCode = (r: Row): CodeAcceptance => ({
  version: r.version as string,
  legalName: r.legal_name as string,
  companyNumber: (r.company_number as string) ?? null,
  address: r.address as string,
  signatoryName: r.signatory_name as string,
  signatoryTitle: r.signatory_title as string,
  signature: r.signature as string,
  acceptedAt: r.accepted_at as string,
});

const PROFILE_SELECT = "*, supplier_private(*), compliance_documents(*), code_acceptances(*)";

const toProfile = (r: Row): ComplianceProfile => {
  const priv = one(r.supplier_private as Row | Row[]) ?? {};
  const codes = ((r.code_acceptances as Row[]) ?? []).map(toCode).sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt));
  return {
    supplierId: r.id as string,
    name: r.name as string,
    categories: (r.categories as string[]) ?? [],
    approved: Boolean(r.approved),
    tier: (r.tier as Tier) ?? null,
    suspendedAt: (r.suspended_at as string) ?? null,
    suspendedReason: (priv.suspended_reason as string) ?? null,
    lastReviewedOn: (priv.last_reviewed_on as string) ?? null,
    contactEmail: (priv.contact_email as string) ?? null,
    hasAccount: Boolean(r.org_id),
    invitedAt: (priv.invited_at as string) ?? null,
    docs: ((r.compliance_documents as Row[]) ?? []).map(toDoc),
    code: codes.find((c) => c.version === SUPPLIER_CODE_VERSION) ?? codes[0] ?? null,
  };
};

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" };

async function supabaseSupplier(session: Session): Promise<SupplierComplianceRepo> {
  const db = await createClient();
  const profile = async () => {
    const r = check(await db.from("suppliers").select(PROFILE_SELECT).eq("org_id", session.orgId).maybeSingle());
    return r ? toProfile(r as Row) : null;
  };
  const myId = async () => {
    const p = await profile();
    if (!p) throw new ActionError("We couldn’t find your supplier details.");
    return p.supplierId;
  };
  return {
    profile,
    async upload(u) {
      const supplierId = await myId();
      let filePath: string | null = null;
      if (u.file) {
        // Files live under the supplier's own organisation folder (storage policies check this).
        filePath = `${session.orgId}/compliance/${crypto.randomUUID()}.${EXT[u.file.type] ?? "pdf"}`;
        const up = await db.storage.from("compliance-docs").upload(filePath, u.file.bytes, { contentType: u.file.type, upsert: false });
        if (up.error) throw new ActionError("Couldn’t upload the file. Try again.");
      }
      check(
        await db.from("compliance_documents").insert({
          supplier_id: supplierId, requirement: u.requirement, file_path: filePath, file_name: u.file?.name ?? null,
          value: u.value, cover: u.cover, expires_on: u.expiresOn, uploaded_by: session.userId,
        })
      );
    },
    async acceptCode(c) {
      check(
        await db.from("code_acceptances").insert({
          supplier_id: await myId(), version: SUPPLIER_CODE_VERSION, wording: c.wording, legal_name: c.legalName, company_number: c.companyNumber,
          address: c.address, signatory_name: c.signatoryName, signatory_title: c.signatoryTitle, signature: c.signature, accepted_by: session.userId,
        })
      );
    },
    async setServices(categories) {
      check(await db.rpc("set_my_services", { cats: categories }));
    },
  };
}

async function supabaseStaff(): Promise<StaffComplianceRepo> {
  const db = await createClient();
  const updateSupplier = async (id: string, row: Row) => {
    const rows = check(await db.from("suppliers").update(row).eq("id", id).select("id"));
    if (!rows?.length) throw new ActionError("Supplier not found.");
  };
  const updatePrivate = async (id: string, row: Row) => {
    check(await db.from("supplier_private").upsert({ supplier_id: id, ...row }));
  };
  const getProfile = async (id: string) => {
    const r = check(await db.from("suppliers").select(PROFILE_SELECT).eq("id", id).maybeSingle());
    return r ? toProfile(r as Row) : null;
  };
  return {
    getProfile,
    async listProfiles() {
      return (check(await db.from("suppliers").select(PROFILE_SELECT).order("name")) ?? []).map((r) => toProfile(r as Row));
    },
    async review(docId, approve, d) {
      check(await db.rpc("review_document", { doc: docId, approve, expires: d.expiresOn, cover_amount: d.cover, reason: d.reason }));
      return toDoc(check(await db.from("compliance_documents").select("*").eq("id", docId).single()) as Row);
    },
    async setServices(id, categories) {
      await updateSupplier(id, { categories });
    },
    async setTier(id, tier) {
      await updateSupplier(id, { tier });
    },
    async approve(id, tier) {
      await updateSupplier(id, { tier, approved: true });
      await updatePrivate(id, { last_reviewed_on: new Date().toISOString().slice(0, 10) });
    },
    async suspend(id, reason) {
      await updateSupplier(id, { suspended_at: new Date().toISOString() });
      await updatePrivate(id, { suspended_reason: reason });
    },
    async reinstate(id) {
      await updateSupplier(id, { suspended_at: null });
      await updatePrivate(id, { suspended_reason: null });
    },
    async addNote(id, body) {
      check(await db.from("supplier_notes").insert({ supplier_id: id, body }));
    },
    async notes(id) {
      const rows = check(await db.from("supplier_notes").select("*").eq("supplier_id", id).order("created_at", { ascending: false })) ?? [];
      return rows.map((r: Row) => ({ id: r.id as string, body: r.body as string, at: r.created_at as string, by: "SMB staff" }));
    },
    async history(id) {
      const [events, profile, reminders] = await Promise.all([
        check(await db.from("event_log").select("at, action, before, after, entity_type").eq("entity_id", id).in("entity_type", ["suppliers", "supplier_private"]).order("at")),
        getProfile(id),
        check(await db.from("compliance_reminders").select("stage, sent_at, compliance_documents!inner(supplier_id, requirement)").eq("compliance_documents.supplier_id", id)),
      ]);
      return buildHistory(
        profile,
        (events ?? []).map((e: Row) => ({ at: e.at as string, before: (e.before as Row) ?? null, after: (e.after as Row) ?? null })),
        (reminders ?? []).map((r: Row) => ({ at: r.sent_at as string, stage: r.stage as ReminderStage, requirement: one(r.compliance_documents as Row | Row[])?.requirement as RequirementId }))
      );
    },
    async addSupplier(s) {
      const row = check(await db.from("suppliers").insert({ name: s.name, categories: s.categories, approved: false }).select("id").single()) as Row;
      await updatePrivate(row.id as string, { contact_email: s.email.toLowerCase() });
      return row.id as string;
    },
    async markInvited(id) {
      await updatePrivate(id, { invited_at: new Date().toISOString() });
    },
    async remindersSent() {
      return (check(await db.from("compliance_reminders").select("document_id, stage")) ?? []).map((r: Row) => ({ documentId: r.document_id as string, stage: r.stage as ReminderStage }));
    },
    async recordReminder(documentId, stage) {
      const res = await db.from("compliance_reminders").insert({ document_id: documentId, stage });
      if (res.error && res.error.code !== "23505") check(res);
    },
  };
}

async function supabaseFile(docId: string): Promise<ComplianceFile | null> {
  const db = await createClient();
  // Row-level security decides whether this person may read the document at all.
  const row = check(await db.from("compliance_documents").select("file_path, file_name").eq("id", docId).maybeSingle());
  if (!row?.file_path) return null;
  const { data, error } = await db.storage.from("compliance-docs").download(row.file_path as string);
  if (error || !data) return null;
  return { name: (row.file_name as string) || "document", type: data.type || "application/pdf", bytes: await data.arrayBuffer() };
}

// ---------------------------------------------------------------------------
// The audit trail on the staff supplier page (prototype "Audit log" tab)
// ---------------------------------------------------------------------------

export function buildHistory(
  p: ComplianceProfile | null,
  supplierChanges: { at: string; before: Row | null; after: Row | null }[],
  reminders: { at: string; stage: ReminderStage; requirement: RequirementId }[]
): HistoryEntry[] {
  if (!p) return [];
  const out: HistoryEntry[] = [];
  const label = (id: RequirementId) => REQUIREMENTS[id]?.label ?? id;
  for (const d of p.docs) {
    out.push({ at: d.uploadedAt, actor: "Supplier", text: `Submitted ${label(d.requirement)}${d.fileName ? `: ${d.fileName}` : d.value ? `: ${d.value}` : ""}` });
    if (d.reviewedAt && d.status === "verified") out.push({ at: d.reviewedAt, actor: "SMB staff", text: `Verified ${label(d.requirement)}${d.expiresOn ? `, expiry ${d.expiresOn}` : ""}` });
    if (d.reviewedAt && d.status === "rejected") out.push({ at: d.reviewedAt, actor: "SMB staff", text: `Rejected ${label(d.requirement)}: ${d.rejectReason ?? ""}` });
  }
  if (p.code) out.push({ at: p.code.acceptedAt, actor: "Supplier", text: `Accepted the Supplier Code of Conduct v${p.code.version} (signed by ${p.code.signatoryName}, ${p.code.signatoryTitle})` });
  for (const c of supplierChanges) {
    const b = c.before ?? {};
    const a = c.after ?? {};
    if (!c.before) {
      if ("approved" in a) out.push({ at: c.at, actor: "System", text: "Panel entry created" });
      continue;
    }
    if (a.approved === true && b.approved === false) out.push({ at: c.at, actor: "SMB staff", text: "Approved for the panel" });
    if (a.approved === false && b.approved === true) out.push({ at: c.at, actor: "SMB staff", text: "Removed from the approved panel" });
    if (a.tier !== b.tier && a.tier) out.push({ at: c.at, actor: "SMB staff", text: `Tier set to ${TIER_LABEL[a.tier as Tier] ?? a.tier}` });
    if (a.suspended_at && !b.suspended_at) out.push({ at: c.at, actor: "SMB staff", text: "Suspended from new jobs" });
    if (!a.suspended_at && b.suspended_at) out.push({ at: c.at, actor: "SMB staff", text: "Reinstated" });
    if (a.suspended_reason && a.suspended_reason !== b.suspended_reason) out.push({ at: c.at, actor: "SMB staff", text: `Reason: ${a.suspended_reason}` });
    if (a.invited_at && a.invited_at !== b.invited_at) out.push({ at: c.at, actor: "SMB staff", text: "Sent the portal invitation" });
    if (JSON.stringify(a.categories) !== JSON.stringify(b.categories) && Array.isArray(a.categories)) out.push({ at: c.at, actor: "SMB staff", text: `Services changed to ${(a.categories as string[]).join(", ")}` });
  }
  for (const r of reminders) {
    out.push({ at: r.at, actor: "System", text: r.stage === "expired" ? `${label(r.requirement)} expired: suspended from new jobs for that service, notice sent` : `${label(r.requirement)} expires within ${r.stage} days: reminder sent` });
  }
  return out.sort((x, y) => y.at.localeCompare(x.at));
}
