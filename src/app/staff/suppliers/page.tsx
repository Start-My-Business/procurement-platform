import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, Card, Notice, PageHeader, Skeleton, Table } from "@/components/ui";
import { supplierStatus } from "@/lib/platform/domain";
import { getPlatformRepo } from "@/lib/platform/repo";
import { requireStaff } from "@/lib/session";

export const metadata: Metadata = { title: "Suppliers" };

async function Panel() {
  const panel = await (await getPlatformRepo(await requireStaff())).listPanel();
  return (
    <Card className="overflow-hidden">
      <Table head={["Supplier", "Services", "Status", "Account", "Jobs"]}>
        {panel.map((s) => {
          const status = supplierStatus(s.approved);
          return (
            <tr key={s.id}>
              <td className="font-medium">{s.name}</td>
              <td className="text-muted">{s.categories.join(", ") || "None"}</td>
              <td><Badge tone={status.tone}>{status.label}</Badge></td>
              <td className="text-muted">{s.orgId ? "Signs in to the portal" : "Added by SMB"}</td>
              <td>{s.jobs}</td>
            </tr>
          );
        })}
      </Table>
    </Card>
  );
}

export default function StaffSuppliers() {
  return (
    <>
      <PageHeader title="Suppliers" sub="The approved panel and new applications." />
      <div className="mb-4">
        <Notice tone="neutral">Document checks, approval and tiers arrive with supplier compliance. Until then, approve suppliers in the database.</Notice>
      </div>
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Panel />
      </Suspense>
    </>
  );
}
