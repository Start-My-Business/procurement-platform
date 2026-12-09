// Startup Toolkit rules (docs/reference/ai-toolkit.html, platform-workflows.html, platform-proposal.html).
// Pure functions: no database, network or UI. The 13 stages in five phases, the structure decision
// (sole traders skip Formation), each stage's status and impact tag, and the recurring obligations.
import { CATEGORIES } from "@/lib/procurement/domain";

// ---------- phases and stages ----------
export const PHASES = ["Foundation", "Formation", "Establish", "Growth", "Maturity"] as const;
export type PhaseIndex = 0 | 1 | 2 | 3 | 4;

export const SECTORS = [
  "Technology", "Retail & e-commerce", "Professional services", "Finance", "Healthcare", "Food & hospitality",
  "Creative & media", "Manufacturing", "Construction", "Education", "Other",
] as const;

export const START_POINTS = [
  { id: "idea", label: "Just had the idea", stage: "idea" },
  { id: "validated", label: "Validated it", stage: "validate" },
  { id: "registered", label: "Company registered", stage: "brand" },
  { id: "trading", label: "Trading", stage: "gtm" },
] as const;
export type StartPoint = (typeof START_POINTS)[number]["id"];

export const EMPLOYEES = [
  { id: "no", label: "No staff yet" },
  { id: "soon", label: "Hiring soon" },
  { id: "yes", label: "Already have staff" },
] as const;
export const VAT = [
  { id: "no", label: "No" },
  { id: "yes", label: "Yes or approaching the threshold" },
] as const;

export type Structure = "sole" | "limited" | "llp" | "partnership";
export type Jurisdiction = "uk" | "ireland" | "usa" | "other";
export type Choices = { structure?: Structure | null; jurisdiction?: Jurisdiction | null };
export type Profile = { idea: string; sector: string; start: StartPoint; employees: "no" | "soon" | "yes"; vat: "no" | "yes" };

/** From platform-proposal.html. Which tag each stage carries is a placeholder (docs/DECISIONS.md P4-4). */
export type Impact = "Cash Flow" | "Legal Risk" | "EBITDA Boost" | "Due Diligence";

/** A service a stage needs. Ordering it goes to procurement; a finished job ticks the checks it covers. */
export type StageService = {
  key: string;
  name: string;
  category: string;
  desc: string;
  note?: string;
  /** International formation and the like: always a custom quote, never a standard package. */
  quoteOnly?: boolean;
  /** Checks a completed job ticks: [stage id, check index]. */
  ticks?: [string, number][];
};
export type DecisionOption = { id: string; label: string; sum: string; good: string[]; watch: string[] };
export type Decision = { field: keyof Choices; prompt: string; opts: DecisionOption[] };
export type Stage = {
  id: string;
  label: string;
  phase: PhaseIndex;
  tagline: string;
  desc: string;
  note?: string;
  checks: string[];
  services: StageService[];
  decision?: Decision;
  impact: Impact[];
  /** Shown only for some structures. */
  showIf?: (c: Choices) => boolean;
};

const isCompany = (c: Choices) => c.structure === "limited" || c.structure === "llp";
// platform-workflows.html: "sole trader → skips to Phase 3" (the whole of Formation). Partnerships
// keep Formation & Banking (ai-toolkit.html) but not Where to Register. docs/DECISIONS.md C22.
const notSole = (c: Choices) => c.structure !== "sole";

