// Supplier compliance rules (docs/reference/supplier-compliance.html and the Supplier Code of
// Conduct). Pure functions: no database or UI. public.supplier_eligible() in the database applies
// the same matching rule; supabase/tests/compliance.test.ts checks it does.
import { SUPPLIER_CODE_VERSION } from "@/content/supplier-code-v1";
import { formatDate, gbp } from "@/lib/procurement/domain";
import { REQUIREMENTS, rulesForCategories, rulesForCategory, type Requirement, type RequirementId, type Rule, type Tier } from "./requirements";

export type DocStatus = "pending" | "verified" | "rejected";

/** One upload (a file, or a registration number). Never edited; a re-upload is a new one. */
export type ComplianceDoc = {
  id: string;
  supplierId: string;
  requirement: RequirementId;
  fileName: string | null;
  hasFile: boolean;
  /** A registration or membership number. */
  value: string | null;
  /** Insurance cover in pounds, as declared by the supplier and confirmed by staff. */
  cover: number | null;
  expiresOn: string | null;
  status: DocStatus;
  rejectReason: string | null;
  uploadedAt: string;
  reviewedAt: string | null;
};

export type CodeAcceptance = {
  version: string;
  legalName: string;
  companyNumber: string | null;
  address: string;
  signatoryName: string;
  signatoryTitle: string;
  signature: string;
  acceptedAt: string;
};

/** A supplier's compliance standing, as staff and the supplier see it. */
export type ComplianceProfile = {
  supplierId: string;
  name: string;
  categories: string[];
  approved: boolean;
  tier: Tier | null;
  suspendedAt: string | null;
  suspendedReason: string | null;
  lastReviewedOn: string | null;
  contactEmail: string | null;
  /** Whether the supplier signs in (has an organisation) or was added by staff and not yet joined. */
  hasAccount: boolean;
  invitedAt: string | null;
  docs: ComplianceDoc[];
  code: CodeAcceptance | null;
};

export const daysFrom = (today: string, date: string) => Math.round((Date.parse(date) - Date.parse(today)) / 864e5);

/** A verified document still counts: in date, and with enough cover for insurance. */
export function isValid(doc: ComplianceDoc, rule: Rule, today: string): boolean {
  if (doc.status !== "verified" || doc.requirement !== rule.id) return false;
  if (doc.expiresOn && doc.expiresOn < today) return false;
  if (REQUIREMENTS[rule.id].kind === "insurance" && rule.minCover != null && (doc.cover ?? 0) < rule.minCover) return false;
  return true;
}

export type LineState = "missing" | "pending" | "verified" | "expiring" | "expired" | "rejected" | "low_cover";
export type Line = {
  rule: Rule;
  requirement: Requirement;
  state: LineState;
  /** The document that currently satisfies this line, if any. */
  valid: ComplianceDoc | null;
  /** The newest upload, whatever its status. */
  latest: ComplianceDoc | null;
  /** A newer upload is waiting for SMB while the current one still counts (a renewal). */
  renewalPending: boolean;
};

const newestFirst = (a: ComplianceDoc, b: ComplianceDoc) => b.uploadedAt.localeCompare(a.uploadedAt) || b.id.localeCompare(a.id);

export function lineFor(rule: Rule, docs: ComplianceDoc[], today: string): Line {
  const mine = docs.filter((d) => d.requirement === rule.id).sort(newestFirst);
  const valid = mine.filter((d) => isValid(d, rule, today)).sort((a, b) => (b.expiresOn ?? "9999").localeCompare(a.expiresOn ?? "9999"))[0] ?? null;
  const latest = mine[0] ?? null;
  const base = { rule, requirement: REQUIREMENTS[rule.id], valid, latest, renewalPending: false };
  if (valid) {
    const expiring = valid.expiresOn != null && daysFrom(today, valid.expiresOn) <= 30;
    return { ...base, state: expiring ? "expiring" : "verified", renewalPending: latest?.status === "pending" && latest.id !== valid.id };
  }
  if (latest?.status === "pending") return { ...base, state: "pending" };
  if (latest?.status === "rejected") return { ...base, state: "rejected" };
  const verified = mine.filter((d) => d.status === "verified");
  if (verified.some((d) => d.expiresOn && d.expiresOn < today)) return { ...base, state: "expired", latest: verified[0] };
  if (verified.length) return { ...base, state: "low_cover", latest: verified[0] };
  return { ...base, state: "missing" };
}

