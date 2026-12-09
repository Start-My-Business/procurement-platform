import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardHeader, CheckboxPanel, Field, Input, Notice, PageHeader, Skeleton, Table, Textarea } from "@/components/ui";
import { SUPPLIER_CODE_EFFECTIVE, SUPPLIER_CODE_V1, SUPPLIER_CODE_VERSION, type CodeBlock } from "@/content/supplier-code-v1";
import { codeAccepted } from "@/lib/compliance/domain";
import { formatDate, today } from "@/lib/procurement/domain";
import { acceptCodeAction } from "../compliance/actions";
import { loadCompliance } from "../_data";

export const metadata: Metadata = { title: "Supplier Code of Conduct" };

function Block({ b }: { b: CodeBlock }) {
  switch (b.t) {
    case "h":
      return <h2 className="pt-4 text-lg font-bold">{b.text}</h2>;
    case "p":
      return (
        <p className="text-[14.5px] leading-relaxed">
          {b.title && <b>{b.title} </b>}
          {b.text}
        </p>
      );
    case "list":
      return <ul className="list-disc space-y-1 pl-5 text-[14.5px]">{b.items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
    case "table":
      return (
        <div className="rounded-xl border border-line">
          <Table head={b.head}>
            {b.rows.map((r, i) => (
              <tr key={i}>{r.map((c, j) => <td key={j} className="align-top">{c}</td>)}</tr>
            ))}
          </Table>
        </div>
      );
  }
}

/** Short status above the Code text. */
async function Status() {
  const { profile } = await loadCompliance();
  if (!profile) return <Notice tone="bad">We couldn’t find your supplier details.</Notice>;
  if (codeAccepted(profile.code)) return <Notice tone="good">You accepted version {profile.code!.version} on {formatDate(profile.code!.acceptedAt)}.</Notice>;
  return (
    <Notice>
      You need to accept the Code before you can receive requests for quotes. Read it below, then fill in the form at the end. <a href="#accept" className="underline underline-offset-2">Go to the form</a>
    </Notice>
  );
}

async function Acceptance() {
  const { profile } = await loadCompliance();
  if (!profile) return null;
  if (codeAccepted(profile.code)) {
    const c = profile.code!;
    return (
      <Notice tone="good">
        Accepted on {formatDate(c.acceptedAt)} by {c.signatoryName} ({c.signatoryTitle}) for {c.legalName}, version {c.version}. SMB will tell you at least 30 days before any
        material change.
      </Notice>
    );
  }
  return (
    <Card id="accept">
      <CardHeader title="Accept the Code" sub="Section 15: acceptance and signature. This is recorded with the date and the version." />
      <ActionForm action={acceptCodeAction} className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier legal name" htmlFor="legalName">
            <Input id="legalName" name="legalName" required maxLength={200} defaultValue={profile.name} autoComplete="organization" />
          </Field>
          <Field label="Company registration number" hint="If you're a company or LLP." htmlFor="companyNumber">
            <Input id="companyNumber" name="companyNumber" maxLength={20} />
          </Field>
        </div>
        <Field label="Registered address" htmlFor="address">
          <Textarea id="address" name="address" required maxLength={400} rows={3} autoComplete="street-address" className="min-h-0" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Authorised signatory name" htmlFor="signatoryName">
            <Input id="signatoryName" name="signatoryName" required maxLength={120} autoComplete="name" />
          </Field>
          <Field label="Authorised signatory title" htmlFor="signatoryTitle">
            <Input id="signatoryTitle" name="signatoryTitle" required maxLength={120} placeholder="e.g. Director" autoComplete="organization-title" />
          </Field>
        </div>
        <Field label="Signature" hint="Type the signatory’s full name." htmlFor="signature">
          <Input id="signature" name="signature" required maxLength={120} className="font-serif italic" />
        </Field>
        <p className="text-sm"><b>Date of acceptance:</b> {formatDate(today())}</p>
        <CheckboxPanel name="agree" required>
          I confirm I have read, understood and agree to the SMB Supplier Code of Conduct, data-sharing terms and GDPR obligations.
        </CheckboxPanel>
        <SubmitButton pendingLabel="Saving…">Accept the Code of Conduct</SubmitButton>
      </ActionForm>
    </Card>
  );
}

export default function SupplierCode() {
  return (
    <>
      <PageHeader
        title="SMB Supplier Code of Conduct"
        sub={`Version ${SUPPLIER_CODE_VERSION}, effective ${formatDate(SUPPLIER_CODE_EFFECTIVE)}. The minimum standards every supplier on the panel must meet.`}
      />
      <div className="mx-auto max-w-3xl space-y-6">
        <Suspense fallback={<Skeleton className="h-16" />}>
          <Status />
        </Suspense>
        <Card>
          <article className="space-y-3 p-6">
            {SUPPLIER_CODE_V1.map((b, i) => <Block key={i} b={b} />)}
          </article>
        </Card>
        <Suspense fallback={<Skeleton className="h-64" />}>
          <Acceptance />
        </Suspense>
      </div>
    </>
  );
}
