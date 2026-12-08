import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { TermsDoc } from "@/components/procurement";
import { ButtonLink, Card, CardHeader, CheckboxPanel, Notice, Skeleton } from "@/components/ui";
import { engagementWording, formatDate, gbp, needsEngagementLetter, termsWording } from "@/lib/procurement/domain";
import { getRepo } from "@/lib/procurement/repo";
import { requireCustomer } from "@/lib/session";
import { awardAction } from "../../../../actions";

export const metadata: Metadata = { title: "Review and accept before awarding" };

async function Review({ params }: { params: Promise<{ id: string; supplierId: string }> }) {
  const { id, supplierId } = await params;
  const repo = await getRepo(await requireCustomer());
  const [r, suppliers] = await Promise.all([repo.getRequest(id), repo.listSuppliers()]);
  if (!r) notFound();
  if (r.status !== "quotes") redirect(`/procurement/requests/${r.id}`);
  const q = r.quotes.find((x) => x.supplierId === supplierId);
  if (!q) notFound();
  const name = suppliers.find((s) => s.id === supplierId)?.name ?? "the supplier";
  const docs = await repo.getTerms([q.termsId, q.elId].filter((x): x is string => !!x));
  const terms = docs.find((t) => t.id === q.termsId) ?? null;
  const el = docs.find((t) => t.id === q.elId) ?? null;
  const back = `/procurement/requests/${r.id}`;

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <Link href={back} className="text-sm text-muted hover:underline">← Back to quotes</Link>
        <h1 className="mt-2 text-[26px] font-extrabold tracking-tight">Review and accept before awarding</h1>
        <p className="mt-1 text-muted">
          Read the terms below before awarding <b className="text-ink">{r.title}</b> to <b className="text-ink">{name}</b> at {gbp(q.price)}, finishing {formatDate(q.finishDate)}.
        </p>
      </div>
      <ActionForm action={awardAction} className="space-y-4">
        <input type="hidden" name="requestId" value={r.id} />
        <input type="hidden" name="supplierId" value={supplierId} />
        {terms ? (
          <Card>
            <CardHeader title="Supplier’s terms of business" sub={`${name} · v${terms.version}`} />
            <div className="space-y-3 p-5">
              <TermsDoc terms={terms} />
              <CheckboxPanel name="acceptTerms" required>{termsWording(terms.version)}</CheckboxPanel>
            </div>
          </Card>
        ) : (
          <Notice>No terms of business provided with this quote. You may still award, but request the supplier’s terms separately.</Notice>
        )}
        {el ? (
          <Card>
            <CardHeader title="Letter of engagement" sub={`${name} · v${el.version}`} />
            <div className="space-y-3 p-5">
              <TermsDoc terms={el} />
              <CheckboxPanel name="acceptEl" required>{engagementWording(el.version)}</CheckboxPanel>
            </div>
          </Card>
        ) : (
          needsEngagementLetter(r.category) && <Notice>No letter of engagement came with this quote. This is regulated work, so ask the supplier for one before work starts.</Notice>
        )}
        <div className="flex flex-wrap gap-2.5">
          <ButtonLink href={back} variant="secondary">Cancel</ButtonLink>
          <SubmitButton pendingLabel="Awarding…">Award to {name} at {gbp(q.price)}</SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}

export default function AwardPage({ params }: PageProps<"/procurement/requests/[id]/award/[supplierId]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Review params={params} />
    </Suspense>
  );
}
