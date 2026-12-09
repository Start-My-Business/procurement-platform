import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { PROVIDERS, type ConnectionData } from "@/lib/audit/connections";
import { getAuditRepo } from "@/lib/audit/repo";
import { isDemoMode } from "@/lib/env";
import { getSession } from "@/lib/session";
import { SIGN_UP } from "../../_components";
import { connectAction } from "../../actions";

export const metadata: Metadata = { title: "Connect your books or bank" };

async function Connections() {
  const session = await getSession();
  if (!session) redirect(SIGN_UP);
  if (session.orgType !== "customer") return <Notice>The health audit is for customer businesses.</Notice>;
  const repo = await getAuditRepo({ kind: "business", session });
  if (!(await repo.consent())?.granted) redirect("/health-audit/consent");
  const done = new Map((await repo.evidence()).filter((e) => e.kind === "connection").map((e) => [(e.data as unknown as ConnectionData).provider, (e.data as unknown as ConnectionData).status]));
  return (
    <div className="space-y-5">
      <Notice tone="neutral">
        {isDemoMode
          ? "Demo mode: connecting loads clearly labelled sample data, so you can see what the checks look like."
          : "We haven’t chosen the connection providers yet, so these can’t connect today. Tell us which you’d use and we’ll let you know when it’s ready. Until then, add your figures from your accounts."}
      </Notice>
      <ul className="grid gap-3 md:grid-cols-3">
        {PROVIDERS.map((p) => (
          <li key={p.id}>
            <Card className="flex h-full flex-col gap-2 p-5">
              <h2 className="font-semibold">{p.name}</h2>
              <p className="text-[13px] text-muted">{p.what}</p>
              <div className="mt-auto pt-2">
                {done.has(p.id) ? (
                  <Badge tone={done.get(p.id) === "sample" ? "warn" : "neutral"}>{done.get(p.id) === "sample" ? "Connected: sample data" : "Requested"}</Badge>
                ) : (
                  <ActionForm action={connectAction}>
                    <input type="hidden" name="provider" value={p.id} />
                    <SubmitButton variant="secondary" size="sm" pendingLabel="Connecting…">
                      {isDemoMode ? `Connect ${p.name.split(" ")[0]} (sample)` : "Request access"}
                    </SubmitButton>
                  </ActionForm>
                )}
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ConnectionsPage() {
  return (
    <>
      <PageHeader title="Connect your books or bank" sub="Unlocks figures straight from your books, and overlapping subscriptions." />
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Connections />
      </Suspense>
      <Link href="/health-audit/results?tab=deepen" className="mt-6 inline-block text-sm underline underline-offset-2">
        Back to your results
      </Link>
    </>
  );
}
