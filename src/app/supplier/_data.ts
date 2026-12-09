import "server-only";
import { cache } from "react";
import { getSupplierComplianceRepo } from "@/lib/compliance/repo";
import { getSupplierRepo } from "@/lib/procurement/repo";
import { requireSupplier } from "@/lib/session";

/** Everything the supplier pages share: who they are, their RFQs and jobs, fee and terms. */
export const loadSupplier = cache(async () => {
  const session = await requireSupplier();
  const repo = await getSupplierRepo(session);
  const [me, work, rules, terms] = await Promise.all([repo.me(), repo.listWork(), repo.markupRules(), repo.listTerms().catch(() => [])]);
  return {
    repo,
    me,
    work,
    rules,
    terms,
    currentTerms: terms.find((t) => t.kind === "terms") ?? null,
    currentEl: terms.find((t) => t.kind === "engagement_letter") ?? null,
  };
});

/** The supplier's own compliance record: documents, the Code, services. */
export const loadCompliance = cache(async () => {
  const session = await requireSupplier();
  const repo = await getSupplierComplianceRepo(session);
  return { profile: await repo.profile() };
});
