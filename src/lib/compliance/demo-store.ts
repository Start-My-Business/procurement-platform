import "server-only";
import { SUPPLIER_CODE_VERSION } from "@/content/supplier-code-v1";
import { demoLog } from "@/lib/platform/demo-events";
import { demoOrg, demoState } from "@/lib/platform/demo-store";
import { demoSupplierList } from "@/lib/procurement/demo-store";
import { addDays, CATEGORIES, today, type Supplier } from "@/lib/procurement/domain";
import { ActionError } from "@/lib/procurement/errors";
import type { Session } from "@/lib/session";
import { approvalProblems, matchableCategories, type CodeAcceptance, type ComplianceDoc, type ComplianceProfile, type ReminderStage } from "./domain";
import type { ComplianceFile, HistoryEntry, Note, StaffComplianceRepo, SupplierComplianceRepo } from "./repo";
import { REQUIREMENTS, rulesForCategories, suggestTier, TIER_LABEL, type Tier } from "./requirements";

// Demo mode: compliance records kept in server memory, reset when the server restarts. Applies
// the same rules as supabase/migrations/20261210000000_supplier_compliance.sql.
// Every document, number and signature here is a PLACEHOLDER.

type DDoc = ComplianceDoc & { bytes?: ArrayBuffer; type?: string };
type DPrivate = { contactEmail: string | null; invitedAt: string | null; suspendedReason: string | null; lastReviewedOn: string | null };
type DState = {
  docs: DDoc[];
  codes: (CodeAcceptance & { supplierId: string })[];
  notes: (Note & { supplierId: string })[];
  reminders: { documentId: string; stage: ReminderStage; at: string }[];
  priv: Record<string, DPrivate>;
  log: Record<string, HistoryEntry[]>;
};

const uid = (p: string) => `${p}-${crypto.randomUUID().slice(0, 8)}`;
const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
const fail = (msg: string): never => {
  throw new ActionError(msg);
};

const SAMPLE_CODE = (supplierId: string, name: string): CodeAcceptance & { supplierId: string } => ({
  supplierId, version: SUPPLIER_CODE_VERSION, legalName: name, companyNumber: null, address: "Sample address (placeholder)",
  signatoryName: "Sample signatory", signatoryTitle: "Director", signature: "Sample signatory", acceptedAt: daysAgo(40),
});

/** Verified sample documents for everything a supplier's services require (placeholders). */
function sampleDocs(s: Supplier): DDoc[] {
  return rulesForCategories(s.categories)
    .filter((r) => r.required)
    .map((r) => {
      const kind = REQUIREMENTS[r.id].kind;
      return {
        id: uid("doc"), supplierId: s.id, requirement: r.id, fileName: kind === "registration" ? null : `Sample ${r.id} document (placeholder).pdf`,
        hasFile: false, value: kind === "registration" ? `SAMPLE-${r.id.toUpperCase()}-0001` : null, cover: kind === "insurance" ? r.minCover : null,
        expiresOn: kind === "insurance" ? addDays(today(), 300) : null, status: "verified", rejectReason: null, uploadedAt: daysAgo(30), reviewedAt: daysAgo(29),
      } satisfies DDoc;
    });
}

