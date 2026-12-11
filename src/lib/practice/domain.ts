// The accountant portal's rules (BUILD_SPEC Phase 7): reading a client list exported from
// practice software, spotting duplicates, where each client is up to, who may be checked, the
// order of the client book, and the revenue credited to the practice.
// Pure functions, no database or UI code (see domain.test.ts).
import { normaliseCompanyNumber } from "@/lib/audit/domain";

// ---------- Placeholders (docs/DECISIONS.md P7-1 to P7-9) ----------
/** Rows in one import. Placeholder (P7-6). */
export const IMPORT_MAX = 500;
/** Health checks run in one go. Placeholder (P7-6). */
export const BATCH_SIZE = 10;
/** How long an accountant's invitation link works. Placeholder. */
export const ACCOUNTANT_INVITE_DAYS = 14;
/** Findings shown in the "Send results" email and on the client's page. */
export const TOP_FINDINGS = 3;

/** What the client agrees to, word for word. Stored with their answer (P7-1). */
export const CLIENT_CONSENT_VERSION = "practice-sharing-v1";
export function clientConsentWording(practiceName: string): string {
  return [
    `${practiceName} has asked Start My Business (SMB) to run a free health check on your business.`,
    "If you agree, SMB will check public information about your business: its Companies House record and, if your accountant gave us one, your website.",
    `SMB will share the findings with ${practiceName}. We won't contact you about anything else unless you choose to join SMB.`,
    `If you join SMB through this invitation, we'll tell ${practiceName} how much you spend on work you order through SMB. We won't share anything else about your account.`,
    "You can withdraw at any time from this page. Your health check is then deleted straight away.",
  ].join("\n\n");
}

// ---------- Reading the CSV ----------
export type ImportRow = {
  line: number;
  name: string;
  companyNumber: string | null;
  /** What was typed in the number column, when it isn't a valid UK company number. */
  badNumber: string | null;
  contactName: string | null;
  contactEmail: string | null;
  website: string | null;
};

const COLUMNS: Record<keyof Omit<ImportRow, "line" | "badNumber">, string[]> = {
  name: ["client name", "client", "company name", "business name", "name", "company", "business", "organisation", "organization"],
  companyNumber: ["company number", "company no", "company reg", "registration number", "company registration number", "crn", "number", "reg no", "companies house number"],
  contactName: ["contact name", "contact", "main contact", "director", "client contact"],
  contactEmail: ["contact email", "email", "email address", "e-mail", "client email"],
  website: ["website", "web", "url", "web address", "site"],
};

/**
 * Splits CSV text into rows of cells. Handles quotes, commas and line breaks inside quotes. Cells
 * split on commas, semicolons and tabs alike, unless one separator is given.
 */
