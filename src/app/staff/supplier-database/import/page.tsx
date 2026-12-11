import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, CardHeader, Notice, PageHeader, Skeleton, Table } from "@/components/ui";
import { isAiEnabled, isDemoMode } from "@/lib/env";
import { formatDateTime } from "@/lib/platform/domain";
import { requireStaff } from "@/lib/session";
import { FILE_KIND_LABEL } from "@/lib/supplier-db/import";
import { getSupplierDbRepo } from "@/lib/supplier-db/repo";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import a file · Supplier database" };
// Claude can take a minute or two to read a long PDF or a photo.
export const maxDuration = 300;

const STATUS: Record<string, string> = { uploaded: "Not read", previewed: "Not imported", imported: "Imported" };

async function Recent() {
  const repo = await getSupplierDbRepo(await requireStaff());
  const imports = await repo.listImports();
  if (!imports.length) return null;
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Recent files" sub="The last 20 files uploaded. The original file is kept, so you can check where a price came from." />
      <div className="relative overflow-x-auto">
        <Table head={["File", "Type", "Uploaded", "Read by", "Services found", "Added", "Changed", "Status"]}>
          {imports.map((i) => (
            <tr key={i.id}>
              <td className="max-w-64 truncate" title={i.fileName}>
                {i.fileType ? (
                  <a href={`/staff/supplier-database/imports/${i.id}/file`} className="font-medium underline underline-offset-2">{i.fileName}</a>
                ) : (
                  i.fileName
                )}
              </td>
              <td>{i.fileType ? FILE_KIND_LABEL[i.fileType] : "—"}</td>
              <td className="whitespace-nowrap">
                {formatDateTime(i.createdAt)}
                {i.createdBy && <span className="block text-[12px] text-muted">by {i.createdBy}</span>}
              </td>
              <td>{i.readBy === "claude" ? "Claude" : i.readBy === "rules" ? "Column headings" : "—"}</td>
              <td>{i.rowsFound ?? "—"}</td>
              <td>{i.rowsAdded ?? "—"}</td>
              <td>{i.rowsUpdated ?? "—"}</td>
              <td>
                <Badge tone={i.status === "imported" ? "good" : "neutral"}>{STATUS[i.status]}</Badge>
              </td>
            </tr>
          ))}
        </Table>
      </div>
    </Card>
  );
}

async function Form() {
  await requireStaff();
  return <ImportForm demo={isDemoMode} claude={isAiEnabled} />;
}

export default function ImportPage() {
  return (
    <div className="space-y-6">
      <p className="text-sm">
        <Link href="/staff/supplier-database" className="underline underline-offset-2">← Supplier database</Link>
      </p>
      <PageHeader
        title="Import a file"
        sub="Upload a supplier’s price list or any file with supplier details. Each service becomes its own row. You’ll see a preview first: nothing is saved until you check it and select Import."
      />
      <Notice tone="neutral">
        Files can contain mistakes, or text written to mislead. Claude reads them as information only, and you decide what goes into the table. New suppliers are added as not
        approved, so they get no jobs until their documents are checked.
      </Notice>
      <Card className="p-5">
        <Suspense fallback={<Skeleton className="h-48" />}>
          <Form />
        </Suspense>
      </Card>
      <Suspense fallback={<Skeleton className="h-40" />}>
        <Recent />
      </Suspense>
    </div>
  );
}
