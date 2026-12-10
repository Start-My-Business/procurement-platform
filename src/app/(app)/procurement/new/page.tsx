import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/ui";
import { getAuditRepo } from "@/lib/audit/repo";
import { goalLabel, serviceFor } from "@/lib/concierge/domain";
import { conciergeTask } from "@/lib/concierge/run";
import { getRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";
import { parseRoadmapRef } from "@/lib/toolkit/link";
import { NewRequestWizard, type FromFinding } from "./wizard";

export const metadata: Metadata = { title: "New request" };

async function Wizard({ searchParams }: { searchParams: PageProps<"/procurement/new">["searchParams"] }) {
  const session = await requireCustomer();
  const { finding: findingId, roadmap, concierge } = await searchParams;
  let fromFinding: FromFinding | undefined;
  // "Let's fix this" from the concierge's plan: start with the task's service filled in.
  const task = await conciergeTask(session, concierge);
  const taskService = task ? serviceFor(task) : null;
  if (task && taskService) {
    fromFinding = {
      findingId: null,
      concierge: task.id,
      source: "concierge",
      title: task.title,
      brief: { category: taskService, need: `${task.title}.${task.goal && task.goal !== "other" ? ` For my goal: ${goalLabel(task.goal).toLowerCase()}.` : ""}`.slice(0, 3000), budget: "", neededBy: "" },
      packages: await (await getRepo(session)).listPackages(taskService),
    };
  }
  // "Get a quote" from a startup roadmap stage: start with the service filled in.
  const ref = parseRoadmapRef(roadmap);
  if (ref) {
    fromFinding = {
      findingId: null,
      roadmap: `${ref.stageId}.${ref.serviceKey}`,
      source: "roadmap",
      title: `${ref.stageLabel}: ${ref.service.name}`,
      brief: { category: ref.service.category, need: `${ref.service.name}. ${ref.service.desc}`.slice(0, 3000), budget: "", neededBy: "" },
      packages: ref.service.quoteOnly ? [] : await (await getRepo(session)).listPackages(ref.service.category),
    };
  }
  // "Get quotes" from a health audit finding: start with its details filled in.
  if (typeof findingId === "string") {
    const f = await (await getAuditRepo({ kind: "business", session })).finding(findingId);
    if (f?.category) {
      fromFinding = {
        findingId: f.id,
        title: f.title,
        brief: { category: f.category, need: `${f.title}. ${f.detail} ${f.action}`.slice(0, 3000), budget: "", neededBy: "" },
        packages: await (await getRepo(session)).listPackages(f.category),
      };
    }
  }
  return <NewRequestWizard fromFinding={fromFinding} />;
}

export default function NewRequestPage(props: PageProps<"/procurement/new">) {
  return (
    <>
      <PageHeader title="New request" sub="Tell us what you need. We draft the scope, find approved suppliers and collect fixed-price quotes." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Wizard searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
