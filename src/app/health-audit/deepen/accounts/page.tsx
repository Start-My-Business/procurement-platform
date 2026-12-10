import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Notice, PageHeader, Skeleton } from "@/components/ui";
import { getAuditRepo } from "@/lib/audit/repo";
import { isAiEnabled } from "@/lib/env";
import { auditViewer } from "@/lib/audit/visitor";
import { AccountsEditor } from "../editors";

export const metadata: Metadata = { title: "Add your accounts" };

async function Accounts() {
  const { session, owner } = await auditViewer();
  if (session && !owner) return <Notice>The health audit is for customer businesses.</Notice>;
  if (!owner) redirect("/health-audit/consent");
  const repo = await getAuditRepo(owner);
  if (!(await repo.consent())?.granted) redirect("/health-audit/consent");
  return <AccountsEditor aiEnabled={isAiEnabled} />;
}

export default function AccountsPage() {
  return (
    <>
      <PageHeader title="Add your accounts" sub="Unlocks the financial health, spend and exit-readiness checks." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Accounts />
      </Suspense>
      <Link href="/health-audit/results?tab=deepen" className="mt-6 inline-block text-sm underline underline-offset-2">
        Back to your results
      </Link>
    </>
  );
}
