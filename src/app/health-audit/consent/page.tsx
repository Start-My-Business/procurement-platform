import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ButtonLink, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { AUDIT_CONSENT } from "@/content/audit-consent-v2";
import { getAuditRepo } from "@/lib/audit/repo";
import { auditViewer } from "@/lib/audit/visitor";
import { orderDetailsHref } from "@/lib/platform/domain";
import { formatDate } from "@/lib/procurement/domain";
import { consentAction } from "../actions";

export const metadata: Metadata = { title: "Your data, your choice" };

async function Consent({ searchParams }: { searchParams: PageProps<"/health-audit/consent">["searchParams"] }) {
  const sp = await searchParams;
  const { session, owner } = await auditViewer();
  if (session && !owner) return <Notice>The health audit is for customer businesses. Switch to your business account to run one.</Notice>;
  const current = owner ? await (await getAuditRepo(owner)).consent() : null;
  const procurement = session ? "/procurement/new" : orderDetailsHref("/procurement/new");
  // The company name and website they came with (e.g. from the concierge), carried on to the search.
  const carry = new URLSearchParams(
    (["q", "w"] as const).flatMap((k) => (typeof sp[k] === "string" && sp[k].trim() ? [[k, sp[k].trim().slice(0, k === "q" ? 160 : 300)]] : []))
  );

  return (
    <div className="space-y-5">
      {(sp.declined || sp.withdrawn || current?.granted === false) && (
        <div role="status">
          <Notice tone="neutral">
            {sp.withdrawn
              ? "You withdrew your consent and we deleted your audit results. "
              : sp.declined
                ? "You declined, so we won’t run the audit. "
                : `You declined on ${formatDate(current!.at.slice(0, 10))}, so we won’t run the audit unless you agree below. `}
            You can still get help: describe what you need and get fixed-price quotes from approved suppliers.
            <div className="mt-3">
              <ButtonLink href={procurement} variant="secondary" size="sm">
                Go to Procurement
              </ButtonLink>
            </div>
          </Notice>
        </div>
      )}
      {current?.granted && (
        <Notice tone="good">
          You agreed on {formatDate(current.at.slice(0, 10))}.{" "}
          <ButtonLink href={`/health-audit/start${carry.size ? `?${carry}` : ""}`} size="sm">
            Continue to the audit
          </ButtonLink>
        </Notice>
      )}
      <Card className="space-y-4 p-6">
        <p>{AUDIT_CONSENT.intro}</p>
        <h2 className="font-semibold">{AUDIT_CONSENT.heading}</h2>
        <ul className="space-y-3">
          {AUDIT_CONSENT.items.map((i) => (
            <li key={i.title} className="rounded-xl bg-tile p-4">
              <div className="text-sm font-semibold">{i.title}</div>
              <p className="text-sm text-muted">{i.text}</p>
            </li>
          ))}
        </ul>
        <p className="text-[13px] text-muted">{AUDIT_CONSENT.footer}</p>
        {!current?.granted && (
          <ActionForm action={consentAction} className="flex flex-wrap gap-3 pt-2">
            {typeof sp.q === "string" && <input type="hidden" name="q" value={sp.q.slice(0, 160)} />}
            {typeof sp.w === "string" && <input type="hidden" name="w" value={sp.w.slice(0, 300)} />}
            <SubmitButton name="decision" value="agree" variant="brand" pendingLabel="Saving…">
              {AUDIT_CONSENT.agree}
            </SubmitButton>
            <SubmitButton name="decision" value="decline" variant="secondary">
              {AUDIT_CONSENT.decline}
            </SubmitButton>
          </ActionForm>
        )}
      </Card>
    </div>
  );
}

export default function ConsentPage(props: PageProps<"/health-audit/consent">) {
  return (
    <>
      <PageHeader title={AUDIT_CONSENT.title} sub="Business health audit" />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Consent searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
