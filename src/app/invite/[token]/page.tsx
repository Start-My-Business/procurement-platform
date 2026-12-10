import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PublicShell } from "@/components/public-shell";
import { Badge, buttonClass, Notice, ScoreRing, Skeleton } from "@/components/ui";
import { healthStatus } from "@/lib/audit/domain";
import { formatDateTime } from "@/lib/platform/domain";
import { clientConsentWording, isToken, topFindings } from "@/lib/practice/domain";
import { getInviteRepo } from "@/lib/practice/repo";
import { getSession } from "@/lib/session";
import { answerAction } from "./actions";
import { JoinForm } from "./join-form";

export const metadata: Metadata = { title: "Your free health check", robots: { index: false } };

const SEVERITY = { high: { label: "Serious", tone: "bad" }, medium: { label: "Worth fixing", tone: "warn" }, low: { label: "Minor", tone: "neutral" } } as const;

function Invalid() {
  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight">This link isn&apos;t valid any more</h1>
      <p className="mt-2 text-muted">
        Links stop working when your accountant sends a newer one, or removes you from their list. Check your email for the latest, or ask your accountant to
        send it again.
      </p>
      <Link href="/" className={`${buttonClass("secondary")} mt-6`}>Go to Start My Business</Link>
    </>
  );
}

async function Invite({ params }: { params: PageProps<"/invite/[token]">["params"] }) {
  const { token } = await params;
  if (!isToken(token)) return <Invalid />;
  const [view, session] = await Promise.all([(await getInviteRepo()).view(token).catch(() => null), getSession()]);
  if (!view) return <Invalid />;
  const { consent, results } = view;
  const wording = clientConsentWording(view.practice);
  const answer = (yes: string, no?: string) => (
    <ActionForm action={answerAction} className="mt-4">
      <input type="hidden" name="token" value={token} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton name="answer" value="yes" pendingLabel="Saving…">{yes}</SubmitButton>
        {no && <SubmitButton name="answer" value="no" variant="secondary" pendingLabel="Saving…">{no}</SubmitButton>}
      </div>
    </ActionForm>
  );

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[13px] font-semibold text-muted">From {view.practice}</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight">
          {results ? `Your health check results for ${view.client}` : `A free health check for ${view.client}`}
        </h1>
      </header>

      {!consent && (
        <section aria-labelledby="ask">
          <h2 id="ask" className="sr-only">What you&apos;re agreeing to</h2>
          <div className="space-y-3 rounded-2xl bg-tile p-5 text-sm">
            {wording.split("\n\n").map((p) => <p key={p}>{p}</p>)}
          </div>
          {answer("I agree, run my health check", "No thanks")}
        </section>
      )}

      {consent && !consent.granted && (
        <section>
          <Notice tone="neutral">
            You said no on {formatDateTime(consent.at)}. Nothing about your business is checked, and nothing is shared with {view.practice}.
            {view.joined && " Your own Start My Business account, and everything in it, stays yours."}
          </Notice>
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer font-semibold">Changed your mind?</summary>
            <div className="mt-3 space-y-3 rounded-2xl bg-tile p-5">{wording.split("\n\n").map((p) => <p key={p}>{p}</p>)}</div>
            {answer("I agree, run my health check")}
          </details>
        </section>
      )}

      {consent?.granted && !results && (
        <Notice tone="good">
          Thanks. You agreed on {formatDateTime(consent.at)}. {view.practice} will run your health check and send you the results. Come back to this link any
          time.
        </Notice>
      )}

      {results && (
        <section aria-labelledby="results" className="space-y-4">
          <h2 id="results" className="sr-only">Results</h2>
          {results.sample && <Notice tone="warn">Sample data: these findings are made up to show how the health check works.</Notice>}
          <div className="flex items-center gap-4">
            {results.overall != null && <ScoreRing score={results.overall} good={75} warn={50} label="Health score" />}
            <div>
              <p className="font-semibold">{healthStatus(results.overall).label}</p>
              <p className="text-sm text-muted">{results.company}, checked on {formatDateTime(results.at)}</p>
            </div>
          </div>
          {results.summary && <p className="text-sm">{results.summary}</p>}
          <h3 className="font-bold">What to look at first</h3>
          <ul className="divide-y divide-line rounded-2xl border border-line text-sm">
            {topFindings(results.findings, 5).map((f, i) => (
              <li key={i} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <b>{f.title}</b> <Badge tone={SEVERITY[f.severity].tone}>{SEVERITY[f.severity].label}</Badge>
                </div>
                <p className="text-muted">{f.detail}</p>
                <p className="mt-0.5"><span className="text-muted">What to do:</span> {f.action}</p>
              </li>
            ))}
            {!results.findings.length && <li className="px-4 py-3 text-muted">Nothing to fix from public data.</li>}
          </ul>

          <div className="rounded-2xl border border-line p-5">
            {view.joined ? (
              <p className="text-sm">
                You&apos;ve joined Start My Business. <Link href="/login" className="font-semibold underline underline-offset-2">Sign in</Link> to see your full
                results and get things fixed.
              </p>
            ) : session ? (
              <p className="text-sm text-muted">
                You&apos;re signed in to Start My Business as {session.orgName}. To join as {view.client}, sign out first and open this link again.
              </p>
            ) : (
              <>
                <h3 className="font-bold">Fix these with Start My Business</h3>
                <p className="mb-4 mt-1 text-sm text-muted">
                  Join free with just your email. Your results come with you, and you can get fixed-price quotes from approved suppliers for anything on the
                  list.
                </p>
                <JoinForm token={token} business={view.client} />
              </>
            )}
          </div>
        </section>
      )}

      {consent?.granted && (
        <details className="rounded-2xl border border-line p-4 text-sm">
          <summary className="cursor-pointer font-semibold">Withdraw your consent</summary>
          <p className="mt-2 text-muted">
            Your health check is deleted straight away, and {view.practice} can&apos;t run another.
            {view.joined ? " Your own Start My Business account and anything in it stay yours." : ""}
          </p>
          <ActionForm action={answerAction} className="mt-3">
            <input type="hidden" name="token" value={token} />
            <SubmitButton name="answer" value="no" variant="secondary" pendingLabel="Withdrawing…">Withdraw my consent</SubmitButton>
          </ActionForm>
        </details>
      )}
    </div>
  );
}

export default function InvitePage(props: PageProps<"/invite/[token]">) {
  return (
    <PublicShell width="wide">
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Invite params={props.params} />
      </Suspense>
    </PublicShell>
  );
}
