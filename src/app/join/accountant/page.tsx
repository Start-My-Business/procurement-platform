import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PublicShell } from "@/components/public-shell";
import { buttonClass, Notice, Skeleton } from "@/components/ui";
import { isToken } from "@/lib/practice/domain";
import { getAccountantInviteRepo } from "@/lib/practice/repo";
import { getSession } from "@/lib/session";
import { AcceptForm } from "./accept-form";
import { acceptSignedInAction } from "./actions";

export const metadata: Metadata = { title: "For accountants" };

/** Without an invitation: what the portal is, and how practices join (SMB adds them, P7-5). */
function About() {
  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight">The accountant portal</h1>
      <p className="mt-2 text-muted">
        For accountancy practices working with Start My Business. Bring in your client list, run free health checks for clients who agree, send them their
        results, and see the work they order through SMB.
      </p>
      <p className="mt-3 text-muted">We add practices one at a time. If you&apos;d like to join, get in touch and we&apos;ll send you an invitation.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <a href="https://startmybusiness.com" className={buttonClass("primary")}>Contact Start My Business</a>
        <Link href="/login" className={buttonClass("secondary")}>Sign in</Link>
      </div>
    </>
  );
}

async function Invitation({ searchParams }: { searchParams: PageProps<"/join/accountant">["searchParams"] }) {
  const { invite } = await searchParams;
  if (!isToken(invite)) return <About />;
  const [view, session] = await Promise.all([(await getAccountantInviteRepo()).view(invite).catch(() => null), getSession()]);
  if (!view) {
    return (
      <>
        <h1 className="text-2xl font-extrabold tracking-tight">This invitation wasn&apos;t found</h1>
        <p className="mt-2 text-muted">Check you copied all of the link, or ask SMB to send a new one.</p>
      </>
    );
  }
  const member = session?.memberships.find((m) => m.orgType === "practice" && m.orgName === view.practice);
  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight">Join {view.practice} on Start My Business</h1>
      <p className="mt-2 mb-6 text-muted">
        SMB has invited <b>{view.email}</b> to the accountant portal for {view.practice}.
      </p>
      {view.expired && !view.accepted ? (
        <Notice tone="warn">This invitation has expired. Ask SMB to send a new one.</Notice>
      ) : session ? (
        member && view.accepted ? (
          <Link href="/practice" className={buttonClass("primary")}>Open the accountant portal</Link>
        ) : (
          <ActionForm action={acceptSignedInAction}>
            <input type="hidden" name="token" value={invite} />
            <p className="mb-3 text-sm text-muted">You&apos;re signed in as {session.email}.</p>
            <SubmitButton pendingLabel="Joining…">Accept and open the portal</SubmitButton>
          </ActionForm>
        )
      ) : view.accepted ? (
        <Notice tone="neutral">
          This invitation has been accepted. <Link href="/login" className="font-semibold underline underline-offset-2">Sign in</Link> to open the portal.
        </Notice>
      ) : (
        <AcceptForm token={invite} email={view.email} />
      )}
    </>
  );
}

export default function AccountantPage(props: PageProps<"/join/accountant">) {
  return (
    <PublicShell>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Invitation searchParams={props.searchParams} />
      </Suspense>
    </PublicShell>
  );
}
