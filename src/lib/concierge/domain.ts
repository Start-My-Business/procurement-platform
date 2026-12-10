// The AI concierge (docs/reference/concierge.html and concierge-map.html): the conversational
// front door. Pure rules only: the question tree, replaying a conversation from its answers,
// the reports used when Claude isn't available, the task plan, and the upside range.
// The wording follows the prototype.
import { CATEGORIES } from "@/lib/procurement/domain";

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------
export type Stage = "new" | "est";
export type GoalId = "idea" | "launch" | "raise" | "setup" | "grow" | "profit" | "expand" | "risk" | "invest" | "team" | "other";
export type RealGoal = Exclude<GoalId, "other">;
export type Goal = { id: RealGoal; label: string; hint: string };

export const NEW_GOALS: Goal[] = [
  { id: "idea", label: "Turn my idea into a real business", hint: "Check the name, the market and the first steps" },
  { id: "launch", label: "Launch and win my first customers", hint: "Find who to sell to and how to reach them" },
  { id: "raise", label: "Raise money", hint: "See how ready you are for investors" },
  { id: "setup", label: "Set everything up properly", hint: "Company, tax, bank, insurance and the basics" },
];
export const EST_GOALS: Goal[] = [
  { id: "grow", label: "Win more customers and grow revenue", hint: "See where you're losing customers online" },
  { id: "profit", label: "Make more profit and improve cash flow", hint: "Find costs to cut and money to collect" },
  { id: "expand", label: "Expand into another country", hint: "What it takes to set up abroad" },
  { id: "risk", label: "Reduce risk and stay compliant", hint: "Spot gaps before they become problems" },
  { id: "invest", label: "Get investment-ready or prepare to sell", hint: "See how investors and buyers would view you" },
  { id: "team", label: "Build my team", hint: "Hire properly and stay on the right side of the rules" },
];
export const GOALS: Goal[] = [...NEW_GOALS, ...EST_GOALS];
export const goalsFor = (stage: Stage) => (stage === "new" ? NEW_GOALS : EST_GOALS);
export const isGoal = (v: unknown): v is GoalId => v === "other" || GOALS.some((g) => g.id === v);
export const goalLabel = (g: GoalId | null, text?: string | null) =>
  g === "other" || !g ? (text ? `“${text}”` : "Added by you") : GOALS.find((x) => x.id === g)!.label;

// ---------------------------------------------------------------------------
// The plan's categories, and what SMB offers (prototype CATALOGUE). Prices are deliberately left
// out: the prototype marks them "confirm in admin before quoting" (docs/DECISIONS.md P6-4).
// `service` is the procurement service that "Let's fix this" opens.
// ---------------------------------------------------------------------------
export const TASK_CATEGORIES = ["Marketing", "Compliance", "Legal & IP", "Finance", "People & HR", "Funding", "Operations"] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];
export const isTaskCategory = (v: unknown): v is TaskCategory => (TASK_CATEGORIES as readonly unknown[]).includes(v);

/** The startmybusiness.com website, where the free tools and service pages live. */
export const SMB_SITE = "https://www.startmybusiness.com";

