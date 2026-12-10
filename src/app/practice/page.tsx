import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ButtonLink, Card, CardHeader, EmptyState, Notice, PageHeader, Skeleton, Stat, Table } from "@/components/ui";
import { bookCounts, rankClients } from "@/lib/practice/domain";
import { getPracticeRepo } from "@/lib/practice/repo";
import { gbp } from "@/lib/procurement/domain";
import { requirePractice } from "@/lib/session";
import { Score, StageBadge } from "./_components";

export const metadata: Metadata = { title: "Accountant portal" };

async function Overview() {
  const session = await requirePractice();
  const repo = await getPracticeRepo(session);
  const [clients, referrals] = await Promise.all([repo.listClients(), repo.referrals()]);
  if (!clients.length) {
    return (
      <EmptyState
        title="Bring in your client list"
        body="Export your clients from your practice software as a CSV file and import it here. Nothing is shared with SMB until each client agrees."
        action={<ButtonLink href="/practice/import">Import clients</ButtonLink>}
      />
    );
  }
  const n = bookCounts(clients);
  const referred = referrals.reduce((a, r) => a + r.inProgress + r.completed, 0);
  const top = rankClients(clients).filter((c) => c.audit && !c.elsewhere).slice(0, 5);
  const steps = [
    n.toAsk && { text: `${n.toAsk} client${n.toAsk === 1 ? "" : "s"} to ask for consent`, href: "/practice/clients" },
    n.toCheck && { text: `${n.toCheck} client${n.toCheck === 1 ? " has" : "s have"} agreed and ${n.toCheck === 1 ? "is" : "are"} ready for a health check`, href: "/practice/clients" },
    n.waiting && { text: `${n.waiting} client${n.waiting === 1 ? "" : "s"} still to answer`, href: "/practice/clients" },
  ].filter((x): x is { text: string; href: string } => Boolean(x));
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Clients" value={n.clients} note={n.elsewhere ? `${n.elsewhere} with another practice` : "On your list"} />
        <Stat label="Agreed to a health check" value={n.consented} note={`${n.waiting} waiting to answer`} />
        <Stat label="Checked" value={n.checked} note="Health checks run" />
        <Stat label="Joined SMB" value={n.joined} note={<Link href="/practice/referrals" className="underline underline-offset-2">{gbp(referred)} referred</Link>} tone={n.joined ? "good" : undefined} />
      </div>
      {steps.length > 0 && (
        <Card>
          <CardHeader title="Next steps" />
          <ul className="space-y-2 px-5 pb-5 text-sm">
            {steps.map((s) => (
              <li key={s.text}>
                <Link href={s.href} className="font-semibold underline underline-offset-2">{s.text}</Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="overflow-hidden">
        <CardHeader title="Clients who need you most" sub="Lowest health score first." action={<Link href="/practice/clients" className="text-sm text-muted underline underline-offset-2">Client book</Link>} />
        {top.length ? (
          <Table head={["Client", "Health score", "Serious findings", "Status"]}>
            {top.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/practice/clients/${c.id}`} className="font-medium hover:underline">{c.name}</Link></td>
                <td><Score client={c} /></td>
                <td>{c.audit!.high}</td>
                <td><StageBadge client={c} /></td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="px-5 pb-5 text-sm text-muted">No health checks yet. They run only for clients who&apos;ve agreed.</p>
        )}
      </Card>
      <Notice tone="neutral">
        Clients give consent themselves, through their own link. You can&apos;t agree for them, and SMB never checks a client who hasn&apos;t agreed.
      </Notice>
    </div>
  );
}

export default function PracticeHome() {
  return (
    <>
      <PageHeader title="Accountant portal" sub="Your clients, their health checks, and the work they order through SMB." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Overview />
      </Suspense>
    </>
  );
}
