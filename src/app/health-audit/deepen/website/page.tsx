import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Disclosure, Field, Input, Notice, PageHeader, Skeleton } from "@/components/ui";
import { canConnectWebsites } from "@/lib/audit/fixes";
import { getAuditRepo } from "@/lib/audit/repo";
import { isDemoMode } from "@/lib/env";
import { formatDate } from "@/lib/procurement/domain";
import { getSession } from "@/lib/session";
import { SIGN_UP } from "../../_components";
import { connectWebsiteAction, disconnectWebsiteAction } from "../../actions";
import { OneClickConnect } from "./one-click";

export const metadata: Metadata = { title: "Connect your WordPress site" };

async function Website({ searchParams }: { searchParams: PageProps<"/health-audit/deepen/website">["searchParams"] }) {
  const { done, why } = await searchParams;
  const session = await getSession();
  if (!session) redirect(SIGN_UP);
  if (session.orgType !== "customer") return <Notice>The health audit is for customer businesses.</Notice>;
  const repo = await getAuditRepo({ kind: "business", session });
  if (!(await repo.consent())?.granted) redirect("/health-audit/consent");
  const [conn, latest] = await Promise.all([repo.websiteConnection(), repo.latest()]);

  if (!latest?.website) {
    return (
      <Notice tone="neutral">
        Run the audit with your website address first. <Link href="/health-audit/start" className="underline underline-offset-2">Start the audit</Link>
      </Notice>
    );
  }

  return (
    <div className="space-y-5">
      {done === "connected" && conn && (
        <div role="status">
          <Notice tone="good">{isDemoMode ? "Connected in demo mode. Nothing will be sent to your website: fixes are simulated." : `Connected to WordPress as ${conn.wpUser ?? conn.username}.`}</Notice>
        </div>
      )}
      {done === "disconnected" && !conn && (
        <div role="status">
          <Notice tone="good">Disconnected. To be sure, also revoke the application password in WordPress (Users → Profile → Application Passwords).</Notice>
        </div>
      )}
      {done === "rejected" && !conn && (
        <div role="status">
          <Notice tone="neutral">You didn’t approve the connection in WordPress, so nothing was connected.</Notice>
        </div>
      )}
      {done === "failed" && !conn && (
        <div role="alert">
          <Notice tone="bad">Not connected. {typeof why === "string" ? why : "Try again."}</Notice>
        </div>
      )}
      {isDemoMode && <Notice tone="neutral">Demo mode: we won’t contact your website or keep a password. Fixes are simulated and labelled that way.</Notice>}

      {conn ? (
        <Card className="space-y-3 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">Connected</h2>
            <Badge tone="good">WordPress</Badge>
          </div>
          <p className="text-sm">
            {conn.siteUrl} as <strong>{conn.wpUser ?? conn.username}</strong>, since {formatDate(conn.createdAt.slice(0, 10))}.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link href={`/health-audit/results/${latest.id}/fixes`} className="text-sm font-semibold underline underline-offset-2">
              Review SEO fixes
            </Link>
            <ActionForm action={disconnectWebsiteAction}>
              <SubmitButton variant="secondary" size="sm" pendingLabel="Disconnecting…">
                Disconnect
              </SubmitButton>
            </ActionForm>
          </div>
        </Card>
      ) : !canConnectWebsites() ? (
        <Notice>Connecting a website isn’t turned on yet. SMB staff need to set an encryption key first.</Notice>
      ) : (
        <>
          <Card className="space-y-3 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">Connect with WordPress</h2>
              <Badge tone="brand">Quickest</Badge>
            </div>
            <p className="text-sm">
              We’ll open your WordPress ({new URL(latest.website).hostname}). If you’re signed in, just select <strong>“Yes, I approve of this connection”</strong>. If
              not, sign in first. WordPress then creates a password just for SMB, which you can revoke at any time.
            </p>
            <OneClickConnect label="Connect with WordPress" />
            <p className="text-[12.5px] text-muted">
              Use an Editor or Administrator account. We only ever add missing image descriptions (alt text), only the ones you approve, and you can undo each one.
            </p>
          </Card>

          <Disclosure summary="Or use an application password">
            <div className="space-y-4">
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                <li>Sign in to WordPress and go to Users → Profile.</li>
                <li>Scroll to “Application Passwords”, type “Start My Business” as the name, and select “Add New Application Password”.</li>
                <li>Copy the password WordPress shows (it’s only shown once) and paste it below.</li>
              </ol>
              <ActionForm action={connectWebsiteAction} className="space-y-4">
                <Field label="Website address" htmlFor="site" hint="The site from your audit. It must use HTTPS.">
                  <Input id="site" name="site" defaultValue={latest.website} required autoComplete="url" />
                </Field>
                <Field label="WordPress username" htmlFor="username" hint="An Editor or Administrator account.">
                  <Input id="username" name="username" required autoComplete="off" />
                </Field>
                <Field label="Application password" htmlFor="password" hint="Not your login password: the one you just created for SMB.">
                  <Input id="password" name="password" type="password" required autoComplete="off" spellCheck={false} />
                </Field>
                <SubmitButton variant="secondary" pendingLabel="Checking with WordPress…">Connect with a password</SubmitButton>
              </ActionForm>
            </div>
          </Disclosure>
        </>
      )}

      <p className="text-[12.5px] text-muted">
        Either way, we store the password encrypted and use it only to make the fixes you approve. If WordPress doesn’t offer Application Passwords, your
        host or a security plugin may have turned them off.
      </p>
    </div>
  );
}

export default function WebsitePage(props: PageProps<"/health-audit/deepen/website">) {
  return (
    <>
      <PageHeader title="Connect your WordPress site" sub="Let SMB fix safe SEO issues for you, with your approval for each one." />
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Website searchParams={props.searchParams} />
      </Suspense>
      <Link href="/health-audit/results?tab=seo" className="mt-6 inline-block text-sm underline underline-offset-2">
        Back to your results
      </Link>
    </>
  );
}
