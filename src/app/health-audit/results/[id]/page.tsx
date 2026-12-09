import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, ButtonLink, Card, CardHeader, Disclosure, EmptyState, LinkTabs, Notice, PageHeader, ScoreBar, ScoreRing, Skeleton, Table } from "@/components/ui";
import { providerName, type ConnectionData } from "@/lib/audit/connections";
import { fixBudget, healthStatus, PILLARS, planBuckets, quickWins, rankFindings, type Figures } from "@/lib/audit/domain";
import { getAuditRepo, type AuditRecord, type BusinessAuditRepo, type Evidence } from "@/lib/audit/repo";
import { SEO_LABEL, type SeoIssue, type SeoKind } from "@/lib/audit/seo";
import { sameImage } from "@/lib/audit/wordpress";
import { auditViewer } from "@/lib/audit/visitor";
import { formatDate, gbp } from "@/lib/procurement/domain";
import { rerunAction, withdrawConsentAction } from "../../actions";
import { CheckRow, FindingRow, SignUpCard, SourcesList } from "../../_components";

export const metadata: Metadata = { title: "Your business health audit" };

const TABS = [
  { id: "overview", label: "Overview & Quick Wins" },
  { id: "findings", label: "Detailed Findings" },
  { id: "seo", label: "SEO" },
  { id: "plan", label: "90-Day Plan" },
  { id: "deepen", label: "Deepen the Audit" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const findingHref = (a: AuditRecord, id: string) => `/health-audit/results/${a.id}/findings/${id}`;

/** "Let SMB fix some of these": on the Overview and SEO tabs whenever the crawl found something it can fix. */
async function SeoFixCard({ a, repo }: { a: AuditRecord; repo: BusinessAuditRepo | null }) {
  const seo = a.websiteResult?.seo;
  if (!seo || !seo.issues.some((i) => i.fix)) return null;
  const title = `Let SMB fix some of your ${seo.issues.length} SEO issues`;
  if (!repo) {
    return <SignUpCard title={title} body="Sign up free, connect your WordPress site in one click, and we’ll add missing image descriptions for you to approve. Your audit comes with you." />;
  }
  const [share, fixes, conn] = await Promise.all([repo.fixShare(), repo.fixes(a.id), repo.websiteConnection()]);
  const budget = fixBudget(seo.issues.length, share);
  const applied = fixes.filter((f) => f.status === "applied").length;
  if (!budget) return null;
  return (
    <Card className="flex flex-wrap items-center gap-3 border-brand/40 p-5">
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-[13px] text-muted">
          {conn ? "Your WordPress is connected." : "Connect your WordPress site in one click"} and we’ll add missing image descriptions (alt text): up to {budget} fix{budget === 1 ? "" : "es"}, safest first.
          You approve each one and can undo it.{applied > 0 && ` ${applied} fixed so far.`}
        </p>
      </div>
      {conn ? (
        <ButtonLink href={`/health-audit/results/${a.id}/fixes`}>{applied ? "See fixes" : "Review fixes"}</ButtonLink>
      ) : (
        <ButtonLink href="/health-audit/deepen/website">Connect WordPress</ButtonLink>
      )}
    </Card>
  );
}

function Overview({ a, repo }: { a: AuditRecord; repo: BusinessAuditRepo | null }) {
  const wins = quickWins(a.findings, 5);
  return (
    <div className="space-y-6">
      <SeoFixCard a={a} repo={repo} />
      <Card>
        <CardHeader title="Quick wins" sub="High-impact actions sorted by risk, timing and savings. One click to let SMB handle each." />
        {wins.length ? (
          <ul className="divide-y divide-line px-5">{wins.map((f) => <FindingRow key={f.id} f={f} href={findingHref(a, f.id)} />)}</ul>
        ) : (
          <p className="px-5 py-4 text-sm text-muted">No quick wins identified yet.</p>
        )}
      </Card>
      <Card>
        <CardHeader title="What we checked" sub="Each of the sources in the audit, and what we could and couldn’t check this time." />
        <div className="px-5">
          <SourcesList sources={a.sources} />
        </div>
      </Card>
    </div>
  );
}

function Findings({ a }: { a: AuditRecord }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Every check, grouped by pillar. Open a pillar to see its checks.</p>
      {PILLARS.map((p) => {
        const checks = a.checks.filter((c) => c.pillar === p.id);
        const score = a.scores.pillars.find((x) => x.id === p.id)?.score ?? null;
        const issues = rankFindings(a.findings.filter((f) => f.pillar === p.id));
        return (
          <Disclosure
            key={p.id}
            open={issues.some((f) => f.severity === "high" && f.status === "open")}
            summary={
              <span className="flex flex-1 flex-wrap items-center gap-2">
                {p.label}
                <span className="font-normal text-muted">{score == null ? "· not scored yet" : `· ${score}/100`}</span>
                {issues.length > 0 && <Badge tone="warn">{issues.length} to look at</Badge>}
              </span>
            }
          >
            <p className="mb-2 text-[13px] text-muted">{p.desc}</p>
            {checks.length ? (
              <ul className="divide-y divide-line">{checks.map((c) => <CheckRow key={c.id} c={c} />)}</ul>
            ) : (
              <p className="text-sm text-muted">Nothing checked yet. {p.unlock}</p>
            )}
            {issues.length > 0 && (
              <>
                <h3 className="mt-4 text-[13px] font-semibold">What to do</h3>
                <ul className="divide-y divide-line">{issues.map((f) => <FindingRow key={f.id} f={f} href={findingHref(a, f.id)} />)}</ul>
              </>
            )}
          </Disclosure>
        );
      })}
    </div>
  );
}

function Plan({ a }: { a: AuditRecord }) {
  const live = a.findings.filter((f) => f.status !== "dismissed");
  const buckets = planBuckets(live);
  if (!buckets.length) return <EmptyState title="Nothing to plan" body="The audit found nothing that needs action. Deepen the audit to check more." />;
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">Findings ordered by timeline and priority. Each one links to SMB’s procurement, so a vetted supplier can fix it.</p>
      {buckets.map((b) => (
        <Card key={b.bucket}>
          <CardHeader title={b.bucket === "Now" ? "Now" : `Within ${b.bucket}`} sub={`${b.items.length} item${b.items.length === 1 ? "" : "s"}`} />
          <ul className="divide-y divide-line px-5">{b.items.map((f) => <FindingRow key={f.id} f={f} href={findingHref(a, f.id)} />)}</ul>
        </Card>
      ))}
    </div>
  );
}

