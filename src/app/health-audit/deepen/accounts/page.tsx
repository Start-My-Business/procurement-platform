import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Notice, PageHeader, Skeleton } from "@/components/ui";
import { getAuditRepo } from "@/lib/audit/repo";
import { isAiEnabled } from "@/lib/env";
import { getSession } from "@/lib/session";
import { SIGN_UP } from "../../_components";
import { AccountsEditor } from "../editors";

export const metadata: Metadata = { title: "Add your accounts" };

async function Accounts() {
  const session = await getSession();
  if (!session) redirect(SIGN_UP);
  if (session.orgType !== "customer") return <Notice>The health audit is for customer businesses.</Notice>;
  if (!(await (await getAuditRepo({ kind: "business", session })).consent())?.granted) redirect("/health-audit/consent");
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
