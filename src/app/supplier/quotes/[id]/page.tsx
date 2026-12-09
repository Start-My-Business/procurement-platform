import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PriceWithFee } from "@/components/price-with-fee";
import { DiffBlock, ScopeCard } from "@/components/procurement";
import { Badge, Card, CardHeader, Disclosure, Field, Input, Notice, Skeleton, Textarea } from "@/components/ui";
import { addDays, categoryLabel, formatDate, gbp, markupFor, needsEngagementLetter, today } from "@/lib/procurement/domain";
import { defaultQuoteStart, rfqBadge } from "@/lib/procurement/supplier";
import { declineQuoteAction, submitQuoteAction } from "../../actions";
import { loadSupplier } from "../../_data";

export const metadata: Metadata = { title: "Quote request" };

async function Rfq({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { me, work, rules, currentTerms, currentEl } = await loadSupplier();
  const w = work.find((x) => x.id === id);
  if (!w || !me) notFound();
  if (w.job) redirect(`/supplier/jobs/${w.id}`);
  const b = rfqBadge(w);
  const q = w.quote;
  const open = w.status === "quotes";
  const declined = w.invite?.status === "Declined";
  const pct = q?.markupPct ?? markupFor(rules, me.id, w.category);
  const start = q?.startDate ?? defaultQuoteStart();
  const late = w.quoteDeadline != null && today() > w.quoteDeadline;
  const elNeeded = needsEngagementLetter(w.category);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/supplier/quotes" className="text-sm text-muted hover:underline">← All quote requests</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-[26px] font-extrabold tracking-tight">{w.title}</h1>
          <Badge tone={b.tone}>{b.label}</Badge>
        </div>
        <p className="mt-1 text-muted">
          {categoryLabel(w.category)} · Needed by {formatDate(w.neededBy)} · Quotes due {formatDate(w.quoteDeadline)}
        </p>
      </div>

      {w.status === "not_selected" && <Notice tone="neutral">The customer chose another supplier for this one. Thanks for quoting.</Notice>}
      {w.status === "cancelled" && <Notice tone="neutral">The customer cancelled this request.</Notice>}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          {w.message && (
            <Card className="p-5">
              <h2 className="mb-1 text-[15px] font-semibold">Message from the customer</h2>
              <p className="text-sm whitespace-pre-wrap">{w.message}</p>
            </Card>
          )}
          {w.base && <DiffBlock base={w.base} scope={w.scope} audience="supplier" />}

          {open && !declined && !me.matchable.includes(w.category) && (
            <Notice tone="bad">
              You can’t quote for {categoryLabel(w.category)} right now because a compliance requirement isn’t met.{" "}
              <Link href="/supplier/compliance" className="underline">See what’s needed</Link>.
            </Notice>
          )}
          {open && !declined && me.matchable.includes(w.category) && (
            <Card>
              <CardHeader
                title={q ? "Update your quote" : "Submit a fixed-price quote"}
                sub={q ? `Sent ${formatDate(q.submittedAt)} at ${gbp(q.supplierPrice)}. The customer sees ${gbp(q.customerPrice)}.` : undefined}
              />
              <ActionForm action={submitQuoteAction} className="space-y-4 p-5">
                <input type="hidden" name="requestId" value={w.id} />
                {late && <Notice>The quote deadline has passed. You can still quote, but it will be marked as late for the customer and in your Time score.</Notice>}
                {!currentTerms && <Notice>No terms of business on file, so customers see a warning on your quote. <Link href="/supplier/terms" className="underline">Add your terms</Link>.</Notice>}
                {elNeeded && !currentEl && <Notice>This is regulated work. Add a letter of engagement so it goes with your quote. <Link href="/supplier/terms" className="underline">Add it</Link>.</Notice>}
                <div className="grid gap-4 sm:grid-cols-3">
                  <PriceWithFee id="q-price" name="price" label="Price (£, fixed)" markupPct={pct} defaultValue={q?.supplierPrice} required />
                  <Field label="Start date" htmlFor="q-start">
                    <Input id="q-start" name="startDate" type="date" required defaultValue={start} />
                  </Field>
                  <Field label="Finish date" htmlFor="q-finish">
                    <Input id="q-finish" name="finishDate" type="date" required min={today()} defaultValue={q?.finishDate ?? w.neededBy ?? addDays(start, 14)} />
                  </Field>
                </div>
                <Field label="Who will do the work, and anything excluded" htmlFor="q-notes">
                  <Textarea id="q-notes" name="notes" rows={3} maxLength={2000} defaultValue={q?.notes ?? ""} />
                </Field>
                <p className="text-[12.5px] text-muted">
                  {currentTerms ? `Your terms of business (v${currentTerms.version})` : "No terms"}
                  {elNeeded && currentEl ? ` and letter of engagement (v${currentEl.version})` : ""} will go with this quote.
                </p>
                <SubmitButton pendingLabel="Sending…">{q ? "Update quote" : "Send quote"}</SubmitButton>
              </ActionForm>
            </Card>
          )}
          {open && !q && !declined && (
            <Disclosure summary="Decline this request">
              <ActionForm action={declineQuoteAction} className="space-y-3">
                <input type="hidden" name="requestId" value={w.id} />
                <p className="text-sm">The customer will see you’ve declined. Declining on time doesn’t count against you.</p>
                <SubmitButton variant="secondary" pendingLabel="Declining…">Decline</SubmitButton>
              </ActionForm>
            </Disclosure>
          )}
          {declined && <Notice tone="neutral">You declined this request.</Notice>}
          {!open && q && (
            <Card className="p-5 text-sm">
              Your quote: {gbp(q.supplierPrice)} ({formatDate(q.startDate)} → {formatDate(q.finishDate)}), sent {formatDate(q.submittedAt)}.
            </Card>
          )}
        </div>
        <aside>
          <ScopeCard scope={w.scope} />
        </aside>
      </div>
    </div>
  );
}

export default function RfqPage({ params }: PageProps<"/supplier/quotes/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Rfq params={params} />
    </Suspense>
  );
}
