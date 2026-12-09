import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, ButtonLink, Card, CardHeader, EmptyState, Input, Notice, PageHeader, Skeleton } from "@/components/ui";
import { fixPlan } from "@/lib/audit/fixes";
import { getAuditRepo, type WebsiteFix } from "@/lib/audit/repo";
import { isDemoMode } from "@/lib/env";
import { formatDate } from "@/lib/procurement/domain";
import { getSession } from "@/lib/session";
import { SIGN_UP } from "../../../_components";
import { applyFixesAction, suggestFixesAction, undoFixAction } from "../../../actions";

export const metadata: Metadata = { title: "SEO fixes" };

const path = (u: string) => {
  try {
    const x = new URL(u);
    return x.pathname === "/" ? "Home page" : x.pathname;
  } catch {
    return u;
  }
};
const file = (u: string) => {
  try {
    return decodeURIComponent(new URL(u).pathname.split("/").pop() || u);
  } catch {
    return u;
  }
};

/** Where a fix changed things: "the media library and 2 pages". */
const where = (f: WebsiteFix) => {
  if (f.simulated) return "nothing (demo)";
  const media = f.targets.some((t) => t.type === "media");
  const content = new Set(f.targets.filter((t) => t.type !== "media").map((t) => `${t.type}:${t.id}`)).size;
  return [media && "the media library", content && `${content} page${content === 1 ? "" : "s"} or post${content === 1 ? "" : "s"}`].filter(Boolean).join(" and ");
};

function Thumb({ src }: { src: string }) {
  return (
    // The owner's own image, shown so they can check the description. Not optimised: it's on their site.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-20 shrink-0 rounded-lg border border-line bg-tile object-cover" />
  );
}

function Applied({ f, auditId }: { f: WebsiteFix; auditId: string }) {
  return (
    <li className="flex gap-3 py-3">
      <Thumb src={f.imageUrl} />
      <div className="min-w-0 flex-1 space-y-1 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold break-all">{file(f.imageUrl)}</span>
          <span className="text-muted">on {path(f.pageUrl)}</span>
          {f.status === "applied" ? <Badge tone="good">Fixed</Badge> : <Badge>Undone</Badge>}
          {f.simulated && <Badge tone="warn">Simulated (demo)</Badge>}
        </div>
        <p>
          <span className="text-muted">Before:</span> no alt text. <span className="text-muted">After:</span> “{f.appliedText}”
        </p>
        <p className="text-[12.5px] text-muted">
          {f.status === "applied" ? `Applied ${f.appliedAt ? formatDate(f.appliedAt.slice(0, 10)) : ""}. Changed: ${where(f)}.` : `Undone ${f.undoneAt ? formatDate(f.undoneAt.slice(0, 10)) : ""}.`}
          {f.status === "applied" && f.liveChecked === true && " Checked on the live page."}
          {f.status === "applied" && f.liveChecked === false && " Not showing on the live page yet: your site may be caching the old version."}
        </p>
        {f.error && <p className="text-[12.5px] text-warn">{f.error}</p>}
      </div>
      {f.status === "applied" && (
        <ActionForm action={undoFixAction}>
          <input type="hidden" name="auditId" value={auditId} />
          <input type="hidden" name="fixId" value={f.id} />
          <SubmitButton variant="secondary" size="sm" pendingLabel="Undoing…">
            Undo
          </SubmitButton>
        </ActionForm>
      )}
    </li>
  );
}

