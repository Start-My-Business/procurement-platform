import type { Metadata } from "next";
import { Suspense } from "react";
import { Notice, PageHeader, Skeleton } from "@/components/ui";
import { isCompaniesHouseLive } from "@/lib/audit/companies-house";
import { IMPORT_MAX } from "@/lib/practice/domain";
import { requirePractice } from "@/lib/session";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import clients" };

const SAMPLE = "Client name,Company number,Contact name,Contact email,Website\nAcme Trading Ltd,01234567,Jo Bloggs,jo@acme.example,acme.example";

async function Form() {
  await requirePractice();
  return (
    <>
      {!isCompaniesHouseLive() && (
        <div className="mb-4">
          <Notice tone="warn">Companies House isn&apos;t connected, so company details in the preview are sample data.</Notice>
        </div>
      )}
      <ImportForm sampleCsv={SAMPLE} />
    </>
  );
}

export default function ImportPage() {
  return (
    <>
      <PageHeader
        title="Import clients"
        sub={`Bring in up to ${IMPORT_MAX} clients at a time. You'll see what happens to each row before anything is saved. Clients aren't contacted until you ask them.`}
      />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Form />
      </Suspense>
    </>
  );
}
