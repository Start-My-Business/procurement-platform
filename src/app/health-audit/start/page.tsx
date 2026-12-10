import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Badge, Button, Card, Field, Input, Notice, PageHeader, Select, Skeleton } from "@/components/ui";
import { isCompaniesHouseLive, LookupError, searchCompanies, type CompanyHit } from "@/lib/audit/companies-house";
import { isLiveJurisdiction, JURISDICTIONS, RATE_LIMITS } from "@/lib/audit/domain";
import { getAuditRepo } from "@/lib/audit/repo";
import { SOURCE_COUNT } from "@/lib/audit/sources";
import { auditViewer, callerHash } from "@/lib/audit/visitor";
import { formatDate } from "@/lib/procurement/domain";

export const metadata: Metadata = { title: "Find your company" };

const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 300) : "");

async function Search({ searchParams }: { searchParams: PageProps<"/health-audit/start">["searchParams"] }) {
  const sp = await searchParams;
  const { session, owner } = await auditViewer();
  if (session && !owner) return <Notice>The health audit is for customer businesses. Switch to your business account to run one.</Notice>;
  const repo = owner ? await getAuditRepo(owner) : null;
  // Keep the company name and website (e.g. from the concierge) through the consent step.
  const carry = new URLSearchParams(Object.entries({ q: str(sp.q).slice(0, 160), w: str(sp.w) }).filter(([, x]) => x));
  if (!repo || !(await repo.consent())?.granted) redirect(`/health-audit/consent${carry.size ? `?${carry}` : ""}`);

  const j = (JURISDICTIONS as readonly string[]).includes(str(sp.j)) ? str(sp.j) : JURISDICTIONS[0];
  const q = str(sp.q).slice(0, 160);
  const w = str(sp.w);

  // Other countries: no live registry yet, so go straight to confirming the name (P3-5).
  if (q && !isLiveJurisdiction(j)) redirect(`/health-audit/confirm?${new URLSearchParams({ j, name: q, w })}`);

  let hits: CompanyHit[] | null = null;
  let error: string | null = null;
  if (q) {
    if (owner?.kind === "visitor" && !(await repo.rateLimit("lookup", await callerHash(), RATE_LIMITS.lookup, 3600))) {
      error = "You’ve searched a lot from here. Try again in an hour.";
    } else {
      try {
        hits = await searchCompanies(q);
      } catch (e) {
        if (!(e instanceof LookupError)) throw e;
        error = e.message;
      }
    }
  }

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <p className="mb-4 text-sm text-muted">
          Enter your company details. We check Companies House, your website and your email security records, and show which of the {SOURCE_COUNT} sources we can’t check yet.
        </p>
        <form action="/health-audit/start" className="grid gap-4 md:grid-cols-2">
          <Field label="Company name or number" htmlFor="q">
            <Input id="q" name="q" defaultValue={q} required maxLength={160} placeholder="e.g. Northside Florist Ltd or 01234567" />
          </Field>
          <Field label="Where it’s registered" htmlFor="j">
            <Select id="j" name="j" defaultValue={j}>
              {JURISDICTIONS.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Select>
          </Field>
          <Field label="Website (optional)" htmlFor="w" hint="We read your home page and your domain’s email records. Nothing on your site is changed.">
            <Input id="w" name="w" defaultValue={w} maxLength={300} placeholder="e.g. northsideflorist.co.uk" inputMode="url" />
          </Field>
          <div className="flex items-end">
            <Button type="submit" variant="brand">
              Find my company
            </Button>
          </div>
        </form>
        {!isCompaniesHouseLive() && (
          <p className="mt-4 text-[13px] text-muted">
            <Badge tone="warn">Sample data</Badge> Companies House isn’t connected here, so the company details are a labelled sample. Website checks are real.
          </p>
        )}
      </Card>

      {error && (
        <div role="alert">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
      {hits && (
        <Card>
          <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold">{hits.length ? "Is it one of these?" : "No companies found"}</h2>
          {hits.length ? (
            <ul className="divide-y divide-line">
              {hits.map((h) => (
                <li key={h.number} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{h.name}</div>
                    <div className="text-[13px] text-muted">
                      {h.number} · {h.status ?? "status unknown"}
                      {h.incorporated && ` · incorporated ${formatDate(h.incorporated)}`}
                      {h.address && ` · ${h.address}`}
                    </div>
                  </div>
                  <Link
                    href={`/health-audit/confirm?${new URLSearchParams({ j, n: h.number, w })}`}
                    className="rounded-full border border-line px-3 py-1.5 text-[13px] font-semibold hover:bg-tile"
                  >
                    This is my company
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted">Check the spelling, or search by company number (8 characters, e.g. 01234567 or SC123456).</p>
          )}
        </Card>
      )}
    </div>
  );
}

export default function StartPage(props: PageProps<"/health-audit/start">) {
  return (
    <>
      <PageHeader title="Find your company" sub="Business health audit" />
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Search searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
