// Small pieces shared by the accountant portal's pages.
import { Badge } from "@/components/ui";
import { healthStatus } from "@/lib/audit/domain";
import { clientStage, STAGE, type PracticeClient } from "@/lib/practice/domain";

export function StageBadge({ client }: { client: PracticeClient }) {
  const s = STAGE[clientStage(client)];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** The health score with its band (Good Health, Needs Attention, At Risk), or a dash. */
export function Score({ client }: { client: PracticeClient }) {
  if (!client.audit) return <span className="text-muted">—</span>;
  const h = healthStatus(client.audit.overall);
  const color = h.tone === "good" ? "text-good" : h.tone === "warn" ? "text-warn" : h.tone === "bad" ? "text-bad" : "text-muted";
  return (
    <span>
      <b className={color}>{client.audit.overall ?? "—"}</b>
      <span className="text-muted">/100</span>
      <span className="block text-[12px] text-muted">{h.label}</span>
    </span>
  );
}

/** "Sample" whenever a figure comes from sample data rather than Companies House. */
export const SampleBadge = ({ show }: { show: boolean }) => (show ? <Badge tone="warn">Sample</Badge> : null);