export type Offer = { id: string; free?: boolean; cat: TaskCategory; title: string; desc?: string; url: string; goals: RealGoal[]; service?: string };
export const CATALOGUE: Offer[] = [
  { id: "t-launchpad", free: true, cat: "Operations", title: "Map your business model with AI", desc: "Lean canvas, customer segments, pitch, landing page copy and matched investors, communities and perks", url: "/build-startup", goals: ["idea", "launch", "raise"] },
  { id: "t-names", free: true, cat: "Marketing", title: "Generate business name ideas", desc: "AI name suggestions by sector", url: "/tools/business-name-ideas", goals: ["idea"] },
  { id: "t-domain", free: true, cat: "Marketing", title: "Check your domain is available", desc: "Live domain search", url: "/tools/domain-check", goals: ["idea", "launch"] },
  { id: "t-plan", free: true, cat: "Funding", title: "Draft a business plan", desc: "Downloadable business plan template", url: "/tools/business-plan", goals: ["raise", "idea", "invest"] },
  { id: "t-legal", free: true, cat: "Legal & IP", title: "Download legal templates", desc: "Founders agreement, NDA and more", url: "/tools/legal-agreements", goals: ["setup", "risk", "team", "idea"] },
  { id: "t-org", free: true, cat: "People & HR", title: "Build your organisation chart", desc: "Plan roles and reporting lines", url: "/tools/organisational-chart", goals: ["team"] },
  { id: "t-software", free: true, cat: "Operations", title: "Compare small business software", desc: "Software tools with pricing side by side", url: "/tools/software-tools", goals: ["profit", "setup", "team"] },
  { id: "t-seo", free: true, cat: "Marketing", title: "Run a free SEO audit", desc: "Full website audit report", url: "/tools/seo-audit", goals: ["grow", "launch"] },
  { id: "t-investors", free: true, cat: "Funding", title: "Browse the investor directory", desc: "Angels and funds by stage and sector", url: "/investors", goals: ["raise", "invest"] },
  { id: "t-perks", free: true, cat: "Finance", title: "Claim software perks and discounts", desc: "Partner offers that cut costs", url: "/perks", goals: ["profit", "setup", "launch"] },
  { id: "t-events", free: true, cat: "Marketing", title: "Find events to meet customers and investors", desc: "Startup and industry events worldwide", url: "/events", goals: ["launch", "grow", "raise", "expand"] },
  { id: "t-community", free: true, cat: "Operations", title: "Join founder communities", desc: "Peer groups and networks", url: "/community", goals: ["idea", "launch", "team"] },
  { id: "s-form-uk", cat: "Compliance", title: "Form your UK company", desc: "Includes free bank account arrangement", url: "/services/company-formation/united-kingdom", goals: ["idea", "setup"], service: "Company formation" },
  { id: "s-form-intl", cat: "Compliance", title: "Set up a company abroad", desc: "27 countries and every US state", url: "/services/company-formation", goals: ["expand"], service: "Company formation" },
  { id: "s-tm", cat: "Legal & IP", title: "Protect your name with a trademark", desc: "UK, EU, US and 9 more jurisdictions", url: "/services/trade-mark", goals: ["idea", "expand", "risk", "invest"], service: "Trade mark" },
  { id: "s-book", cat: "Finance", title: "Get your bookkeeping and accounts done", desc: "UK, US, Germany, Netherlands, Singapore", url: "/services/bookkeeping-accounting", goals: ["profit", "setup", "expand"], service: "Bookkeeping & accounting" },
  { id: "s-bank", cat: "Finance", title: "Set up the right business bank account", url: "/services/banking-setup-package", goals: ["setup", "idea"], service: "Business banking setup" },
  { id: "s-landing", cat: "Marketing", title: "Launch a landing page that converts", url: "/services/bespoke-landing-page", goals: ["launch", "grow"], service: "Website design & creation" },
  { id: "s-web", cat: "Marketing", title: "Build or rebuild your website", url: "/services/website-development", goals: ["grow", "launch"], service: "Website design & creation" },
  { id: "s-seo", cat: "Marketing", title: "Climb Google rankings", url: "/services/seo-services", goals: ["grow"], service: "SEO" },
  { id: "s-social", cat: "Marketing", title: "Grow your social media following", url: "/services/social-media-marketing", goals: ["grow", "launch"], service: "Social media marketing" },
  { id: "s-content", cat: "Marketing", title: "Get website and blog content written", url: "/services/content-writing", goals: ["grow"], service: "Content writing" },
  { id: "s-ga", cat: "Marketing", title: "See where your visitors come from", desc: "Google Analytics set-up", url: "/services/google-analytics-setup", goals: ["grow"], service: "SEO" },
  { id: "s-logo", cat: "Marketing", title: "Create a logo and brand look", url: "/services/logo-design", goals: ["idea", "launch"], service: "Logo design" },
  { id: "s-video", cat: "Marketing", title: "Explain what you do in a short video", url: "/services/animated-video-creation", goals: ["launch", "grow"], service: "Content writing" },
  { id: "s-plan", cat: "Funding", title: "Get an investor-ready business plan", url: "/services/business-plans", goals: ["raise", "invest"], service: "Business plans" },
  { id: "s-fund", cat: "Funding", title: "Find funding that fits", desc: "Lenders, equity investor shortlist, government grants", url: "/services/startup-business-funding", goals: ["raise", "invest"], service: "Startup funding" },
  { id: "s-patent", cat: "Legal & IP", title: "Find out if your invention can be patented", url: "/services/patent-consultation", goals: ["idea", "risk"], service: "Legal assistance & contracts" },
  { id: "s-mentor", cat: "Operations", title: "Work with an experienced mentor", url: "/services/startup-business-mentor", goals: ["idea", "launch", "raise"], service: "Startup mentoring" },
  { id: "s-cfo", cat: "Finance", title: "Get a part-time finance director", desc: "Fractional CFO", url: "/services/fractional-cfo", goals: ["profit", "invest"], service: "Bookkeeping & accounting" },
  { id: "s-office", cat: "Compliance", title: "Get a business address", url: "/services/office-presence", goals: ["setup", "expand"], service: "Office presence" },
  { id: "s-app", cat: "Operations", title: "Build a custom app or software", url: "/services/custom-app-development", goals: ["launch", "grow"], service: "Software development" },
  { id: "s-tools", cat: "Operations", title: "Set up the right software stack", url: "/services/small-business-software-tools", goals: ["profit", "setup", "team"], service: "Small business software tools" },
];
export const offerById = (id: string | null | undefined) => (id ? CATALOGUE.find((c) => c.id === id) : undefined);
/** The offers worth suggesting for a goal: free tools first, they build trust. */
export const offersFor = (goal: GoalId) =>
  CATALOGUE.filter((c) => goal !== "other" && c.goals.includes(goal)).sort((a, b) => Number(Boolean(b.free)) - Number(Boolean(a.free)));

// Countries (prototype FORM_COUNTRIES, TM_JURIS, BOOK_COUNTRIES).
export const FORM_COUNTRIES = ["Austria", "Belgium", "Bulgaria", "Cyprus", "Czech Republic", "Denmark", "Estonia", "France", "Germany", "Hong Kong", "Hungary", "Ireland", "Italy", "Latvia", "Lithuania", "Luxembourg", "Malta", "Netherlands", "Norway", "Poland", "Portugal", "Romania", "Spain", "Sweden", "UAE", "United Kingdom", "United States"];
const EU = ["Austria", "Belgium", "Bulgaria", "Cyprus", "Czech Republic", "Denmark", "Estonia", "France", "Germany", "Hungary", "Ireland", "Italy", "Latvia", "Lithuania", "Luxembourg", "Malta", "Netherlands", "Poland", "Portugal", "Romania", "Spain", "Sweden"];
const TM_JURIS = ["Australia", "China", "European Union", "France", "Hong Kong", "Macau", "Singapore", "South Korea", "Switzerland", "Taiwan", "United Kingdom", "United States"];
const BOOK_COUNTRIES = ["Germany", "Netherlands", "Singapore", "United Kingdom", "United States"];
export const slugify = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9.]+/g, "-").replace(/(^-|-$)/g, "");
const findIn = (list: string[], text: string) => {
  const lc = text.toLowerCase();
  return list.find((c) => lc.includes(c.toLowerCase())) ?? null;
};
export const formationCountry = (text: string) => findIn(FORM_COUNTRIES, text);

