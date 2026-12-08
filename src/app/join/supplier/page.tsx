import type { Metadata } from "next";
import Link from "next/link";
import { PublicShell } from "@/components/public-shell";
import { JoinForm } from "./join-form";

export const metadata: Metadata = { title: "Join as a supplier" };

export default function JoinSupplierPage() {
  return (
    <PublicShell>
      <h1 className="text-2xl font-extrabold tracking-tight">Join the approved supplier panel</h1>
      <p className="mt-1 mb-6 text-muted">
        Tell us who you are and what you offer. SMB staff check every supplier before they can receive requests for quotes.
      </p>
      <JoinForm />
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