const SEV_TONE = { high: "bad", medium: "warn", low: "neutral" } as const;
const sevRank = { high: 0, medium: 1, low: 2 } as const;
const pagePath = (u: string | null) => {
  if (!u) return "Whole site";
  try {
    const x = new URL(u);
    return x.pathname === "/" && !x.search ? "Home page" : x.pathname + x.search;
  } catch {
    return u;
  }
};

async function Seo({ a, repo }: { a: AuditRecord; repo: BusinessAuditRepo | null }) {
  const seo = a.websiteResult?.seo;
  if (!seo) {
    return (
      <EmptyState
        title="No SEO check on this audit"
        body={a.website ? "This audit ran before the SEO check was added, or the site couldn’t be opened. Run the audit again to check it." : "Add your website address and run the audit again to check its SEO."}
      />
    );
  }
  const fixes = repo ? await repo.fixes(a.id) : [];
  const fixed = (i: SeoIssue) => i.fix && fixes.some((f) => f.status === "applied" && sameImage(f.imageUrl, i.fix!.imageUrl));
  const kinds = [...new Set(seo.issues.map((i) => i.kind))].sort(
    (x, y) => Math.min(...seo.issues.filter((i) => i.kind === x).map((i) => sevRank[i.severity])) - Math.min(...seo.issues.filter((i) => i.kind === y).map((i) => sevRank[i.severity]))
  ) as SeoKind[];
  const count = (s: SeoIssue["severity"]) => seo.issues.filter((i) => i.severity === s).length;
  const findings = rankFindings(a.findings.filter((f) => f.ruleId.startsWith("web_seo") || f.ruleId === "web_structured"));

  return (
    <div className="space-y-5">
      <Card className="space-y-2 p-5 text-sm">
        <p>
          We opened <strong>{seo.pages.length}</strong> page{seo.pages.length === 1 ? "" : "s"} of {a.website} and found <strong>{seo.issues.length}</strong> SEO issue{seo.issues.length === 1 ? "" : "s"}:{" "}
          {count("high")} high, {count("medium")} medium and {count("low")} low priority.
        </p>
        <p className="text-muted">
          robots.txt: {seo.robots === "ok" ? "fine" : seo.robots === "missing" ? "missing" : "blocks search engines"}. Sitemap: {seo.sitemap ? "found" : "not found"}.
          {seo.notCrawled > 0 && ` We found links to ${seo.notCrawled} more page${seo.notCrawled === 1 ? "" : "s"} but checked the first ${seo.pages.length}.`}
        </p>
      </Card>

      <SeoFixCard a={a} repo={repo} />

      {findings.length > 0 && (
        <Card>
          <CardHeader title="What to do" sub="Ask SMB to handle the rest: a vetted supplier quotes a fixed price." />
          <ul className="divide-y divide-line px-5">{findings.map((f) => <FindingRow key={f.id} f={f} href={findingHref(a, f.id)} />)}</ul>
        </Card>
      )}

      <div className="space-y-3">
        <h2 className="text-[15px] font-semibold">Every issue we found</h2>
        {kinds.length === 0 && <p className="text-sm text-muted">No SEO issues found on the pages we checked.</p>}
        {kinds.map((k) => {
          const list = seo.issues.filter((i) => i.kind === k);
          const worst = list.reduce((w, i) => (sevRank[i.severity] < sevRank[w] ? i.severity : w), "low" as SeoIssue["severity"]);
          const done = list.filter(fixed).length;
          return (
            <Disclosure
              key={k}
              open={worst === "high"}
              summary={
                <span className="flex flex-1 flex-wrap items-center gap-2">
                  {SEO_LABEL[k]}
                  <span className="font-normal text-muted">· {list.length}</span>
                  <Badge tone={SEV_TONE[worst]}>{worst === "high" ? "High" : worst === "medium" ? "Medium" : "Low"}</Badge>
                  {done > 0 && <Badge tone="good">{done} fixed</Badge>}
                </span>
              }
            >
              <ul className="divide-y divide-line">
                {list.map((i, n) => (
                  <li key={n} className="flex flex-wrap items-start gap-2 py-2 text-sm">
                    <span className="w-40 shrink-0 truncate text-muted" title={i.page ?? undefined}>{pagePath(i.page)}</span>
                    <span className="min-w-0 flex-1">{i.detail}</span>
                    {fixed(i) && <Badge tone="good">Fixed</Badge>}
                  </li>
                ))}
              </ul>
            </Disclosure>
          );
        })}
      </div>
    </div>
  );
}

