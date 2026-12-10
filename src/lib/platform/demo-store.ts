// Demo mode: sample organisations and one "persona" per role, so every portal can be tried
// without logging in. Kept in server memory; resets when the dev server restarts.
// Which persona you are is a cookie, changed with the "Viewing as" bar.
import "server-only";
import { demoClaimInvite, demoSetContact } from "@/lib/compliance/demo-store";
import { demoSupplierList } from "@/lib/procurement/demo-store";
import type { BusinessStage, MemberRole, OrgType } from "./domain";

export type DemoOrg = { id: string; name: string; type: OrgType; stage: BusinessStage | null; supplierId?: string; createdAt: string };
export type DemoPersona = { id: string; label: string; userId: string; email: string; orgId: string; role: MemberRole };

export const DEMO_PERSONA_COOKIE = "smb_demo_as";
/** Demo mode: "viewing as" nobody, to try what signed-out visitors see (the public health audit). */
export const DEMO_VISITOR = "visitor";

const daysAgo = (d: number) => new Date(Date.now() - d * 864e5).toISOString();

function seed() {
  const orgs: DemoOrg[] = [
    { id: "demo-org", name: "Demo Coffee Co.", type: "customer", stage: null, createdAt: daysAgo(30) },
    { id: "demo-org-2", name: "Northside Florist", type: "customer", stage: "new", createdAt: daysAgo(12) },
    { id: "demo-sup", name: "Pixel & Post", type: "supplier", stage: null, supplierId: "s5", createdAt: daysAgo(90) },
    { id: "demo-sup-2", name: "Kestrel Formations", type: "supplier", stage: null, supplierId: "s10", createdAt: daysAgo(120) },
    { id: "demo-practice", name: "Ledger & Co (sample)", type: "practice", stage: null, createdAt: daysAgo(60) },
    { id: "demo-practice-2", name: "Other & Co (sample)", type: "practice", stage: null, createdAt: daysAgo(90) },
    { id: "demo-smb", name: "Start My Business", type: "smb", stage: null, createdAt: daysAgo(365) },
  ];
  const personas: DemoPersona[] = [
    { id: "customer", label: "Customer: Demo Coffee Co.", userId: "demo-user", email: "demo@startmybusiness.com", orgId: "demo-org", role: "owner" },
    { id: "customer-2", label: "Second customer: Northside Florist", userId: "demo-user-2", email: "florist@example.com", orgId: "demo-org-2", role: "owner" },
    { id: "supplier", label: "Supplier: Pixel & Post", userId: "demo-supplier", email: "hello@pixelandpost.example", orgId: "demo-sup", role: "owner" },
    { id: "supplier-2", label: "Supplier: Kestrel Formations", userId: "demo-supplier-2", email: "hello@kestrelformations.example", orgId: "demo-sup-2", role: "owner" },
    { id: "accountant", label: "Accountant: Ledger & Co", userId: "demo-accountant", email: "accountant@ledger.example", orgId: "demo-practice", role: "owner" },
    { id: "staff", label: "SMB staff", userId: "demo-staff", email: "staff@startmybusiness.com", orgId: "demo-smb", role: "member" },
  ];
  return { orgs, personas };
}

const g = globalThis as unknown as { __smbDemoPlatform?: ReturnType<typeof seed> };
export const demoState = () => (g.__smbDemoPlatform ??= seed());

export const demoPersona = (id: string | undefined): DemoPersona =>
  demoState().personas.find((p) => p.id === id) ?? demoState().personas[0];
export const demoOrg = (id: string) => demoState().orgs.find((o) => o.id === id) ?? null;

/**
 * A new supplier application in demo mode: a pending panel entry and a persona to view it as.
 * If SMB staff added this supplier and invited the email, the new account is linked to that entry.
 */
export function addDemoSupplierApplicant(p: { businessName: string; email: string; categories: string[] }): DemoPersona {
  const n = demoState().personas.length + 1;
  const invited = demoClaimInvite(p.email);
  const supplierId = invited ?? `s-new-${n}`;
  const name = invited ? (demoSupplierList().find((s) => s.id === invited)?.name ?? p.businessName) : p.businessName;
  const org: DemoOrg = { id: `demo-sup-${n}`, name, type: "supplier", stage: null, supplierId, createdAt: new Date().toISOString() };
  demoState().orgs.push(org);
  if (!invited) {
    demoSupplierList().push({
      id: supplierId, name: p.businessName, categories: p.categories, quality: null, onTimePct: null, csat: null, jobs: 0,
      typicalDays: null, priceBand: null, location: null, notes: null, regulatedBy: null, approved: false, tier: null, suspendedAt: null, matchable: [], kpiTime: null, kpiQuality: null, kpiCost: null,
    });
  }
  demoSetContact(supplierId, p.email);
  const persona: DemoPersona = { id: `applicant-${n}`, label: `New supplier: ${name}`, userId: `demo-applicant-${n}`, email: p.email, orgId: org.id, role: "owner" };
  demoState().personas.push(persona);
  return persona;
}

/** A new customer signing up in demo mode (e.g. a visitor keeping their health audit). */
export function addDemoCustomer(p: { businessName: string; email: string }): DemoPersona {
  const n = demoState().personas.length + 1;
  const org: DemoOrg = { id: `demo-cust-${n}`, name: p.businessName || "My business", type: "customer", stage: null, createdAt: new Date().toISOString() };
  demoState().orgs.push(org);
  const persona: DemoPersona = { id: `new-customer-${n}`, label: `New customer: ${org.name}`, userId: `demo-new-customer-${n}`, email: p.email, orgId: org.id, role: "owner" };
  demoState().personas.push(persona);
  return persona;
}

/** A practice added by SMB staff in demo mode (P7-5: live practices wait for B6 sign-off). */
export function addDemoPractice(name: string): DemoOrg {
  const org: DemoOrg = { id: `demo-practice-${crypto.randomUUID().slice(0, 8)}`, name, type: "practice", stage: null, createdAt: new Date().toISOString() };
  demoState().orgs.push(org);
  return org;
}

/** An invited accountant joining their practice in demo mode. The first to join owns it. */
export function addDemoAccountant(p: { email: string; practiceId: string }): DemoPersona {
  const org = demoOrg(p.practiceId);
  if (org?.type !== "practice") throw new Error("Practice not found");
  const existing = demoState().personas.find((x) => x.email === p.email && x.orgId === p.practiceId);
  if (existing) return existing;
  const n = demoState().personas.length + 1;
  const owner = !demoState().personas.some((x) => x.orgId === p.practiceId);
  const persona: DemoPersona = { id: `accountant-${n}`, label: `Accountant: ${org.name}`, userId: `demo-accountant-${n}`, email: p.email, orgId: org.id, role: owner ? "owner" : "member" };
  demoState().personas.push(persona);
  return persona;
}