export const STAGES: Stage[] = [
  {
    id: "idea", label: "The Idea", phase: 0, tagline: "From spark to concept", impact: ["Due Diligence"],
    desc: "Every business starts with an idea. The key is clarity on the problem you solve, the customer you serve, and why now.",
    checks: ["Problem described in one sentence", "First customer identified", "Why better than existing options?", "Rough revenue model sketched"],
    services: [],
  },
  {
    id: "validate", label: "Validate", phase: 0, tagline: "Test before you build", impact: ["Cash Flow"],
    desc: "Talk to real potential customers before spending money. Validate demand, pricing, and competition before committing.",
    checks: ["Spoken to 10+ potential customers", "Competitor landscape mapped", "Someone said they would pay for this", "Unit economics checked"],
    services: [{ key: "mentor", name: "Startup mentor", category: "Startup mentoring", desc: "An expert mentor challenges your assumptions and validates your model." }],
  },
  {
    id: "structure", label: "Structure", phase: 0, tagline: "Choose your legal form", impact: ["Legal Risk"],
    desc: "Your structure affects tax, liability, funding eligibility, and how you pay yourself. Most UK businesses that scale become limited companies.",
    note: "Choosing a structure has tax and legal implications. We recommend getting accountancy advice first.",
    checks: ["Structure chosen", "Sought accountancy advice on structure"],
    services: [],
    decision: {
      field: "structure",
      prompt: "Which business structure suits you?",
      opts: [
        { id: "sole", label: "Sole Trader", sum: "Quick to set up. All profits are yours. But you are personally liable for all debts.", good: ["Solo service business", "Under £30k profit", "Low risk / no investment"], watch: ["Personal liability", "Hard to raise investment", "Limited tax planning"] },
        { id: "limited", label: "Limited Company", sum: "A separate legal entity. More tax-efficient from ~£30k profit. Required for most investors.", good: ["Raising investment", "Co-founders", "Higher earnings"], watch: ["Annual filing obligations", "Director responsibilities", "More admin"] },
        { id: "llp", label: "LLP", sum: "Two or more partners with limited liability. Common in professional services.", good: ["Professional services firm", "Shared practice"], watch: ["Annual filing", "More complex than sole trader"] },
        { id: "partnership", label: "Partnership", sum: "Two or more people sharing profits. Each partner is personally liable.", good: ["Low setup cost", "Shared skills"], watch: ["Joint personal liability", "Harder to split later"] },
      ],
    },
  },
  {
    id: "jurisdiction", label: "Where to Register", phase: 1, tagline: "UK, Ireland, US or beyond?", impact: ["Legal Risk"], showIf: isCompany,
    desc: "Where you register determines your tax rate, compliance obligations, and how easy it is to open bank accounts.",
    checks: ["Jurisdiction chosen", "Sought legal or accountancy advice"],
    decision: {
      field: "jurisdiction",
      prompt: "Where would you like to register?",
      opts: [
        { id: "uk", label: "United Kingdom", sum: "The default for UK founders. Fast, cheap, and globally respected. Register at Companies House.", good: ["UK customers", "UK team", "Straightforward compliance"], watch: ["UK Corporation Tax on global profits"] },
        { id: "ireland", label: "Ireland", sum: "12.5% corporation tax. Useful for EU operations or investors.", good: ["EU market access", "Lower corp tax", "English-speaking"], watch: ["Substance requirements", "Irish bookkeeping obligations"] },
        { id: "usa", label: "USA (Delaware)", sum: "Essential for US VC funding. Delaware C-Corp is the standard for US investors.", good: ["Raising US VC", "US customers", "Global SaaS"], watch: ["US + UK accounting", "Complex cross-border tax", "Need a US agent"] },
        { id: "other", label: "Other", sum: "Hong Kong, Singapore, UAE and other jurisdictions. Talk to our advisors first.", good: ["Specific market entry", "International expansion"], watch: ["Get specialist advice first", "May need local directors"] },
      ],
    },
    services: [
      { key: "formation-intl", name: "Company formation – International", category: "Company formation", quoteOnly: true, desc: "Formation outside the UK. Scope depends on jurisdiction.", ticks: [["formation", 0], ["formation", 1]] },
    ],
  },
  {
    id: "formation", label: "Formation & Banking", phase: 1, tagline: "Make it official", impact: ["Legal Risk"], showIf: notSole,
    desc: "Register your company, set up a business bank account, and get your statutory addresses in order.",
    checks: ["Company registered", "Certificate of incorporation received", "Bank account open", "Share certificates issued", "Registered office confirmed"],
    services: [
      { key: "formation", name: "Company formation", category: "Company formation", desc: "Name check, Companies House filing, certificate of incorporation, and articles. Packages from basic to fully inclusive.", ticks: [["formation", 0], ["formation", 1], ["formation", 3]] },
      { key: "bank", name: "Business bank account", category: "Business banking setup", desc: "Help choosing and opening the right account.", ticks: [["formation", 2]] },
      { key: "shareholders", name: "Shareholders agreement", category: "Legal assistance & contracts", quoteOnly: true, desc: "Essential for two or more co-founders. Protects all parties." },
    ],
  },
  {
    id: "tax", label: "HMRC & Tax Setup", phase: 1, tagline: "Register for the right taxes", impact: ["Cash Flow"], showIf: notSole,
    desc: "Corporation Tax is registered automatically when you form a limited company. VAT is mandatory above £90,000 turnover. Register for PAYE if you plan to hire.",
    checks: ["Corporation Tax registered (Ltd Co)", "UTR number received", "VAT registration considered", "PAYE set up if hiring"],
    services: [
      { key: "vat", name: "VAT registration", category: "Bookkeeping & accounting", quoteOnly: true, desc: "Required above £90k annual turnover. Can register voluntarily below.", note: "Needed if annual turnover >£90k", ticks: [["tax", 2]] },
      { key: "payroll", name: "Payroll & PAYE setup", category: "HR & payroll", desc: "Employment contracts, staff handbook, payroll and auto-enrolment.", note: "Needed if you are hiring staff", ticks: [["tax", 3]] },
    ],
  },
  {
    id: "brand", label: "Brand & Protect", phase: 2, tagline: "Build what customers recognise", impact: ["Legal Risk"],
    desc: "Your brand is a commercial asset. Register your trade mark before spending on marketing to avoid being copied.",
    checks: ["Business name trade mark searched", "UK IPO trade mark filed", "Logo designed", "Domain registered", "Business email set up"],
    services: [
      { key: "trademark", name: "Trade mark registration", category: "Trade mark", desc: "UK IPO filing including clearance search, classification and monitoring.", ticks: [["brand", 0], ["brand", 1]] },
      { key: "logo", name: "Logo & colour palette", category: "Logo design", desc: "Three concepts, two rounds of revisions, final web and print files.", ticks: [["brand", 2]] },
      { key: "contracts", name: "Startup contract pack", category: "Legal assistance & contracts", desc: "NDA, terms of business, website privacy policy and 30-min solicitor call." },
    ],
  },
  {
    id: "digital", label: "Website & Online", phase: 2, tagline: "Your digital front door", impact: ["EBITDA Boost"],
    desc: "Your website is the most important marketing asset you own. Build it once, optimise it continuously.",
    checks: ["Website live", "On-page SEO done", "Google Business Profile claimed", "Social profiles set up"],
    services: [
      { key: "website", name: "Website", category: "Website design & creation", desc: "Mobile-friendly, SEO-ready, with contact form and training. Or an online shop.", ticks: [["digital", 0]] },
      { key: "seo", name: "Technical SEO", category: "SEO", desc: "Technical audit, fixes, Search Console and priorities list.", ticks: [["digital", 1]] },
      { key: "social", name: "Social media setup", category: "Social media marketing", desc: "Two platforms, content plan and 12 branded posts.", ticks: [["digital", 3]] },
    ],
  },
  {
    id: "plan", label: "Business Plan", phase: 2, tagline: "Know your numbers", impact: ["Due Diligence"],
    desc: "Even without raising money, a business plan forces clarity on revenue, costs, and what success looks like.",
    checks: ["3-year financial model built", "Revenue targets set", "Key risks identified", "Break-even calculated"],
    services: [
      { key: "plan", name: "Investor-ready business plan", category: "Business plans", desc: "Written plan with three-year financial forecast and one round of revisions.", ticks: [["plan", 0], ["plan", 1]] },
      { key: "deck", name: "Pitch deck", category: "Pitch deck", desc: "Investor pitch deck: story, design, editable source file." },
      { key: "mentor", name: "Startup mentor", category: "Startup mentoring", desc: "Expert feedback on your strategy, numbers and go-to-market." },
    ],
  },
  {
    id: "gtm", label: "Go to Market", phase: 3, tagline: "Find your first customers", impact: ["Cash Flow"],
    desc: "Focus on one acquisition channel until it works before expanding. Your first 10 customers teach you more than any research.",
    checks: ["First 3 paying customers", "Pricing confirmed", "One marketing channel working", "Sales process documented"],
    services: [
      { key: "content", name: "Content writing", category: "Content writing", desc: "Four 800-word SEO articles targeting agreed keywords." },
      { key: "social", name: "Social media marketing", category: "Social media marketing", desc: "Two platforms set up and content published for the first month." },
    ],
  },
  {
    id: "hire", label: "Build Your Team", phase: 3, tagline: "Hire and delegate", impact: ["Legal Risk"],
    desc: "Your first hire changes everything. Get the contracts, payroll and HR right from day one to avoid costly mistakes.",
    checks: ["Employment contracts in place", "Payroll running", "Employer liability insurance", "Right-to-work checks done", "Pension auto-enrolment set up"],
    services: [
      { key: "hr", name: "First hire pack", category: "HR & payroll", desc: "Contracts, handbook, payroll and auto-enrolment setup.", ticks: [["hire", 0], ["hire", 1], ["hire", 4]] },
      { key: "office", name: "Office presence", category: "Office presence", desc: "Business address, mail scanning and forwarding for 12 months." },
    ],
  },
  {
    id: "fund", label: "Raise Funding", phase: 3, tagline: "Fuel the next stage", impact: ["Cash Flow"],
    desc: "SEIS and EIS give UK investors up to 70% effective tax relief, making it much easier to raise early-stage capital.",
    checks: ["SEIS/EIS eligibility checked", "Advance assurance received", "Investment deck ready", "Target investors identified"],
    services: [
      { key: "seis", name: "SEIS/EIS advance assurance", category: "SEIS & EIS", desc: "Eligibility check, application and HMRC submission.", ticks: [["fund", 0], ["fund", 1]] },
      { key: "deck", name: "Pitch deck", category: "Pitch deck", desc: "Investor pitch deck written and designed for you.", ticks: [["fund", 2]] },
      { key: "funding", name: "Startup funding intro", category: "Startup funding", desc: "Get investor-ready and introduced to the right platform." },
    ],
  },
  {
    id: "scale", label: "Scale", phase: 4, tagline: "Repeatable, sustainable growth", impact: ["EBITDA Boost", "Due Diligence"],
    desc: "Systems and processes that let the business grow without everything depending on you personally.",
    checks: ["Management accounts monthly", "KPIs tracked", "R&D claims explored", "Processes documented", "Exit strategy considered"],
    services: [
      { key: "software", name: "Software stack setup", category: "Small business software tools", desc: "Email, accounting and CRM set up and connected." },
      { key: "rd", name: "R&D tax claims", category: "Bookkeeping & accounting", quoteOnly: true, desc: "Qualifying development work can generate a tax credit of up to 33%.", ticks: [["scale", 2]] },
    ],
  },
];

