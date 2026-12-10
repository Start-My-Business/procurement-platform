import "server-only";
import { randomBytes } from "node:crypto";
import { isCompaniesHouseLive, searchCompanies } from "@/lib/audit/companies-house";
import { getAuditRepo, type AuditRecord, type Owner } from "@/lib/audit/repo";
import { auditViewer, visitorKey } from "@/lib/audit/visitor";
import type { Session } from "@/lib/session";
import { classifyGoal, draftReport } from "./ai";
import {
  addCountryTasks,
  addTasks,
  auditFindingsFor,
  goalFromText,
  nameToCheck,
  replay,
  type DueReport,
  type NameCheck,
  type RealGoal,
  type Report,
  type Stage,
} from "./domain";
import { claimConcierge, getConciergeRepo, type ConciergeRepo, type Plan } from "./repo";

/** Reports (Claude and Companies House calls) per owner per hour (placeholder: docs/DECISIONS.md P6-7). */
export const REPORTS_PER_HOUR = 15;

export const newTaskId = () => randomBytes(9).toString("base64url");

export type ConciergeViewer = { session: Session | null; owner: Owner | null; repo: ConciergeRepo | null; notForYou: boolean };

/** The caller's concierge: their business's, or the visitor's (by browser key; `create` makes one). */
export async function conciergeViewer(opts: { create?: boolean } = {}): Promise<ConciergeViewer> {
  const v = await auditViewer(opts);
  if (v.session && !v.owner) return { session: v.session, owner: null, repo: null, notForYou: true };
  return { session: v.session, owner: v.owner, repo: v.owner ? await getConciergeRepo(v.owner) : null, notForYou: false };
}

/** The latest health audit for this owner, if they've run one. Never fails the concierge. */
export async function latestAudit(owner: Owner | null): Promise<AuditRecord | null> {
  if (!owner) return null;
  try {
    return await (await getAuditRepo(owner)).latest();
  } catch (e) {
    console.error("concierge: couldn't read the audit", e);
    return null;
  }
}

async function nameCheck(name: string | undefined): Promise<NameCheck | null> {
  const query = nameToCheck(name);
  if (!query) return null;
  try {
    const hits = await searchCompanies(query);
    return { query, sample: !isCompaniesHouseLive(), matches: hits.slice(0, 5).map((h) => ({ name: h.name, number: h.number, status: h.status })) };
  } catch (e) {
    console.error("concierge name check failed", e);
    return null;
  }
}

/** Writes the report that's due (Claude or template), adds its tasks to the plan, and returns the plan. */
export async function writeReport(repo: ConciergeRepo, owner: Owner, plan: Plan, due: DueReport): Promise<Plan> {
  const { answers } = replay(plan.turns);
  const allowed = await repo.underLimit(REPORTS_PER_HOUR);
  const facts: string[] = [];

  // What we've actually checked. A new business: is the name taken at Companies House?
  let check: NameCheck | null = null;
  if (answers.stage === "new" && (due.goal === "idea" || due.goal === "setup") && allowed) {
    check = await nameCheck(answers.name);
    if (check && !check.sample) facts.push(check.matches.length ? `Companies House has ${check.matches.length} companies with similar names to "${check.query}", e.g. ${check.matches[0].name}.` : `Companies House has no company called "${check.query}".`);
  }
  // An established business: what its health audit found that bears on this goal.
  if (answers.stage === "est") {
    const audit = await latestAudit(owner);
    for (const f of auditFindingsFor(due.goal, audit?.findings ?? [])) if (!f.sample) facts.push(`Health audit (${f.severity}): ${f.title}. ${f.detail}`);
  }

  const draft = await draftReport({ goal: due.goal, goalText: due.goalText, answers, facts }, allowed);
  const now = new Date().toISOString();
  let { tasks, added } = addTasks(plan.tasks, draft.body.tasks, due.goal, newTaskId, now);
  if (due.goal === "expand") {
    const c = addCountryTasks(tasks, answers.f.expand_0, newTaskId, now);
    tasks = c.tasks;
    added += c.added;
  }
  const report: Report = {
    goal: due.goal,
    goalText: due.goalText,
    intro: draft.body.intro,
    headline: draft.body.headline,
    findings: draft.body.findings,
    competitors: draft.body.competitors,
    quickFixes: draft.body.quickFixes,
    added,
    by: draft.by,
    note: draft.note,
    nameCheck: check,
    createdAt: now,
  };
  return { ...plan, tasks, reports: { ...plan.reports, [due.key]: report } };
}

/** "Tell me in your own words" for the goal question: keywords first, then Claude, else "other". */
export async function goalForText(text: string, stage: Stage, pool: RealGoal[], allowed: boolean): Promise<RealGoal | "other"> {
  return goalFromText(text, pool) ?? (allowed ? await classifyGoal(text, stage, pool) : "other");
}

/**
 * On signing in (from landingFor): bring a concierge made without an account into the business.
 * Must run before the audit claim, which forgets the browser key. Never fails sign-in.
 */
export async function claimVisitorConcierge(session: Session): Promise<{ stage: Stage | null } | null> {
  if (session.orgType !== "customer") return null;
  try {
    const key = await visitorKey();
    if (!key) return null;
    const theirs = await (await getConciergeRepo({ kind: "visitor", key })).get();
    if (!theirs || !(await claimConcierge(session, key))) return null;
    return { stage: replay(theirs.turns).answers.stage ?? null };
  } catch (e) {
    console.error("couldn't claim the visitor's concierge", e);
    return null;
  }
}

/** After "Let's fix this" raises a request, note it on the task. Never fails the request itself. */
export async function linkConciergeQuietly(session: Session, taskId: unknown, requestId: string) {
  if (typeof taskId !== "string" || !taskId) return;
  try {
    const repo = await getConciergeRepo({ kind: "business", session });
    const plan = await repo.get();
    const task = plan?.tasks.find((t) => t.id === taskId);
    if (!plan || !task || task.requestId) return;
    task.requestId = requestId;
    await repo.save(plan);
  } catch (e) {
    console.error("couldn't link the request to the concierge plan", e);
  }
}

/** A task on the business's plan, for "Let's fix this" (the procurement wizard). */
export async function conciergeTask(session: Session, taskId: unknown) {
  if (typeof taskId !== "string" || !/^[A-Za-z0-9_-]{6,40}$/.test(taskId)) return null;
  const plan = await (await getConciergeRepo({ kind: "business", session })).get();
  return plan?.tasks.find((t) => t.id === taskId) ?? null;
}
