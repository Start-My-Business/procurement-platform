import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PublicShell } from "@/components/public-shell";
import { parseStage, STAGE_LABEL } from "@/lib/platform/domain";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

async function Form({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const stage = parseStage(sp.start);
  if (sp.order === "1") {
    return (
      <>
        <h1 className="text-2xl font-extrabold tracking-tight">Where should we send updates about this job?</h1>
        <p className="mt-1 mb-6 text-muted">
          SMB matches you with a vetted supplier and keeps you posted by email. Your audit, roadmap and fixes come with you. No password needed.
        </p>
        <LoginForm next={next} order />
        <p className="mt-4 text-[13px] text-muted">
          Changed your mind? <Link href={next ?? "/"} className="underline underline-offset-2">Go back</Link>. Everything else stays free without this.
        </p>
      </>
    );
  }
  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight">{stage ? "Create your account" : "Sign in"}</h1>
      <p className="mt-1 mb-6 text-muted">
        {stage ? (
          <>
            You told us: {STAGE_LABEL[stage].toLowerCase()} (
            <Link href="/" className="underline underline-offset-2">
              change
            </Link>
            ). We’ll email you a link to finish. No password needed.
          </>
        ) : (
          "We’ll email you a link. No password needed."
        )}
      </p>
      {sp.error === "link" && <p className="mb-4 text-sm text-bad">That sign-in link didn’t work or has expired. Request a new one.</p>}
      <LoginForm next={next} isNew={Boolean(stage)} />
    </>
  );
}

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <PublicShell>
      <Suspense>
        <Form searchParams={props.searchParams} />
      </Suspense>
      <p className="mt-6 border-t border-line pt-4 text-sm text-muted">
        New here?{" "}
        <Link href="/" className="font-semibold text-ink underline underline-offset-2">
          Start with one question
        </Link>
        . Supplier?{" "}
        <Link href="/join/supplier" className="font-semibold text-ink underline underline-offset-2">
          Apply to join the panel
        </Link>
        .
      </p>
    </PublicShell>
  );
}
