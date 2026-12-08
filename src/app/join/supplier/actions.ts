"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import * as z from "zod/v4";
import { sendSignInLink } from "@/app/login/send-link";
import { isDemoMode } from "@/lib/env";
import { demoLog } from "@/lib/platform/demo-events";
import { addDemoSupplierApplicant, DEMO_PERSONA_COOKIE } from "@/lib/platform/demo-store";
import { landingFor } from "@/lib/platform/landing";
import { CATEGORIES } from "@/lib/procurement/domain";
import { getSession } from "@/lib/session";

export type JoinState = { sent?: string; error?: string };

const JoinSchema = z.object({
  businessName: z.string().trim().min(2, "Enter your business name").max(120),
  email: z.email("Enter a valid email address"),
  categories: z.array(z.enum(CATEGORIES as [string, ...string[]])).min(1, "Pick at least one service you offer").max(20),
});

/** Supplier sign-up. Creates a supplier account whose panel entry stays pending until SMB staff approve it. */
export async function joinAsSupplierAction(_: JoinState, form: FormData): Promise<JoinState> {
  const p = JoinSchema.safeParse({
    businessName: form.get("businessName"),
    email: String(form.get("email") ?? "").trim(),
    categories: form.getAll("categories"),
  });
  if (!p.success) return { error: p.error.issues[0].message };

  if (isDemoMode) {
    const persona = addDemoSupplierApplicant(p.data);
    demoLog({ actorId: persona.userId, actorLabel: persona.email, orgId: persona.orgId, entityType: "suppliers", entityId: persona.orgId, action: "insert", before: null, after: { name: p.data.businessName, approved: false, categories: p.data.categories } });
    (await cookies()).set(DEMO_PERSONA_COOKIE, persona.id, { httpOnly: true, sameSite: "lax", path: "/" });
    redirect(await landingFor((await getSession({ demoPersonaId: persona.id }))!));
  }

  const result = await sendSignInLink(p.data.email, { account_type: "supplier", business_name: p.data.businessName, categories: p.data.categories });
  return result.error ? { error: result.error } : { sent: p.data.email };
}