export const STATE_LABEL: Record<LineState, string> = {
  missing: "Not submitted",
  pending: "Pending review",
  verified: "Verified",
  expiring: "Expiring soon",
  expired: "Expired",
  rejected: "Rejected",
  low_cover: "Cover too low",
};
export type Tone = "neutral" | "good" | "warn" | "bad" | "brand";
export const STATE_TONE: Record<LineState, Tone> = {
  missing: "neutral",
  pending: "brand",
  verified: "good",
  expiring: "warn",
  expired: "bad",
  rejected: "bad",
  low_cover: "bad",
};

export const codeAccepted = (code: CodeAcceptance | null) => code?.version === SUPPLIER_CODE_VERSION;

/** The exact wording a supplier agrees to (prototype confirmation checkbox; Code section 15). */
export const codeWording = (legalName: string) =>
  `On behalf of ${legalName}, I confirm I have read, understood and agree to the SMB Supplier Code of Conduct (version ${SUPPLIER_CODE_VERSION}), its data-sharing terms and GDPR obligations, and that I am authorised to sign for the business.`;

/** Every line for a supplier's services, in display order. */
export const checklist = (p: Pick<ComplianceProfile, "categories" | "docs">, today: string): Line[] =>
  rulesForCategories(p.categories).map((rule) => lineFor(rule, p.docs, today));

/**
 * Compliance score out of 100, weighted as in the prototype: required insurance 25 points,
 * optional insurance 10, required registrations 20, the universal documents and the Code of
 * Conduct 15 each. Verified counts in full, expiring 70%, pending review 50%, anything else 0.
 */
export function complianceScore(p: Pick<ComplianceProfile, "categories" | "docs" | "code">, today: string): number {
  let earned = 0;
  let max = 0;
  const credit = { verified: 1, expiring: 0.7, pending: 0.5 } as Partial<Record<LineState, number>>;
  for (const line of checklist(p, today)) {
    const { kind } = line.requirement;
    const universal = line.rule.id === "gdpr_policy" || line.rule.id === "ico_reg" || line.rule.id === "modern_slavery";
    const pts = universal ? (line.rule.required ? 15 : 0) : kind === "insurance" ? (line.rule.required ? 25 : 10) : line.rule.required ? 20 : 0;
    if (!pts) continue;
    max += pts;
    earned += Math.round(pts * (credit[line.state] ?? 0));
  }
  max += 15;
  if (codeAccepted(p.code)) earned += 15;
  return max ? Math.round((earned / max) * 100) : 100;
}

export function overallStatus(score: number): { label: string; tone: Tone } {
  if (score >= 90) return { label: "Compliant", tone: "good" };
  if (score >= 70) return { label: "Minor issues", tone: "warn" };
  if (score >= 50) return { label: "Action required", tone: "warn" };
  return { label: "Non-compliant", tone: "bad" };
}

/** Why a line doesn't count, in plain words. */
export function lineProblem(line: Line): string | null {
  const { label, kind } = line.requirement;
  switch (line.state) {
    case "missing":
      return kind === "registration" ? `${label}: not provided yet` : `${label}: not uploaded yet`;
    case "pending":
      return `${label}: waiting for SMB to check it`;
    case "rejected":
      return `${label}: rejected${line.latest?.rejectReason ? ` (${line.latest.rejectReason})` : ""}. Please upload it again`;
    case "expired":
      return `${label}: expired on ${formatDate(line.latest?.expiresOn)}`;
    case "low_cover":
      return `${label}: cover is below the ${gbp(line.rule.minCover)} minimum`;
    default:
      return null;
  }
}

