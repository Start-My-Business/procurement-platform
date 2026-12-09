// What each supplier must hold, by service. Taken from docs/reference/supplier-compliance.html
// (CAT_REQ and UNIVERSAL_DOCS). Services the prototype doesn't cover use PLACEHOLDER rules
// (docs/DECISIONS.md P2-4) until SMB sets them.
//
// The database holds the same rules (public.compliance_rules, filled by the Phase 2 migration)
// so it can check them itself. A test compares the two: change both together.
import { CATEGORIES } from "@/lib/procurement/domain";

export type RequirementKind = "insurance" | "registration" | "policy";
export type RequirementId =
  | "pi" | "pl" | "employers" | "cyber"
  | "sra" | "ipr" | "icaew" | "fca" | "ce" | "ch_agent" | "cipp"
  | "gdpr_policy" | "ico_reg" | "modern_slavery";

export type Requirement = { id: RequirementId; label: string; kind: RequirementKind; hint: string };

export const REQUIREMENTS: Record<RequirementId, Requirement> = {
  pi: { id: "pi", kind: "insurance", label: "Professional Indemnity insurance", hint: "Upload the certificate showing the insurer, policy number, limit and expiry." },
  pl: { id: "pl", kind: "insurance", label: "Public Liability insurance", hint: "Upload the certificate showing the insurer, policy number, limit and expiry." },
  employers: { id: "employers", kind: "insurance", label: "Employers’ Liability insurance (if you have employees)", hint: "Upload the certificate showing the insurer, policy number, limit and expiry." },
  cyber: { id: "cyber", kind: "insurance", label: "Cyber Liability insurance", hint: "Upload the certificate showing the insurer, policy number, limit and expiry." },
  sra: { id: "sra", kind: "registration", label: "Solicitors Regulation Authority (SRA) number", hint: "SMB checks it with the SRA." },
  ipr: { id: "ipr", kind: "registration", label: "IPReg / CIPA / CITMA registration number", hint: "SMB checks it with the relevant body." },
  icaew: { id: "icaew", kind: "registration", label: "ICAEW / ACCA / CIMA membership number", hint: "SMB checks it with the relevant body." },
  fca: { id: "fca", kind: "registration", label: "FCA authorisation reference number", hint: "SMB checks it on the FCA register." },
  ce: { id: "ce", kind: "registration", label: "Cyber Essentials certificate number", hint: "SMB checks it with the certification body." },
  ch_agent: { id: "ch_agent", kind: "registration", label: "Companies House formation agent number", hint: "SMB checks it with Companies House." },
  cipp: { id: "cipp", kind: "registration", label: "CIPP membership number (payroll)", hint: "Optional. SMB checks it with the CIPP." },
  gdpr_policy: { id: "gdpr_policy", kind: "policy", label: "GDPR / Data Protection Policy", hint: "Your current written GDPR policy, as a PDF." },
  ico_reg: { id: "ico_reg", kind: "registration", label: "ICO registration number", hint: "Your registration with the UK Information Commissioner’s Office." },
  modern_slavery: { id: "modern_slavery", kind: "policy", label: "Modern Slavery Statement", hint: "Required if annual turnover exceeds £36m; best practice for all." },
};

export type Tier = "critical" | "high" | "standard";
export const TIERS: Tier[] = ["critical", "high", "standard"];
export const TIER_LABEL: Record<Tier, string> = { critical: "Critical", high: "High", standard: "Standard" };

export type Rule = { id: RequirementId; required: boolean; minCover: number | null };
export type CategoryRules = { tier: Tier; items: Rule[]; placeholder?: true };

const r = (id: RequirementId, required: boolean, minCover: number | null = null): Rule => ({ id, required, minCover });

/** Documents every supplier needs, whatever they offer. The Code of Conduct is accepted separately. */
export const UNIVERSAL_RULES: Rule[] = [r("gdpr_policy", true), r("ico_reg", true), r("modern_slavery", false)];

