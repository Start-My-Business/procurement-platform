import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, Card, CardHeader, Notice, PageHeader, Skeleton, Stat } from "@/components/ui";
import { supplierStatus } from "@/lib/platform/domain";
import { getPlatformRepo } from "@/lib/platform/repo";
import { requireSupplier } from "@/lib/session";

export const metadata: Metadata = { title: "Supplier portal" };

async function Overview() {
  const session = await requireSupplier();
  const entry = await (await getPlatformRepo(session)).getOwnSupplier();
  if (!entry) {
    return <Notice tone="bad">We couldn&apos;t find your supplier details. Contact Start My Business and we&apos;ll sort it out.</Notice>;
  }
  const status = supplierStatus(entry.approved);
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title={entry.name} sub="Your entry on the SMB supplier panel" action={<Badge tone={status.tone}>{status.label}</Badge>} />
        <div className="space-y-4 px-5 py-4">
          <p className="text-sm">{status.detail}</p>
          <div>
            <p className="mb-1.5 text-[13px] font-semibold">Services you offer</p>
            <div className="flex flex-wrap gap-1.5">
              {entry.categories.length ? entry.categories.map((c) => <Badge key={c}>{c}</Badge>) : <span className="text-sm text-muted">None yet</span>}
            </div>
          </div>
        </div>
      </Card>

      {entry.approved && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Quality" value={entry.quality == null ? "—" : `${entry.quality.toFixed(1)} / 5`} />
          <Stat label="On time" value={entry.onTimePct == null ? "—" : `${entry.onTimePct}%`} />
          <Stat label="Satisfaction" value={entry.csat == null ? "—" : `${entry.csat.toFixed(1)} / 5`} />
          <Stat label="Jobs completed" value={entry.jobs} />
        </div>
      )}

      <Card>
        <CardHeader title="Coming soon" />
        <ul className="divide-y divide-line text-sm">
          <li className="px-5 py-3"><b>Requests for quotes</b>: see the scope, quote a fixed price and attach your terms.</li>
          <li className="px-5 py-3"><b>Jobs</b>: mark milestones complete and agree changes with the customer.</li>
          <li className="px-5 py-3"><b>Compliance documents</b>: upload insurance, registrations and policies for SMB to verify.</li>
          <li className="px-5 py-3"><b>Performance</b>: your time, cost and quality scores.</li>
        </ul>
      </Card>
    </div>
  );
}

export default function SupplierHome() {
  return (
    <>
      <PageHeader title="Supplier portal" sub="Requests for quotes, jobs and compliance in one place." />
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Overview />
      </Suspense>
    </>
  );
}