type Matchable = Pick<ComplianceProfile, "approved" | "tier" | "suspendedAt" | "suspendedReason" | "categories" | "docs" | "code">;

/**
 * Why this supplier can't be sent new work for this service right now. Empty means they can.
 * The rule: approved with a tier, not suspended, the current Code of Conduct accepted, and every
 * required document for the service (and the universal ones) verified, in date and with enough cover.
 */
export function blockers(p: Matchable, category: string, today: string): string[] {
  const out: string[] = [];
  if (!p.approved) out.push("SMB hasn’t approved you for the panel yet");
  else if (!p.tier) out.push("SMB hasn’t assigned a tier yet");
  if (p.suspendedAt) out.push(`Suspended by SMB${p.suspendedReason ? `: ${p.suspendedReason}` : ""}`);
  if (!p.categories.includes(category)) out.push(`${category} isn’t one of your services`);
  if (!codeAccepted(p.code)) out.push("The Supplier Code of Conduct hasn’t been accepted");
  for (const rule of rulesForCategory(category).filter((r) => r.required)) {
    const problem = lineProblem(lineFor(rule, p.docs, today));
    if (problem) out.push(problem);
  }
  return out;
}

export const canMatch = (p: Matchable, category: string, today: string) => blockers(p, category, today).length === 0;

/** The services this supplier can be matched for today. */
export const matchableCategories = (p: Matchable, today: string) => p.categories.filter((c) => canMatch(p, c, today));

/** Problems that stop approval: every required document for every service, and the Code. */
export function approvalProblems(p: Pick<ComplianceProfile, "categories" | "docs" | "code">, today: string): string[] {
  const out: string[] = [];
  if (!p.categories.length) out.push("No services chosen");
  if (!codeAccepted(p.code)) out.push("The Supplier Code of Conduct hasn’t been accepted");
  for (const line of checklist(p, today).filter((l) => l.rule.required)) {
    const problem = lineProblem(line);
    if (problem) out.push(problem);
  }
  return out;
}

/** Where a supplier stands on the panel, for staff and the supplier's own overview. */
export function panelState(p: Matchable, today: string): { label: string; tone: Tone; detail: string } {
  if (!p.approved) return { label: "Applicant", tone: "warn", detail: "Not in the matching pool until SMB approves the documents and assigns a tier." };
  if (p.suspendedAt) return { label: "Suspended", tone: "bad", detail: `Suspended from new jobs by SMB${p.suspendedReason ? `: ${p.suspendedReason}` : ""}.` };
  const ok = matchableCategories(p, today);
  if (!ok.length) return { label: "Not receiving jobs", tone: "bad", detail: "A required document has expired or needs attention, so no new requests can be sent." };
  if (ok.length < p.categories.length) return { label: "Partly matchable", tone: "warn", detail: `Receiving requests for ${ok.join(", ")} only.` };
  return { label: "In the matching pool", tone: "good", detail: "Receiving requests for quotes for all your services." };
}

// ---------- staff panel dashboard ----------
/** One supplier as the staff dashboard lists it (prototype supplier table). */
export type PanelRow = {
  score: number;
  /** Every required document verified, in date and the Code accepted. */
  compliant: boolean;
  /** Uploads waiting for SMB to check. */
  pending: number;
  /** The earliest expiry among the documents currently relied on. */
  nextExpiry: string | null;
  /** Days until nextExpiry (negative once passed). */
  daysToExpiry: number | null;
  problems: string[];
};

export function panelRow(p: ComplianceProfile, today: string): PanelRow {
  const lines = checklist(p, today);
  const expiries = lines
    .filter((l) => l.rule.required)
    .map((l) => (l.state === "expired" ? l.latest?.expiresOn : l.valid?.expiresOn))
    .filter((d): d is string => Boolean(d))
    .sort();
  const problems = approvalProblems(p, today);
  const nextExpiry = expiries[0] ?? null;
  return {
    score: complianceScore(p, today),
    compliant: problems.length === 0,
    pending: p.docs.filter((d) => d.status === "pending").length,
    nextExpiry,
    daysToExpiry: nextExpiry ? daysFrom(today, nextExpiry) : null,
    problems,
  };
}