export const stageById = (id: string) => STAGES.find((s) => s.id === id);
export const serviceOf = (stageId: string, key: string) => stageById(stageId)?.services.find((s) => s.key === key);

/** The stages this founder sees, in order: sole traders skip Formation; only companies choose where to register. */
export const visibleStages = (c: Choices) => STAGES.filter((s) => !s.showIf || s.showIf(c));

/** Where onboarding starts them. */
export const startStage = (start: StartPoint) => START_POINTS.find((p) => p.id === start)?.stage ?? "idea";

/** The stage to show: the one asked for if it's visible, else the saved one, else the first. */
export function currentStage(c: Choices, wanted: string | null | undefined, saved: string): Stage {
  const vs = visibleStages(c);
  return vs.find((s) => s.id === wanted) ?? vs.find((s) => s.id === saved) ?? vs.find((s) => s.id === "structure") ?? vs[0];
}

export function neighbours(c: Choices, id: string): { prev: Stage | null; next: Stage | null; index: number; total: number } {
  const vs = visibleStages(c);
  const i = vs.findIndex((s) => s.id === id);
  return { prev: i > 0 ? vs[i - 1] : null, next: i >= 0 && i < vs.length - 1 ? vs[i + 1] : null, index: i, total: vs.length };
}

/** Changing structure clears a jurisdiction that no longer applies. */
export function choose(c: Choices, field: keyof Choices, value: string | null): Choices {
  const next: Choices = { ...c, [field]: value };
  if (field === "structure" && !isCompany(next)) next.jurisdiction = null;
  return next;
}

