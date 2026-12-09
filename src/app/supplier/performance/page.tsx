import type { Metadata } from "next";
import { Suspense } from "react";
import { KpiTargets } from "@/components/compliance";
import { KpiCards } from "@/components/procurement";
import { Card, CardHeader, Notice, PageHeader, Skeleton, Stat } from "@/components/ui";
import { complianceScore } from "@/lib/compliance/domain";
import { TIER_LABEL } from "@/lib/compliance/requirements";
import { gbp, today } from "@/lib/procurement/domain";
import { activeJobs, completedJobs } from "@/lib/procurement/supplier";
import { loadCompliance, loadSupplier } from "../_data";

export const metadata: Metadata = { title: "Performance" };

async function Performance() {
  const [{ me, work }, { profile }] = await Promise.all([loadSupplier(), loadCompliance()]);
  if (!me) return <Notice tone="bad">We couldn’t find your supplier details.</Notice>;
  const done = completedJobs(work);
  const active = activeJobs(work);
  const rated = done.filter((w) => w.job?.rating != null).length;
  const earned = [...active, ...done].reduce((a, w) => a + (w.job?.supplierPrice ?? 0), 0);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Jobs completed" value={done.length} note={`${rated} rated by the customer`} />
        <Stat label="Active jobs" value={active.length} />
        <Stat label="Total earned" value={gbp(earned)} note="Your prices, before the SMB fee" />
        <Stat label="Compliance score" value={profile ? `${complianceScore(profile, today())}/100` : "—"} note={profile?.tier ? TIER_LABEL[profile.tier] : "No tier yet"} />
      </div>
      <KpiCards s={me} />
      <Card>
        <CardHeader title="KPI targets against actuals" sub="From the SMB Supplier Code, section 10.7. Measured over the last 12 months." />
        <KpiTargets k={me} />
      </Card>
      <Card>
        <CardHeader title="Complaints" />
        <p className="px-5 py-4 text-sm text-muted">Not measured yet. Complaints will show here once SMB starts recording them.</p>
      </Card>
      <p className="text-[12.5px] text-muted">
        If a score stays below target for two months in a row, SMB starts a formal review and you’ll be asked for a written remediation plan (Supplier Code, section 10.9).
      </p>
    </div>
  );
}

export default function SupplierPerformance() {
  return (
    <>
      <PageHeader title="Performance" sub="How you’re doing against the targets in the Supplier Code of Conduct." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Performance />
      </Suspense>
    </>
  );
}
