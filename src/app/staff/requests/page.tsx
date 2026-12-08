import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, Card, EmptyState, PageHeader, Skeleton, Table } from "@/components/ui";
import { formatDate, gbp } from "@/lib/procurement/domain";
import { getStaffProcurementRepo } from "@/lib/procurement/repo";
import { requireStaff } from "@/lib/session";

export const metadata: Metadata = { title: "Requests" };

const STATUS = {
  quotes: { label: "Quotes", tone: "neutral" },
  underway: { label: "Underway", tone: "warn" },
  completed: { label: "Completed", tone: "good" },
  cancelled: { label: "Cancelled", tone: "neutral" },
} as const;

async function Requests() {
  const repo = await getStaffProcurementRepo(await requireStaff());
  const rows = await repo.listAllRequests();
  if (!rows.length) return <EmptyState title="No requests yet" />;
  return (
    <Card className="overflow-hidden">
      <Table head={["Request", "Customer", "Supplier", "Status", "Customer price", "Supplier price", "SMB fee", "Created"]}>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>
              <div className="font-medium">{r.title}</div>
              <div className="text-[12.5px] text-muted">{r.category}{r.scopeType === "standard" && " · Standard order"}</div>
            </td>
            <td>{r.orgName}</td>
            <td>{r.supplierName ?? "—"}</td>
            <td><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge></td>
            <td>{gbp(r.customerPrice)}</td>
            <td>{gbp(r.supplierPrice)}</td>
            <td>{r.customerPrice != null && r.supplierPrice != null ? gbp(r.customerPrice - r.supplierPrice) : "—"}</td>
            <td className="whitespace-nowrap">{formatDate(r.createdAt)}</td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

export default function StaffRequestsPage() {
  return (
    <>
      <PageHeader title="Requests" sub="Every procurement request across customers, with both sides of the price." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Requests />
      </Suspense>
    </>
  );
}
