"use server";
// Every function here can be called directly over the network, so each one works out who is
// calling (a signed-in business or a signed-out visitor with their audit key) and validates its
// input. The repo, and in Supabase the database functions, enforce consent and ownership again.
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import type { FormState } from "@/components/action-form";
import { AUDIT_CONSENT_VERSION, auditConsentText } from "@/content/audit-consent-v2";
import { extractAccounts, reviewContract, type ExtractedAccounts, type ExtractedContract } from "@/lib/audit/ai";
import { getCompany, LookupError } from "@/lib/audit/companies-house";
import { PROVIDERS, providerName, sampleConnection, type ConnectionData } from "@/lib/audit/connections";
import { isLiveJurisdiction, JURISDICTIONS, RATE_LIMITS, type CompanyRecord, type Figures } from "@/lib/audit/domain";
import { getAuditRepo, type AuditRepo } from "@/lib/audit/repo";
import { runAudit } from "@/lib/audit/run";
import { auditViewer, callerHash } from "@/lib/audit/visitor";
import { applyFixes, suggestFixes, undoFix } from "@/lib/audit/fixes";
import { normaliseWebsite, WebsiteError } from "@/lib/audit/website";
import { authorizeEndpoint, authorizeLink, normaliseSite, SMB_WP_APP_ID, WpError } from "@/lib/audit/wordpress";
import { auditedSite, CALLBACK_PATH, rememberPending, saveConnection } from "@/lib/audit/wp-connect";
import { isDemoMode } from "@/lib/env";
import { getPlatformRepo } from "@/lib/platform/repo";
import { ActionError } from "@/lib/procurement/errors";
import { requireCustomer } from "@/lib/session";

const MAX_PDF = 10 * 1024 * 1024;
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";