export type PanelFilter = "compliant" | "noncompliant" | "pending" | "exp30" | "exp60";
export const PANEL_FILTERS: PanelFilter[] = ["compliant", "noncompliant", "pending", "exp30", "exp60"];

/** The stat-tile filters on the staff dashboard. Expiring tiles include anything already expired. */
export function matchesFilter(r: PanelRow, f: PanelFilter): boolean {
  switch (f) {
    case "compliant":
      return r.compliant;
    case "noncompliant":
      return !r.compliant;
    case "pending":
      return r.pending > 0;
    case "exp30":
      return r.daysToExpiry != null && r.daysToExpiry <= 30;
    case "exp60":
      return r.daysToExpiry != null && r.daysToExpiry <= 60;
  }
}

/** The badge for an expiry date (prototype: red within 30 days, amber within 90). */
export function expiryBadge(expiresOn: string | null, today: string): { label: string; tone: Tone } | null {
  if (!expiresOn) return null;
  const d = daysFrom(today, expiresOn);
  if (d < 0) return { label: `Expired ${formatDate(expiresOn)}`, tone: "bad" };
  if (d <= 30) return { label: `Expires ${formatDate(expiresOn)} (${d} ${d === 1 ? "day" : "days"})`, tone: "bad" };
  if (d <= 90) return { label: `Expires ${formatDate(expiresOn)}`, tone: "warn" };
  return { label: `Valid to ${formatDate(expiresOn)}`, tone: "good" };
}

// ---------- expiry reminders ----------
/** Reminders before a document expires (Supplier Code 7.2 asks for renewals 14 days ahead), and a suspension notice on expiry. */
export type ReminderStage = "60" | "30" | "14" | "expired";
export const REMINDER_STAGES: ReminderStage[] = ["60", "30", "14", "expired"];

export function reminderStage(expiresOn: string, today: string): ReminderStage | null {
  const d = daysFrom(today, expiresOn);
  if (d < 0) return "expired";
  if (d <= 14) return "14";
  if (d <= 30) return "30";
  if (d <= 60) return "60";
  return null;
}

/**
 * Which reminders are due: for each document that currently covers a requirement (the verified
 * one with the latest expiry), the stage it's reached, unless that stage was already sent or the
 * supplier has uploaded a renewal since. Late runs send only the current stage, not the missed ones.
 */
export function dueReminders(docs: ComplianceDoc[], sent: { documentId: string; stage: ReminderStage }[], today: string): { doc: ComplianceDoc; stage: ReminderStage }[] {
  const out: { doc: ComplianceDoc; stage: ReminderStage }[] = [];
  const byKey = new Map<string, ComplianceDoc[]>();
  for (const d of docs) byKey.set(`${d.supplierId}:${d.requirement}`, [...(byKey.get(`${d.supplierId}:${d.requirement}`) ?? []), d]);
  for (const group of byKey.values()) {
    const current = group
      .filter((d) => d.status === "verified" && d.expiresOn)
      .sort((a, b) => b.expiresOn!.localeCompare(a.expiresOn!))[0];
    if (!current) continue;
    if (group.some((d) => d.id !== current.id && d.status !== "rejected" && d.uploadedAt > current.uploadedAt)) continue;
    const stage = reminderStage(current.expiresOn!, today);
    if (!stage || sent.some((s) => s.documentId === current.id && s.stage === stage)) continue;
    out.push({ doc: current, stage });
  }
  return out;
}

// ---------- KPI targets (Supplier Code 10.7) ----------
export type KpiLine = { key: "time" | "cost" | "quality" | "satisfaction"; label: string; target: string; actual: string | null; pass: boolean | null; action: string };