// ---------------------------------------------------------------------------
// The conversation
// ---------------------------------------------------------------------------
/** One answer: the question it answers, the value kept, and what the person saw or typed. */
export type Turn = { q: string; v: string; label: string };
export type Option = { value: string; label: string; hint?: string };
export type Question = {
  id: string;
  options?: Option[];
  /** A text answer is expected (or allowed, alongside the options). */
  placeholder?: string;
  /** A button that answers "none", e.g. "Not yet". */
  skip?: string;
  /** The goal picker shown after a report also offers "Show my plan". */
  afterReport?: boolean;
};
export type Msg =
  | { kind: "bot"; text: string }
  | { kind: "me"; text: string }
  | { kind: "report"; key: string; goal: GoalId }
  | { kind: "link"; href: string; label: string };

export type Answers = {
  stage?: Stage;
  name?: string;
  /** null: they don't have one. */
  site?: string | null;
  /** Follow-up answers, e.g. grow_1, profit_conn. */
  f: Record<string, string>;
  supplier?: "yes" | "no";
};
export type DueReport = { key: string; goal: GoalId; goalText: string | null };
export type Replay = { messages: Msg[]; question: Question | null; answers: Answers; reports: DueReport[]; done: GoalId[] };

type FollowUp = { t: string; placeholder?: string; options?: Option[] };
const o = (value: string, label: string): Option => ({ value, label });
export const FOLLOW_UPS: Record<GoalId, FollowUp[]> = {
  idea: [{ t: "Who do you think your customers will be?", placeholder: "e.g. busy professionals in London" }],
  launch: [{ t: "Who's your ideal customer, and where do they spend their time?", placeholder: "e.g. small cafés, mostly on Instagram" }],
  raise: [{ t: "How much are you hoping to raise, and by when?", placeholder: "e.g. £150k in the next 6 months" }],
  setup: [{ t: "Will you run it on your own or with co-founders?", options: [o("solo", "On my own"), o("co", "With co-founders")] }],
  grow: [
    { t: "How do most customers find you today?", options: [o("wom", "Word of mouth"), o("google", "Google search"), o("social", "Social media"), o("ads", "Paid ads"), o("unsure", "Not sure")] },
    { t: "Roughly what's a typical sale worth?", options: [o("<100", "Under £100"), o("100-1k", "£100 to £1,000"), o("1k-10k", "£1,000 to £10,000"), o(">10k", "Over £10,000")] },
    { t: "And roughly how many people visit your website each month?", options: [o("<500", "Under 500"), o("500-2k", "500 to 2,000"), o("2k-10k", "2,000 to 10,000"), o(">10k", "Over 10,000"), o("unsure", "No idea")] },
  ],
  profit: [{ t: "Do you have an accountant, and are you happy with your numbers?", options: [o("handled", "Yes, it's all handled"), o("help", "Not really, I'd like help")] }],
  expand: [
    { t: "Which country are you thinking about?", placeholder: "e.g. Belgium" },
    { t: "And what will you do there?", options: [o("online", "Sell online"), o("hire", "Hire people"), o("office", "Open an office")] },
  ],
  risk: [{ t: "Is there anything you're already worried about?", options: [o("contracts", "Contracts"), o("gdpr", "Data and GDPR"), o("filings", "Filings and tax"), o("insurance", "Insurance"), o("unsure", "Not sure")] }],
  invest: [
    { t: "Is it investment or a sale you're preparing for?", options: [o("raise", "Raising investment"), o("sell", "Selling the business"), o("undecided", "Not decided yet")] },
    { t: "What's your rough timescale?", options: [o("6m", "Within 6 months"), o("1y", "6 to 12 months"), o("later", "More than a year")] },
  ],
  team: [
    { t: "Which roles are you looking to fill?", placeholder: "e.g. a sales manager and a part-time bookkeeper" },
    { t: "Employed, freelance, or not sure?", options: [o("emp", "Employed"), o("free", "Freelance"), o("unsure", "Not sure")] },
  ],
  other: [],
};

export const GREETING = "Hi, I'm your Start My Business concierge.\nI'll help you start, launch or grow your business. Everything here is free.\n\nFirst, where are you on your journey?";
const STAGE_Q: Question = { id: "stage", placeholder: "Or tell me in your own words", options: [{ value: "new", label: "I'm starting a business", hint: "Or thinking about it" }, { value: "est", label: "My business is already up and running", hint: "Trading today" }] };
const PROFIT_CONN: Option[] = [o("xero", "Connect Xero"), o("qb", "Connect QuickBooks"), o("later", "Not now")];
const SUPPLIER_OPTS: Option[] = [o("yes", "Yes, I'd like to work with SMB clients"), o("no", "No, just us")];

/** Where the health audit's sample Xero and QuickBooks connections live (Phase 3). */
export const CONNECTIONS_HREF = "/health-audit/deepen/connections";
export const supplierHref = (name: string | undefined) => `/join/supplier${name ? `?${new URLSearchParams({ name })}` : ""}`;

/**
 * "Later, only if it fits: do you provide services to other businesses?" Asked once, to an
 * established business, when what they've told us suggests they serve other businesses
 * (an accountant, agency or law firm, for example). Placeholder signals: docs/DECISIONS.md P6-6.
 */
