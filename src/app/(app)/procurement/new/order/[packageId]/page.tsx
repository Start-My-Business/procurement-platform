import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { TermsDoc } from "@/components/procurement";
import { Badge, ButtonLink, Card, CardHeader, CheckboxPanel, List, Notice, PageHeader, Skeleton, Tracker } from "@/components/ui";
import { addDays, categoryLabel, engagementWording, formatDate, gbp, needsEngagementLetter, termsWording, today } from "@/lib/procurement/domain";
import { getRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";
import { orderPackageAction } from "../../../actions";

export const metadata: Metadata = { title: "Confirm your order" };

async function Order({ params, searchParams }: { params: Promise<{ packageId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { packageId } = await params;
  const { finding, roadmap, concierge } = await searchParams;
  const session = await requireCustomer();
  const repo = await getRepo(session);
  const pkg = (await repo.listPackages()).find((p) => p.id === packageId);
  if (!pkg) notFound();
  const [suppliers, current] = await Promise.all([repo.listSuppliers(), repo.currentTerms(pkg.supplierId)]);
  const s = suppliers.find((x) => x.id === pkg.supplierId);
  const elRequired = needsEngagementLetter(pkg.category);
  const el = elRequired ? current.el : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-6">
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3 p-5">
            <div>
              <div className="text-[13px] text-muted">{categoryLabel(pkg.category)}</div>
              <h2 className="text-xl font-semibold">{pkg.name}</h2>
              <p className="mt-1 text-sm text-muted">{pkg.summary}</p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-semibold">{gbp(pkg.price)}</div>
              {pkg.sample && <Badge tone="warn">Sample price</Badge>}
            </div>
          </div>
          <div className="grid gap-4 border-t border-line p-5 sm:grid-cols-2">
            <div>
              <div className="text-[13px] text-muted">Delivered by</div>
              <b>{s?.name ?? pkg.supplierName}</b>
              {s && (
                <p className="text-[12.5px] text-muted">
                  Quality {s.quality != null ? s.quality.toFixed(1) : "new"} · On time {s.onTimePct != null ? `${s.onTimePct}%` : "new"} · Satisfaction {s.csat != null ? s.csat.toFixed(1) : "new"}
                </p>
              )}
            </div>
            <div>
              <div className="text-[13px] text-muted">Expected finish</div>
              <b>{formatDate(addDays(today(), pkg.turnaroundDays))}</b>
            </div>
          </div>
          <div className="space-y-4 border-t border-line p-5">
            <List title="What’s included" items={pkg.deliverables} />
            <List title="Done when" items={pkg.acceptance} />
          </div>
        </Card>

        <ActionForm action={orderPackageAction} className="space-y-4">
          <input type="hidden" name="packageId" value={pkg.id} />
          {typeof finding === "string" && <input type="hidden" name="findingId" value={finding} />}
          {typeof roadmap === "string" && <input type="hidden" name="roadmap" value={roadmap} />}
          {typeof concierge === "string" && <input type="hidden" name="concierge" value={concierge} />}
          {current.terms ? (
            <Card>
              <CardHeader title="Supplier’s terms of business" sub={`${s?.name ?? pkg.supplierName} · v${current.terms.version}`} />
              <div className="space-y-3 p-5">
                <TermsDoc terms={current.terms} />
                <CheckboxPanel name="acceptTerms" required>{termsWording(current.terms.version)}</CheckboxPanel>
              </div>
            </Card>
          ) : (
            <Notice>No terms of business provided by this supplier. You may still order, but ask the supplier for their terms separately.</Notice>
          )}
          {el && (
            <Card>
              <CardHeader title="Letter of engagement" sub={`Required for regulated work · v${el.version}`} />
              <div className="space-y-3 p-5">
                <TermsDoc terms={el} />
                <CheckboxPanel name="acceptEl" required>{engagementWording(el.version)}</CheckboxPanel>
              </div>
            </Card>
          )}
          {elRequired && !el && <Notice>This is regulated work, but the supplier hasn’t provided a letter of engagement yet. Ask them for one before work starts.</Notice>}
          <div className="flex flex-wrap gap-2.5">
            <ButtonLink href={typeof roadmap === "string" ? `/procurement/new?roadmap=${encodeURIComponent(roadmap)}` : typeof concierge === "string" ? `/procurement/new?concierge=${encodeURIComponent(concierge)}` : "/procurement/new"} variant="secondary">Customise instead</ButtonLink>
            <SubmitButton pendingLabel="Placing your order…">Place order for {gbp(pkg.price)}</SubmitButton>
          </div>
        </ActionForm>
      </div>
      <aside className="space-y-4">
        <Card className="p-5 text-sm">
          <h2 className="mb-2 font-semibold">What happens next</h2>
          <ol className="list-decimal space-y-1 pl-5">
            <li>{s?.name ?? "The supplier"} is told straight away and starts the work.</li>
            <li>You review each milestone as it’s finished.</li>
            <li>When everything is accepted, you sign off and rate the work.</li>
          </ol>
          <p className="mt-3 text-muted">
            Want something different? <Link href="/procurement/new" className="underline">Start a custom request</Link>.
          </p>
        </Card>
      </aside>
    </div>
  );
}

export default function OrderPage({ params, searchParams }: PageProps<"/procurement/new/order/[packageId]">) {
  return (
    <>
      <PageHeader title="Confirm your order" sub="Standard scope at the pre-agreed price, so no quotes are needed." />
      <div className="mb-6 max-w-sm">
        <Tracker steps={["Choose", "Confirm"]} index={1} />
      </div>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Order params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