export const CATEGORY_RULES: Record<string, CategoryRules> = {
  "Legal assistance & contracts": { tier: "critical", items: [r("pi", true, 2_000_000), r("pl", true, 1_000_000), r("sra", true)] },
  "Trade mark": { tier: "critical", items: [r("pi", true, 2_000_000), r("ipr", true)] },
  "Bookkeeping & accounting": { tier: "critical", items: [r("pi", true, 1_000_000), r("pl", false, 1_000_000), r("icaew", true)] },
  "SEIS & EIS": { tier: "critical", items: [r("pi", true, 2_000_000), r("fca", true)] },
  "Startup funding": { tier: "critical", items: [r("pi", true, 2_000_000), r("fca", false)] },
  "IT & cyber": { tier: "critical", items: [r("pi", true, 2_000_000), r("pl", true, 1_000_000), r("cyber", true, 1_000_000), r("ce", true)] },
  "HR & payroll": { tier: "high", items: [r("pi", true, 1_000_000), r("pl", true, 1_000_000), r("employers", false, 5_000_000), r("cipp", false)] },
  "Company formation": { tier: "critical", items: [r("pi", true, 2_000_000), r("ch_agent", true)] },
  "Business banking setup": { tier: "high", items: [r("pi", true, 1_000_000)] },
  "Office presence": { tier: "standard", items: [r("pl", true, 5_000_000)] },
  "Website design & creation": { tier: "standard", items: [r("pi", true, 500_000), r("pl", true, 1_000_000)] },
  SEO: { tier: "standard", items: [r("pi", true, 500_000)] },
  "Social media marketing": { tier: "standard", items: [r("pi", true, 500_000)] },
  "Content writing": { tier: "standard", items: [r("pi", true, 250_000)] },
  "Logo design": { tier: "standard", items: [r("pi", true, 250_000)] },
  "Business plans": { tier: "standard", items: [r("pi", true, 500_000)] },
  "Pitch deck": { tier: "standard", items: [r("pi", true, 250_000)] },
  "Startup mentoring": { tier: "standard", items: [r("pi", true, 500_000)] },
  "MVP development": { tier: "high", items: [r("pi", true, 2_000_000), r("pl", true, 1_000_000)] },
  "Small business software tools": { tier: "standard", items: [r("pi", true, 500_000)] },
  // PLACEHOLDERS: not in the prototype (docs/DECISIONS.md P2-4).
  "Software development": { tier: "high", placeholder: true, items: [r("pi", true, 2_000_000), r("pl", true, 1_000_000)] },
  "Mobile app development": { tier: "high", placeholder: true, items: [r("pi", true, 2_000_000), r("pl", true, 1_000_000)] },
  Insurance: { tier: "critical", placeholder: true, items: [r("pi", true, 1_000_000), r("fca", true)] },
  "Property & facilities": { tier: "standard", placeholder: true, items: [r("pl", true, 5_000_000)] },
  "Something else": { tier: "standard", placeholder: true, items: [r("pi", true, 500_000)] },
};

const FALLBACK: CategoryRules = CATEGORY_RULES["Something else"];
export const rulesFor = (category: string): CategoryRules => CATEGORY_RULES[category] ?? FALLBACK;

/** Every category has rules (checked by a test), so a new service can't skip compliance. */
export const uncoveredCategories = () => CATEGORIES.filter((c) => !CATEGORY_RULES[c]);

/** The rules for one service, plus the universal ones. */
export function rulesForCategory(category: string): Rule[] {
  return [...rulesFor(category).items, ...UNIVERSAL_RULES];
}

/**
 * Everything a supplier offering these services must hold, merged: a document needed by any
 * service is listed once, required if any service requires it, at the highest minimum cover.
 */
export function rulesForCategories(categories: string[]): Rule[] {
  const merged = new Map<RequirementId, Rule>();
  for (const rule of [...categories.flatMap((c) => rulesFor(c).items), ...UNIVERSAL_RULES]) {
    const cur = merged.get(rule.id);
    merged.set(
      rule.id,
      cur
        ? { id: rule.id, required: cur.required || rule.required, minCover: Math.max(cur.minCover ?? 0, rule.minCover ?? 0) || null }
        : { ...rule }
    );
  }
  const order = Object.keys(REQUIREMENTS);
  return [...merged.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

/** The tier the prototype derives from the services: the highest of them. Staff confirm it. */
export function suggestTier(categories: string[]): Tier {
  const tiers = categories.map((c) => rulesFor(c).tier);
  return tiers.includes("critical") ? "critical" : tiers.includes("high") ? "high" : "standard";
}