export const SUPPLIER_SIGNALS = /\b(accountan\w*|bookkeep\w*|agency|agencies|consultan\w*|consulting|solicitors?|law firm|lawyers?|legal services|studio|recruit\w*|payroll|it support|web design|seo|marketing services|b2b|for (other )?businesses)\b/i;
export const looksLikeSupplier = (a: Answers, goalTexts: string[] = []) =>
  a.stage === "est" && SUPPLIER_SIGNALS.test([a.name, a.site, ...goalTexts, ...Object.values(a.f)].filter(Boolean).join(" "));

/**
 * Rebuilds the conversation from its answers: the messages so far, the question waiting for
 * an answer, and which reports are due. An answer that doesn't fit the question it claims to
 * answer (a stale or tampered form) ends the replay there.
 */
export function replay(turns: Turn[]): Replay {
  const messages: Msg[] = [];
  const answers: Answers = { f: {} };
  const reports: DueReport[] = [];
  const done: GoalId[] = [];
  const goalTexts: string[] = [];
  let question: Question | null = null;
  let goalText: string | null = null;
  let supplierAsked = false;

  const bot = (text: string) => messages.push({ kind: "bot", text });
  const ask = (text: string, q: Question) => {
    bot(text);
    question = q;
  };
  const name = () => answers.name || "your business";
  const pool = () => goalsFor(answers.stage ?? "new").filter((g) => !done.includes(g.id));
  const goalQuestion = (afterReport: boolean): Question => ({
    id: "goal",
    options: pool().map((g) => ({ value: g.id, label: g.label, hint: g.hint })),
    placeholder: "Pick one, or tell me in your own words",
    afterReport,
  });
  const askNext = () => ask(pool().length ? "What would you like to look at next?" : "That's every goal covered. Tell me anything else you'd like help with, or look at your plan.", goalQuestion(true));

  const analyse = (goal: GoalId, at: number) => {
    bot(answers.site ? `Give me a moment. I'm looking into ${name()} and ${answers.site}.` : `Give me a moment while I put this together for ${name()}.`);
    const key = String(at);
    messages.push({ kind: "report", key, goal });
    reports.push({ key, goal, goalText: goal === "other" ? goalText : null });
    if (goal !== "other" && !done.includes(goal)) done.push(goal);
    if (!supplierAsked && answers.supplier === undefined && looksLikeSupplier(answers, goalTexts)) {
      supplierAsked = true;
      ask("One more thing: do you provide services to other businesses? We're always looking for good suppliers to work with our clients.", { id: "supplier", options: SUPPLIER_OPTS });
      return;
    }
    askNext();
  };

  const followUp = (g: GoalId, i: number, prev: string | null, at: number) => {
    if (g === "profit" && i === 1) {
      if (prev === "handled") return ask("Good to hear. I won't ask for your accounts.\nWhat's your biggest cost at the moment?", { id: "profit:cost", placeholder: "e.g. staff, rent, software, stock" });
      return ask("Happy to help. If you connect Xero or QuickBooks I can look at your real numbers. You can also do it later.", { id: "profit:conn", options: PROFIT_CONN });
    }
    if (g === "expand" && i === 1 && prev !== null) {
      const fc = formationCountry(prev);
      bot(fc ? `Good news: we can set up a company in ${fc} for you, and handle the trademark and local accounts too.` : "That's not one of the countries we form companies in yet, but I can still help you plan the move.");
    }
    const list = FOLLOW_UPS[g];
    while (i < list.length && answers.f[`${g}_${i}`]) i++; // answered last time round
    if (i >= list.length) return analyse(g, at);
    const f = list[i];
    ask(f.t, { id: `f:${g}:${i}`, options: f.options, placeholder: f.placeholder ?? (f.options ? "Or tell me in your own words" : undefined) });
  };

  ask(GREETING, STAGE_Q);
  for (let at = 0; at < turns.length; at++) {
    const t = turns[at];
    const q = question as Question | null;
    if (!q || t.q !== q.id || !fits(q, t.v)) break;
    question = null;
    messages.push({ kind: "me", text: t.label });
    const [kind, g, idx] = t.q.split(":");
    switch (kind) {
      case "stage":
        answers.stage = t.v as Stage;
        if (answers.stage === "new") ask("Exciting. What's your business idea, or the name you have in mind?", { id: "name", placeholder: "e.g. Bloom & Co, a plant subscription box" });
        else ask("Great. What's your company called?", { id: "name", placeholder: "Company name" });
        break;
      case "name":
        answers.name = t.v;
        if (answers.stage === "new") ask("Do you have a website or social page yet?", { id: "site", placeholder: "Website or social link", skip: "Not yet" });
        else ask(`Thanks. And what's the website for ${name()}?`, { id: "site", placeholder: "www.example.co.uk", skip: "We don't have one" });
        break;
      case "site":
        answers.site = t.v === "none" ? null : t.v;
        ask(`What would you most like to achieve${answers.stage === "est" ? ` with ${name()}` : ""}? Pick one to start; we can do the others after.`, goalQuestion(false));
        break;
      case "goal":
        goalText = t.v === "other" ? t.label : null;
        if (goalText) goalTexts.push(goalText);
        followUp(t.v as GoalId, 0, null, at);
        break;
      case "f":
        answers.f[`${g}_${idx}`] = t.v;
        followUp(g as GoalId, Number(idx) + 1, t.v, at);
        break;
      case "profit":
        answers.f[`profit_${g}`] = t.v;
        if (g === "conn" && t.v !== "later") {
          bot(`You can connect ${t.v === "xero" ? "Xero" : "QuickBooks"} from your health audit. Until the live connection is switched on it loads clearly labelled sample figures, so for now I'll work from what you've told me.`);
          messages.push({ kind: "link", href: CONNECTIONS_HREF, label: `Connect ${t.v === "xero" ? "Xero" : "QuickBooks"}` });
        }
        analyse("profit", at);
        break;
      case "supplier":
        answers.supplier = t.v as "yes" | "no";
        if (t.v === "yes") {
          bot("Great. Apply to join our approved panel: we check your documents and insurance, you accept our Supplier Code of Conduct, and then you start receiving matched requests.");
          messages.push({ kind: "link", href: supplierHref(answers.name), label: "Apply to join the panel" });
        } else bot("No problem.");
        askNext();
        break;
    }
  }
  return { messages, question, answers, reports, done };
}

