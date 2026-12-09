// "My latest audit": goes to the newest one (keeping the tab), or to the start if there isn't one.
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui";
import { getAuditRepo } from "@/lib/audit/repo";
import { auditViewer } from "@/lib/audit/visitor";

async function Latest({ searchParams }: { searchParams: PageProps<"/health-audit/results">["searchParams"] }): Promise<null> {
  const tab = (await searchParams).tab;
  const { owner } = await auditViewer();
  const latest = owner ? await (await getAuditRepo(owner)).latest() : null;
  if (!latest) redirect("/health-audit");
  redirect(`/health-audit/results/${latest.id}${typeof tab === "string" && /^[a-z]{1,12}$/.test(tab) ? `?tab=${tab}` : ""}`);
}

export default function LatestResultsPage(props: PageProps<"/health-audit/results">) {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <Latest searchParams={props.searchParams} />
    </Suspense>
  );
}
