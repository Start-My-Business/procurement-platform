import type { Metadata } from "next";
import { Suspense } from "react";
import { ButtonLink, EmptyState, Notice, PageHeader, Skeleton } from "@/components/ui";
import { replay } from "@/lib/concierge/domain";
import { conciergeViewer, latestAudit } from "@/lib/concierge/run";
import { ConciergeTabs, ReportCard } from "../_components";

export const metadata: Metadata = { title: "Your reports" };

async function Reports() {
  const v = await conciergeViewer();
  if (v.notForYou) return <Notice>The concierge is for businesses. Switch to your business account to use it.</Notice>;
  const plan = await v.repo?.get();
  const { answers } = replay(plan?.turns ?? []);
  const audit = answers.stage === "est" ? await latestAudit(v.owner) : null;
  // Newest first.
  const reports = Object.entries(plan?.reports ?? {}).sort((a, b) => Number(b[0]) - Number(a[0]));
  return (
    <div className="space-y-5">
      <ConciergeTabs current="reports" tasks={plan?.tasks.filter((t) => !t.done).length ?? 0} reports={reports.length} />
      {reports.length ? (
        reports.map(([key, r]) => <ReportCard key={key} report={r} answers={answers} audit={audit} />)
      ) : (
        <EmptyState title="No reports yet" body="Answer a few questions and the concierge writes you a free report." action={<ButtonLink href="/concierge">Talk to the concierge</ButtonLink>} />
      )}
    </div>
  );
}

export default function ReportsPage() {
  return (
    <>
      <PageHeader title="Your reports" sub="Every free report the concierge has written for you, newest first." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Reports />
      </Suspense>
    </>
  );
}
