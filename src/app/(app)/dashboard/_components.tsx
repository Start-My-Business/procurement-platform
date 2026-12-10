import Link from "next/link";
import { Badge, ButtonLink, Table } from "@/components/ui";
import { pipelineStage, waitingSignOff, type Action, type Figure, type SectionId } from "@/lib/dashboard/domain";
import { formatDate, gbp, timeStatus, type ProcurementRequest, type Supplier } from "@/lib/procurement/domain";

const STAGE_TONE = { Recommended: "neutral", Planned: "brand", "Quotes requested": "warn", Underway: "neutral", Completed: "good" } as const;

/** A section tile on the overview: one number, one flag (customer-dashboard.html). */
export function Tile({ section, tile, flag }: { section: SectionId; tile: Figure; flag: Figure | null }) {
  return (
    <Link href={`/dashboard/${section}`} className="flex flex-col gap-1 rounded-2xl border border-line p-4 hover:bg-tile">
      <div className="flex items-center justify-between gap-2 text-[13px]">
        <span className="font-semibold">{tile.label}</span>
        <span aria-hidden className="text-muted">Details →</span>
      </div>
      <div className="text-[28px] font-extrabold tracking-tight tabular-nums">{tile.display}</div>
      {tile.note && <div className="text-[12.5px] text-muted">{tile.note}</div>}
      {flag && (
        <div className="mt-1">
          <Badge tone={flag.tone ?? "neutral"}>{flag.display}</Badge>
        </div>
      )}
    </Link>
  );
}

export function ActionList({ actions, empty }: { actions: Action[]; empty: string }) {
  if (!actions.length) return <p className="px-5 py-4 text-sm text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {actions.map((a) => (
        <li key={a.href + a.title} className="flex flex-wrap items-center gap-3 px-5 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{a.title}</div>
            <div className="text-[12.5px] text-muted">{a.impact}</div>
          </div>
          <ButtonLink href={a.href} variant={a.cta === "Let SMB handle this" ? "brand" : "secondary"} size="sm">
            {a.cta}
          </ButtonLink>
        </li>
      ))}
    </ul>
  );
}

/** "Procurements behind these numbers": each row opens the job's full record. */
export function ProcurementsTable({ requests, suppliers, today }: { requests: ProcurementRequest[]; suppliers: Pick<Supplier, "id" | "name">[]; today: string }) {
  const name = (id: string | null) => (id ? (suppliers.find((s) => s.id === id)?.name ?? "Supplier") : "Not yet chosen");
  return (
    <Table head={["Service", "Supplier", "Stage", "Cost", "Time", "Quality", "Your rating"]}>
      {requests.map((r) => {
        const st = pipelineStage(r, today) ?? "Cancelled";
        const ts = timeStatus(r, today);
        return (
          <tr key={r.id} className="hover:bg-tile">
            <td>
              <Link href={`/procurement/requests/${r.id}`} className="font-medium underline-offset-2 hover:underline">{r.title}</Link>
            </td>
            <td>{name(r.awardedTo)}</td>
            <td><Badge tone={st === "Cancelled" ? "neutral" : STAGE_TONE[st]}>{st}</Badge></td>
            <td className="tabular-nums">{r.awardedPrice != null ? gbp(r.awardedPrice) : "—"}</td>
            <td>{ts.label === "—" ? <span className="text-muted">—</span> : <Badge tone={ts.tone}>{ts.label}</Badge>}</td>
            <td className="tabular-nums">{r.rating ? `${r.rating.quality} / 5` : "—"}</td>
            <td className="tabular-nums">
              {r.rating ? `${r.rating.satisfaction.toFixed(1)} / 5` : waitingSignOff(r) ? <Link href={`/procurement/requests/${r.id}`} className="font-semibold underline underline-offset-2">Rate now</Link> : "—"}
            </td>
          </tr>
        );
      })}
    </Table>
  );
}

/** "Figures as of 10 Dec 2026, 14:05" (UK time). */
export function AsOf({ iso }: { iso: string }) {
  const time = new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
  return (
    <p className="text-[12.5px] text-muted">
      Figures as of {formatDate(iso)}, {time}. They’re worked out again whenever a job, your audit or your contracts change.
    </p>
  );
}
