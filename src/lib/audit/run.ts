import "server-only";
// Runs an audit: every check we can make for this business, the scores, the findings (with
// progress carried over from the last run) and the summary. Nothing here is saved; the caller
// passes the result to the repo.
import { summarise } from "./ai";
import type { ConnectionData } from "./connections";
import {
  carryOver,
  companyChecks,
  contractChecks,
  financialChecks,
  findingsFrom,
  scorePillars,
  spendChecks,
  websiteChecks,
  type CompanyRecord,
  type ContractReview,
  type Figures,
  type Finding,
} from "./domain";
import type { Evidence, NewAudit } from "./repo";
import { sourceResults } from "./sources";
import { checkWebsite } from "./website";

const todayIso = () => new Date().toISOString().slice(0, 10);

/** The figures, contracts and subscriptions the owner has added. Newest evidence wins per period. */
export function evidenceInputs(evidence: Evidence[]) {
  const figures = new Map<string, Figures>();
  const contracts: ContractReview[] = [];
  const subscriptions: { sample: boolean; items: ConnectionData["subscriptions"] } = { sample: false, items: [] };
  // evidence comes newest first
  for (const e of evidence) {
    if (e.kind === "accounts") {
      for (const f of (e.data.figures as Figures[] | undefined) ?? []) if (f.periodEnd && !figures.has(f.periodEnd)) figures.set(f.periodEnd, f);
    } else if (e.kind === "contract") {
      contracts.push({ ...(e.data as Omit<ContractReview, "id">), id: e.id.slice(0, 8) });
    } else if (e.kind === "connection") {
      const c = e.data as ConnectionData;
      if (c.status !== "sample" && c.status !== undefined) continue; // requested, not connected
      for (const f of c.figures ?? []) if (!figures.has(f.periodEnd)) figures.set(f.periodEnd, f);
      if (c.subscriptions?.length) {
        subscriptions.items.push(...c.subscriptions);
        subscriptions.sample ||= c.status === "sample";
      }
    }
  }
  return { figures: [...figures.values()], contracts, subscriptions };
}

export async function runAudit(input: { company: CompanyRecord; website: string | null; evidence: Evidence[]; previous: Pick<Finding, "ruleId" | "status" | "requestId">[] }): Promise<NewAudit> {
  const today = todayIso();
  const { company, website } = input;
  const websiteResult = website ? await checkWebsite(website, company.number) : null;
  const ev = evidenceInputs(input.evidence);

  const checks = [
    ...companyChecks(company, today),
    ...(websiteResult ? websiteChecks(websiteResult, company) : []),
    ...financialChecks(ev.figures),
    ...contractChecks(ev.contracts, today),
    ...(ev.subscriptions.items.length ? spendChecks(ev.subscriptions.items, ev.subscriptions.sample) : []),
  ];
  const scores = scorePillars(checks);
  const findings = carryOver(findingsFrom(checks), input.previous);
  const { summary, by } = await summarise(company.name, scores, findings);
  return {
    company,
    website: websiteResult?.url ?? website,
    websiteResult,
    sources: sourceResults({ company, website, websiteChecked: Boolean(websiteResult?.html) }),
    checks,
    scores,
    summary,
    summaryBy: by,
    findings,
  };
}
