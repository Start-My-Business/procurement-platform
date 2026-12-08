import type { Metadata } from "next";
import { Suspense } from "react";
import { ButtonLink, Card, PageHeader, Skeleton } from "@/components/ui";
import { getRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";
import { RequestsTable } from "../_components/requests-table";

export const metadata: Metadata = { title: "Requests" };

async function List() {
  const repo = await getRepo(await requireCustomer());
  const [requests, suppliers] = await Promise.all([repo.listRequests(), repo.listSuppliers()]);
  return (
    <Card className="overflow-hidden">
      <RequestsTable requests={requests} suppliers={suppliers} />
    </Card>
  );
}

export default function RequestsPage() {
  return (
    <>
      <PageHeader title="Requests" sub="Everything you’ve asked suppliers to quote for." action={<ButtonLink href="/procurement/new">New request</ButtonLink>} />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <List />
      </Suspense>
    </>
  );
}
