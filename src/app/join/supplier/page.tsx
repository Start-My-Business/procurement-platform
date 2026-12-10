import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PublicShell } from "@/components/public-shell";
import { Skeleton } from "@/components/ui";
import { JoinForm } from "./join-form";

export const metadata: Metadata = { title: "Join as a supplier" };

/** An invitation link carries the address SMB has on file (?email=); the concierge passes the business name (?name=). */
async function Form({ searchParams }: { searchParams: PageProps<"/join/supplier">["searchParams"] }) {
  const { email, name } = await searchParams;
  const v = typeof email === "string" && email.length <= 200 && /^[^\s@]+@[^\s@]+$/.test(email) ? email : undefined;
  const n = typeof name === "string" ? name.trim().slice(0, 160) : undefined;
  return <JoinForm email={v} businessName={n || undefined} />;
}

export default function JoinSupplierPage(props: PageProps<"/join/supplier">) {
  return (
    <PublicShell>
      <h1 className="text-2xl font-extrabold tracking-tight">Join the approved supplier panel</h1>
      <p className="mt-1 mb-6 text-muted">
        Tell us who you are and what you offer. SMB staff check every supplier before they can receive requests for quotes.
      </p>
      <Suspense fallback={<Skeleton className="h-[520px]" />}>
        <Form searchParams={props.searchParams} />
      </Suspense>
      <p className="mt-6 border-t border-line pt-4 text-sm text-muted">
        Already applied?{" "}
        <Link href="/login" className="font-semibold text-ink underline underline-offset-2">
          Sign in
        </Link>
        . If you already have a Start My Business customer account, use a different email for your supplier account.
      </p>
    </PublicShell>
  );
}
