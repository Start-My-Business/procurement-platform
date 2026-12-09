import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/ui";
import { getAuditRepo } from "@/lib/audit/repo";
import { getRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";
import { NewRequestWizard, type FromFinding } from "./wizard";

export const metadata: Metadata = { title: "New request" };

async function Wizard({ searchParams }: { searchParams: PageProps<"/procurement/new">["searchParams"] }) {
  const session = await requireCustomer();
  const findingId = (await searchParams).finding;
  let fromFinding: FromFinding | undefined;
  // "Get quotes" from a health audit finding: start with its details filled in.
  if (typeof findingId === "string") {
    const f = await (await getAuditRepo({ kind: "business", session })).finding(findingId);
    if (f?.category) {
      fromFinding = {
        findingId: f.id,
        title: f.title,
        brief: { category: f.category, need: `${f.title}. ${f.detail} ${f.action}`.slice(0, 3000), budget: "", neededBy: "" },
        packages: await (await getRepo(session)).listPackages(f.category),
      };
    }
  }
  return <NewRequestWizard fromFinding={fromFinding} />;
}

export default function NewRequestPage(props: PageProps<"/procurement/new">) {
  return (
    <>
      <PageHeader title="New request" sub="Tell us what you need. We draft the scope, find approved suppliers and collect fixed-price quotes." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Wizard searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
