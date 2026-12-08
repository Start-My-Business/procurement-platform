import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PriceWithFee } from "@/components/price-with-fee";
import { Badge, Card, CheckboxPanel, Disclosure, Field, Input, Notice, PageHeader, Select, Skeleton, Textarea } from "@/components/ui";
import { categoryLabel, gbp, markupFor, withMarkup, type MarkupRule, type SupplierPackage } from "@/lib/procurement/domain";
import { savePackageAction } from "../actions";
import { loadSupplier } from "../_data";

export const metadata: Metadata = { title: "Standard packages" };

function PackageForm({ p, categories, rules, supplierId }: { p?: SupplierPackage; categories: string[]; rules: MarkupRule[]; supplierId: string }) {
  const key = p?.id ?? "new";
  const pct = markupFor(rules, supplierId, p?.category ?? categories[0] ?? "");
  return (
    <ActionForm action={savePackageAction} className="space-y-4">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Package name" htmlFor={`pn-${key}`}>
          <Input id={`pn-${key}`} name="name" required minLength={3} maxLength={90} defaultValue={p?.name} />
        </Field>
        <Field label="Service" htmlFor={`pc-${key}`}>
          <Select id={`pc-${key}`} name="category" required defaultValue={p?.category}>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <PriceWithFee id={`pp-${key}`} name="supplierPrice" label="Your pre-agreed price (£)" markupPct={pct} defaultValue={p?.supplierPrice} required />
        <Field label="Turnaround (days)" htmlFor={`pt-${key}`}>
          <Input id={`pt-${key}`} name="turnaroundDays" type="number" min={1} max={365} required defaultValue={p?.turnaroundDays ?? 7} />
        </Field>
      </div>
      <Field label="Summary" htmlFor={`ps-${key}`}>
        <Input id={`ps-${key}`} name="summary" maxLength={400} defaultValue={p?.summary} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Included" hint="One per line" htmlFor={`pd-${key}`}>
          <Textarea id={`pd-${key}`} name="deliverables" rows={5} required defaultValue={p?.deliverables.join("\n")} />
        </Field>
        <Field label="Done when" hint="One per line" htmlFor={`pa-${key}`}>
          <Textarea id={`pa-${key}`} name="acceptance" rows={5} defaultValue={p?.acceptance.join("\n")} />
        </Field>
      </div>
      <CheckboxPanel name="active" defaultChecked={p ? p.active : true}>Offer this package to customers</CheckboxPanel>
      <SubmitButton pendingLabel="Saving…">{p ? "Save package" : "Add package"}</SubmitButton>
    </ActionForm>
  );
}

async function Packages() {
  const { me, repo, rules } = await loadSupplier();
  if (!me) return <Notice tone="bad">We couldn’t find your supplier details.</Notice>;
  const packages = await repo.listPackages();
  const categories = me.categories;
  return (
    <div className="space-y-6">
      {!me.approved && <Notice>Customers see your packages once SMB has approved you.</Notice>}
      {packages.length === 0 && <p className="text-sm text-muted">No packages yet. Add one below.</p>}
      {packages.map((p) => {
        const customer = withMarkup(p.supplierPrice, markupFor(rules, me.id, p.category));
        return (
          <Card key={p.id} className="space-y-3 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[13px] text-muted">{categoryLabel(p.category)}</div>
                <h2 className="font-semibold">{p.name}</h2>
                <p className="text-[13px] text-muted">{p.summary}</p>
              </div>
              <div className="text-right text-sm">
                <div><b>{gbp(p.supplierPrice)}</b> your price</div>
                <div className="text-muted">Customer sees {gbp(customer)}</div>
                <div className="mt-1 space-x-1">
                  {p.priceConfirmed ? <Badge tone="good">Price confirmed by SMB</Badge> : <Badge tone="warn">Sample price until SMB confirms</Badge>}
                  {!p.active && <Badge>Not offered</Badge>}
                </div>
              </div>
            </div>
            <Disclosure summary="Edit">
              <PackageForm p={p} categories={categories} rules={rules} supplierId={me.id} />
            </Disclosure>
          </Card>
        );
      })}
      {categories.length ? (
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">Add a package</h2>
          <PackageForm categories={categories} rules={rules} supplierId={me.id} />
        </Card>
      ) : (
        <Notice>Add the services you offer first. Contact SMB to update them.</Notice>
      )}
    </div>
  );
}

export default function PackagesPage() {
  return (
    <>
      <PageHeader
        title="Standard packages"
        sub="A standard scope at a pre-agreed price. Customers can order it straight away, with no quotes. Changing a price sends it back to SMB to confirm."
      />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Packages />
      </Suspense>
    </>
  );
}