export function splitCsv(text: string, sep?: "," | ";" | "\t"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (sep ? ch === sep : ch === "," || ch === ";" || ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

const norm = (h: string) => h.toLowerCase().replace(/[_\-.:#]/g, " ").replace(/\s+/g, " ").trim();

/** Which column holds what. Exact header names first, then the first header that contains one. */
function mapHeader(header: string[]): Partial<Record<keyof typeof COLUMNS, number>> {
  const h = header.map(norm);
  const out: Partial<Record<keyof typeof COLUMNS, number>> = {};
  const taken = new Set<number>();
  for (const pass of ["exact", "contains"] as const) {
    for (const [key, names] of Object.entries(COLUMNS) as [keyof typeof COLUMNS, string[]][]) {
      if (out[key] !== undefined) continue;
      for (const n of names) {
        const i = h.findIndex((x, j) => !taken.has(j) && (pass === "exact" ? x === n : x.includes(n)));
        if (i >= 0) {
          out[key] = i;
          taken.add(i);
          break;
        }
      }
    }
  }
  return out;
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const clip = (v: string | undefined, max: number) => {
  const t = (v ?? "").trim();
  return t ? t.slice(0, max) : null;
};
/** "example.com" → "https://example.com". Anything that isn't a plain web address is dropped. */
export function cleanWebsite(raw: string | null): string | null {
  if (!raw) return null;
  const v = raw.trim();
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".") || u.username || u.password) return null;
    return u.toString().slice(0, 300);
  } catch {
    return null;
  }
}

export type ParsedCsv = { rows: ImportRow[]; problems: string[]; tooMany: boolean };

/** Reads an exported client list. The first row must be the column names; only a name is required. */
export function parseClientCsv(text: string, max = IMPORT_MAX): ParsedCsv {
  const all = splitCsv(text);
  if (!all.length) return { rows: [], problems: ["The file is empty."], tooMany: false };
  const cols = mapHeader(all[0]);
  if (cols.name === undefined) {
    return { rows: [], problems: ["We couldn't find a column for the client's name. The first row must have the column names, for example: Client name, Company number, Contact name, Contact email, Website."], tooMany: false };
  }
  const problems: string[] = [];
  const rows: ImportRow[] = [];
  const body = all.slice(1);
  for (const [i, cells] of body.slice(0, max).entries()) {
    const line = i + 2;
    const at = (k: keyof typeof COLUMNS) => (cols[k] === undefined ? undefined : cells[cols[k]!]);
    const name = clip(at("name"), 160);
    if (!name) {
      problems.push(`Row ${line}: no client name, so it was skipped.`);
      continue;
    }
    const rawNumber = clip(at("companyNumber"), 20);
    const companyNumber = rawNumber ? normaliseCompanyNumber(rawNumber) : null;
    const email = clip(at("contactEmail"), 200);
    rows.push({
      line,
      name,
      companyNumber,
      badNumber: rawNumber && !companyNumber ? rawNumber : null,
      contactName: clip(at("contactName"), 120),
      contactEmail: email && EMAIL.test(email) ? email.toLowerCase() : null,
      website: cleanWebsite(clip(at("website"), 300)),
    });
    if (email && !EMAIL.test(email)) problems.push(`Row ${line}: "${email.slice(0, 60)}" isn't an email address, so it was left out.`);
  }
  return { rows, problems, tooMany: body.length > max };
}

// ---------- De-duplication ----------
/** The same client: the same company number, or (without one) the same name and email. */
export const clientKey = (c: { name: string; companyNumber: string | null; contactEmail?: string | null }) =>
  c.companyNumber ?? `name:${c.name.toLowerCase().replace(/\b(ltd|limited|llp|plc)\b\.?/g, "").replace(/[^a-z0-9]+/g, "")}|${(c.contactEmail ?? "").toLowerCase()}`;

export type RowPlan = "new" | "elsewhere" | "duplicate_in_file" | "already_yours";
export const ROW_PLAN_LABEL: Record<RowPlan, { label: string; tone: "good" | "warn" | "neutral" | "bad" }> = {
  new: { label: "New client", tone: "good" },
  elsewhere: { label: "Already with another practice", tone: "warn" },
  duplicate_in_file: { label: "Duplicate in this file", tone: "neutral" },
  already_yours: { label: "Already on your list", tone: "neutral" },
};

/**
 * What happens to each row. Duplicates (in the file, or already on the list) are skipped.
 * A company another practice already has is still added, marked as theirs (P7-2).
 */
export function planImport<T extends Pick<ImportRow, "name" | "companyNumber" | "contactEmail">>(
  rows: T[],
  existing: { name: string; companyNumber: string | null; contactEmail: string | null }[],
  elsewhere: ReadonlySet<string>
): (T & { plan: RowPlan })[] {
  const mine = new Set(existing.map(clientKey));
  const seen = new Set<string>();
  return rows.map((r) => {
    const key = clientKey(r);
    let plan: RowPlan = "new";
    if (mine.has(key)) plan = "already_yours";
    else if (seen.has(key)) plan = "duplicate_in_file";
    else if (r.companyNumber && elsewhere.has(r.companyNumber)) plan = "elsewhere";
    seen.add(key);
    return { ...r, plan };
  });
}
export const toImport = <T extends { plan: RowPlan }>(rows: T[]) => rows.filter((r) => r.plan === "new" || r.plan === "elsewhere");

// ---------- A client and where they're up to ----------
export type ClientConsent = { granted: boolean; at: string } | null;
export type ClientAudit = { id: string; at: string; overall: number | null; coverage: number; high: number; findings: number; sample: boolean };
export type PracticeClient = {
  id: string;
  name: string;
  companyNumber: string | null;
  contactName: string | null;
  contactEmail: string | null;
  website: string | null;
  /** The name and status Companies House holds for the number (sample data without a key). */
  chName: string | null;
  chStatus: string | null;
  chSample: boolean;
  /** Another practice brought this company in first. They keep it (P7-2). */
  elsewhere: boolean;
  createdAt: string;
  consentAskedAt: string | null;
  consent: ClientConsent;
  audit: ClientAudit | null;
  resultsSentAt: string | null;
  joinedAt: string | null;
};

export type ClientStage = "elsewhere" | "no_email" | "to_ask" | "asked" | "declined" | "no_number" | "to_check" | "checked" | "sent" | "joined";
export const STAGE: Record<ClientStage, { label: string; tone: "good" | "warn" | "bad" | "neutral" | "brand"; next: string }> = {
  elsewhere: { label: "With another practice", tone: "neutral", next: "Another practice brought this client to SMB first." },
  no_email: { label: "No contact email", tone: "warn", next: "Add a contact email (import them again with one) to ask for consent." },
  to_ask: { label: "Consent needed", tone: "warn", next: "Ask the client for consent." },
  asked: { label: "Waiting for consent", tone: "neutral", next: "We've emailed the client. Nothing happens until they agree." },
  declined: { label: "Declined", tone: "bad", next: "The client said no, or withdrew. Their health check isn't run." },
  no_number: { label: "No company number", tone: "warn", next: "The health check needs a company number." },
  to_check: { label: "Ready to check", tone: "brand", next: "Run the health check." },
  checked: { label: "Checked", tone: "good", next: "Send the client their results." },
  sent: { label: "Results sent", tone: "good", next: "Waiting for the client to join." },
  joined: { label: "Joined SMB", tone: "good", next: "Credited to your practice." },
};

export function clientStage(c: Pick<PracticeClient, "elsewhere" | "contactEmail" | "consentAskedAt" | "consent" | "companyNumber" | "audit" | "resultsSentAt" | "joinedAt">): ClientStage {
  if (c.elsewhere) return "elsewhere";
  if (c.joinedAt) return "joined";
  if (c.consent && !c.consent.granted) return "declined";
  if (!c.consent) {
    if (c.consentAskedAt) return "asked";
    return c.contactEmail ? "to_ask" : "no_email";
  }
  if (!c.companyNumber) return "no_number";
  if (!c.audit) return "to_check";
  return c.resultsSentAt ? "sent" : "checked";
}

/**
 * Whether SMB may run this client's health check: their own latest answer is yes, the practice
 * that holds them is this one, and there's a company number. The database checks the same (P7-1).
 */
export const canCheck = (c: Pick<PracticeClient, "elsewhere" | "consent" | "companyNumber">) => !c.elsewhere && c.consent?.granted === true && Boolean(c.companyNumber);
export const canAsk = (c: Pick<PracticeClient, "elsewhere" | "contactEmail" | "consent" | "joinedAt">) => !c.elsewhere && Boolean(c.contactEmail) && !c.joinedAt && c.consent?.granted !== true;
export const canSend = (c: Pick<PracticeClient, "elsewhere" | "consent" | "audit" | "contactEmail" | "joinedAt">) =>
  !c.elsewhere && c.consent?.granted === true && Boolean(c.audit) && Boolean(c.contactEmail) && !c.joinedAt;

/**
 * Splits a selection for the batch health check: who'll be checked, and why the rest won't.
 * Clients who've joined SMB run their own health audit, so they're skipped too.
 */
export function batchFor<T extends Pick<PracticeClient, "id" | "elsewhere" | "consent" | "companyNumber" | "joinedAt">>(clients: T[], size = BATCH_SIZE) {
  const ok = clients.filter((c) => canCheck(c) && !c.joinedAt);
  return {
    run: ok.slice(0, size),
    later: ok.slice(size),
    noConsent: clients.filter((c) => !c.elsewhere && c.consent?.granted !== true),
    noNumber: clients.filter((c) => !c.elsewhere && c.consent?.granted === true && !c.companyNumber),
    elsewhere: clients.filter((c) => c.elsewhere),
    joined: clients.filter((c) => canCheck(c) && c.joinedAt),
  };
}

/**
 * The client book: checked clients first, weakest health score first (most serious findings
 * breaking ties); then those waiting on a step; clients held by another practice last.
 */
export function rankClients<T extends PracticeClient>(clients: T[]): T[] {
  const group = (c: T) => (c.elsewhere ? 3 : c.audit ? 0 : clientStage(c) === "to_check" ? 1 : 2);
  return [...clients].sort(
    (a, b) =>
      group(a) - group(b) ||
      (a.audit?.overall ?? 101) - (b.audit?.overall ?? 101) ||
      (b.audit?.high ?? 0) - (a.audit?.high ?? 0) ||
      a.name.localeCompare(b.name)
  );
}

export function bookCounts(clients: PracticeClient[]) {
  const stage = clients.map(clientStage);
  const n = (...s: ClientStage[]) => stage.filter((x) => s.includes(x)).length;
  return {
    clients: clients.length,
    toAsk: n("to_ask"),
    waiting: n("asked"),
    consented: clients.filter((c) => !c.elsewhere && c.consent?.granted).length,
    toCheck: n("to_check"),
    checked: clients.filter((c) => !c.elsewhere && c.audit).length,
    joined: n("joined"),
    elsewhere: n("elsewhere"),
  };
}

// ---------- Referral attribution (P7-3, P7-4) ----------
export type ReferredJob = { clientId: string; status: "quotes" | "underway" | "completed" | "cancelled"; price: number | null; awardedAt: string | null };
export type ReferralTotals = { inProgress: number; completed: number; jobs: number };

/**
 * Revenue credited to the practice: what referred clients pay (the customer price, never the
 * supplier's price or SMB's markup) for jobs awarded after they joined. Cancelled jobs and jobs
 * still collecting quotes don't count.
 */
export function referralTotals(jobs: ReferredJob[], joinedAt: Map<string, string>): { byClient: Map<string, ReferralTotals>; total: ReferralTotals } {
  const byClient = new Map<string, ReferralTotals>();
  const total: ReferralTotals = { inProgress: 0, completed: 0, jobs: 0 };
  for (const j of jobs) {
    const joined = joinedAt.get(j.clientId);
    if (!joined || !j.awardedAt || j.awardedAt < joined || j.price == null) continue;
    if (j.status !== "underway" && j.status !== "completed") continue;
    const t = byClient.get(j.clientId) ?? { inProgress: 0, completed: 0, jobs: 0 };
    const key = j.status === "underway" ? "inProgress" : "completed";
    t[key] += j.price;
    total[key] += j.price;
    t.jobs++;
    total.jobs++;
    byClient.set(j.clientId, t);
  }
  return { byClient, total };
}

// ---------- The client's invitation page ----------
export type InviteFinding = { title: string; detail: string; severity: "high" | "medium" | "low"; action: string; sample: boolean };
const SEV = { high: 0, medium: 1, low: 2 } as const;
/** The few findings to lead with: most serious first. */
export const topFindings = <T extends { severity: "high" | "medium" | "low" }>(fs: T[], n = TOP_FINDINGS) =>
  [...fs].map((f, i) => ({ f, i })).sort((a, b) => SEV[a.f.severity] - SEV[b.f.severity] || a.i - b.i).slice(0, n).map((x) => x.f);

/** Invitation links carry a random token. Only its hash is stored. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const isToken = (v: unknown): v is string => typeof v === "string" && TOKEN_PATTERN.test(v);
