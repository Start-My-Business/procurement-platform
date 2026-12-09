import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, PendingSteps, SubmitButton } from "@/components/action-form";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { getCompany, LookupError } from "@/lib/audit/companies-house";
import { headsUp, isLiveJurisdiction, JURISDICTIONS, RATE_LIMITS, type CompanyRecord } from "@/lib/audit/domain";
import { getAuditRepo } from "@/lib/audit/repo";
import { AUDIT_STEPS } from "@/lib/audit/sources";
import { auditViewer, callerHash } from "@/lib/audit/visitor";
import { formatDate } from "@/lib/procurement/domain";
import { runAuditAction } from "../actions";

export const metadata: Metadata = { title: "Confirm your company" };

const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 300) : "");
const d = (v: string | null | undefined) => (v ? formatDate(v) : "—");

function Details({ c }: { c: CompanyRecord }) {
  const rows: [string, string][] = [
    ["Company number", c.number ?? "—"],
    ["Company type", c.type ?? "—"],
    ["Incorporated", d(c.incorporated)],
    ["Jurisdiction", c.jurisdiction],
    ["Registered address", c.address ?? "—"],
    ["SIC code", c.sicCodes.join(", ") || "—"],
    ["Directors", c.directors.join(", ") || "—"],
    ["Last accounts filed", d(c.accounts?.lastMadeUpTo)],
    ["Accounts next due", d(c.accounts?.nextDue)],
    ["Last confirmation statement", d(c.confirmation?.lastMadeUpTo)],
    ["Confirmation next due", d(c.confirmation?.nextDue)],
    ["Registered charges", c.outstandingCharges == null ? "—" : String(c.outstandingCharges)],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 p-5 sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-[13px] text-muted">{k}</dt>
          <dd className="text-sm font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

async function Confirm({ searchParams }: { searchParams: PageProps<"/health-audit/confirm">["searchParams"] }) {
  const sp = await searchParams;
  const { session, owner } = await auditViewer();
  if (session && !owner) return <Notice>The health audit is for customer businesses. Switch to your business account to run one.</Notice>;
  const repo = owner ? await getAuditRepo(owner) : null;
  if (!owner || !repo || !(await repo.consent())?.granted) redirect("/health-audit/consent");

  const j = (JURISDICTIONS as readonly string[]).includes(str(sp.j)) ? str(sp.j) : JURISDICTIONS[0];
  const w = str(sp.w);
  const back = `/health-audit/start?${new URLSearchParams({ j, w })}`;
  let company: CompanyRecord | null = null;
  let error: string | null = null;

  if (isLiveJurisdiction(j) && owner.kind === "visitor" && !(await repo.rateLimit("lookup", await callerHash(), RATE_LIMITS.lookup, 3600))) {
    error = "You’ve searched a lot from here. Try again in an hour, or sign up to keep going.";
  } else if (isLiveJurisdiction(j)) {
    try {
      company = await getCompany(str(sp.n));
      if (!company) error = "We couldn’t find that company number at Companies House.";
    } catch (e) {
      if (!(e instanceof LookupError)) throw e;
      error = e.message;
    }
  } else if (str(sp.name)) {
    company = { source: "manual", name: str(sp.name).slice(0, 160), number: null, jurisdiction: j, type: null, status: null, incorporated: null, address: null, sicCodes: [], directors: [], pscCount: null, accounts: null, confirmation: null, outstandingCharges: null, insolvencyHistory: null, lastShareAllotment: null };
  }
  if (!company) {
    return (
      <Notice tone="bad">
        {error ?? "Search for your company first."}{" "}
        <Link href={back} className="font-semibold underline underline-offset-2">
          Search again
        </Link>
      </Notice>
    );
  }

  const flags = headsUp(company, new Date().toISOString().slice(0, 10));
  return (
    <div className="space-y-5">
      <Notice tone="good">{company.source === "manual" ? "Please confirm these are the right details." : "Company found. Please confirm these are the right details."}</Notice>
      {flags.length > 0 && <Notice>Heads up: {flags.join(" · ")}</Notice>}
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-4">
          <h2 className="text-lg font-semibold">{company.name}</h2>
          {company.status && <Badge tone={company.status === "active" ? "good" : "warn"}>{company.status}</Badge>}
          {company.source === "sample" && <Badge tone="warn">Sample company</Badge>}
        </div>
        {company.source === "manual" ? (
          <p className="p-5 text-sm text-muted">There’s no live registry for {j} yet, so we can’t check filing deadlines or officers. We’ll check your website and email security records.</p>
        ) : (
          <Details c={company} />
        )}
        {company.source === "sample" && (
          <p className="border-t border-line px-5 py-3 text-[13px] text-muted">Companies House isn’t connected here, so these details are a made-up sample. Your website checks will be real.</p>
        )}
      </Card>
      <p className="text-sm">
        {w ? (
          <>
            We’ll also check <b>{w}</b>.
          </>
        ) : (
          <>
            No website given, so we’ll skip the website and email checks.{" "}
            <Link href={back} className="underline underline-offset-2">
              Add one
            </Link>
          </>
        )}
      </p>
      <ActionForm action={runAuditAction}>
        <input type="hidden" name="j" value={j} />
        {company.number && <input type="hidden" name="n" value={company.number} />}
        {company.source === "manual" && <input type="hidden" name="name" value={company.name} />}
        {w && <input type="hidden" name="w" value={w} />}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton variant="brand" pendingLabel="Running the audit…">
            That’s my company, start the audit
          </SubmitButton>
          <Link href={back} className="text-sm underline underline-offset-2">
            Search again
          </Link>
        </div>
        <PendingSteps title={`Auditing ${company.name}…`} steps={AUDIT_STEPS} note="This takes up to a minute." />
      </ActionForm>
    </div>
  );
}

export default function ConfirmPage(props: PageProps<"/health-audit/confirm">) {
  return (
    <>
      <PageHeader title="Confirm your company" sub="Business health audit" />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Confirm searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