export const isValidChoice = (field: keyof Choices, value: string) =>
  STAGES.some((s) => s.decision?.field === field && s.decision.opts.some((o) => o.id === value));

// ---------- progress and status ----------
export type StageProgress = { checks: number[]; done: boolean };
export type Progress = Record<string, StageProgress>;
export type RequestStatus = "quotes" | "underway" | "completed" | "cancelled";
/** A procurement request raised from a stage's service. */
export type RoadmapLink = { stageId: string; serviceKey: string; requestId: string; title: string; status: RequestStatus };

export type StageStatus = "not_started" | "in_progress" | "done";
export const STATUS_LABEL: Record<StageStatus, string> = { not_started: "Not started", in_progress: "In progress", done: "Done" };

/** Ticked checks: the founder's own, plus those covered by jobs signed off. */
export function effectiveChecks(stage: Stage, progress: Progress, links: RoadmapLink[]): number[] {
  const out = new Set((progress[stage.id]?.checks ?? []).filter((i) => i >= 0 && i < stage.checks.length));
  for (const l of links) {
    if (l.status !== "completed") continue;
    for (const [sid, i] of serviceOf(l.stageId, l.serviceKey)?.ticks ?? []) if (sid === stage.id && i < stage.checks.length) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}

/** Checks ticked only because a job was signed off (shown as "Done by SMB"). */
export function checksFromJobs(stage: Stage, progress: Progress, links: RoadmapLink[]): number[] {
  const own = new Set(progress[stage.id]?.checks ?? []);
  return effectiveChecks(stage, { [stage.id]: { checks: [], done: false } }, links).filter((i) => !own.has(i));
}

export function stageStatus(stage: Stage, progress: Progress, links: RoadmapLink[], c: Choices = {}): StageStatus {
  const p = progress[stage.id];
  const checks = effectiveChecks(stage, progress, links);
  if (p?.done || (stage.checks.length > 0 && checks.length === stage.checks.length && (!stage.decision || c[stage.decision.field]))) return "done";
  const live = links.some((l) => l.stageId === stage.id && l.status !== "cancelled");
  return checks.length || live || (stage.decision && c[stage.decision.field]) ? "in_progress" : "not_started";
}

/** "Exit-ready" (platform-proposal.html): every stage this founder sees is done. */
export const exitReady = (c: Choices, progress: Progress, links: RoadmapLink[]) =>
  visibleStages(c).every((s) => stageStatus(s, progress, links, c) === "done");

/** How far through the journey, for the header. */
export function journeySummary(c: Choices, progress: Progress, links: RoadmapLink[]) {
  const vs = visibleStages(c);
  const st = vs.map((s) => stageStatus(s, progress, links, c));
  return { total: vs.length, done: st.filter((x) => x === "done").length, inProgress: st.filter((x) => x === "in_progress").length };
}

/** Normalise a list of ticked check indices for a stage. */
export const cleanChecks = (stage: Stage, list: number[]) => [...new Set(list.filter((i) => Number.isInteger(i) && i >= 0 && i < stage.checks.length))].sort((a, b) => a - b);

// ---------- recurring obligations (ai-toolkit.html RECURRING) ----------
export type Obligation = {
  id: string;
  label: string;
  freq: "Monthly" | "Quarterly" | "Annual";
  who: "all" | "employer" | "vat" | "limited";
  desc: string;
  category: string;
  deadline: string | null;
  note?: string;
  optional?: boolean;
  quoteOnly?: boolean;
};
export const OBLIGATIONS: Obligation[] = [
  { id: "bookkeeping", label: "Bookkeeping", freq: "Monthly", who: "all", category: "Bookkeeping & accounting", deadline: null, desc: "Keep your records current so VAT returns and year-end accounts are painless." },
  { id: "payroll", label: "Payroll & RTI", freq: "Monthly", who: "employer", category: "HR & payroll", quoteOnly: true, deadline: "On or before each pay day", note: "Required if you have employees", desc: "Pay employees correctly and file Real Time Information with HMRC on or before pay day." },
  { id: "vat", label: "VAT Return", freq: "Quarterly", who: "vat", category: "Bookkeeping & accounting", quoteOnly: true, deadline: "1 month + 7 days after quarter end", note: "Required if VAT registered", desc: "Submit your VAT return and payment within 1 month and 7 days of each quarter end." },
  { id: "accounts", label: "Year-End Accounts", freq: "Annual", who: "limited", category: "Bookkeeping & accounting", deadline: "9 months after year end", desc: "Statutory accounts filed with Companies House and HMRC within 9 months of your year end." },
  { id: "ct600", label: "Corporation Tax Return", freq: "Annual", who: "limited", category: "Bookkeeping & accounting", quoteOnly: true, deadline: "9 months after year end", desc: "File your CT600 and pay Corporation Tax due within 9 months of your year end." },
  { id: "confirmation", label: "Confirmation Statement", freq: "Annual", who: "limited", category: "Legal assistance & contracts", quoteOnly: true, deadline: "Within 14 days of anniversary", desc: "Confirm your company details at Companies House. The filing fee is £34." },
  { id: "selfassess", label: "Self-Assessment", freq: "Annual", who: "all", category: "Bookkeeping & accounting", quoteOnly: true, deadline: "31 January", desc: "Personal tax return for directors and sole traders. Online deadline is 31 January." },
  { id: "p60", label: "P60 for Employees", freq: "Annual", who: "employer", category: "HR & payroll", quoteOnly: true, deadline: "31 May", note: "Required if you have employees", desc: "Issue a P60 to every employee by 31 May each year showing their total pay and tax." },
  { id: "rd", label: "R&D Tax Claims", freq: "Annual", who: "limited", category: "Bookkeeping & accounting", quoteOnly: true, optional: true, deadline: "2 years after year end", desc: "If you develop new products or processes, you may qualify for R&D tax credits worth up to 33% of qualifying costs." },
];

/** The obligations that apply to this founder (prototype rules: staff, VAT, limited company). */
export function obligationsFor(p: Pick<Profile, "employees" | "vat">, c: Choices): Obligation[] {
  return OBLIGATIONS.filter((o) => {
    if (o.who === "employer") return p.employees === "yes";
    if (o.who === "vat") return p.vat === "yes";
    if (o.who === "limited") return isCompany(c);
    return true;
  });
}

// ---------- advice without Claude ----------
/** The fallback for "Get AI advice": the stage's open checks, as steps. */
export function fallbackAdvice(stage: Stage, ticked: number[]): { action: string; detail: string }[] {
  const open = stage.checks.filter((_, i) => !ticked.includes(i));
  const list = (open.length ? open : stage.checks).slice(0, 4);
  return list.map((c) => ({ action: "", detail: c }));
}

/** Every service category used here is a real procurement category. */
export const toolkitCategories = () => [...new Set([...STAGES.flatMap((s) => s.services.map((x) => x.category)), ...OBLIGATIONS.map((o) => o.category)])];
export const allCategoriesKnown = () => toolkitCategories().every((c) => CATEGORIES.includes(c));

/** "Talk to an SMB Advisor" (ai-toolkit.html). PLACEHOLDER link until SMB confirms it: docs/DECISIONS.md P4-5. */
export const ADVISOR_URL = "https://aicallagent.ai";

/** Status pill colours. */
export const STATUS_TONE: Record<StageStatus, "neutral" | "warn" | "good"> = { not_started: "neutral", in_progress: "warn", done: "good" };
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { quotes: "Collecting quotes", underway: "Underway", completed: "Signed off", cancelled: "Cancelled" };