/** Whether a value is a fair answer to a question. */
export function fits(q: Question, v: string): boolean {
  if (!v || v.length > 500) return false;
  if (q.skip && v === "none") return true;
  // Typed answers to the first question are matched to one of its two answers (pickFromText).
  if (q.id === "stage") return Boolean(q.options?.some((x) => x.value === v));
  if (q.id === "goal") return v === "other" || Boolean(q.options?.some((x) => x.value === v));
  // Questions with only options (no text) must be answered with one of them.
  if (q.options && !q.placeholder) return q.options.some((x) => x.value === v);
  return true;
}

/** Typed instead of tapped: the option it matches, if any (prototype pickFromText). */
export function pickFromText(q: Question, text: string): Option | null {
  const lc = text.trim().toLowerCase();
  if (!lc) return null;
  if (q.id === "stage") return /start|new|idea|thinking|launch|not yet/.test(lc) ? q.options![0] : q.options![1];
  if (q.id === "goal") {
    const id = goalFromText(text, (q.options ?? []).map((x) => x.value as RealGoal));
    return id ? q.options!.find((x) => x.value === id)! : null;
  }
  if (q.options) {
    const hit = q.options.find((x) => x.label.toLowerCase() === lc || lc.includes(x.label.toLowerCase()) || x.label.toLowerCase().includes(lc));
    if (hit) return hit;
  }
  return null;
}

