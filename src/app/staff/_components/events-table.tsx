import { Table } from "@/components/ui";
import { describeEvent, formatDateTime, type EventEntry } from "@/lib/platform/domain";

export function EventsTable({ events }: { events: EventEntry[] }) {
  if (!events.length) return <p className="px-5 py-4 text-sm text-muted">Nothing has happened yet.</p>;
  return (
    <Table head={["When", "Who", "Organisation", "What"]}>
      {events.map((e) => (
        <tr key={e.id}>
          <td className="whitespace-nowrap text-muted">{formatDateTime(e.at)}</td>
          <td className="max-w-48 truncate">{e.actorLabel}</td>
          <td className="max-w-48 truncate">{e.orgName ?? <span className="text-muted">Staff only</span>}</td>
          <td>{describeEvent(e)}</td>
        </tr>
      ))}
    </Table>
  );
}
