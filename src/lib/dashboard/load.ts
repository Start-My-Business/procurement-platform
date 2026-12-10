import "server-only";
import { cache } from "react";
import { getAuditRepo } from "@/lib/audit/repo";
import { getRepo } from "@/lib/procurement/repo";
import { today } from "@/lib/procurement/domain";
import { requireCustomer, type Session } from "@/lib/session";
import { effectiveChecks, stageById, stageStatus } from "@/lib/toolkit/domain";
import { getJourneyRepo } from "@/lib/toolkit/repo";
import { buildFigures, figuresHash, type ContractInput, type DashboardInputs, type RoadmapStep, type Snapshot } from "./domain";
import { getSnapshotRepo } from "./repo";

/** Everything the dashboard reads, in customer prices only. */
async function inputsFor(session: Session): Promise<DashboardInputs> {
  const procurement = await getRepo(session);
  const audits = await getAuditRepo({ kind: "business", session });
  const journeys = await getJourneyRepo(session);
  const [requests, suppliers, audit, evidence, journey, links] = await Promise.all([
    procurement.listRequests(),
    procurement.listSuppliers(),
    audits.latest(),
    audits.evidence(),
    journeys.get(),
    journeys.links(),
  ]);

  const contracts: ContractInput[] = evidence
    .filter((e) => e.kind === "contract")
    .map((e) => {
      const d = e.data as Partial<Omit<ContractInput, "id">>;
      return { id: e.id, title: d.title ?? "Contract", counterparty: d.counterparty ?? null, renewalDate: d.renewalDate ?? null, autoRenews: d.autoRenews ?? null };
    });

  let roadmapNext: RoadmapStep | null = null;
  const stage = journey ? stageById(journey.currentStage) : undefined;
  if (journey && stage && stageStatus(stage, journey.progress, links, journey.choices) !== "done") {
    const ticked = new Set(effectiveChecks(stage, journey.progress, links));
    const i = stage.checks.findIndex((_, n) => !ticked.has(n));
    if (i >= 0) roadmapNext = { title: stage.label, text: stage.checks[i], href: `/toolkit?stage=${stage.id}` };
  }

  return {
    today: today(),
    requests,
    suppliers: suppliers.map((s) => ({ id: s.id, name: s.name, approved: s.approved })),
    audit: audit ? { id: audit.id, createdAt: audit.createdAt, scores: audit.scores, findings: audit.findings } : null,
    contracts,
    roadmapNext,
  };
}

/**
 * The dashboard's figures and the records behind them. The stored snapshot is replaced whenever
 * the figures worked out from today's records differ from it, so a finished job, a supplier's
 * update or a new audit shows straight away. Once per request: React's cache matches on the
 * argument, and each call to requireCustomer() returns a new session object, so it's keyed on a string.
 */
export const loadDashboard = (session: Session) => loadFor(`${session.userId}:${session.orgId}`);

const loadFor = cache(async (key: string): Promise<{ inputs: DashboardInputs; snapshot: Snapshot }> => {
  const session = await requireCustomer();
  if (key !== `${session.userId}:${session.orgId}`) throw new Error("dashboard: the session changed during the request");
  const inputs = await inputsFor(session);
  const figures = buildFigures(inputs);
  const hash = figuresHash(figures);
  const repo = await getSnapshotRepo(session);
  const stored = await repo.load().catch((e) => (console.error("dashboard: couldn't read the snapshot", e), null));
  if (stored && stored.hash === hash) return { inputs, snapshot: stored };
  const snapshot = { asOf: new Date().toISOString(), hash, figures };
  await repo.save(snapshot).catch((e) => console.error("dashboard: couldn't save the snapshot", e));
  return { inputs, snapshot };
});