async function owner(create = false): Promise<{ repo: AuditRepo; business: boolean }> {
  const v = await auditViewer({ create });
  if (v.session && !v.owner) throw new ActionError("The health audit is for customer businesses. Switch to your business account to run one.");
  if (!v.owner) throw new ActionError("Your audit session has expired. Start again.");
  return { repo: await getAuditRepo(v.owner), business: v.owner.kind === "business" };
}
/** Free without an account (P3-26): the caller's own audit repo, business or visitor. */
const mine = async (): Promise<AuditRepo> => (await owner()).repo;
async function attempt(fn: () => Promise<void | string>): Promise<FormState> {
  try {
    const ok = await fn();
    refresh();
    return ok ? { ok } : {};
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}

// ---------- consent ----------
export async function consentAction(_: FormState, form: FormData): Promise<FormState> {
  const decision = form.get("decision");
  if (decision !== "agree" && decision !== "decline") return { error: "Choose agree or decline." };
  try {
    const { repo } = await owner(true);
    await repo.recordConsent(decision === "agree", auditConsentText(), AUDIT_CONSENT_VERSION);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  // Carry on with the company name and website they came with, if any.
  const carry = new URLSearchParams(
    (["q", "w"] as const).flatMap((k) => {
      const v = form.get(k);
      return typeof v === "string" && v.trim() ? [[k, v.trim().slice(0, k === "q" ? 160 : 300)]] : [];
    })
  );
  redirect(decision === "agree" ? `/health-audit/start${carry.size ? `?${carry}` : ""}` : "/health-audit/consent?declined=1");
}

export async function withdrawConsentAction(): Promise<FormState> {
  try {
    const { repo } = await owner();
    await repo.recordConsent(false, auditConsentText(), AUDIT_CONSENT_VERSION);
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  redirect("/health-audit/consent?withdrawn=1");
}

// ---------- running the audit ----------
const RunSchema = z.object({
  j: z.enum(JURISDICTIONS),
  n: z.string().trim().max(20).optional(),
  name: z.string().trim().max(160).optional(),
  w: z.string().trim().max(300).optional(),
});

function manualCompany(name: string, jurisdiction: string): CompanyRecord {
  return {
    source: "manual", name, number: null, jurisdiction, type: null, status: null, incorporated: null, address: null, sicCodes: [], directors: [], pscCount: null,
    accounts: null, confirmation: null, outstandingCharges: null, insolvencyHistory: null, lastShareAllotment: null,
  };
}

async function audit(repo: AuditRepo, company: CompanyRecord, website: string | null): Promise<string> {
  const latest = await repo.latest();
  const result = await runAudit({ company, website, evidence: await repo.evidence(), previous: latest?.findings ?? [] });
  return repo.save(result);
}

async function limited(repo: AuditRepo, isBusiness: boolean) {
  if (isBusiness) return;
  if (!(await repo.rateLimit("audit", await callerHash(), RATE_LIMITS.audit, 3600))) throw new ActionError("You’ve run a lot of audits from here. Try again in an hour.");
}

export async function runAuditAction(_: FormState, form: FormData): Promise<FormState> {
  const p = RunSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  let id: string;
  try {
    const { repo, business: isBusiness } = await owner();
    if (!(await repo.consent())?.granted) redirect("/health-audit/consent");
    let company: CompanyRecord | null;
    if (isLiveJurisdiction(p.data.j)) {
      company = p.data.n ? await getCompany(p.data.n) : null;
      if (!company) return { error: "We couldn’t find that company at Companies House. Search again." };
    } else {
      if (!p.data.name) return { error: "Enter your business name." };
      company = manualCompany(p.data.name, p.data.j);
    }
    const website = p.data.w ? normaliseWebsite(p.data.w).toString() : null;
    // Count only audits that will actually run, not ones refused above.
    await limited(repo, isBusiness);
    id = await audit(repo, company, website);
  } catch (e) {
    if (e instanceof ActionError || e instanceof LookupError || e instanceof WebsiteError) return { error: e.message };
    throw e;
  }
  redirect(`/health-audit/results/${id}`);
}

/** Run again with the same company and website: fresh public data, plus anything added since. */
export async function rerunAction(_: FormState, form: FormData): Promise<FormState> {
  const auditId = z.string().min(1).max(64).safeParse(form.get("auditId"));
  if (!auditId.success) return { error: "Choose an audit to run again." };
  let id: string;
  try {
    const { repo, business: isBusiness } = await owner();
    const prev = await repo.get(auditId.data);
    if (!prev) return { error: "We couldn’t find that audit." };
    await limited(repo, isBusiness);
    const company = prev.company.source !== "manual" && prev.company.number ? ((await getCompany(prev.company.number)) ?? prev.company) : prev.company;
    id = await audit(repo, company, prev.website);
  } catch (e) {
    if (e instanceof ActionError || e instanceof LookupError || e instanceof WebsiteError) return { error: e.message };
    throw e;
  }
  redirect(`/health-audit/results/${id}`);
}

// ---------- findings ----------
export async function setFindingStatusAction(_: FormState, form: FormData): Promise<FormState> {
  const p = z.object({ findingId: z.string().min(1).max(64), status: z.enum(["open", "done", "dismissed"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  return attempt(async () => {
    await (await mine()).setFindingStatus(p.data.findingId, p.data.status);
    return p.data.status === "open" ? "Marked as open again." : p.data.status === "done" ? "Marked as done." : "Dismissed. It won’t appear in your quick wins.";
  });
}

// ---------- deepening the audit (free, no account needed) ----------
const money = z.union([z.literal(""), z.coerce.number().min(-1_000_000_000).max(1_000_000_000)]).transform((v) => (v === "" ? null : Math.round(v)));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the year end date");
const FiguresSchema = z.object({ periodEnd: date, turnover: money, netProfit: money, cash: money, debtors: money, creditors: money, netAssets: money });
const PrevSchema = z.object({ periodEnd: z.union([z.literal(""), date]), turnover: money, netProfit: money, cash: money, debtors: money, creditors: money, netAssets: money });

export type ReadState<T> = { values?: T; error?: string; note?: string; stamp?: number };

async function pdfFrom(form: FormData): Promise<ArrayBuffer> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new ActionError("Choose a PDF to upload.");
  if (file.size > MAX_PDF) throw new ActionError(`The file must be 10 MB or smaller. This one is ${(file.size / 1024 / 1024).toFixed(1)} MB.`);
  const bytes = await file.arrayBuffer();
  if (Buffer.from(bytes.slice(0, 5)).toString("latin1") !== "%PDF-") throw new ActionError("That file isn’t a PDF.");
  return bytes;
}

/** Claude reads the figures from the accounts; the owner checks them before they're saved. */
export async function readAccountsAction(_: ReadState<ExtractedAccounts>, form: FormData): Promise<ReadState<ExtractedAccounts>> {
  try {
    await mine();
    const values = await extractAccounts(await pdfFrom(form));
    if (!values) return { error: "We couldn’t read the figures from that file. Type them in below instead.", stamp: Date.now() };
    return { values, note: "Check these against your accounts, correct anything that’s wrong, then save. We don’t keep the file.", stamp: Date.now() };
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}

export async function saveAccountsAction(_: FormState, form: FormData): Promise<FormState> {
  const raw = Object.fromEntries(form);
  const cur = FiguresSchema.safeParse(Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith("prev_"))));
  if (!cur.success) return { error: firstIssue(cur.error) };
  const prev = PrevSchema.safeParse(Object.fromEntries(Object.entries(raw).filter(([k]) => k.startsWith("prev_")).map(([k, v]) => [k.slice(5), v])));
  if (!prev.success) return { error: firstIssue(prev.error) };
  const source = raw.source === "document" ? "document" : "typed";
  const figures: Figures[] = [{ ...cur.data, source }];
  if (prev.data.periodEnd) {
    if (prev.data.periodEnd >= cur.data.periodEnd) return { error: "The previous year must end before the latest year." };
    figures.push({ ...prev.data, periodEnd: prev.data.periodEnd, source });
  }
  return attempt(async () => {
    await (await mine()).addEvidence({ kind: "accounts", data: { figures }, source, file: null });
    return "Saved. Run the audit again to include these figures.";
  });
}

const yn = z.enum(["yes", "no", ""]).transform((v) => (v === "" ? null : v === "yes"));
const ContractFormSchema = z.object({
  title: z.string().trim().min(2, "Say what the contract is").max(80),
  counterparty: z.string().trim().max(120).transform((v) => v || null),
  renewalDate: z.union([z.literal(""), date]).transform((v) => v || null),
  autoRenews: yn,
  noticeDays: z.union([z.literal(""), z.coerce.number().int().min(0).max(730)]).transform((v) => (v === "" ? null : v)),
  changeOfControl: yn,
  confidentiality: yn,
  ipAssignment: yn,
});

export async function readContractAction(_: ReadState<ExtractedContract>, form: FormData): Promise<ReadState<ExtractedContract>> {
  try {
    await mine();
    const values = await reviewContract(await pdfFrom(form));
    if (!values) return { error: "We couldn’t read that contract. Fill in the checklist below instead.", stamp: Date.now() };
    return { values, note: "Check each answer against the contract, correct anything that’s wrong, then save. We don’t keep the file.", stamp: Date.now() };
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}

export async function saveContractAction(_: FormState, form: FormData): Promise<FormState> {
  const p = ContractFormSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: firstIssue(p.error) };
  const source = form.get("source") === "document" ? "document" : "typed";
  return attempt(async () => {
    await (await mine()).addEvidence({ kind: "contract", data: p.data, source, file: null });
    return "Saved. Run the audit again to include this contract.";
  });
}

export async function connectAction(_: FormState, form: FormData): Promise<FormState> {
  const p = z.enum(PROVIDERS.map((x) => x.id) as [string, ...string[]]).safeParse(form.get("provider"));
  if (!p.success) return { error: "Choose what to connect." };
  const provider = p.data as ConnectionData["provider"];
  return attempt(async () => {
    const { repo, business: isBusiness } = await owner();
    if (isDemoMode) {
      const data = sampleConnection(provider);
      await repo.addEvidence({ kind: "connection", data, source: "sample", file: null });
      return `Connected ${providerName(provider)} with sample data. Run the audit again to include it.`;
    }
    // No provider chosen yet (B5): record that they want it, so SMB can follow up.
    const data: ConnectionData = { provider, status: "requested", subscriptions: [], figures: [] };
    await repo.addEvidence({ kind: "connection", data, source: "connection", file: null });
    const session = isBusiness ? await requireCustomer() : null;
    if (session) await (await getPlatformRepo(session)).logEvent({ entityType: "audit_evidence", entityId: provider, action: "connection requested", after: { provider } });
    return `Thanks. Connecting ${providerName(provider)} isn’t available yet; we’ve noted that you want it and will let you know.`;
  });
}

export async function removeEvidenceAction(_: FormState, form: FormData): Promise<FormState> {
  const id = z.string().min(1).max(64).safeParse(form.get("id"));
  if (!id.success) return { error: "Choose what to remove." };
  return attempt(async () => {
    await (await mine()).removeEvidence(id.data);
    return "Removed. Run the audit again to update your results.";
  });
}

// ---------- the WordPress connector and SEO fixes (docs/DECISIONS.md P3-19 to P3-23) ----------
const ConnectSchema = z.object({
  site: z.string().trim().min(4, "Enter your website address.").max(300),
  username: z.string().trim().min(1, "Enter your WordPress username.").max(120),
  password: z.string().trim().min(8, "Paste the application password WordPress gave you.").max(200),
});

export async function connectWebsiteAction(_: FormState, form: FormData): Promise<FormState> {
  const p = ConnectSchema.safeParse({ site: form.get("site"), username: form.get("username"), password: form.get("password") });
  if (!p.success) return { error: firstIssue(p.error) };
  // The form is replaced once connected, so the confirmation is shown by the page (?done=).
  const r = await attempt(async () => {
    const repo = await mine();
    let site: string;
    try {
      site = normaliseSite(p.data.site);
    } catch (e) {
      throw new ActionError(e instanceof WpError ? e.message : "Enter your website address.");
    }
    await saveConnection(repo, { site, username: p.data.username, password: p.data.password });
    return "connected";
  });
  if (r.error) return r;
  redirect("/health-audit/deepen/website?done=connected");
}

/**
 * One click: send the owner to WordPress's "Authorise application" screen for their audited site.
 * Returns the address to open (in a popup, or this window if popups are blocked).
 */
export async function startWordPressConnectAction(popup: boolean): Promise<{ url?: string; error?: string }> {
  try {
    const repo = await mine();
    const site = await auditedSite(repo);
    const origin = (await headers()).get("origin") ?? "";
    if (!/^https?:\/\//.test(origin)) throw new ActionError("Reload the page and try again.");
    const secure = origin.startsWith("https://");
    let api = `${site}/wp-json/`;
    let authorize: string | null = null;
    if (!isDemoMode) {
      // WordPress only sends the password back to an HTTPS address.
      if (!secure) throw new ActionError("One-click connection needs SMB to be served over HTTPS. Use an application password instead.");
      try {
        ({ api, authorize } = await authorizeEndpoint(site));
      } catch (e) {
        throw new ActionError(e instanceof WpError ? e.message : "We couldn’t reach your website. Check it’s online.");
      }
      if (!authorize) throw new ActionError("Your WordPress doesn’t offer one-click connection (application passwords are turned off, often by a security plugin). Use an application password instead, or ask your web host to turn them on.");
    }
    const state = await rememberPending({ owner: repo.ownerTag, site, api, popup }, secure);
    const back = `${origin}${CALLBACK_PATH}?state=${state}`;
    if (isDemoMode) {
      // No real WordPress: act as if the owner approved, so the rest of the flow can be tried.
      return { url: `${back}&site_url=${encodeURIComponent(site)}&user_login=editor&password=demo-only` };
    }
    return { url: authorizeLink(authorize!, { appName: "Start My Business", appId: SMB_WP_APP_ID, successUrl: back, rejectUrl: `${back}&rejected=1` }) };
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
}

export async function disconnectWebsiteAction(): Promise<FormState> {
  const r = await attempt(async () => {
    await (await mine()).disconnectWebsite();
    return "disconnected";
  });
  if (r.error) return r;
  redirect("/health-audit/deepen/website?done=disconnected");
}

const auditId = z.string().min(1).max(64);
async function auditFor(repo: AuditRepo, id: unknown) {
  const p = auditId.safeParse(id);
  const a = p.success ? await repo.get(p.data) : null;
  if (!a) throw new ActionError("Audit not found.");
  return a;
}

export async function suggestFixesAction(_: FormState, form: FormData): Promise<FormState> {
  return attempt(async () => {
    const repo = await mine();
    const n = await suggestFixes(repo, await auditFor(repo, form.get("auditId")));
    return n ? `Suggested alt text for ${n} image${n === 1 ? "" : "s"}. Check each one before you apply it.` : "There’s nothing new to suggest.";
  });
}

export async function applyFixesAction(_: FormState, form: FormData): Promise<FormState> {
  const ids = form.getAll("apply").map(String).filter((x) => auditId.safeParse(x).success);
  if (!ids.length) return { error: "Tick at least one fix to apply." };
  if (ids.length > 50) return { error: "Apply up to 50 fixes at a time." };
  let r;
  try {
    const repo = await mine();
    const a = await auditFor(repo, form.get("auditId"));
    r = await applyFixes(repo, a, ids.map((id) => ({ id, text: String(form.get(`alt_${id}`) ?? "").slice(0, 300) })));
  } catch (e) {
    if (e instanceof ActionError) return { error: e.message };
    throw e;
  }
  refresh(); // show each fix's outcome, including failures
  const made = `${r.applied} fix${r.applied === 1 ? "" : "es"} applied${isDemoMode ? " (simulated in demo mode)" : ""}.`;
  if (r.failed && !r.applied) return { error: "None could be applied. See the reason under each one." };
  return { ok: r.failed ? `${made} ${r.failed} couldn’t be: see the reason under each one.` : made };
}

export async function undoFixAction(_: FormState, form: FormData): Promise<FormState> {
  const id = auditId.safeParse(form.get("fixId"));
  if (!id.success) return { error: "Choose a fix to undo." };
  let to = "";
  const r = await attempt(async () => {
    const repo = await mine();
    const a = await auditFor(repo, form.get("auditId"));
    const { skipped } = await undoFix(repo, a, id.data);
    to = `/health-audit/results/${a.id}/fixes?done=${skipped ? "undone_partly" : "undone"}`;
    return "undone";
  });
  if (r.error) return r;
  redirect(to);
}