const DEEPEN = [
  { href: "/health-audit/deepen/accounts", name: "Add your accounts", desc: "Unlocks: net assets, profit, short-term cover, how quickly customers pay, turnover trend.", kind: "accounts" },
  { href: "/health-audit/deepen/contracts", name: "Review your contracts", desc: "Unlocks: auto-renewal alerts (60 days), change-of-control clauses, missing confidentiality and IP terms.", kind: "contract" },
  { href: "/health-audit/deepen/connections", name: "Connect Xero, QuickBooks or your bank", desc: "Unlocks: figures straight from your books, and overlapping subscriptions.", kind: "connection" },
  { href: "/health-audit/deepen/website", name: "Connect your WordPress site", desc: "Unlocks: safe SEO fixes (missing image alt text) that you approve, and can undo.", kind: "website" },
] as const;

function evidenceLabel(e: Evidence) {
  if (e.kind === "accounts") {
    const f = (e.data.figures as Figures[] | undefined)?.[0];
    return f ? `Accounts, year to ${formatDate(f.periodEnd)}${f.turnover != null ? `: turnover ${gbp(f.turnover)}` : ""}` : "Accounts";
  }
  if (e.kind === "contract") return `Contract: ${String(e.data.title ?? "")}${e.data.counterparty ? ` (${String(e.data.counterparty)})` : ""}`;
  const c = e.data as unknown as ConnectionData;
  return `${providerName(c.provider)}: ${c.status === "sample" ? "sample data" : "you asked to connect"}`;
}

