import type { Metadata } from "next";
import Link from "next/link";
import { PublicShell } from "@/components/public-shell";
import { Badge, buttonClass } from "@/components/ui";

export const metadata: Metadata = { title: "For accountants" };

// The accountant portal is build Phase 7. Until then: no form, so no personal data is
// collected before the GDPR basis is agreed (docs/DECISIONS.md, P0-5 and B6).
export default function AccountantPage() {
  return (
    <PublicShell>
      <Badge>Coming soon</Badge>
      <h1 className="mt-3 text-2xl font-extrabold tracking-tight">The accountant portal is coming soon</h1>
      <p className="mt-2 text-muted">
        We&apos;re building a portal for accountancy practices. You&apos;ll be able to bring in your client list, run health checks for clients who
        agree, and see the referrals you&apos;ve made.
      </p>
      <p className="mt-3 text-muted">In the meantime, get in touch with the Start My Business team.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <a href="https://startmybusiness.com" className={buttonClass("primary")}>
          Contact Start My Business
        </a>
        <Link href="/" className={buttonClass("secondary")}>
          Back
        </Link>
      </div>
    </PublicShell>
  );
}
