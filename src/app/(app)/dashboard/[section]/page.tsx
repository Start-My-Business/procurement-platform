import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BarList, Card, CardHeader, LinkTabs, Skeleton, StatLink } from "@/components/ui";
import {
  findFigure,
  isSection,
  resolveSources,
  SECTION_META,
  sectionActions,
  sectionFigures,
  sectionRequests,
  SECTIONS,
  type Figure,
  type SectionId,
} from "@/lib/dashboard/domain";
import { loadDashboard } from "@/lib/dashboard/load";
import { requireCustomer } from "@/lib/session";
import { ActionList, AsOf, ProcurementsTable } from "../_components";

export async function generateMetadata({ params }: PageProps<"/dashboard/[section]">): Promise<Metadata> {
  const { section } = await params;
  return { title: isSection(section) ? SECTION_META[section].title : "Dashboard" };
}

const RECORD_WORD = { request: "Job", finding: "Audit finding", evidence: "Contract", audit: "Health audit" } as const;

function Records({ figure, section, inputs }: { figure: Figure; section: SectionId; inputs: Awaited<ReturnType<typeof loadDashboard>>["inputs"] }) {
  const { records, missing } = resolveSources(figure.sources, inputs);
  return (
    <Card id="records" aria-live="polite">
      <CardHeader
        title={<>Behind “{figure.label}”: {figure.display}</>}
        sub={`${records.length} record${records.length === 1 ? "" : "s"}${figure.note ? ` · ${figure.note}` : ""}`}
        action={<Link href={`/dashboard/${section}`} scroll={false} className="text-sm text-muted underline underline-offset-2">Clear</Link>}
      />
      {records.length ? (
        <ul className="divide-y divide-line">
          {records.map((r) => (
            <li key={r.ref}>
              <Link href={r.href} className="flex flex-wrap items-center gap-x-3 px-5 py-3 hover:bg-tile">
                <span className="w-28 shrink-0 text-[12.5px] text-muted">{RECORD_WORD[r.kind]}</span>
                <span className="min-w-0 flex-1 font-medium">{r.title}</span>
                <span className="text-[12.5px] text-muted">{r.sub}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-4 text-sm text-muted">No records behind this figure yet.</p>
      )}
      {missing > 0 && <p className="border-t border-line px-5 py-3 text-[12.5px] text-muted">{missing} record{missing === 1 ? " has" : "s have"} been removed since these figures were worked out.</p>}
    </Card>
  );
}

async function Section({ params, searchParams }: PageProps<"/dashboard/[section]">) {
  const [{ section }, sp] = await Promise.all([params, searchParams]);
  if (!isSection(section)) notFound();
  const session = await requireCustomer();
  const { inputs, snapshot } = await loadDashboard(session);
  const mine = sectionFigures(snapshot.figures, section);
  const kpis = mine.filter((f) => f.kind === "kpi");
  const bars = mine.filter((f) => f.kind === "bar");
  const wanted = typeof sp.kpi === "string" ? sp.kpi : null;
  const selected = wanted ? findFigure(snapshot.figures, section, wanted) : null;
  const meta = SECTION_META[section];
  const rows = sectionRequests(snapshot.figures, section, inputs.requests);
  const link = (key: string) => `/dashboard/${section}?kpi=${key}#records`;
  const max = section === "risk" ? 100 : section === "quality" || section === "satisfaction" ? 5 : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-extrabold tracking-tight">{meta.title}</h1>
        <p className="mt-1 max-w-prose text-muted">{meta.desc}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <StatLink key={k.key} label={k.label} value={k.display} note={k.note} tone={k.tone ?? undefined} href={link(k.key)} active={selected?.key === k.key} />
        ))}
      </div>

      {selected && <Records figure={selected} section={section} inputs={inputs} />}
      {wanted && !selected && <p className="text-sm text-muted">That figure isn’t on the dashboard any more.</p>}

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader title={meta.barsTitle} sub="Select a bar to see the records behind it." />
          <div className="p-3">
            {bars.length ? (
              <BarList
                label={meta.barsTitle}
                max={max}
                bars={bars.map((b) => ({ label: b.label, display: b.display, value: b.value ?? 0, href: link(b.key), active: selected?.key === b.key, flag: b.tone === "warn" ? "Over plan" : undefined }))}
              />
            ) : (
              <p className="px-2 py-3 text-sm text-muted">Nothing to show yet.</p>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Recommended actions" />
          <ActionList actions={sectionActions(section, inputs)} empty="Nothing to do here right now." />
        </Card>
      </div>

      <Card>
        <CardHeader title="Procurements behind these numbers" sub="Select a service to open its full record." />
        {rows.length ? (
          <ProcurementsTable requests={rows} suppliers={inputs.suppliers} today={inputs.today} />
        ) : (
          <p className="px-5 py-4 text-sm text-muted">No procurements behind these numbers yet.</p>
        )}
      </Card>

      <AsOf iso={snapshot.asOf} />
    </div>
  );
}

async function Tabs({ params }: { params: PageProps<"/dashboard/[section]">["params"] }) {
  const { section } = await params;
  return (
    <LinkTabs
      label="Dashboard sections"
      current={section}
      tabs={SECTIONS.map((s) => ({ id: s, label: SECTION_META[s].title, href: `/dashboard/${s}` }))}
    />
  );
}

export default function SectionPage(props: PageProps<"/dashboard/[section]">) {
  return (
    <div className="space-y-6">
      <Link href="/dashboard" className="text-sm text-muted hover:underline">← Dashboard</Link>
      <Suspense fallback={<Skeleton className="h-10" />}>
        <Tabs params={props.params} />
      </Suspense>
      <Suspense fallback={<div className="space-y-6"><Skeleton className="h-28" /><Skeleton className="h-80" /></div>}>
        <Section {...props} />
      </Suspense>
    </div>
  );
}
