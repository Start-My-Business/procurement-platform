import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { KpiCards } from "@/components/procurement";
import { Badge, ButtonLink, Card, CardHeader, Notice, PageHeader, Skeleton, Stat } from "@/components/ui";
import { supplierStatus } from "@/lib/platform/domain";
import { categoryLabel, daysBetween, formatDate, gbp, pendingChanges, today } from "@/lib/procurement/domain";
import { activeJobs, completedJobs, quotesNeeded, supplierAlerts } from "@/lib/procurement/supplier";
import { loadSupplier } from "./_data";

export const metadata: Metadata = { title: "Supplier portal" };

async function Overview() {
  const { me, work, currentTerms } = await loadSupplier();
  if (!me) {
    return <Notice tone="bad">We couldn’t find your supplier details. Contact Start My Business and we’ll sort it out.</Notice>;
  }
  const status = supplierStatus(me.approved);
  const active = activeJobs(work);
  const done = completedJobs(work);
  const need = quotesNeeded(work);
  const now = today();
  const overdue = active.filter((w) => now > w.job!.finishDate).length;
  const changes = active.filter((w) => pendingChanges(w.job!.changes, "customer").length).length;
  const earned = [...active, ...done].reduce((a, w) => a + (w.job?.supplierPrice ?? 0), 0);
  const alerts = supplierAlerts(work, me, Boolean(currentTerms), now);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title={me.name} sub="Your entry on the SMB supplier panel" action={<Badge tone={status.tone}>{status.label}</Badge>} />
        <div className="space-y-3 px-5 py-4">
          <p className="text-sm">{status.detail}</p>
          <div className="flex flex-wrap gap-1.5">
            {me.categories.length ? me.categories.map((c) => <Badge key={c}>{c}</Badge>) : <span className="text-sm text-muted">No services yet</span>}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Active jobs" value={active.length} tone={active.length ? "good" : undefined} />
        <Stat label="Quotes pending" value={need.length} tone={need.length ? "warn" : undefined} />
        <Stat label="Overdue / changes" value={overdue + changes} tone={overdue + changes ? "bad" : undefined} />
        <Stat label="Jobs completed" value={done.length} />
        <Stat label="Total earned" value={gbp(earned)} note="Your prices, before the SMB fee" />
      </div>

      {alerts.length > 0 && (
        <section aria-label="Needs your attention" className={`space-y-1.5 rounded-2xl border p-4 ${alerts.some((a) => a.tone === "bad") ? "border-bad/40 bg-bad-soft" : "border-warn/40 bg-warn-soft"}`}>
          <h2 className="text-sm font-semibold">
            {alerts.length} item{alerts.length === 1 ? " needs" : "s need"} your attention
          </h2>
          <ul className="space-y-1 text-sm">
            {alerts.map((a) => (
              <li key={a.text}>
                <Link href={a.href} className="underline underline-offset-2">{a.text}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Active jobs" action={<Link href="/supplier/jobs" className="text-sm text-muted underline underline-offset-2">All jobs</Link>} />
          {active.length ? (
            <ul className="divide-y divide-line">
              {active.map((w) => {
                const j = w.job!;
                const accepted = j.milestones.filter((m) => m.status === "accepted").length;
                return (
                  <li key={w.id} className="flex items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <Link href={`/supplier/jobs/${w.id}`} className="font-medium hover:underline">{w.title}</Link>
                      <div className="text-[12.5px] text-muted">
                        {j.customerName} · {gbp(j.supplierPrice)} · Due {formatDate(j.finishDate)} · {accepted} of {j.milestones.length} milestones accepted
                      </div>
                    </div>
                    {now > j.finishDate && <Badge tone="bad">Overdue</Badge>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted">No active jobs.</p>
          )}
        </Card>
        <Card>
          <CardHeader title="Quotes needed" action={<Link href="/supplier/quotes" className="text-sm text-muted underline underline-offset-2">All requests</Link>} />
          {need.length ? (
            <ul className="divide-y divide-line">
              {need.map((w) => (
                <li key={w.id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{w.title}</div>
                    <div className="text-[12.5px] text-muted">
                      {categoryLabel(w.category)}
                      {w.quoteDeadline && ` · ${Math.max(0, daysBetween(now, w.quoteDeadline))} days to deadline`}
                    </div>
                  </div>
                  <ButtonLink href={`/supplier/quotes/${w.id}`} size="sm" variant="secondary">Submit quote</ButtonLink>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted">No quote requests waiting for you.</p>
          )}
        </Card>
      </div>

      {me.approved && (
        <section aria-label="KPI snapshot" className="space-y-3">
          <h2 className="text-[15px] font-semibold">KPI snapshot</h2>
          <KpiCards s={me} />
          <p className="text-[12.5px] text-muted">From the SMB Supplier Code, section 10. Measured over the last 12 months.</p>
        </section>
      )}
    </div>
  );
}

export default function SupplierHome() {
  return (
    <>
      <PageHeader title="Supplier portal" sub="Jobs, quotes and performance in one place." />
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Overview />
      </Suspense>
    </>
  );
}
