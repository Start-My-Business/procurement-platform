import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, FileInput, SubmitButton } from "@/components/action-form";
import { DocRow, DocSection, ServiceCheckboxes } from "@/components/compliance";
import { Badge, ButtonLink, Card, CardHeader, Disclosure, Field, Input, Notice, PageHeader, ScoreRing, Skeleton } from "@/components/ui";
import { blockers, checklist, codeAccepted, complianceScore, panelState, type Line } from "@/lib/compliance/domain";
import { addDays, formatDate, today } from "@/lib/procurement/domain";
import { loadCompliance, loadSupplier } from "../_data";
import { setMyServicesAction, uploadDocumentAction } from "./actions";

export const metadata: Metadata = { title: "Compliance documents" };

/** Upload, or upload again, for one checklist line. */
function UploadForm({ line, now }: { line: Line; now: string }) {
  const { requirement } = line;
  const k = requirement.id;
  const again = line.state !== "missing";
  const summary =
    requirement.kind === "registration"
      ? again ? "Change the number" : "Enter the number"
      : line.valid ? "Upload a renewal" : line.state === "pending" ? "Replace this upload" : again ? "Upload again" : requirement.kind === "insurance" ? "Upload certificate" : "Upload PDF";
  const form = (
    <ActionForm action={uploadDocumentAction} className="space-y-3">
      <input type="hidden" name="requirement" value={k} />
      {requirement.kind === "registration" ? (
        <Field label="Number" htmlFor={`v-${k}`}>
          <Input id={`v-${k}`} name="value" required maxLength={100} placeholder="Enter number…" />
        </Field>
      ) : (
        <Field label="File" hint="PDF, JPG or PNG, up to 10 MB." htmlFor={`f-${k}`}>
          <FileInput id={`f-${k}`} name="file" required accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg" />
        </Field>
      )}
      {requirement.kind === "insurance" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cover limit (£)" htmlFor={`c-${k}`}>
            <Input id={`c-${k}`} name="cover" type="number" inputMode="numeric" min={1} step={1} required defaultValue={line.rule.minCover ?? undefined} />
          </Field>
          <Field label="Expiry date" htmlFor={`e-${k}`}>
            <Input id={`e-${k}`} name="expiresOn" type="date" required min={now} defaultValue={line.valid?.expiresOn ? addDays(line.valid.expiresOn, 365) : undefined} />
          </Field>
        </div>
      )}
      <SubmitButton size="sm" pendingLabel="Uploading…">{requirement.kind === "registration" ? "Save" : "Upload"}</SubmitButton>
    </ActionForm>
  );
  return <Disclosure summary={summary}>{form}</Disclosure>;
}

