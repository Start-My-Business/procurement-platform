import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm, FileInput, SubmitButton } from "@/components/action-form";
import { TermsDoc } from "@/components/procurement";
import { Badge, Card, CardHeader, Disclosure, Field, Input, Notice, PageHeader, RadioCard, Skeleton, Table, Textarea } from "@/components/ui";
import { formatDate, gbp, markupFor, withMarkup, type Terms, type TermsKind } from "@/lib/procurement/domain";
import { addTermsAction } from "../actions";
import { loadSupplier } from "../_data";

export const metadata: Metadata = { title: "Platform fee & terms" };

function nextVersion(current: Terms | null) {
  if (!current) return "1.0";
  const n = Number(current.version);
  return Number.isFinite(n) ? (Math.floor(n) + 1).toFixed(1) : "";
}

function AddVersion({ kind, current }: { kind: TermsKind; current: Terms | null }) {
  const k = kind === "terms" ? "tc" : "el";
  return (
    <ActionForm action={addTermsAction} className="space-y-4">
      <input type="hidden" name="kind" value={kind} />
      <Field label="Version" htmlFor={`${k}-version`} hint="Customers see this number when they accept.">
        <Input id={`${k}-version`} name="version" required maxLength={20} defaultValue={nextVersion(current)} className="max-w-32" />
      </Field>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-[13px] font-semibold">How do you want to add it?</legend>
        <RadioCard name="format" value="typed" title="Type or paste the text" defaultChecked required />
        <RadioCard name="format" value="pdf" title="Upload a PDF">Up to 10 MB.</RadioCard>
      </fieldset>
      <Field label="Text" hint="If you chose to type or paste it." htmlFor={`${k}-body`}>
        <Textarea id={`${k}-body`} name="body" rows={8} maxLength={50000} defaultValue={current?.body ?? ""} />
      </Field>
      <Field label="PDF" hint="If you chose to upload a PDF." htmlFor={`${k}-file`}>
        <FileInput id={`${k}-file`} name="file" accept="application/pdf,.pdf" />
      </Field>
      <SubmitButton pendingLabel="Saving…">Save as a new version</SubmitButton>
    </ActionForm>
  );
}

function TermsSection({ kind, versions }: { kind: TermsKind; versions: Terms[] }) {
  const current = versions[0] ?? null;
  const isTerms = kind === "terms";
  return (
    <Card>
      <CardHeader
        title={isTerms ? "Your terms of business" : "Letter of engagement"}
        sub={isTerms ? "Attached automatically to every quote. Customers must accept them before awarding." : "Required for legal, accounting and other regulated services."}
      />
      <div className="space-y-4 p-5">
        {current ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <b>{isTerms ? "Terms on file" : "Engagement letter on file"}</b>
              <Badge tone="good">v{current.version}</Badge>
              <span className="text-muted">{current.hasFile ? `PDF: ${current.fileName ?? "terms.pdf"}` : "Typed text"} · added {formatDate(current.createdAt)}</span>
            </div>
            <TermsDoc terms={current} />
          </>
        ) : isTerms ? (
          <Notice>No terms of business on file. Customers see a warning on your quote.</Notice>
        ) : (
          <p className="text-sm text-muted">No engagement letter yet. Add one for regulated services.</p>
        )}
        <Disclosure summary={current ? "Add a new version" : isTerms ? "Add your terms" : "Add an engagement letter"} open={!current && isTerms}>
          <p className="mb-3 text-[13px] text-muted">Versions can’t be edited once saved, so every customer keeps a record of exactly what they accepted.</p>
          <AddVersion kind={kind} current={current} />
        </Disclosure>
        {versions.length > 1 && (
          <details className="rounded-xl border border-line">
            <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold">Earlier versions ({versions.length - 1})</summary>
            <Table head={["Version", "Format", "Added"]}>
              {versions.slice(1).map((t) => (
                <tr key={t.id}>
                  <td>v{t.version}</td>
                  <td>{t.hasFile ? <a href={`/files/terms/${t.id}`} target="_blank" rel="noopener" className="underline">PDF</a> : "Typed text"}</td>
                  <td>{formatDate(t.createdAt)}</td>
                </tr>
              ))}
            </Table>
          </details>
        )}
      </div>
    </Card>
  );
}

async function TermsPage() {
  const { me, rules, terms } = await loadSupplier();
  if (!me) return <Notice tone="bad">We couldn’t find your supplier details.</Notice>;
  const fees = me.categories.map((c) => ({ category: c, pct: markupFor(rules, me.id, c) }));
  const distinct = [...new Set(fees.map((f) => f.pct))];
  const placeholder = rules.some((r) => r.isPlaceholder) && !rules.some((r) => !r.isPlaceholder && (r.supplierId === me.id || (r.category && me.categories.includes(r.category))));
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="SMB platform fee" sub="Your pre-agreed markup, applied automatically to every quote and package. Customers see only the total price. Your own price is never shown to them." />
        <div className="space-y-3 p-5">
          {distinct.length <= 1 ? (
            <p className="text-sm">
              <span className="text-2xl font-extrabold">{distinct[0] ?? 15}%</span>{" "}
              <span className="text-muted">on all your work. For example, your {gbp(1000)} quote means the customer sees {gbp(withMarkup(1000, distinct[0] ?? 15))}.</span>
            </p>
          ) : (
            <Table head={["Service", "Platform fee", "Your £1,000 becomes"]}>
              {fees.map((f) => (
                <tr key={f.category}>
                  <td>{f.category}</td>
                  <td>{f.pct}%</td>
                  <td>{gbp(withMarkup(1000, f.pct))}</td>
                </tr>
              ))}
            </Table>
          )}
          {placeholder && <p className="text-[12.5px] text-muted">This is a placeholder rate until SMB agrees your fee with you.</p>}
        </div>
      </Card>
      <TermsSection kind="terms" versions={terms.filter((t) => t.kind === "terms")} />
      <TermsSection kind="engagement_letter" versions={terms.filter((t) => t.kind === "engagement_letter")} />
    </div>
  );
}

export default function SupplierTermsPage() {
  return (
    <>
      <PageHeader title="Platform fee & terms" sub="What SMB adds to your prices, and the terms customers accept when they award you work." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <TermsPage />
      </Suspense>
    </>
  );
}
