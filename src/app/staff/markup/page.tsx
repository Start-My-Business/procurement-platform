import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardHeader, Disclosure, Field, Input, Notice, PageHeader, Select, Skeleton } from "@/components/ui";
import { CATEGORIES, gbp, withMarkup, type MarkupRule } from "@/lib/procurement/domain";
import { getStaffProcurementRepo, type SupplierEntry } from "@/lib/procurement/repo";
import { requireStaff } from "@/lib/session";
import { deleteMarkupRuleAction, saveMarkupRuleAction } from "../actions";

export const metadata: Metadata = { title: "Markup" };

function RuleForm({ r, suppliers }: { r?: MarkupRule; suppliers: SupplierEntry[] }) {
  const key = r?.id ?? "new";
  const fallback = r && !r.supplierId && !r.category;
  return (
    <ActionForm action={saveMarkupRuleAction} className="space-y-4">
      {r && <input type="hidden" name="id" value={r.id} />}
      {fallback ? (
        <>
          <input type="hidden" name="supplierId" value="" />
          <input type="hidden" name="category" value="" />
        </>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier" htmlFor={`ms-${key}`} hint="Leave as any supplier for a service-wide rule.">
            <Select id={`ms-${key}`} name="supplierId" defaultValue={r?.supplierId ?? ""}>
              <option value="">Any supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Service" htmlFor={`mc-${key}`} hint="Leave as any service for a supplier-wide rule.">
            <Select id={`mc-${key}`} name="category" defaultValue={r?.category ?? ""}>
              <option value="">Any service</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
        <Field label="Fee (%)" htmlFor={`mp-${key}`}>
          <Input id={`mp-${key}`} name="percent" type="number" min={0} max={100} step="0.1" required defaultValue={r?.percent} />
        </Field>
        <Field label="Note" htmlFor={`mn-${key}`} hint="Optional, for staff. For example, where the rate was agreed.">
          <Input id={`mn-${key}`} name="note" maxLength={300} defaultValue={r?.note ?? ""} />
        </Field>
      </div>
      <SubmitButton pendingLabel="Saving…">{r ? "Save rule" : "Add rule"}</SubmitButton>
    </ActionForm>
  );
}

async function Rules() {
  const repo = await getStaffProcurementRepo(await requireStaff());
  const [rules, suppliers] = await Promise.all([repo.listMarkupRules(), repo.listAllSuppliers()]);
  const name = (id: string | null) => (id ? (suppliers.find((s) => s.id === id)?.name ?? "Unknown supplier") : "Any supplier");
  const scope = (r: MarkupRule) => (r.supplierId && r.category ? 0 : r.supplierId ? 1 : r.category ? 2 : 3);
  const sorted = [...rules].sort((a, b) => scope(a) - scope(b));
  return (
    <div className="space-y-6">
      <Notice tone="neutral">
        The fee is added to each supplier’s price to make the customer price. Customers never see it. The most specific rule wins: supplier and service, then supplier, then service, then the platform rate.
      </Notice>
      <Card className="divide-y divide-line">
        {sorted.map((r) => {
          const isFallback = !r.supplierId && !r.category;
          return (
            <div key={r.id} className="space-y-3 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <b>{isFallback ? "Platform rate (everything else)" : `${name(r.supplierId)} · ${r.category ?? "Any service"}`}</b>
                <Badge tone="brand">{r.percent}%</Badge>
                {r.isPlaceholder && <Badge tone="warn">Placeholder: to be agreed</Badge>}
                <span className="text-[13px] text-muted">{gbp(1000)} becomes {gbp(withMarkup(1000, r.percent))}</span>
              </div>
              {r.note && <p className="text-[13px] text-muted">{r.note}</p>}
              <Disclosure summary="Edit">
                <RuleForm r={r} suppliers={suppliers} />
                {!isFallback && (
                  <ActionForm action={deleteMarkupRuleAction} className="mt-4 border-t border-line pt-4">
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton variant="secondary" size="sm" pendingLabel="Removing…">Remove rule</SubmitButton>
                  </ActionForm>
                )}
              </Disclosure>
            </div>
          );
        })}
      </Card>
      <Card>
        <CardHeader title="Add a rule" />
        <div className="p-5">
          <RuleForm suppliers={suppliers} />
        </div>
      </Card>
    </div>
  );
}

export default function MarkupPage() {
  return (
    <>
      <PageHeader title="Markup" sub="The SMB platform fee added to supplier prices." />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Rules />
      </Suspense>
    </>
  );
}
