import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, EmptyState, PageHeader, Skeleton, Table } from "@/components/ui";
import { gbp } from "@/lib/procurement/domain";
import { getStaffProcurementRepo } from "@/lib/procurement/repo";
import { requireStaff } from "@/lib/session";
import { setPackageConfirmedAction } from "../actions";

export const metadata: Metadata = { title: "Standard packages" };

async function Packages() {
  const repo = await getStaffProcurementRepo(await requireStaff());
  const packages = await repo.listAllPackages();
  if (!packages.length) return <EmptyState title="No standard packages yet" body="Suppliers add packages from their portal." />;
  return (
    <Card className="overflow-hidden">
      <Table head={["Package", "Supplier", "Supplier price", "Customer price", "Turnaround", "Price", ""]}>
        {packages.map((p) => (
          <tr key={p.id}>
            <td>
              <div className="font-medium">{p.name}</div>
              <div className="text-[12.5px] text-muted">{p.category}{!p.active && " · Not offered"}</div>
            </td>
            <td>{p.supplierName}</td>
            <td>{gbp(p.supplierPrice)}</td>
            <td>{gbp(p.customerPrice)}</td>
            <td>{p.turnaroundDays} days</td>
            <td>{p.priceConfirmed ? <Badge tone="good">Confirmed</Badge> : <Badge tone="warn">Sample price</Badge>}</td>
            <td>
              <ActionForm action={setPackageConfirmedAction}>
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="confirmed" value={p.priceConfirmed ? "no" : "yes"} />
                <SubmitButton size="sm" variant={p.priceConfirmed ? "secondary" : "primary"} pendingLabel="Saving…">
                  {p.priceConfirmed ? "Unconfirm" : "Confirm price"}
                </SubmitButton>
              </ActionForm>
            </td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

export default function StaffPackagesPage() {
  return (
    <>
      <PageHeader
        title="Standard packages"
        sub="Each supplier’s standard scopes. Customers see “Sample price” until you confirm the price. If the supplier changes the price, it needs confirming again."
      />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Packages />
      </Suspense>
    </>
  );
}