function seed(): DState {
  const list = demoSupplierList();
  // A supplier part-way through onboarding, for staff to review (placeholder).
  if (!list.some((s) => s.id === "s9")) {
    list.push({
      id: "s9", name: "Copperleaf Payroll", categories: ["HR & payroll"], quality: null, onTimePct: null, csat: null, jobs: 0, typicalDays: null,
      priceBand: null, location: "Leeds", notes: "Sample applicant (placeholder).", regulatedBy: null, approved: false, tier: null, suspendedAt: null,
      matchable: [], kpiTime: null, kpiQuality: null, kpiCost: null,
    });
  }
  const st: DState = { docs: [], codes: [], notes: [], reminders: [], priv: {}, log: {} };
  for (const s of list) {
    // Placeholder addresses (.example never delivers).
    st.priv[s.id] = { contactEmail: `compliance@${s.name.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "")}.example`, invitedAt: null, suspendedReason: null, lastReviewedOn: null };
    st.log[s.id] = [];
    if (!s.approved) continue;
    st.docs.push(...sampleDocs(s));
    st.codes.push(SAMPLE_CODE(s.id, s.name));
    s.tier = suggestTier(s.categories);
    st.priv[s.id].lastReviewedOn = daysAgo(29).slice(0, 10);
    st.log[s.id].push({ at: daysAgo(29), actor: "SMB staff", text: "Verified all documents: approved for the panel (sample)" });
  }
  const doc = (sid: string, req: string) => st.docs.find((d) => d.supplierId === sid && d.requirement === req)!;
  // Northbook Bookkeeping: insurance expired, so it's out of the matching pool.
  doc("s2", "pi").expiresOn = addDays(today(), -8);
  // Harbour Legal: insurance expires in 20 days, so a reminder is due.
  doc("s3", "pi").expiresOn = addDays(today(), 20);
  // Rankwise SEO: a new document waiting for review.
  st.docs.push({
    id: uid("doc"), supplierId: "s7", requirement: "modern_slavery", fileName: "Sample modern slavery statement (placeholder).pdf", hasFile: false,
    value: null, cover: null, expiresOn: null, status: "pending", rejectReason: null, uploadedAt: daysAgo(2), reviewedAt: null,
  });
  // Copperleaf Payroll: two uploads waiting, nothing else yet.
  st.priv.s9.contactEmail = "compliance@copperleaf.example";
  st.docs.push(
    { id: uid("doc"), supplierId: "s9", requirement: "pi", fileName: "Sample PI certificate (placeholder).pdf", hasFile: false, value: null, cover: 1_000_000, expiresOn: addDays(today(), 200), status: "pending", rejectReason: null, uploadedAt: daysAgo(1), reviewedAt: null },
    { id: uid("doc"), supplierId: "s9", requirement: "ico_reg", fileName: null, hasFile: false, value: "SAMPLE-ICO-9999", cover: null, expiresOn: null, status: "pending", rejectReason: null, uploadedAt: daysAgo(1), reviewedAt: null }
  );
  // The demo supplier persona's contact address.
  const persona = demoState().personas.find((p) => p.id === "supplier");
  if (persona) st.priv.s5.contactEmail = persona.email;
  return st;
}

const g = globalThis as unknown as { __smbDemoCompliance?: DState };
const state = (): DState => (g.__smbDemoCompliance ??= seed());
const supplier = (id: string) => demoSupplierList().find((s) => s.id === id) ?? null;
const priv = (id: string) => (state().priv[id] ??= { contactEmail: null, invitedAt: null, suspendedReason: null, lastReviewedOn: null });
const publicDoc = ({ bytes, type, ...d }: DDoc): ComplianceDoc => {
  void bytes;
  void type;
  return structuredClone(d);
};

function profileOf(id: string): ComplianceProfile | null {
  const s = supplier(id);
  if (!s) return null;
  const p = priv(id);
  const code = state().codes.filter((c) => c.supplierId === id).sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt))[0] ?? null;
  return {
    supplierId: s.id, name: s.name, categories: [...s.categories], approved: s.approved, tier: s.tier, suspendedAt: s.suspendedAt,
    suspendedReason: p.suspendedReason, lastReviewedOn: p.lastReviewedOn, contactEmail: p.contactEmail,
    hasAccount: demoState().orgs.some((o) => o.supplierId === s.id), invitedAt: p.invitedAt,
    docs: state().docs.filter((d) => d.supplierId === id).map(publicDoc),
    code: code ? (({ supplierId, ...c }) => (void supplierId, c))(code) : null,
  };
}

/** Demo mode's version of public.supplier_eligible: the services a supplier can take new work for today. */
export function demoMatchable(supplierId: string): string[] {
  state();
  const p = profileOf(supplierId);
  return p ? matchableCategories(p, today()) : [];
}

/** Demo sign-up: a supplier added by staff is linked when that email signs up. */
export function demoClaimInvite(email: string): string | null {
  const st = state();
  const id = Object.entries(st.priv).find(([sid, p]) => p.invitedAt && p.contactEmail?.toLowerCase() === email.toLowerCase() && !demoState().orgs.some((o) => o.supplierId === sid))?.[0];
  return id ?? null;
}
/** Demo sign-up: remember a new applicant's contact address. */
export function demoSetContact(supplierId: string, email: string) {
  state();
  priv(supplierId).contactEmail ??= email;
}