export function kpiTargets(k: { kpiTime: number | null; kpiCost: number | null; kpiQuality: number | null; csat: number | null }): KpiLine[] {
  const pct = (v: number | null) => (v == null ? null : `${Math.round(v)}%`);
  return [
    { key: "time", label: "Time (quotes and delivery on time)", target: "90% or more", actual: pct(k.kpiTime), pass: k.kpiTime == null ? null : k.kpiTime >= 90, action: "Alert; review required after 2 consecutive months" },
    { key: "cost", label: "Cost (jobs on budget)", target: "95% or more", actual: pct(k.kpiCost), pass: k.kpiCost == null ? null : k.kpiCost >= 95, action: "Alert; written remediation plan required" },
    { key: "quality", label: "Quality (jobs with no rework)", target: "80% or more", actual: pct(k.kpiQuality), pass: k.kpiQuality == null ? null : k.kpiQuality >= 80, action: "Alert; root-cause analysis required within 10 days" },
    { key: "satisfaction", label: "Customer satisfaction", target: "4.0 / 5 or more", actual: k.csat == null ? null : `${k.csat.toFixed(1)} / 5`, pass: k.csat == null ? null : k.csat >= 4, action: "Alert; review meeting required" },
  ];
}

// ---------- customer monitoring (prototype "Customers" tab) ----------
export type MonitorJob = {
  category: string;
  status: "quotes" | "underway" | "completed" | "cancelled";
  customerPrice: number | null;
  supplierPrice: number | null;
  supplierId: string | null;
  satisfaction: number | null;
  supplierErrors: number;
  changeRequests: number;
  /** The latest thing that happened on it: created, awarded or completed. */
  lastAt: string;
};

export type CustomerMonitor = {
  spend: number;
  smbRevenue: number;
  jobs: number;
  requests: number;
  csat: number | null;
  lastActive: string;
  reworkJobs: number;
  changeRequests: number;
  suppliersUsed: number;
  spendByCategory: [string, number][];
};

export function monitorCustomer(joinedAt: string, list: MonitorJob[]): CustomerMonitor {
  const awarded = list.filter((j) => (j.status === "underway" || j.status === "completed") && j.customerPrice != null);
  const rated = list.filter((j) => j.satisfaction != null);
  const byCat = new Map<string, number>();
  for (const j of awarded) byCat.set(j.category, (byCat.get(j.category) ?? 0) + j.customerPrice!);
  return {
    spend: awarded.reduce((a, j) => a + j.customerPrice!, 0),
    smbRevenue: Math.round(awarded.reduce((a, j) => a + (j.supplierPrice == null ? 0 : j.customerPrice! - j.supplierPrice), 0) * 100) / 100,
    jobs: awarded.length,
    requests: list.length,
    csat: rated.length ? Math.round((rated.reduce((a, j) => a + j.satisfaction!, 0) / rated.length) * 10) / 10 : null,
    lastActive: [joinedAt, ...list.map((j) => j.lastAt)].sort().at(-1)!,
    reworkJobs: list.filter((j) => j.supplierErrors > 0).length,
    changeRequests: list.reduce((a, j) => a + j.changeRequests, 0),
    suppliersUsed: new Set(awarded.map((j) => j.supplierId).filter(Boolean)).size,
    spendByCategory: [...byCat.entries()].sort((a, b) => b[1] - a[1]),
  };
}

export type CustomerStatus = "Active" | "Quiet" | "Dormant" | "Not converted";

export function customerStatus(m: Pick<CustomerMonitor, "jobs" | "lastActive">, today: string): { label: CustomerStatus; tone: Tone } {
  if (!m.jobs) return { label: "Not converted", tone: "bad" };
  const ago = -daysFrom(today, m.lastActive.slice(0, 10));
  if (ago <= 30) return { label: "Active", tone: "good" };
  if (ago <= 90) return { label: "Quiet", tone: "warn" };
  return { label: "Dormant", tone: "bad" };
}

/** At risk: has bought, then gone quiet for over 60 days, or rates us below 3.5. */
export function isAtRisk(m: Pick<CustomerMonitor, "jobs" | "lastActive" | "csat">, today: string): boolean {
  if (!m.jobs) return false;
  return -daysFrom(today, m.lastActive.slice(0, 10)) > 60 || (m.csat != null && m.csat < 3.5);
}
