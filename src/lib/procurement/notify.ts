import "server-only";
import { sendEmail, type Email } from "@/lib/email";
import * as t from "@/lib/email/templates";
import { env, isDemoMode } from "@/lib/env";
import { demoOrg, demoState } from "@/lib/platform/demo-store";
import { customerEmails, supplierEmails } from "@/lib/supabase/admin";
import { demoRequestOrg } from "./demo-store";
import { categoryLabel, formatDate } from "./domain";

// Emails to the other side when a request changes. Never throws: the change has already been
// saved, and every step also shows in each portal's to-do list.

async function emailsFor(to: { customerOf: string } | { supplier: string }): Promise<string[]> {
  if (isDemoMode) {
    const orgId = "customerOf" in to ? demoRequestOrg(to.customerOf) : demoState().orgs.find((o) => o.supplierId === to.supplier)?.id;
    return orgId && demoOrg(orgId) ? demoState().personas.filter((p) => p.orgId === orgId).map((p) => p.email) : [];
  }
  return "customerOf" in to ? customerEmails(to.customerOf) : supplierEmails(to.supplier);
}

async function send(to: { customerOf: string } | { supplier: string }, build: (address: string) => Email) {
  try {
    const addresses = [...new Set(await emailsFor(to))];
    await Promise.all(addresses.map((a) => sendEmail(build(a))));
  } catch (e) {
    console.error("[notify] failed", e);
  }
}

const link = (path: string) => env.appUrl + path;
const customerLink = (id: string) => link(`/procurement/requests/${id}`);
const supplierJob = (id: string) => link(`/supplier/jobs/${id}`);

export const notify = {
  rfqSent: (r: { id: string; title: string; category: string; quoteDeadline: string }, supplierIds: string[]) =>
    Promise.all(
      supplierIds.map((s) =>
        send({ supplier: s }, (to) => t.rfqInvite({ to, title: r.title, category: categoryLabel(r.category), deadline: formatDate(r.quoteDeadline), link: link(`/supplier/quotes/${r.id}`) }))
      )
    ),
  quoteReceived: (r: { id: string; title: string }, supplierName: string) =>
    send({ customerOf: r.id }, (to) => t.quoteReceived({ to, title: r.title, supplierName, link: customerLink(r.id) })),
  awarded: (r: { id: string; title: string; standard: boolean }, supplierId: string) =>
    send({ supplier: supplierId }, (to) => t.jobAwarded({ to, title: r.title, standard: r.standard, link: supplierJob(r.id) })),
  milestoneSubmitted: (r: { id: string; title: string }, milestone: string) =>
    send({ customerOf: r.id }, (to) => t.milestoneSubmitted({ to, title: r.title, milestone, link: customerLink(r.id) })),
  milestoneReturned: (r: { id: string; title: string }, supplierId: string, milestone: string, reason: string) =>
    send({ supplier: supplierId }, (to) => t.milestoneReturned({ to, title: r.title, milestone, reason, link: supplierJob(r.id) })),
  changeRaised: (r: { id: string; title: string }, from: "customer" | "supplier", supplierId: string, description: string) =>
    from === "customer"
      ? send({ supplier: supplierId }, (to) => t.changeRaised({ to, title: r.title, from, description, link: supplierJob(r.id) }))
      : send({ customerOf: r.id }, (to) => t.changeRaised({ to, title: r.title, from, description, link: customerLink(r.id) })),
  changeAnswered: (r: { id: string; title: string }, raisedBy: "customer" | "supplier", supplierId: string, approved: boolean) =>
    raisedBy === "supplier"
      ? send({ supplier: supplierId }, (to) => t.changeAnswered({ to, title: r.title, approved, link: supplierJob(r.id) }))
      : send({ customerOf: r.id }, (to) => t.changeAnswered({ to, title: r.title, approved, link: customerLink(r.id) })),
  signedOff: (r: { id: string; title: string }, supplierId: string) =>
    send({ supplier: supplierId }, (to) => t.jobSignedOff({ to, title: r.title, link: supplierJob(r.id) })),
};
