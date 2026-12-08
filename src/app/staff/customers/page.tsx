import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, Card, PageHeader, Skeleton, Table } from "@/components/ui";
import { STAGE_LABEL } from "@/lib/platform/domain";
import { formatDate } from "@/lib/procurement/domain";
import { getPlatformRepo } from "@/lib/platform/repo";
import { requireStaff } from "@/lib/session";

export const metadata: Metadata = { title: "Customers" };

async function Customers() {
  const orgs = (await (await getPlatformRepo(await requireStaff())).listOrganisations()).filter((o) => o.type === "customer");
  return (
    <Card className="overflow-hidden">
      <Table head={["Business", "Started as", "People", "Joined"]}>
        {orgs.map((o) => (
          <tr key={o.id}>
            <td className="font-medium">{o.name}</td>
            <td>{o.stage ? <Badge tone="brand">{STAGE_LABEL[o.stage]}</Badge> : <span className="text-muted">Not answered yet</span>}</td>
            <td>{o.members}</td>
            <td className="text-muted">{formatDate(o.createdAt)}</td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

export default function StaffCustomers() {
  return (
    <>
      <PageHeader title="Customers" sub="Every customer business and how they started." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Customers />
      </Suspense>
    </>
  );
}