async function Fixes({ params, searchParams }: { params: PageProps<"/health-audit/results/[id]/fixes">["params"]; searchParams: PageProps<"/health-audit/results/[id]/fixes">["searchParams"] }) {
  const [{ id }, { done }] = await Promise.all([params, searchParams]);
  const session = await getSession();
  if (!session) redirect(SIGN_UP);
  if (session.orgType !== "customer") return <Notice>The health audit is for customer businesses.</Notice>;
  const repo = await getAuditRepo({ kind: "business", session });
  const a = await repo.get(id);
  if (!a) notFound();
  const p = await fixPlan(repo, a);
  const back = `/health-audit/results/${a.id}?tab=seo`;

  if (!p.seo) {
    return <EmptyState title="No SEO check on this audit" body="Run the audit again with your website address to check its SEO." action={<ButtonLink href={back} variant="secondary">Back to results</ButtonLink>} />;
  }
  const open = p.fixes.filter((f) => f.status === "proposed" || f.status === "failed");
  const made = p.fixes.filter((f) => f.status === "applied" || f.status === "undone");
  const left = Math.max(0, p.budget - p.applied);
  const unsuggested = p.candidates.filter((i) => i.fix && !p.fixes.some((f) => f.imageUrl === i.fix!.imageUrl)).length;

  return (
    <div className="space-y-5">
      {(done === "undone" || done === "undone_partly") && (
        <div role="status">
          <Notice tone="good">{done === "undone" ? "Undone. The image is back as it was." : "Undone, except for changes edited in WordPress since: those were left as they are."}</Notice>
        </div>
      )}
      <Card className="space-y-2 p-5 text-sm">
        <p>
          The audit found <strong>{p.total}</strong> SEO issue{p.total === 1 ? "" : "s"}. SMB can fix up to <strong>{p.budget}</strong> of them for you, starting with
          the safest: images with no alt text. Claude suggests a description for each; you check it, tick the ones to apply, and can undo any of them.
        </p>
        <p className="text-muted">
          {p.applied} applied, {left} left. Everything else is listed on the SEO tab, where you can ask SMB to handle it.
        </p>
        {isDemoMode && <Notice tone="neutral">Demo mode: nothing is sent to your website. Applied fixes are simulated and labelled that way.</Notice>}
      </Card>

      {!p.connection ? (
        <Card className="flex flex-wrap items-center gap-3 p-5">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Connect your WordPress site first</h2>
            <p className="text-[13px] text-muted">With an application password you can revoke at any time.</p>
          </div>
          <ButtonLink href="/health-audit/deepen/website">Connect WordPress</ButtonLink>
        </Card>
      ) : !p.matches ? (
        <Notice>
          The connected site ({p.connection.siteUrl}) isn’t the website in this audit. <Link href="/health-audit/deepen/website" className="underline underline-offset-2">Change the connection</Link>
        </Notice>
      ) : p.budget === 0 || !p.candidates.length ? (
        <EmptyState title="Nothing to fix automatically" body="None of the issues on this audit can be fixed safely through WordPress. Ask SMB to handle them from the SEO tab." />
      ) : (
        <>
          {unsuggested > 0 && (
            <Card className="flex flex-wrap items-center gap-3 p-5">
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">
                  Suggest alt text for {unsuggested} image{unsuggested === 1 ? "" : "s"}
                </h2>
                <p className="text-[13px] text-muted">Nothing changes on your site until you approve it.</p>
              </div>
              <ActionForm action={suggestFixesAction}>
                <input type="hidden" name="auditId" value={a.id} />
                <SubmitButton pendingLabel="Looking at your images…">Suggest fixes</SubmitButton>
              </ActionForm>
            </Card>
          )}
          {open.length > 0 && (
            <Card>
              <CardHeader title="Check and approve" sub="Edit any description, tick the ones to apply, then apply them. Each one changes only that image’s alt text." />
              <ActionForm action={applyFixesAction} className="px-5 pb-5">
                <input type="hidden" name="auditId" value={a.id} />
                <ul className="divide-y divide-line">
                  {open.map((f) => (
                    <li key={f.id} className="flex gap-3 py-3">
                      <input type="checkbox" name="apply" value={f.id} id={`apply_${f.id}`} className="mt-1 size-4 shrink-0 accent-brand" aria-describedby={`desc_${f.id}`} />
                      <Thumb src={f.imageUrl} />
                      <div className="min-w-0 flex-1 space-y-1.5 text-sm">
                        <label htmlFor={`apply_${f.id}`} className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold break-all">{file(f.imageUrl)}</span>
                          <span className="text-muted">on {path(f.pageUrl)}</span>
                        </label>
                        <label htmlFor={`alt_${f.id}`} className="sr-only">
                          Alt text for {file(f.imageUrl)}
                        </label>
                        <Input id={`alt_${f.id}`} name={`alt_${f.id}`} defaultValue={f.appliedText ?? f.suggested} maxLength={125} placeholder="Describe what the image shows" />
                        <p id={`desc_${f.id}`} className="text-[12.5px] text-muted">
                          {f.suggestedBy === "claude" ? "Written by Claude from the image. Check it’s right." : f.suggested ? "Suggested from the file name. Check it describes the image." : "Type a short description of what the image shows."}
                        </p>
                        {f.status === "failed" && f.error && <p className="text-[12.5px] text-bad">Couldn’t apply: {f.error}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center gap-3 pt-3">
                  <SubmitButton pendingLabel="Applying…">Apply ticked fixes</SubmitButton>
                  <span className="text-[12.5px] text-muted">
                    Up to {left} more on this audit.
                  </span>
                </div>
              </ActionForm>
            </Card>
          )}
        </>
      )}

      {made.length > 0 && (
        <Card>
          <CardHeader title="Fixed issues" sub="What changed on your site. Undo puts back exactly what was there, unless it’s been edited since." />
          <ul className="divide-y divide-line px-5">
            {made.map((f) => <Applied key={f.id} f={f} auditId={a.id} />)}
          </ul>
        </Card>
      )}

      <Link href={back} className="inline-block text-sm underline underline-offset-2">
        Back to your results
      </Link>
    </div>
  );
}

export default function FixesPage(props: PageProps<"/health-audit/results/[id]/fixes">) {
  return (
    <>
      <PageHeader title="SEO fixes" sub="Safe fixes to your WordPress site, each one approved by you." />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Fixes params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
