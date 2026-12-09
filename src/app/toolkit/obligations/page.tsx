import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, ButtonLink, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { OBLIGATIONS, obligationsFor, type Obligation } from "@/lib/toolkit/domain";
import { toolkit } from "@/lib/toolkit/visitor";

export const metadata: Metadata = { title: "Recurring obligations" };

function Row({ o, signedIn }: { o: Obligation; signedIn: boolean }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 p-5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">{o.label}</h2>
          <Badge>{o.freq}</Badge>
          {o.optional && <Badge tone="brand">Optional</Badge>}
        </div>
        <p className="mt-1 text-sm">{o.desc}</p>
        <p className="mt-1 text-[13px] text-muted">
          {o.deadline ? <>Deadline: <b>{o.deadline}</b></> : "No fixed deadline"}
          {o.note && ` · ${o.note}`}
        </p>
      </div>
      {signedIn && (
        <ButtonLink href={`/procurement/new`} variant="secondary" size="sm">
          Get help
        </ButtonLink>
      )}
    </li>
  );
}

async function Obligations() {
  const tk = await toolkit();
  if (tk.notForYou) return <Notice>The startup toolkit is for businesses. Switch to your business account to use it.</Notice>;
  const j = tk.journey;
  const list = j?.choices.structure ? obligationsFor(j.profile, j.choices) : OBLIGATIONS;
  return (
    <div className="space-y-4">
      {!j && (
        <Notice tone="brand">
          <Link href="/toolkit" className="font-semibold underline">Build your roadmap</Link> to see the obligations that apply to you.
        </Notice>
      )}
      {j && !j.choices.structure && (
        <Notice tone="brand">
          Choose your business structure at <Link href="/toolkit?stage=structure" className="font-semibold underline">Stage 3</Link> to see your personalised obligations.
        </Notice>
      )}
      <Card>
        <ul className="divide-y divide-line">
          {list.map((o) => <Row key={o.id} o={o} signedIn={Boolean(tk.session)} />)}
        </ul>
      </Card>
      <p className="text-[13px] text-muted">A guide, not tax advice. Check your own deadlines with HMRC, Companies House or your accountant.</p>
    </div>
  );
}

export default function ObligationsPage() {
  return (
    <>
      <PageHeader
        title="Recurring obligations"
        sub="These repeat on a schedule regardless of which stage you are at. Missing deadlines leads to HMRC penalties."
        action={<ButtonLink href="/toolkit" variant="secondary" size="sm">← My journey</ButtonLink>}
      />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Obligations />
      </Suspense>
    </>
  );
}
