import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ButtonLink, Card, CardHeader, Notice, PageHeader, Skeleton, Stat } from "@/components/ui";
import { comingSoonNote } from "@/lib/platform/domain";
import { gbp, metrics, todos } from "@/lib/procurement/domain";
import { getRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";
import { RequestsTable } from "./_components/requests-table";

export const metadata: Metadata = { title: "Procurement" };

async function Overview() {
  const repo = await getRepo(await requireCustomer());
  const [requests, suppliers] = await Promise.all([repo.listRequests(), repo.listSuppliers()]);
  const m = metrics(requests);
  const todo = todos(requests);
  // Standard orders skip the quote stages, so count by status rather than tracker position.
  const counts = [
    requests.filter((r) => r.status === "quotes" && !r.quotes.length).length,
    requests.filter((r) => r.status === "quotes" && r.quotes.length > 0).length,
    requests.filter((r) => r.status === "underway").length,
    requests.filter((r) => r.status === "completed").length,
  ];
  const pct = m.live ? Math.round((m.onTime / m.live) * 100) : null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="On time" value={pct == null ? "—" : `${pct}%`} note={`${m.onTime} of ${m.live} live or finished jobs`} tone={pct == null ? undefined : pct >= 80 ? "good" : "warn"} />
        <Stat
          label="Against budget"
          value={m.budgetTotal ? (m.budgetDelta >= 0 ? `${gbp(m.budgetDelta)} under` : `${gbp(-m.budgetDelta)} over`) : "—"}
          note={m.budgetTotal ? `${gbp(m.awarded)} awarded` : "Shows once work is awarded"}
          tone={m.budgetTotal ? (m.budgetDelta >= 0 ? "good" : "bad") : undefined}
        />
        <Stat label="Quality" value={m.quality == null ? "—" : `${m.quality.toFixed(1)} / 5`} note={`From ${m.rated} rated job${m.rated === 1 ? "" : "s"}`} />
        <Stat label="Satisfaction" value={m.satisfaction == null ? "—" : `${m.satisfaction.toFixed(1)} / 5`} note="Your ratings of finished work" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader title="Recent requests" action={<Link href="/procurement/requests" className="text-sm text-muted underline underline-offset-2">See all</Link>} />
          <RequestsTable requests={requests.slice(0, 6)} suppliers={suppliers} />
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="To do" />
            {todo.length ? (
              <ul className="divide-y divide-line">
                {todo.map((t) => (
                  <li key={t.requestId + t.text} className="flex items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{t.title}</div>
                      <div className="text-[12.5px] text-muted">{t.text}</div>
                    </div>
                    <ButtonLink href={`/procurement/requests/${t.requestId}`} variant="secondary" size="sm">{t.action}</ButtonLink>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-sm text-muted">Nothing needs you right now.</p>
            )}
          </Card>
          <Card className="overflow-hidden">
            <CardHeader title="Pipeline" />
            <dl className="grid grid-cols-2 gap-px bg-line">
              {["Awaiting quotes", "Quotes in", "Underway", "Completed"].map((label, i) => (
                <div key={label} className="bg-bg px-5 py-3">
                  <dt className="text-[12.5px] text-muted">{label}</dt>
                  <dd className="text-2xl font-extrabold">{counts[i]}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}

// After the front-door question: explain that their own route (toolkit or audit) is on its way.
async function StartNote({ searchParams }: { searchParams: PageProps<"/procurement">["searchParams"] }) {
  const note = comingSoonNote((await searchParams).start);
  return note ? <div className="mb-6"><Notice tone="brand">{note}</Notice></div> : null;
}

export default function ProcurementPage(props: PageProps<"/procurement">) {
  return (
    <>
      <PageHeader
        title="Procurement"
        sub="How your purchases are doing on time, cost, quality and satisfaction."
        action={<ButtonLink href="/procurement/new">New request</ButtonLink>}
      />
      <Suspense>
        <StartNote searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<div className="space-y-6"><Skeleton className="h-28" /><Skeleton className="h-80" /></div>}>
        <Overview />
      </Suspense>
    </>
  );
}
