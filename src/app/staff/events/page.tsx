import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageHeader, Skeleton } from "@/components/ui";
import { getPlatformRepo } from "@/lib/platform/repo";
import { requireStaff } from "@/lib/session";
import { EventsTable } from "../_components/events-table";

export const metadata: Metadata = { title: "Event log" };

async function Events() {
  const events = await (await getPlatformRepo(await requireStaff())).listEvents(200);
  return (
    <Card className="overflow-hidden">
      <EventsTable events={events} />
    </Card>
  );
}

export default function StaffEvents() {
  return (
    <>
      <PageHeader title="Event log" sub="Every change, who made it and when. Entries can't be edited or deleted. Latest 200." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Events />
      </Suspense>
    </>
  );
}
