// Platform-wide rules: organisation types, the front-door question, where each person starts,
// and how events read in plain English. Pure functions, no database or UI code (see domain.test.ts).

export const ORG_TYPES = ["customer", "supplier", "practice", "smb"] as const;
export type OrgType = (typeof ORG_TYPES)[number];
export type MemberRole = "owner" | "member";

export type Membership = { orgId: string; orgName: string; orgType: OrgType; role: MemberRole };

export const ORG_TYPE_LABEL: Record<OrgType, string> = {
  customer: "Customer",
  supplier: "Supplier",
  practice: "Accountancy practice",
  smb: "SMB staff",
};

// ---------- The front-door question ----------
export const FRONT_DOOR_QUESTION = "Is your business new, or already trading?";

export type BusinessStage = "new" | "trading";
/** Answer wording matches the AI concierge prototype (docs/reference/concierge.html). */
export const STAGE_OPTIONS: { value: BusinessStage; label: string; hint: string }[] = [
  { value: "new", label: "I'm starting a business", hint: "Or thinking about it" },
  { value: "trading", label: "My business is already up and running", hint: "Trading today" },
];
export const STAGE_LABEL: Record<BusinessStage, string> = { new: "New business", trading: "Already trading" };

export const parseStage = (v: unknown): BusinessStage | null => (v === "new" || v === "trading" ? v : null);

/**
 * Which route modules are built. Flip each to true when its phase ships:
 * the Startup Toolkit in Phase 4, the Health Audit in Phase 3.
 */
export const LIVE_ROUTES = { startupToolkit: true, healthAudit: true };
export type RouteModule = keyof typeof LIVE_ROUTES;

export const ROUTE_MODULE: Record<BusinessStage, { module: RouteModule; name: string; path: string }> = {
  new: { module: "startupToolkit", name: "Startup Toolkit", path: "/toolkit" },
  trading: { module: "healthAudit", name: "Business Health Audit", path: "/health-audit" },
};

/** Where someone goes straight after answering. Until a route is built, both continue to procurement. */
export function startFor(stage: BusinessStage, live: Record<RouteModule, boolean> = LIVE_ROUTES): string {
  const route = ROUTE_MODULE[stage];
  return live[route.module] ? route.path : `/procurement?start=${stage}`;
}

/** The note shown on procurement when the visitor's own route isn't built yet. */
export function comingSoonNote(start: unknown, live: Record<RouteModule, boolean> = LIVE_ROUTES): string | null {
  const stage = parseStage(start);
  if (!stage) return null;
  const route = ROUTE_MODULE[stage];
  if (live[route.module]) return null;
  return stage === "new"
    ? `The ${route.name} is coming soon. It will guide you from idea to a running business. For now, you can get quotes here for the services you need.`
    : `The ${route.name} is coming soon. It will check your business and suggest quick wins. For now, you can get quotes here for the services you need.`;
}

// ---------- Portals ----------
export const PORTAL_HOME: Record<OrgType, string> = {
  customer: "/procurement", // becomes the customer dashboard in Phase 5
  supplier: "/supplier",
  smb: "/staff",
  practice: "/join/accountant", // the accountant portal arrives in Phase 7
};

/** Where a signed-in person lands. Customers who haven't answered the question are asked first. */
export function homeFor(orgType: OrgType, stage: BusinessStage | null): string {
  if (orgType === "customer" && !stage) return "/welcome";
  return PORTAL_HOME[orgType];
}

/**
 * Which of a person's organisations to act as. The one they last chose, if they still belong to it;
 * otherwise SMB staff act as staff; otherwise their first organisation.
 */
export function pickMembership(ms: Membership[], preferredOrgId?: string | null): Membership | null {
  return ms.find((m) => m.orgId === preferredOrgId) ?? ms.find((m) => m.orgType === "smb") ?? ms[0] ?? null;
}

/** Only these account types can be chosen when signing up. Staff and practices are added by SMB. */
export type SignupType = "customer" | "supplier";
export const parseSignupType = (v: unknown): SignupType => (v === "supplier" ? "supplier" : "customer");

/** Same-site paths only, so a sign-in link can't send someone to another website. */
export const safeNext = (v: unknown, fallback = "/home") =>
  typeof v === "string" && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : fallback;

// ---------- Suppliers ----------
export function supplierStatus(approved: boolean): { label: string; tone: "good" | "warn"; detail: string } {
  return approved
    ? { label: "Approved", tone: "good", detail: "You're on the approved panel and can be matched to customer requests." }
    : {
        label: "Pending SMB review",
        tone: "warn",
        detail: "SMB staff will check your details before you can receive requests for quotes. We'll email you when you're approved.",
      };
}

// ---------- Event log ----------
export type EventEntry = {
  id: string;
  at: string;
  actorId: string | null;
  actorLabel: string;
  orgId: string | null;
  orgName: string | null;
  entityType: string;
  entityId: string;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

const ENTITY_LABEL: Record<string, string> = {
  organizations: "Organisation",
  memberships: "Membership",
  customer_profiles: "Business profile",
  suppliers: "Supplier panel entry",
  procurement_requests: "Procurement request",
  request_invites: "Supplier invite",
  quotes: "Quote",
  milestones: "Milestone",
  consent_records: "Consent",
  startup_journeys: "Startup roadmap",
  roadmap_items: "Roadmap stage",
  roadmap_requests: "Roadmap request link",
  email: "Email",
};
const ACTION_LABEL: Record<string, string> = { insert: "created", update: "changed", delete: "removed" };
// Bookkeeping columns that change alongside real changes and add nothing to a summary.
const QUIET_FIELDS = new Set(["updated_at", "stage_answered_at"]);

/** Fields whose values differ between two versions of a record. */
export function changedFields(before: Record<string, unknown> | null, after: Record<string, unknown> | null): string[] {
  if (!before || !after) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((k) => !QUIET_FIELDS.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k])).sort();
}

const humanise = (s: string) => s.replace(/_/g, " ");

/** e.g. "Business profile changed: business stage". */
export function describeEvent(e: Pick<EventEntry, "entityType" | "action" | "before" | "after">): string {
  const what = ENTITY_LABEL[e.entityType] ?? humanise(e.entityType);
  const did = ACTION_LABEL[e.action] ?? humanise(e.action);
  const fields = e.action === "update" ? changedFields(e.before, e.after).map(humanise) : [];
  return `${what} ${did}${fields.length ? `: ${fields.join(", ")}` : ""}`;
}

/** "7 Dec 2026, 14:05" in UK time. */
export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

// ---------- Ordering without an account (docs/DECISIONS.md P3-28) ----------
/**
 * Everything free works without an account. Ordering through SMB ("Let SMB handle this", Order,
 * Get a quote) asks only where to send updates about the job, then comes back to `next`.
 */
export const orderDetailsHref = (next: string) => `/login?order=1&next=${encodeURIComponent(safeNext(next, "/home"))}`;