const GOAL_WORDS: Record<RealGoal, RegExp> = {
  idea: /\b(idea|name|validat\w*|market research|is it viable)\b/i,
  launch: /\b(launch\w*|first customers?|go to market|get started selling)\b/i,
  raise: /\b(raise|raising|funding|investors?|seis|eis|angel|loan)\b/i,
  setup: /\b(set ?up|register\w*|bank account|company formation|form a company|tax)\b/i,
  grow: /\b(grow\w*|more customers|sales|revenue|leads|marketing|seo|website)\b/i,
  profit: /\b(profit\w*|cash ?flow|costs?|margins?|invoices?|overheads?)\b/i,
  expand: /\b(expand\w*|abroad|overseas|international\w*|export\w*|another country)\b/i,
  risk: /\b(risk\w*|complian\w*|gdpr|insurance|filings?|regulat\w*)\b/i,
  invest: /\b(sell the business|selling|exit|buyers?|valuation|investment[- ]ready|due diligence)\b/i,
  team: /\b(hir\w*|staff|team|recruit\w*|employ\w*|freelancers?)\b/i,
};
/** The first goal in `pool` the words point to, or null. Used when Claude isn't available. */
export function goalFromText(text: string, pool: RealGoal[]): RealGoal | null {
  const lc = text.toLowerCase();
  const byLabel = GOALS.find((g) => pool.includes(g.id) && (g.label.toLowerCase() === lc.trim() || lc.includes(g.label.toLowerCase())));
  if (byLabel) return byLabel.id;
  return pool.find((g) => GOAL_WORDS[g].test(text)) ?? null;
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------
export type TaskDraft = { category: TaskCategory; title: string; quickWin: boolean; ref?: string | null; href?: string | null };
export type ReportBody = {
  intro: string;
  headline: string;
  findings: string[];
  /** Kinds of competitor, never named businesses we can't check (docs/DECISIONS.md P6-3). */
  competitors: { type: string; note: string }[];
  quickFixes: { title: string; why: string }[];
  tasks: TaskDraft[];
};
/** What a Companies House name search found, for a new business's name. */
export type NameCheck = { query: string; sample: boolean; matches: { name: string; number: string; status: string | null }[] };
export type Report = Omit<ReportBody, "tasks"> & {
  goal: GoalId;
  goalText: string | null;
  /** Tasks this report added to the plan. */
  added: number;
  by: "claude" | "template";
  note: string | null;
  nameCheck: NameCheck | null;
  createdAt: string;
};

type Template = { h: string; f: string[]; q: [string, string][]; t: [TaskCategory, string, boolean][] };
const TEMPLATES: Record<GoalId, Template> = {
  idea: { h: "Before spending money, make sure the name is yours and the market is real.", f: ["Check the name is free at Companies House and as a trademark", "Grab the matching domain and social handles", "Size the market before you build"], q: [["Reserve the domain and handles", "Stops someone else taking the name"], ["Choose sole trader or limited company", "Decides tax and personal risk"]], t: [["Compliance", "Form the company", false], ["Compliance", "Open a business bank account", true], ["Legal & IP", "Search and file a UK trademark", false], ["Marketing", "Reserve domain and social handles", true], ["Finance", "Check whether VAT applies", false], ["Legal & IP", "Website terms and privacy policy", false]] },
  launch: { h: "Your first customers come from being easy to find and easy to say yes to.", f: ["A clear one-page site converts better than a big unfinished one", "A Google Business Profile is free and drives local enquiries", "An email list from day one gives you a channel you own"], q: [["Set up a Google Business Profile", "Free visibility in local search"], ["Add one clear call to action", "Turns visitors into enquiries"], ["Start an email list", "A channel you own"]], t: [["Marketing", "Logo and brand kit", false], ["Marketing", "One-page website with a clear call to action", true], ["Marketing", "Google Business Profile", true], ["Marketing", "List of the first 100 target customers", false], ["Marketing", "Social launch plan", false]] },
  raise: { h: "Investors look for a clear story, a tidy cap table and tax reliefs they can use.", f: ["SEIS and EIS make early rounds far easier to fill", "A simple financial model beats a long business plan", "A clean cap table avoids delays at due diligence"], q: [["Check SEIS eligibility", "Can make your round much more attractive"], ["Set up a cap table", "Investors ask for it first"]], t: [["Funding", "SEIS advance assurance", true], ["Funding", "Pitch deck", false], ["Funding", "Financial model", false], ["Funding", "Matched investor list", false], ["Legal & IP", "Shareholder agreement", false]] },
  setup: { h: "A few basics done now save a lot of fixing later.", f: ["Company, tax and bank set-up can be done in days", "Insurance and data protection are often missed", "An accountant from day one prevents costly mistakes"], q: [["Register with the ICO", "Required if you hold customer data"], ["Book a call with an accountant", "Gets tax right from the start"]], t: [["Compliance", "Form the company", false], ["Compliance", "Registered office address", true], ["Compliance", "Register for VAT and PAYE if needed", false], ["Compliance", "Business insurance", false], ["Compliance", "ICO registration", true], ["Finance", "Appoint an accountant", false]] },
  grow: { h: "Most businesses lose enquiries online before anyone talks to them.", f: ["Slow or unclear websites lose a large share of visitors", "Reviews and a complete Google profile drive local trust", "Past customers are the cheapest source of new sales"], q: [["Fix page speed and mobile", "Fewer visitors leave"], ["Clear call to action on every page", "More enquiries"], ["Ask happy customers for reviews", "More trust in search"], ["Fix page titles and descriptions", "Better search ranking"]], t: [["Marketing", "Email campaign to past customers", true], ["Marketing", "Build a customer database", false], ["Marketing", "Social posting plan", false], ["Marketing", "SEO content plan", false], ["Marketing", "Claim and complete Google profile", true]] },
  profit: { h: "Quick wins usually sit in unpaid invoices, unused subscriptions and auto-renewals.", f: ["Overdue invoices are cash you've already earned", "Duplicate software is common in growing teams", "Auto-renewing contracts are rarely renegotiated"], q: [["Chase overdue invoices", "Immediate cash"], ["Cancel duplicate software", "Cuts costs this month"], ["Renegotiate auto-renewals", "Better terms with no effort"]], t: [["Finance", "Cash flow forecast", false], ["Finance", "Credit control process", true], ["Finance", "Review the VAT scheme", false], ["Finance", "Check for R&D tax credits", false], ["Operations", "Review software subscriptions", true]] },
  expand: { h: "The right structure abroad depends on whether you sell, hire or set up an office.", f: ["Selling online may only need VAT registration", "Hiring usually needs a local entity or employer service", "Your name needs protecting in the new market"], q: [["Check local VAT rules", "Avoids penalties on day one"], ["File an EU trademark", "Protects your name abroad"]], t: [["Compliance", "Local company formation", false], ["Compliance", "VAT and One-Stop Shop registration", false], ["Legal & IP", "EU trademark", true], ["Legal & IP", "Local lawyer for contracts", false], ["Marketing", "Local-language website", false]] },
  risk: { h: "Small gaps in filings, policies and contracts are the most common risks.", f: ["Missing privacy and cookie policies are easy to fix", "Email without DMARC can be spoofed", "Supplier contracts without NDAs leave you exposed"], q: [["Add cookie banner and privacy policy", "Quick compliance win"], ["Set up DMARC", "Stops spoofing of your email"], ["File the confirmation statement", "Avoids penalties"]], t: [["Compliance", "Filing calendar", true], ["Compliance", "GDPR basics", false], ["Compliance", "Insurance review", false], ["Legal & IP", "NDAs with suppliers", false], ["Legal & IP", "IP assignment from contractors", false]] },
  invest: { h: "Investors and buyers pay more for clean numbers, strong contracts and clear ownership.", f: ["Reliance on a few customers lowers value", "Contracts with change-of-control clauses matter", "IP should sit in the company, not with contractors"], q: [["Gather key contracts in one place", "Speeds up due diligence"], ["Tidy the cap table", "Removes early objections"]], t: [["Funding", "Data room", false], ["Funding", "Clean cap table", true], ["Funding", "Due diligence pack", false], ["Legal & IP", "IP ownership check", false], ["Finance", "Normalised profit summary", false]] },
  team: { h: "Hiring right means the right contract, payroll and checks from day one.", f: ["Employment status affects tax and rights", "Workplace pension duties start with your first employee", "Right-to-work checks are mandatory"], q: [["Use a standard employment contract", "Protects both sides"], ["Set up payroll", "Pays people correctly"]], t: [["People & HR", "Payroll", false], ["People & HR", "Employment contracts", true], ["People & HR", "Workplace pension", false], ["People & HR", "Right-to-work checks", true]] },
  other: { h: "Here are a few good places to start.", f: ["Get the basics right first", "Make it easy for customers to find you"], q: [["Pick one goal and start", "Momentum matters"]], t: [["Operations", "Write down your top 3 goals", true]] },
};

/** The report without Claude: the prototype's own per-goal report, plus the matching offers. */
export function templateReport(goal: GoalId): ReportBody {
  const T = TEMPLATES[goal];
  const extra: TaskDraft[] = offersFor(goal).slice(0, 3).map((c) => ({ category: c.cat, title: c.title, quickWin: Boolean(c.free), ref: c.id }));
  return {
    intro: "Here's a first look, based on what you've told me.",
    headline: T.h,
    findings: [...T.f],
    competitors: [],
    quickFixes: T.q.map(([title, why]) => ({ title, why })),
    tasks: [...T.t.map(([category, title, quickWin]) => ({ category, title, quickWin })), ...extra],
  };
}

/** Expanding abroad: the formation, trademark and accounts tasks for the country they named (prototype countryTasks). */
export function countryTasks(countryText: string | undefined): { tasks: TaskDraft[]; replaces: string[] } {
  if (!countryText) return { tasks: [], replaces: [] };
  const fc = findIn(FORM_COUNTRIES, countryText);
  const tm = findIn(TM_JURIS, countryText) ?? (fc && EU.includes(fc) ? "European Union" : null);
  const bk = findIn(BOOK_COUNTRIES, countryText);
  const tasks: TaskDraft[] = [];
  const replaces: string[] = [];
  if (fc) {
    tasks.push({ category: "Compliance", title: `${fc} company formation`, quickWin: false, href: `/services/company-formation/${slugify(fc)}` });
    replaces.push("local company formation", "set up a company abroad");
  }
  if (tm) {
    tasks.push({ category: "Legal & IP", title: `${tm} trademark`, quickWin: false, href: `/services/trade-mark/${slugify(tm)}` });
    replaces.push("eu trademark", "protect your name with a trademark");
  }
  if (bk) {
    tasks.push({ category: "Finance", title: `Bookkeeping and accounts in ${bk}`, quickWin: false, href: `/services/bookkeeping-accounting/${slugify(bk)}` });
    replaces.push("local accountant");
  }
  return { tasks, replaces };
}

/** A new business's name, from "Bloom & Co, a plant subscription box". Null if it reads like a description. */
export function nameToCheck(text: string | undefined): string | null {
  if (!text) return null;
  const first = text.split(/[,:;(–—]| - | \b(?:a|an|which|that|selling|for)\b /i)[0].trim().replace(/["“”]/g, "");
  if (first.length < 2 || first.length > 60 || first.split(/\s+/).length > 5) return null;
  return first;
}

// ---------------------------------------------------------------------------
// The plan (tasks)
// ---------------------------------------------------------------------------
export type Task = {
  id: string;
  category: TaskCategory;
  title: string;
  quick: boolean;
  done: boolean;
  star: boolean;
  /** The goal it came from; null when they added it themselves. */
  goal: GoalId | null;
  /** An offer from CATALOGUE. */
  ref: string | null;
  /** A page on the SMB website, e.g. a country's formation page. */
  href: string | null;
  /** The request raised with "Let's fix this". */
  requestId: string | null;
  createdAt: string;
};
export const MAX_TASKS = 150;
export const MAX_TURNS = 200;

/** Adds tasks, skipping any already on the plan (same title) and any over the limit. */
export function addTasks(existing: Task[], drafts: TaskDraft[], goal: GoalId | null, newId: () => string, now: string): { tasks: Task[]; added: number } {
  const tasks = [...existing];
  let added = 0;
  for (const d of drafts) {
    const title = d.title.trim().slice(0, 140);
    if (!title || tasks.length >= MAX_TASKS || tasks.some((t) => t.title.toLowerCase() === title.toLowerCase())) continue;
    const ref = offerById(d.ref)?.id ?? null;
    tasks.push({ id: newId(), category: isTaskCategory(d.category) ? d.category : "Operations", title, quick: Boolean(d.quickWin), done: false, star: false, goal, ref, href: d.href ?? null, requestId: null, createdAt: now });
    added++;
  }
  return { tasks, added };
}

/** Adds the country tasks for expanding abroad, replacing the generic ones they make redundant. */
export function addCountryTasks(existing: Task[], countryText: string | undefined, newId: () => string, now: string) {
  const { tasks: drafts, replaces } = countryTasks(countryText);
  const kept = existing.filter((t) => !(t.goal === "expand" && !t.done && !t.requestId && replaces.includes(t.title.toLowerCase())));
  return addTasks(kept, drafts, "expand", newId, now);
}

export type PlanView = "all" | "quick" | "star" | "done" | TaskCategory;
export function viewTasks(tasks: Task[], view: PlanView): Task[] {
  const open = tasks.filter((t) => !t.done);
  const list = view === "all" ? open : view === "quick" ? open.filter((t) => t.quick) : view === "star" ? open.filter((t) => t.star) : view === "done" ? tasks.filter((t) => t.done) : open.filter((t) => t.category === view);
  // Starred first, then quick wins, then in the order they were added.
  return [...list].sort((a, b) => Number(b.star) - Number(a.star) || Number(b.quick) - Number(a.quick));
}
export const planCounts = (tasks: Task[]) => {
  const open = tasks.filter((t) => !t.done);
  return {
    all: open.length,
    quick: open.filter((t) => t.quick).length,
    star: open.filter((t) => t.star).length,
    done: tasks.length - open.length,
    byCategory: Object.fromEntries(TASK_CATEGORIES.map((c) => [c, open.filter((t) => t.category === c).length])) as Record<TaskCategory, number>,
  };
};

const SERVICE_WORDS: [RegExp, string][] = [
  [/trade ?mark/i, "Trade mark"],
  [/formation|form (the|your) company|set up a company/i, "Company formation"],
  [/bank account/i, "Business banking setup"],
  [/landing page|website/i, "Website design & creation"],
  [/logo|brand/i, "Logo design"],
  [/\bseo\b|google|search/i, "SEO"],
  [/social/i, "Social media marketing"],
  [/content|blog|email campaign/i, "Content writing"],
  [/pitch deck/i, "Pitch deck"],
  [/business plan|financial model|forecast/i, "Business plans"],
  [/\bseis\b|\beis\b/i, "SEIS & EIS"],
  [/investor|funding/i, "Startup funding"],
  [/payroll|pension|employment|right-to-work|hiring|recruit/i, "HR & payroll"],
  [/insurance/i, "Insurance"],
  [/registered office|business address/i, "Office presence"],
  [/software|subscriptions/i, "Small business software tools"],
  [/mentor/i, "Startup mentoring"],
  [/bookkeeping|accounts|accountant|vat|credit control|tax|profit summary|cash/i, "Bookkeeping & accounting"],
  [/contract|nda|agreement|terms|privacy|gdpr|legal|lawyer|\bip\b|cap table|data room|due diligence|ico/i, "Legal assistance & contracts"],
];

/**
 * The procurement service "Let's fix this" asks for. Null for a free tool (they're pointed to
 * the tool instead). Anything else SMB can still take on as "Something else".
 */
export function serviceFor(task: Pick<Task, "ref" | "title">): string | null {
  const offer = offerById(task.ref);
  if (offer?.free) return null;
  if (offer?.service) return offer.service;
  return SERVICE_WORDS.find(([re]) => re.test(task.title))?.[1] ?? "Something else";
}
export const isService = (s: string) => CATEGORIES.includes(s);

// ---------------------------------------------------------------------------
// The audit findings that matter for a goal, and the upside range for "grow"
// ---------------------------------------------------------------------------
type AuditFinding = { title: string; detail: string; pillar: string; severity: "high" | "medium" | "low"; status: string; sample?: boolean };
const GOAL_PILLARS: Partial<Record<GoalId, string[]>> = {
  grow: ["digital"],
  launch: ["digital"],
  profit: ["spend", "financial"],
  expand: ["compliance", "governance"],
  risk: ["compliance", "governance", "contracts", "techops"],
  invest: ["exit", "financial", "governance", "contracts"],
  team: ["governance", "compliance"],
};
const SEV = { high: 0, medium: 1, low: 2 } as const;
/** Open findings from the health audit that bear on this goal, most serious first. */
export function auditFindingsFor<T extends AuditFinding>(goal: GoalId, findings: T[], n = 5): T[] {
  const pillars = GOAL_PILLARS[goal];
  return findings
    .filter((f) => f.status === "open" && (goal === "other" || pillars?.includes(f.pillar)))
    .sort((a, b) => SEV[a.severity] - SEV[b.severity])
    .slice(0, n);
}

/**
 * Placeholders for the upside range (docs/DECISIONS.md P6-5): what share of visitors become
 * customers, and how much more business fixing each open website finding might bring, by
 * severity. Shown with the working every time.
 */
export const UPSIDE = {
  conversion: 0.02,
  lift: { high: [0.05, 0.12], medium: [0.02, 0.05], low: [0.01, 0.02] } as Record<"high" | "medium" | "low", [number, number]>,
  cap: [0.3, 0.5] as [number, number],
};
const VISITORS: Record<string, [number, number]> = { "<500": [200, 500], "500-2k": [500, 2000], "2k-10k": [2000, 10000], ">10k": [10000, 20000] };
const TYPICAL_SALE: Record<string, [number, number]> = { "<100": [30, 80], "100-1k": [150, 600], "1k-10k": [1500, 5000], ">10k": [10000, 25000] };

export type Upside = { low: number; high: number; basis: string };
/**
 * "Revenue left on the table" for growing, as a yearly range (prototype healthOpp): their visitors
 * and typical sale (their answers), times the share who buy, times the lift from fixing the
 * website findings the audit actually found. Null if any of those is missing.
 */
export function growthUpside(answers: Answers, findings: AuditFinding[]): Upside | null {
  const v = VISITORS[answers.f.grow_2];
  const a = TYPICAL_SALE[answers.f.grow_1];
  const site = findings.filter((f) => f.status === "open" && f.pillar === "digital" && !f.sample);
  if (!v || !a || !site.length) return null;
  let lo = 0;
  let hi = 0;
  for (const f of site) {
    lo += UPSIDE.lift[f.severity][0];
    hi += UPSIDE.lift[f.severity][1];
  }
  lo = Math.min(lo, UPSIDE.cap[0]);
  hi = Math.min(hi, UPSIDE.cap[1]);
  const visitors = Math.round(Math.sqrt(v[0] * v[1]) / 50) * 50;
  const sale = Math.round(Math.sqrt(a[0] * a[1]) / 10) * 10;
  const year = (l: number) => Math.round((visitors * 12 * UPSIDE.conversion * sale * l) / 50) * 50;
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return {
    low: year(lo),
    high: year(hi),
    basis: `Around ${visitors.toLocaleString("en-GB")} visitors a month, ${pct(UPSIDE.conversion)} becoming customers, a typical sale of about £${sale.toLocaleString("en-GB")}, and ${pct(lo)} to ${pct(hi)} more customers from fixing the ${site.length} website ${site.length === 1 ? "issue" : "issues"} your audit found.`,
  };
}