export function demoCompliance(session: Session) {
  const actor = { actorId: session.userId, actorLabel: session.email };
  const mySupplierId = session.orgType === "supplier" ? (demoOrg(session.orgId)?.supplierId ?? null) : null;
  const history = (sid: string, actorLabel: string, text: string) => (state().log[sid] ??= []).unshift({ at: new Date().toISOString(), actor: actorLabel, text });
  const event = (sid: string, entityType: string, entityId: string, action: string, after: Record<string, unknown> | null, before: Record<string, unknown> | null = null) =>
    demoLog({ ...actor, orgId: demoState().orgs.find((o) => o.supplierId === sid)?.id ?? null, entityType, entityId, action, before, after });

  const supplierRepo = (): SupplierComplianceRepo => {
    const myId = () => mySupplierId ?? fail("We couldn’t find your supplier details.");
    return {
      async profile() {
        return mySupplierId ? profileOf(mySupplierId) : null;
      },
      async upload(u) {
        const sid = myId();
        const d: DDoc = {
          id: uid("doc"), supplierId: sid, requirement: u.requirement, fileName: u.file?.name ?? null, hasFile: Boolean(u.file),
          value: u.file ? null : u.value, cover: u.cover, expiresOn: u.expiresOn, status: "pending", rejectReason: null,
          uploadedAt: new Date().toISOString(), reviewedAt: null, bytes: u.file?.bytes, type: u.file?.type,
        };
        // Like the database trigger: a new upload replaces an earlier one still waiting for review.
        for (const old of state().docs.filter((x) => x.supplierId === sid && x.requirement === u.requirement && x.status === "pending")) {
          Object.assign(old, { status: "rejected", rejectReason: "Replaced by a newer upload", reviewedAt: new Date().toISOString() });
        }
        state().docs.push(d);
        event(sid, "compliance_documents", d.id, "insert", { requirement: d.requirement, file_name: d.fileName, value: d.value, status: "pending" });
      },
      async acceptCode(c) {
        const sid = myId();
        state().codes.push({ ...c, supplierId: sid, version: SUPPLIER_CODE_VERSION, acceptedAt: new Date().toISOString() });
        event(sid, "code_acceptances", uid("ca"), "insert", { version: SUPPLIER_CODE_VERSION, signatory_name: c.signatoryName });
      },
      async setServices(categories) {
        const s = supplier(myId())!;
        if (s.approved) fail("You’re approved, so ask SMB to change your services (new services need new documents)");
        if (!categories.length || categories.length > 20) fail("Choose at least one service");
        if (categories.some((c) => !CATEGORIES.includes(c))) fail("Choose services from the list");
        const before = s.categories;
        s.categories = [...new Set(categories)];
        event(s.id, "suppliers", s.id, "update", { categories: s.categories }, { categories: before });
      },
    };
  };

  const staffRepo = (): StaffComplianceRepo => {
    const guard = () => session.isStaff || fail("Staff only");
    const sup = (id: string) => supplier(id) ?? fail("Supplier not found.");
    return {
      async listProfiles() {
        guard();
        return demoSupplierList().map((s) => profileOf(s.id)!).sort((a, b) => a.name.localeCompare(b.name));
      },
      async getProfile(id) {
        guard();
        return profileOf(id);
      },
      async review(docId, approve, d) {
        guard();
        const doc = state().docs.find((x) => x.id === docId) ?? fail("Document not found");
        if (doc.status !== "pending") fail("This document has already been reviewed");
        const kind = REQUIREMENTS[doc.requirement].kind;
        if (approve) {
          const expiresOn = d.expiresOn ?? doc.expiresOn;
          const cover = d.cover ?? doc.cover;
          if (kind === "insurance" && (!expiresOn || cover == null)) fail("Enter the expiry date and cover shown on the certificate");
          Object.assign(doc, { status: "verified", expiresOn, cover, reviewedAt: new Date().toISOString() });
        } else {
          if (!d.reason?.trim()) fail("Give a reason so the supplier knows what to fix");
          Object.assign(doc, { status: "rejected", rejectReason: d.reason!.trim().slice(0, 500), reviewedAt: new Date().toISOString() });
        }
        priv(doc.supplierId).lastReviewedOn = today();
        event(doc.supplierId, "compliance_documents", doc.id, "update", { status: doc.status, expires_on: doc.expiresOn, reject_reason: doc.rejectReason }, { status: "pending" });
        return publicDoc(doc);
      },
      async setServices(id, categories) {
        guard();
        const s = sup(id);
        if (!categories.length) fail("Choose at least one service");
        const before = s.categories;
        s.categories = [...new Set(categories)];
        history(id, "SMB staff", `Services changed to ${s.categories.join(", ")}`);
        event(id, "suppliers", id, "update", { categories: s.categories }, { categories: before });
      },
      async setTier(id, tier) {
        guard();
        const s = sup(id);
        s.tier = tier;
        history(id, "SMB staff", `Tier set to ${TIER_LABEL[tier]}`);
        event(id, "suppliers", id, "update", { tier }, null);
      },
      async approve(id, tier: Tier) {
        guard();
        const s = sup(id);
        if (s.approved) return;
        const p = profileOf(id)!;
        if (approvalProblems(p, today()).length) fail("Every required document must be verified, and the Code of Conduct accepted, before approval");
        Object.assign(s, { tier, approved: true });
        priv(id).lastReviewedOn = today();
        history(id, "SMB staff", `Approved for the panel (tier: ${TIER_LABEL[tier]})`);
        event(id, "suppliers", id, "update", { approved: true, tier }, { approved: false });
      },
      async suspend(id, reason) {
        guard();
        const s = sup(id);
        s.suspendedAt = new Date().toISOString();
        priv(id).suspendedReason = reason;
        history(id, "SMB staff", `Suspended from new jobs: ${reason}`);
        event(id, "suppliers", id, "update", { suspended_at: s.suspendedAt }, { suspended_at: null });
      },
      async reinstate(id) {
        guard();
        const s = sup(id);
        s.suspendedAt = null;
        priv(id).suspendedReason = null;
        history(id, "SMB staff", "Reinstated");
        event(id, "suppliers", id, "update", { suspended_at: null }, null);
      },
      async addNote(id, body) {
        guard();
        sup(id);
        state().notes.push({ id: uid("note"), supplierId: id, body, at: new Date().toISOString(), by: session.email });
      },
      async notes(id) {
        guard();
        return state()
          .notes.filter((n) => n.supplierId === id)
          .sort((a, b) => b.at.localeCompare(a.at))
          .map(({ supplierId, ...n }) => (void supplierId, n));
      },
      async history(id) {
        guard();
        const p = profileOf(id);
        if (!p) return [];
        const out: HistoryEntry[] = [...(state().log[id] ?? [])];
        const label = (r: keyof typeof REQUIREMENTS) => REQUIREMENTS[r].label;
        for (const d of p.docs) {
          out.push({ at: d.uploadedAt, actor: "Supplier", text: `Submitted ${label(d.requirement)}${d.fileName ? `: ${d.fileName}` : d.value ? `: ${d.value}` : ""}` });
          if (d.reviewedAt && d.status === "verified") out.push({ at: d.reviewedAt, actor: "SMB staff", text: `Verified ${label(d.requirement)}${d.expiresOn ? `, expiry ${d.expiresOn}` : ""}` });
          if (d.reviewedAt && d.status === "rejected") out.push({ at: d.reviewedAt, actor: "SMB staff", text: `Rejected ${label(d.requirement)}: ${d.rejectReason ?? ""}` });
        }
        if (p.code) out.push({ at: p.code.acceptedAt, actor: "Supplier", text: `Accepted the Supplier Code of Conduct v${p.code.version} (signed by ${p.code.signatoryName}, ${p.code.signatoryTitle})` });
        for (const r of state().reminders) {
          const d = p.docs.find((x) => x.id === r.documentId);
          if (d) out.push({ at: r.at, actor: "System", text: r.stage === "expired" ? `${label(d.requirement)} expired: suspended from new jobs for that service, notice sent` : `${label(d.requirement)} expires within ${r.stage} days: reminder sent` });
        }
        return out.sort((a, b) => b.at.localeCompare(a.at));
      },
      async addSupplier(s) {
        guard();
        if (Object.values(state().priv).some((p) => p.contactEmail?.toLowerCase() === s.email.toLowerCase())) fail("A supplier with that email is already on the panel");
        const id = uid("s");
        demoSupplierList().push({
          id, name: s.name, categories: s.categories, quality: null, onTimePct: null, csat: null, jobs: 0, typicalDays: null, priceBand: null,
          location: null, notes: null, regulatedBy: null, approved: false, tier: null, suspendedAt: null, matchable: [], kpiTime: null, kpiQuality: null, kpiCost: null,
        });
        priv(id).contactEmail = s.email.toLowerCase();
        state().log[id] = [{ at: new Date().toISOString(), actor: "SMB staff", text: "Supplier added to the panel" }];
        event(id, "suppliers", id, "insert", { name: s.name, categories: s.categories, approved: false });
        return id;
      },
      async markInvited(id) {
        guard();
        priv(id).invitedAt = new Date().toISOString();
        history(id, "SMB staff", "Sent the portal invitation");
      },
      async remindersSent() {
        guard();
        return state().reminders.map(({ documentId, stage }) => ({ documentId, stage }));
      },
      async recordReminder(documentId, stage) {
        guard();
        if (!state().reminders.some((r) => r.documentId === documentId && r.stage === stage)) state().reminders.push({ documentId, stage, at: new Date().toISOString() });
      },
    };
  };

  /** Like the storage policy: the supplier who uploaded it, or staff. */
  const file = async (docId: string): Promise<ComplianceFile | null> => {
    const d = state().docs.find((x) => x.id === docId);
    if (!d?.bytes) return null;
    return d.supplierId === mySupplierId || session.isStaff ? { name: d.fileName || "document", type: d.type || "application/pdf", bytes: d.bytes } : null;
  };

  return { supplier: supplierRepo, staff: staffRepo, file };
}

/** Demo mode's supplier_private.contact_email, for the staff supplier table (stage U1). */
export function demoContactEmail(supplierId: string): string | null {
  state();
  return priv(supplierId).contactEmail;
}
export function demoUpdateContactEmail(supplierId: string, email: string | null) {
  state();
  priv(supplierId).contactEmail = email;
}
