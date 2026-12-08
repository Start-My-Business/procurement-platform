import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, Card, PageHeader, Skeleton, Table } from "@/components/ui";
import { getRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";

export const metadata: Metadata = { title: "Approved suppliers" };

async function List() {
  const suppliers = await (await getRepo(await requireCustomer())).listSuppliers();
  return (
    <Card className="overflow-hidden">
      <Table head={["Supplier", "Services", "Quality", "On time", "Satisfaction", "Jobs", "Price"]}>
        {suppliers.map((s) => (
          <tr key={s.id}>
            <td>
              <div className="font-medium">{s.name}</div>
              <div className="text-[12.5px] text-muted">
                {s.location}
                {s.regulatedBy && <> · Regulated by {s.regulatedBy}</>}
              </div>
            </td>
            <td>
              <div className="flex max-w-xs flex-wrap gap-1">
                {s.categories.map((c) => <Badge key={c}>{c}</Badge>)}
              </div>
            </td>
            <td>{s.quality?.toFixed(1) ?? "—"}</td>
            <td>{s.onTimePct != null ? `${s.onTimePct}%` : "—"}</td>
            <td>{s.csat?.toFixed(1) ?? "—"}</td>
            <td>{s.jobs}</td>
            <td>{s.priceBand ?? "—"}</td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

export default function SuppliersPage() {
  return (
    <>
      <PageHeader title="Approved suppliers" sub="Vetted by Start My Business. Scores come from completed jobs across all customers." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <List />
      </Suspense>
    </>
  );
}
