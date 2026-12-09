import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, CardHeader, PageHeader, Skeleton, Stat } from "@/components/ui";
import { matchesFilter, panelRow } from "@/lib/compliance/domain";
import { getStaffComplianceRepo } from "@/lib/compliance/repo";
import { getPlatformRepo } from "@/lib/platform/repo";
import { today } from "@/lib/procurement/domain";
import { requireStaff } from "@/lib/session";
import { EventsTable } from "./_components/events-table";

export const metadata: Metadata = { title: "Staff console" };

async function Overview() {
  const session = await requireStaff();
  const [repo, compliance] = await Promise.all([getPlatformRepo(session), getStaffComplianceRepo(session)]);
  const [orgs, panel, events, profiles] = await Promise.all([repo.listOrganisations(), repo.listPanel(), repo.listEvents(8), compliance.listProfiles()]);
  const customers = orgs.filter((o) => o.type === "customer");
  const pending = panel.filter((s) => !s.approved);
  const now = today();
  const rows = profiles.map((p) => ({ p, r: panelRow(p, now) }));
  const toCheck = rows.reduce((a, x) => a + x.r.pending, 0);
  const expiring = rows.filter((x) => x.p.approved && matchesFilter(x.r, "exp30")).length;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Customers" value={customers.length} note={`${customers.filter((c) => !c.stage).length} haven't answered the first question`} />
        <Stat label="Approved suppliers" value={panel.length - pending.length} note="On the panel" />
        <Stat label="Supplier applications" value={pending.length} note="Waiting for review" tone={pending.length ? "warn" : undefined} />
        <Stat label="Documents to check" value={toCheck} note={<Link href="/staff/suppliers?filter=pending" className="underline underline-offset-2">Review them</Link>} tone={toCheck ? "warn" : undefined} />
        <Stat label="Expired or expiring" value={expiring} note={<Link href="/staff/suppliers?filter=exp30" className="underline underline-offset-2">Within 30 days</Link>} tone={expiring ? "bad" : undefined} />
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
