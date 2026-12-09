// Pieces shared by the health audit pages.
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, ButtonLink, Card, StatusDot, type Tone } from "@/components/ui";
import type { Check, Finding, FindingStatus, FindingType, Severity } from "@/lib/audit/domain";
import type { SourceResult, SourceStatus } from "@/lib/audit/sources";

export const TYPE_LABEL: Record<FindingType, string> = { savings: "Saves money", risk: "Reduces risk", compliance: "Compliance", growth: "Growth" };
export const SEVERITY: Record<Severity, { label: string; tone: Tone }> = {
  high: { label: "High priority", tone: "bad" },
  medium: { label: "Medium priority", tone: "warn" },
  low: { label: "Low priority", tone: "neutral" },
};
export const STATUS: Record<FindingStatus, { label: string; tone: Tone }> = {
  open: { label: "Open", tone: "neutral" },
  in_progress: { label: "SMB is on it", tone: "brand" },
  done: { label: "Done", tone: "good" },
  dismissed: { label: "Dismissed", tone: "neutral" },
};
const SOURCE: Record<SourceStatus, { label: string; tone: Tone }> = {
  checked: { label: "Checked", tone: "good" },
  sample: { label: "Sample data", tone: "warn" },
  skipped: { label: "Not checked", tone: "neutral" },
  planned: { label: "Not available yet", tone: "neutral" },
};

/** Where a signed-out visitor goes to keep their audit: sign up, then /home claims it. */
export const SIGN_UP = "/login?start=trading";

export function FindingRow({ f, href, action }: { f: Finding & { sample?: boolean }; href: string; action?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-start gap-3 py-3.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={SEVERITY[f.severity].tone}>{SEVERITY[f.severity].label}</Badge>
          <Badge>{TYPE_LABEL[f.type]}</Badge>
          <Badge>{f.timeline}</Badge>
          {f.status !== "open" && <Badge tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Badge>}
          {f.sample && <Badge tone="warn">Sample</Badge>}
        </div>
        <Link href={href} className="mt-1.5 block font-semibold underline-offset-2 hover:underline">
          {f.title}
        </Link>
        <p className="text-[13px] text-muted">{f.detail}</p>
        {f.value && <p className="mt-0.5 text-[13px] font-semibold">At stake: {f.value}</p>}
      </div>
      {action ?? (
        <ButtonLink href={href} size="sm" variant={f.category && f.status === "open" ? "brand" : "secondary"}>
          {f.category && f.status === "open" ? "Let SMB handle this" : "View"}
        </ButtonLink>
      )}
    </li>
  );
}

export function CheckRow({ c }: { c: Check }) {
  return (
    <li className="flex flex-wrap items-start gap-3 py-2.5">
      <div className="w-32 shrink-0">
        <StatusDot status={c.status} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">
          {c.label} {c.sample && <Badge tone="warn">Sample</Badge>}
        </div>
        <p className="text-[13px] text-muted">{c.detail}</p>
      </div>
    </li>
  );
}

export function SourcesList({ sources }: { sources: SourceResult[] }) {
  return (
    <ul className="divide-y divide-line">
      {sources.map((s) => (
        <li key={s.id} className="flex flex-wrap items-start gap-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{s.label}</div>
            <p className="text-[13px] text-muted">{s.note}</p>
          </div>
          <Badge tone={SOURCE[s.status].tone}>{SOURCE[s.status].label}</Badge>
        </li>
      ))}
    </ul>
  );
}

export function SignUpCard({ title, body }: { title: string; body: ReactNode }) {
  return (
    <Card className="flex flex-wrap items-center gap-4 border-brand/40 bg-brand/5 p-5">
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted">{body}</p>
      </div>
      <ButtonLink href={SIGN_UP} variant="brand">
        Sign up free
      </ButtonLink>
    </Card>
  );
}
