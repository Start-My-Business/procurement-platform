import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, EmptyState, PageHeader, Skeleton, Table } from "@/components/ui";
import { categoryLabel, formatDate, gbp, pendingChanges, today } from "@/lib/procurement/domain";
import { activeJobs, completedJobs, type SupplierWork } from "@/lib/procurement/supplier";
import { loadSupplier } from "../_data";

export const metadata: Metadata = { title: "Jobs" };

function JobTable({ jobs }: { jobs: SupplierWork[] }) {
  const now = today();
  return (
    <Table head={["Job", "Customer", "Your price", "Due", "Milestones", "Status"]}>
      {jobs.map((w) => {
        const j = w.job!;
        const accepted = j.milestones.filter((m) => m.status === "accepted").length;
        const changes = pendingChanges(j.changes, "customer").length;
        return (
          <tr key={w.id} className="hover:bg-tile">
            <td>
              <Link href={`/supplier/jobs/${w.id}`} className="font-medium hover:underline">{w.title}</Link>
              <div className="text-[12.5px] text-muted">{categoryLabel(w.category)}{w.scopeType === "standard" && " · Pre-agreed order"}</div>
            </td>
            <td>{j.customerName}</td>
            <td>{gbp(j.supplierPrice)}</td>
            <td className="whitespace-nowrap">{formatDate(j.finishDate)}</td>
            <td>{accepted} of {j.milestones.length} accepted</td>
            <td className="space-x-1">
              {w.status === "completed" ? (
                <Badge tone="good">Completed</Badge>
              ) : now > j.finishDate ? (
                <Badge tone="bad">Overdue</Badge>
              ) : (
                <Badge tone="warn">Underway</Badge>
              )}
              {changes > 0 && <Badge tone="warn">Change request</Badge>}
            </td>
          </tr>
        );
      })}
    </Table>
  );
}

async function List() {
  const { work } = await loadSupplier();
  const active = activeJobs(work);
  const done = completedJobs(work);
  if (!active.length && !done.length) return <EmptyState title="No awarded jobs yet" body="When a customer orders one of your packages or awards you a quote, the job appears here." />;
  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold">Underway</h2>
        {active.length ? <JobTable jobs={active} /> : <p className="px-5 py-4 text-sm text-muted">Nothing underway.</p>}
      </Card>
      {done.length > 0 && (
        <Card className="overflow-hidden">
          <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold">Completed</h2>
          <JobTable jobs={done} />
        </Card>
      )}
    </div>
  );
}

export default function JobsPage() {
  return (
    <>
      <PageHeader title="Jobs" sub="Work you’ve been awarded. Mark each milestone complete when it’s delivered; the customer accepts it or returns it." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <List />
      </Suspense>
    </>
  );
}
