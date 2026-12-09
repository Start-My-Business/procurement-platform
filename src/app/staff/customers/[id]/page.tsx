import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Card, CardHeader, Notice, Skeleton, Stat } from "@/components/ui";
import { STAGE_LABEL } from "@/lib/platform/domain";
import { daysBetween, formatDate, gbp, today } from "@/lib/procurement/domain";
import { loadCustomerMonitoring } from "../_data";

export const metadata: Metadata = { title: "Customer" };

async function Detail({ params }: PageProps<"/staff/customers/[id]">) {
  const [{ id }, rows] = await Promise.all([params, loadCustomerMonitoring()]);
  const row = rows.find((x) => x.org.id === id);
  if (!row) notFound();
  const { org, m, status, atRisk } = row;
  const idle = daysBetween(m.lastActive.slice(0, 10), today());
  return (
    <div className="space-y-6">
      <div>
        <Link href="/staff/customers" className="text-sm text-muted hover:underline">← All customers</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-[26px] font-extrabold tracking-tight">{org.name}</h1>
          <Badge tone={status.tone}>{status.label}</Badge>
          {atRisk && <Badge tone="bad">At risk</Badge>}
        </div>
        <p className="mt-1 text-sm text-muted">
          {org.stage ? STAGE_LABEL[org.stage] : "Hasn’t said if they’re new or trading"} · Joined {formatDate(org.createdAt)} · {org.members} {org.members === 1 ? "person" : "people"}
        </p>
      </div>
      {atRisk && (
        <Notice tone="bad">
          {idle > 60 && <>No activity for {idle} days. </>}
          {m.csat != null && m.csat < 3.5 && <>Average satisfaction is {m.csat.toFixed(1)} / 5. </>}
          Worth a call to find out how things are going.
        </Notice>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Spend" value={gbp(m.spend)} note={`${m.jobs} awarded job${m.jobs === 1 ? "" : "s"}`} />
        <Stat label="SMB revenue" value={gbp(m.smbRevenue)} note="Markup on their jobs" />
        <Stat label="Satisfaction" value={m.csat == null ? "—" : `${m.csat.toFixed(1)} / 5`} tone={m.csat == null ? undefined : m.csat < 3.5 ? "bad" : "good"} note="Average sign-off rating" />
        <Stat label="Last active" value={formatDate(m.lastActive)} note={`${idle} day${idle === 1 ? "" : "s"} ago`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Spend by service" />
          {m.spendByCategory.length ? (
            <ul className="divide-y divide-line">
              {m.spendByCategory.map(([c, v]) => (
                <li key={c} className="flex items-center justify-between px-5 py-3 text-sm">
                  <span>{c}</span>
                  <span className="font-semibold">{gbp(v)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted">Nothing awarded yet.</p>
          )}
        </Card>
        <Card>
          <CardHeader title="Activity" />
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-5 text-sm">
            <dt className="text-muted">Requests raised</dt>
            <dd>{m.requests}</dd>
            <dt className="text-muted">Suppliers used</dt>
            <dd>{m.suppliersUsed}</dd>
            <dt className="text-muted">Jobs with rework</dt>
            <dd>{m.reworkJobs}</dd>
            <dt className="text-muted">Change requests</dt>
            <dd>{m.changeRequests}</dd>
          </dl>
        </Card>
      </div>
    </div>
  );
}

export default function StaffCustomer(props: PageProps<"/staff/customers/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Detail {...props} />
    </Suspense>
  );
}
