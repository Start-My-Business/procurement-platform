import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/ui";
import { requireCustomer } from "@/lib/session";
import { NewRequestWizard } from "./wizard";

export const metadata: Metadata = { title: "New request" };

async function Wizard() {
  await requireCustomer();
  return <NewRequestWizard />;
}

export default function NewRequestPage() {
  return (
    <>
      <PageHeader title="New request" sub="Tell us what you need. We draft the scope, find approved suppliers and collect fixed-price quotes." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Wizard />
      </Suspense>
    </>
  );
}
