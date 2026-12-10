import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, EmptyState, Notice, PageHeader, Skeleton, Stat, Table } from "@/components/ui";
import { getPracticeRepo } from "@/lib/practice/repo";
import { formatDate, gbp } from "@/lib/procurement/domain";
import { requirePractice } from "@/lib/session";

export const metadata: Metadata = { title: "Referrals" };

async function Referrals() {
  const session = await requirePractice();
  const repo = await getPracticeRepo(session);
  const [clients, refs] = await Promise.all([repo.listClients(), repo.referrals()]);
  const joined = clients.filter((c) => c.joinedAt && !c.elsewhere);
  const byId = new Map(refs.map((r) => [r.clientId, r]));
  const total = refs.reduce((a, r) => ({ inProgress: a.inProgress + r.inProgress, completed: a.completed + r.completed, jobs: a.jobs + r.jobs }), { inProgress: 0, completed: 0, jobs: 0 });
  if (!joined.length) {
    return (
      <EmptyState
        title="No referrals yet"
        body="When a client joins SMB through the results you send them, the work they order is credited to your practice here."
      />
    );
  }
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Referred revenue" value={gbp(total.inProgress + total.completed)} note="In progress and completed" tone="good" />
        <Stat label="Completed" value={gbp(total.completed)} note="Signed off" />
        <Stat label="In progress" value={gbp(total.inProgress)} note="Work underway" />
        <Stat label="Clients who joined" value={joined.length} note={`${total.jobs} job${total.jobs === 1 ? "" : "s"}`} />
      </div>
      <Card className="overflow-hidden">
        <Table head={["Client", "Joined", "Jobs", "In progress", "Completed", "Total"]}>
          {joined.map((c) => {
            const r = byId.get(c.id);
            return (
              <tr key={c.id}>
                <td><Link href={`/practice/clients/${c.id}`} className="font-medium hover:underline">{c.name}</Link></td>
                <td>{formatDate(c.joinedAt)}</td>
                {r ? (
                  <>
                    <td>{r.jobs}</td>
                    <td>{gbp(r.inProgress)}</td>
                    <td>{gbp(r.completed)}</td>
                    <td className="font-semibold">{gbp(r.inProgress + r.completed)}</td>
                  </>
                ) : (
                  <td colSpan={4} className="text-muted">Not shared: the client has withdrawn consent.</td>
                )}
              </tr>
            );
          })}
        </Table>
      </Card>
      <Notice tone="neutral">
        Referred revenue is what your clients pay for work they order through SMB after joining: jobs in progress and completed. Cancelled jobs and requests
        still collecting quotes don&apos;t count. You see totals only, never individual jobs or suppliers&apos; prices. Referral fees aren&apos;t shown here yet.
      </Notice>
    </div>
  );
}

export default function ReferralsPage() {
  return (
    <>
      <PageHeader title="Referrals" sub="Clients who joined SMB through you, and the work they've ordered." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Referrals />
      </Suspense>
    </>
  );
}
