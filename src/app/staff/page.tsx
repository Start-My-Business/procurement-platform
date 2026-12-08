import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, CardHeader, PageHeader, Skeleton, Stat } from "@/components/ui";
import { getPlatformRepo } from "@/lib/platform/repo";
import { requireStaff } from "@/lib/session";
import { EventsTable } from "./_components/events-table";

export const metadata: Metadata = { title: "Staff console" };

async function Overview() {
  const repo = await getPlatformRepo(await requireStaff());
  const [orgs, panel, events] = await Promise.all([repo.listOrganisations(), repo.listPanel(), repo.listEvents(8)]);
  const customers = orgs.filter((o) => o.type === "customer");
  const pending = panel.filter((s) => !s.approved);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Customers" value={customers.length} note={`${customers.filter((c) => !c.stage).length} haven't answered the first question`} />
        <Stat label="Approved suppliers" value={panel.length - pending.length} note="In the matching pool" />
        <Stat label="Supplier applications" value={pending.length} note="Waiting for review" tone={pending.length ? "warn" : undefined} />
        <Stat label="Organisations" value={orgs.length} note="Customers, suppliers and SMB" />
      </div>
      <Card>
        <CardHeader title="Recent activity" action={<Link href="/staff/events" className="text-sm text-muted underline underline-offset-2">See all</Link>} />
        <EventsTable events={events} />
      </Card>
    </div>
  );
}

export default function StaffHome() {
  return (
    <>
      <PageHeader title="Staff console" sub="Customers, suppliers and everything that's changed." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Overview />
      </Suspense>
    </>
  );
}