async function Portal() {
  const [{ profile }, { currentTerms, currentEl }] = await Promise.all([loadCompliance(), loadSupplier()]);
  if (!profile) return <Notice tone="bad">We couldn’t find your supplier details. Contact Start My Business and we’ll sort it out.</Notice>;
  const now = today();
  const lines = checklist(profile, now);
  const score = complianceScore(profile, now);
  const state = panelState(profile, now);
  // What the supplier can fix themselves (approval and tier are SMB's part).
  const uniqueProblems = [...new Set(profile.categories.flatMap((c) => blockers(profile, c, now)))].filter((p) => !/approved you|assigned a tier/.test(p));
  const insurance = lines.filter((l) => l.requirement.kind === "insurance");
  const universal = new Set(["gdpr_policy", "ico_reg", "modern_slavery"]);
  const registrations = lines.filter((l) => l.requirement.kind === "registration" && !universal.has(l.rule.id));
  const policies = lines.filter((l) => universal.has(l.rule.id));
  const accepted = codeAccepted(profile.code);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section aria-label="Your compliance" className="flex flex-wrap items-center gap-4 rounded-2xl bg-char p-5 text-bg">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] opacity-80">Supplier compliance portal</div>
          <h2 className="text-xl font-extrabold">{profile.name}</h2>
          <p className="text-[13px] opacity-80">{profile.categories.join(" · ") || "No services yet"}</p>
        </div>
        <div className="rounded-full bg-bg p-1 text-center">
          <ScoreRing score={score} size="lg" />
        </div>
      </section>

      {score === 100 && !uniqueProblems.length ? (
        <Notice tone="good">Fully compliant. Thank you: no action needed.</Notice>
      ) : (
        <Notice>
          Your compliance score is {score}/100. Complete the items below to stay on the SMB approved supplier panel. You can’t receive new requests for a
          service until every required document for it is verified and in date.
        </Notice>
      )}
      {profile.approved && <Notice tone={state.tone}><b>{state.label}.</b> {state.detail}</Notice>}
      {uniqueProblems.length > 0 && (
        <section aria-label="What’s missing" className="rounded-2xl border border-line p-4">
          <h2 className="mb-1 text-sm font-semibold">Still to do</h2>
          <ul className="list-disc space-y-0.5 pl-5 text-sm">{uniqueProblems.map((p) => <li key={p}>{p}</li>)}</ul>
        </section>
      )}

      <Card>
        <CardHeader title="Your services" sub="The documents you need depend on the services you offer." />
        <div className="space-y-3 p-5">
          {profile.approved ? (
            <>
              <div className="flex flex-wrap gap-1.5">{profile.categories.map((c) => <Badge key={c}>{c}</Badge>)}</div>
              <p className="text-[13px] text-muted">To add or remove a service, email compliance@startmybusiness.com. New services may need new documents.</p>
            </>
          ) : (
            <ActionForm action={setMyServicesAction} className="space-y-3">
              <ServiceCheckboxes selected={profile.categories} legend="Services you offer" />
              <SubmitButton size="sm" variant="secondary" pendingLabel="Saving…">Save services</SubmitButton>
            </ActionForm>
          )}
        </div>
      </Card>

      <DocSection title="Insurance certificates" sub="Upload your current certificates as PDF. SMB will verify each one. Documents are stored securely.">
        {insurance.map((l) => (
          <DocRow key={l.rule.id} line={l} today={now}>
            <UploadForm line={l} now={now} />
          </DocRow>
        ))}
      </DocSection>

      {registrations.length > 0 && (
        <DocSection title="Professional body registrations" sub="Enter your registration or membership number. SMB will verify directly with the relevant body.">
          {registrations.map((l) => (
            <DocRow key={l.rule.id} line={l} today={now}>
              {l.state !== "verified" && <UploadForm line={l} now={now} />}
            </DocRow>
          ))}
        </DocSection>
      )}

      <DocSection title="GDPR & compliance policies" sub="Upload your GDPR policy and confirm acceptance of SMB’s requirements. This protects you and your clients.">
        {policies.map((l) => (
          <DocRow key={l.rule.id} line={l} today={now}>
            {(l.requirement.kind !== "registration" || l.state !== "verified") && <UploadForm line={l} now={now} />}
          </DocRow>
        ))}
        <li className="flex flex-wrap items-start gap-3 px-5 py-4">
          <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 rounded-full ${accepted ? "bg-good" : "bg-line"}`} />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">SMB Supplier Code of Conduct</span>
              <span className="text-xs font-semibold text-bad">Required</span>
              <Badge tone={accepted ? "good" : "neutral"}>{accepted ? "Confirmed" : "Not submitted"}</Badge>
            </div>
            <div className="text-[13px] text-muted">
              {accepted
                ? `Accepted on ${formatDate(profile.code!.acceptedAt)} by ${profile.code!.signatoryName}, ${profile.code!.signatoryTitle}.`
                : "Confirm acceptance of SMB’s supplier code and data-sharing terms."}
            </div>
          </div>
          <ButtonLink href="/supplier/code" size="sm" variant={accepted ? "secondary" : "primary"}>{accepted ? "Read the Code" : "Read and accept"}</ButtonLink>
        </li>
      </DocSection>

      <Card>
        <CardHeader title="Terms of business and engagement letter" sub="Attached to your quotes. Not needed for approval, but customers see a warning without them." />
        <div className="flex flex-wrap items-center gap-2 p-5 text-sm">
          <Badge tone={currentTerms ? "good" : "warn"}>{currentTerms ? `Terms v${currentTerms.version}` : "No terms yet"}</Badge>
          <Badge tone={currentEl ? "good" : "neutral"}>{currentEl ? `Engagement letter v${currentEl.version}` : "No engagement letter"}</Badge>
          <Link href="/supplier/terms" className="ml-auto underline underline-offset-2">Manage terms</Link>
        </div>
      </Card>

      <Card>
        <CardHeader title="Need help?" />
        <div className="space-y-3 p-5 text-sm">
          <p className="text-muted">If you have questions about the requirements or need to request an extension, contact your SMB account manager or talk to our AI advisor.</p>
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="https://aicallagent.ai" size="sm" target="_blank" rel="noopener">Talk to SMB</ButtonLink>
            <ButtonLink href="mailto:compliance@startmybusiness.com" size="sm" variant="secondary">Email the compliance team</ButtonLink>
          </div>
        </div>
      </Card>
    </div>
  );
}

export default function ComplianceDocuments() {
  return (
    <>
      <PageHeader title="Compliance documents" sub="Insurance, registrations and policies SMB needs before you can receive requests for quotes." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Portal />
      </Suspense>
    </>
  );
}