async function Deepen({ a, repo }: { a: AuditRecord; repo: BusinessAuditRepo | null }) {
  if (!repo) {
    return (
      <div className="space-y-4">
        <SignUpCard title="Sign up to deepen the audit" body="Add your accounts and contracts, or connect your books, to unlock the financial, spend, contract and exit-readiness checks. Your audit comes with you." />
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {DEEPEN.map((d) => (
            <li key={d.href} className="rounded-2xl border border-line p-4">
              <div className="font-semibold">{d.name}</div>
              <p className="text-[13px] text-muted">{d.desc}</p>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const [evidence, site] = await Promise.all([repo.evidence(), repo.websiteConnection()]);
  const added = (kind: string) => (kind === "website" ? (site ? 1 : 0) : evidence.filter((e) => e.kind === kind).length);
  const newer = evidence.filter((e) => e.createdAt > a.createdAt).length;
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">
        Your public audit is done: {a.scores.coverage} of 8 pillars scored. Add more to unlock the rest. Documents are read to fill in the forms and not kept.
      </p>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {DEEPEN.map((d) => (
          <li key={d.href} className="flex flex-col gap-2 rounded-2xl border border-line p-4">
            <div className="font-semibold">{d.name}</div>
            <p className="text-[13px] text-muted">{d.desc}</p>
            <div className="mt-auto flex items-center gap-2 pt-1">
              <ButtonLink href={d.href} size="sm" variant="secondary">
                {d.kind === "website" ? (site ? "Manage" : "Connect") : added(d.kind) ? "Add more" : "Start"}
              </ButtonLink>
              <span className="text-[12.5px] text-muted">{d.kind === "website" ? (site ? "Connected" : "Not connected") : `${added(d.kind) || "None"} added`}</span>
            </div>
          </li>
        ))}
      </ul>
      {evidence.length > 0 && (
        <Card>
          <CardHeader title="What you’ve added" />
          <ul className="divide-y divide-line px-5">
            {evidence.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                <span className="flex-1">{evidenceLabel(e)}</span>
                {e.source === "sample" && <Badge tone="warn">Sample</Badge>}
                {e.source === "document" && <Badge>Read from a document</Badge>}
                <span className="text-[12.5px] text-muted">{formatDate(e.createdAt.slice(0, 10))}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {newer > 0 && (
        <Notice tone="brand">
          You’ve added {newer} thing{newer === 1 ? "" : "s"} since this audit ran. Run it again to include {newer === 1 ? "it" : "them"}.
        </Notice>
      )}
    </div>
  );
}

async function Results({ params, searchParams }: { params: PageProps<"/health-audit/results/[id]">["params"]; searchParams: PageProps<"/health-audit/results/[id]">["searchParams"] }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { session, owner } = await auditViewer();
  if (session && !owner) return <Notice>The health audit is for customer businesses. Switch to your business account to run one.</Notice>;
  if (!owner) redirect("/health-audit");
  const repo = await getAuditRepo(owner);
  const a = await repo.get(id);
  if (!a) notFound();
  const tab: Tab = TABS.some((t) => t.id === sp.tab) ? (sp.tab as Tab) : "overview";
  const status = healthStatus(a.scores.overall);
  const biz = owner.kind === "business" ? (repo as BusinessAuditRepo) : null;
  const history = biz ? await biz.history() : [];
  const sample = a.company.source === "sample";

  return (
    <div className="space-y-6">
      <p className="-mt-4 text-sm text-muted">
        {a.company.name}
        {a.company.number && ` · ${a.company.number}`}
        {a.website && ` · ${a.website}`} · run {formatDate(a.createdAt.slice(0, 10))}
        {sample && (
          <>
            {" "}
            <Badge tone="warn">Sample company data</Badge>
          </>
        )}
      </p>

      <Card className="grid gap-6 p-6 md:grid-cols-[auto_1fr]">
        <div className="flex flex-col items-center gap-2">
          {a.scores.overall != null ? <ScoreRing score={a.scores.overall} size="lg" good={75} warn={50} label="Business health score" /> : <div className="grid size-20 place-items-center rounded-full border-[5px] border-line text-sm text-muted">—</div>}
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        <div className="space-y-2">
          <h2 className="text-[15px] font-semibold">Business health score</h2>
          <p>{a.summary}</p>
          <p className="text-[13px] text-muted">
            Scored on {a.scores.coverage} of 8 pillars. The rest need more information: see “Deepen the Audit”.
            {a.summaryBy === "claude" && " Summary written by Claude from the findings below."}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 md:col-span-2 lg:grid-cols-4">
          {a.scores.pillars.map((p) => (
            <ScoreBar key={p.id} label={PILLARS.find((x) => x.id === p.id)!.short} score={p.score} />
          ))}
        </div>
      </Card>

      {owner.kind === "visitor" && (
        <SignUpCard
          title="Keep this audit and let SMB fix what we found"
          body={`It’s saved on this browser until ${a.expiresAt ? formatDate(a.expiresAt.slice(0, 10)) : "30 days from now"}. Sign up free to keep it, track progress and get fixed-price help from vetted suppliers.`}
        />
      )}

      <LinkTabs label="Audit sections" current={tab} tabs={TABS.map((t) => ({ id: t.id, label: t.label, href: `/health-audit/results/${a.id}?tab=${t.id}` }))} />
      {tab === "overview" && <Overview a={a} repo={biz} />}
      {tab === "findings" && <Findings a={a} />}
      {tab === "seo" && <Seo a={a} repo={biz} />}
      {tab === "plan" && <Plan a={a} />}
      {tab === "deepen" && <Deepen a={a} repo={biz} />}

      <Card className="flex flex-wrap items-center gap-3 p-5">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Run the audit again</h2>
          <p className="text-[13px] text-muted">Fresh public data, plus anything you’ve added. What’s already being dealt with keeps its progress.</p>
        </div>
        <ActionForm action={rerunAction}>
          <input type="hidden" name="auditId" value={a.id} />
          <SubmitButton variant="secondary" pendingLabel="Running…">
            Run again
          </SubmitButton>
        </ActionForm>
      </Card>

      {history.length > 1 && (
        <Card>
          <CardHeader title="Earlier audits" />
          <Table head={["Run", "Score", "Pillars scored", ""]}>
            {history.map((h) => (
              <tr key={h.id}>
                <td className="px-4 py-2.5">{formatDate(h.createdAt.slice(0, 10))}</td>
                <td className="px-4 py-2.5">{h.overall == null ? "—" : `${h.overall}/100`}</td>
                <td className="px-4 py-2.5">{h.coverage} of 8</td>
                <td className="px-4 py-2.5 text-right">
                  {h.id === a.id ? <Badge>Showing</Badge> : <Link href={`/health-audit/results/${h.id}`} className="underline underline-offset-2">View</Link>}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      <Disclosure summary="Delete my audit data">
        <p className="mb-3 text-sm text-muted">This withdraws your consent and deletes your audit results{biz ? " and anything you’ve added to them" : ""}. Requests you’ve raised with suppliers aren’t affected.</p>
        <ActionForm action={withdrawConsentAction}>
          <SubmitButton variant="secondary" pendingLabel="Deleting…">
            Withdraw consent and delete
          </SubmitButton>
        </ActionForm>
      </Disclosure>
    </div>
  );
}

export default function ResultsPage(props: PageProps<"/health-audit/results/[id]">) {
  return (
    <>
      <PageHeader title="Business health audit" />
      <Suspense fallback={<Skeleton className="h-[32rem]" />}>
        <Results params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
