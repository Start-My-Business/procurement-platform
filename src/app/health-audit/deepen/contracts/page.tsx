import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Notice, PageHeader, Skeleton } from "@/components/ui";
import { getAuditRepo } from "@/lib/audit/repo";
import { isAiEnabled } from "@/lib/env";
import { getSession } from "@/lib/session";
import { SIGN_UP } from "../../_components";
import { ContractEditor } from "../editors";

export const metadata: Metadata = { title: "Review your contracts" };

async function Contracts() {
  const session = await getSession();
  if (!session) redirect(SIGN_UP);
  if (session.orgType !== "customer") return <Notice>The health audit is for customer businesses.</Notice>;
  if (!(await (await getAuditRepo({ kind: "business", session })).consent())?.granted) redirect("/health-audit/consent");
  return <ContractEditor aiEnabled={isAiEnabled} />;
}

export default function ContractsPage() {
  return (
    <>
      <PageHeader title="Review your contracts" sub="Unlocks the contract resilience checks: renewals, change of control, confidentiality and IP." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Contracts />
      </Suspense>
      <Link href="/health-audit/results?tab=deepen" className="mt-6 inline-block text-sm underline underline-offset-2">
        Back to your results
      </Link>
    </>
  );
}
