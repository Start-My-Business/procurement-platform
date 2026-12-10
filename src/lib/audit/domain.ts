// Business Health Audit rules (docs/reference/health-audit.html). Pure functions: no database,
// network or UI. Every check here is worked out from real data (Companies House, the company's
// own website, figures the owner has confirmed, contracts they've reviewed). Nothing is guessed:
// a pillar with no data isn't scored (docs/DECISIONS.md P3-1, P3-3).
import { daysBetween, formatDate, gbp } from "@/lib/procurement/domain";
import { SEO_LABEL, type SeoIssue, type SeoKind, type SeoReport } from "./seo";

// ---------- pillars ----------
export type PillarId = "governance" | "spend" | "contracts" | "compliance" | "digital" | "techops" | "financial" | "exit";

export const PILLARS: { id: PillarId; label: string; short: string; desc: string; unlock: string }[] = [
  { id: "governance", label: "Companies House & Governance", short: "Governance", desc: "Filing status, director records, registered charges, statutory obligations", unlock: "Look up your company at Companies House" },
  { id: "spend", label: "Spend Efficiency", short: "Spend", desc: "Duplicate subscriptions, above-market rates, zombie spend, payment terms", unlock: "Connect Xero, QuickBooks or your bank" },
  { id: "contracts", label: "Contract & Legal Resilience", short: "Contracts", desc: "Missing NDAs, auto-renewing traps, change-of-control clauses, IP gaps", unlock: "Upload your contracts" },
  { id: "compliance", label: "Compliance & Risk", short: "Compliance", desc: "GDPR/DPAs, vendor insurance, tax documentation, data privacy", unlock: "Add your website address" },
  { id: "digital", label: "Digital Presence", short: "Digital", desc: "SEO, website health, online reviews, social media footprint", unlock: "Add your website address" },
  { id: "techops", label: "Tech Stack & Operations", short: "Tech", desc: "Security records, lead capture, CMS currency, booking friction, hiring bottlenecks", unlock: "Add your website address" },
  { id: "financial", label: "Financial Signals", short: "Financial", desc: "Balance sheet trend, SEIS/EIS eligibility, share allotments, net asset trajectory", unlock: "Upload your accounts or connect Xero" },
  { id: "exit", label: "Exit & M&A Readiness", short: "Exit", desc: "Due diligence readiness, IP portfolio, customer concentration, EBITDA quality", unlock: "Upload your accounts and contracts" },
];
export const pillarLabel = (id: PillarId) => PILLARS.find((p) => p.id === id)!.label;

// ---------- checks and findings ----------
export type CheckStatus = "green" | "amber" | "red";
export type Severity = "high" | "medium" | "low";
export type FindingType = "savings" | "risk" | "compliance" | "growth";
export const TIMELINES = ["Now", "30 days", "60 days", "90 days", "6 months"] as const;
export type Timeline = (typeof TIMELINES)[number];
export type FindingSource = "public" | "accounts" | "contracts" | "connection";

/** What to do about a check that isn't green. */
export type FindingDraft = {
  ruleId: string;
  pillar: PillarId;
  title: string;
  detail: string;
  severity: Severity;
  type: FindingType;
  action: string;
  timeline: Timeline;
  /** The procurement service that fixes it (one of CATEGORIES), if SMB can help. */
  category: string | null;
  /** A documented £ amount (e.g. a statutory penalty). Never an estimate. */
  value: string | null;
  source: FindingSource;
  /** Worked out from sample data, not the business's own. */
  sample?: boolean;
};

export type Check = {
  id: string;
  pillar: PillarId;
  label: string;
  status: CheckStatus;
  detail: string;
  /** Worked out from sample data (demo mode, or no Companies House key). */
  sample?: boolean;
  finding?: FindingDraft;
};

type F = Omit<FindingDraft, "ruleId" | "pillar" | "source">;
const check = (id: string, pillar: PillarId, label: string, status: CheckStatus, detail: string, source: FindingSource, f?: F, sample?: boolean): Check => ({
  id,
  pillar,
  label,
  status,
  detail,
  ...(sample && { sample }),
  ...(f && status !== "green" && { finding: { ...f, ruleId: id, pillar, source, ...(sample && { sample }) } }),
});

// ---------- Companies House ----------
export type CompanyRecord = {
  /** Where the details came from. "manual": typed in (no live registry for that country). */
  source: "companies_house" | "sample" | "manual";
  name: string;
  number: string | null;
  jurisdiction: string;
  type: string | null;
  status: string | null;
  incorporated: string | null;
  address: string | null;
  sicCodes: string[];
  directors: string[];
  pscCount: number | null;
  accounts: { lastMadeUpTo: string | null; nextDue: string | null; overdue: boolean; type: string | null } | null;
  confirmation: { lastMadeUpTo: string | null; nextDue: string | null; overdue: boolean } | null;
  outstandingCharges: number | null;
  insolvencyHistory: boolean | null;
  /** Date of the latest SH01 (share allotment) in the last 24 months, if any. */
  lastShareAllotment: string | null;
};

export const JURISDICTIONS = ["UK (Companies House)", "Ireland (CRO)", "USA (Delaware)", "Other"] as const;
export type Jurisdiction = (typeof JURISDICTIONS)[number];
export const isLiveJurisdiction = (j: string) => j === JURISDICTIONS[0];

/** UK company numbers: 8 characters, digits or a 2-letter prefix (SC, NI, OC…) and 6 digits. */
export function normaliseCompanyNumber(raw: string): string | null {
  const v = raw.replace(/\s+/g, "").toUpperCase();
  if (/^\d{1,8}$/.test(v)) return v.padStart(8, "0");
  if (/^[A-Z]{2}\d{6}$/.test(v)) return v;
  return null;
}

/** Late filing penalties for a private company (Companies House, gov.uk). */
export const LATE_FILING_PENALTY = "£150 to £1,500 (doubled if late two years running)";

/** "Heads up" items for the confirm screen (prototype renderFound). */
export function headsUp(c: CompanyRecord, today: string): string[] {
  const out: string[] = [];
  const due = (d: string | null | undefined) => (d ? daysBetween(today, d) : null);
  const acc = due(c.accounts?.nextDue);
  const conf = due(c.confirmation?.nextDue);
  if (c.accounts?.overdue) out.push("Annual accounts are overdue");
  else if (acc != null && acc < 30) out.push(`Annual accounts due in ${acc} day${acc === 1 ? "" : "s"}`);
  if (c.confirmation?.overdue) out.push("Confirmation statement is overdue");
  else if (conf != null && conf < 30) out.push(`Confirmation statement due in ${conf} day${conf === 1 ? "" : "s"}`);
  if (c.outstandingCharges) out.push(`${c.outstandingCharges} registered charge${c.outstandingCharges > 1 ? "s" : ""} at Companies House`);
  return out;
}

export function companyChecks(c: CompanyRecord, today: string): Check[] {
  if (c.source === "manual") return [];
  const s = c.source === "sample";
  const out: Check[] = [];
  const active = (c.status ?? "").toLowerCase() === "active";
  out.push(
    check("ch_status", "governance", "Company status", active ? "green" : "red", active ? "Active at Companies House." : `Listed as “${c.status ?? "unknown"}” at Companies House.`, "public", {
      title: "Company isn’t listed as active",
      detail: `Companies House lists the company as “${c.status ?? "unknown"}”. Customers, lenders and suppliers check this.`,
      severity: "high", type: "risk", action: "Speak to an accountant or solicitor about the company’s status.", timeline: "Now", category: "Legal assistance & contracts", value: null,
    }, s)
  );

  if (c.accounts) {
    const d = c.accounts.nextDue ? daysBetween(today, c.accounts.nextDue) : null;
    const st: CheckStatus = c.accounts.overdue || (d != null && d < 0) ? "red" : d != null && d <= 60 ? "amber" : "green";
    const last = c.accounts.lastMadeUpTo ? `Last made up to ${formatDate(c.accounts.lastMadeUpTo)}. ` : "No accounts filed yet. ";
    out.push(
      check("ch_accounts", "governance", "Annual accounts", st, `${last}${c.accounts.nextDue ? `Next due ${formatDate(c.accounts.nextDue)}.` : ""}`, "public", {
        title: st === "red" ? "Annual accounts are overdue" : `Annual accounts due in ${d} days`,
        detail: `Your next accounts are due ${c.accounts.nextDue ? formatDate(c.accounts.nextDue) : "now"}. Companies House charges an automatic penalty for late accounts, from £150 up to £1,500 for a private company.`,
        severity: st === "red" ? "high" : "medium", type: "compliance", action: "Get an accountant to prepare and file your accounts before the deadline.",
        timeline: "Now", category: "Bookkeeping & accounting", value: `Avoids ${LATE_FILING_PENALTY} in penalties`,
      }, s)
    );
  }

  if (c.confirmation) {
    const d = c.confirmation.nextDue ? daysBetween(today, c.confirmation.nextDue) : null;
    const st: CheckStatus = c.confirmation.overdue || (d != null && d < 0) ? "red" : d != null && d <= 30 ? "amber" : "green";
    out.push(
      check("ch_confirmation", "governance", "Confirmation statement", st, `${c.confirmation.lastMadeUpTo ? `Last made up to ${formatDate(c.confirmation.lastMadeUpTo)}. ` : ""}${c.confirmation.nextDue ? `Next due ${formatDate(c.confirmation.nextDue)}.` : ""}`, "public", {
        title: st === "red" ? "Confirmation statement is overdue" : `Confirmation statement due in ${d} days`,
        detail: "Every company must file a confirmation statement at least once a year. Not filing it is an offence, and Companies House can strike the company off the register.",
        severity: st === "red" ? "high" : "medium", type: "compliance", action: "File the confirmation statement at Companies House (the filing fee is set by Companies House).",
        timeline: "Now", category: "Bookkeeping & accounting", value: null,
      }, s)
    );
  }

  const directors = c.directors.length;
  out.push(
    check("ch_directors", "governance", "Directors", directors ? "green" : "red", directors ? `${directors} active director${directors > 1 ? "s" : ""}: ${c.directors.join(", ")}.` : "No active directors listed.", "public", {
      title: "No active directors listed", detail: "A private company must have at least one director. Companies House lists none for this company.",
      severity: "high", type: "compliance", action: "Appoint a director and file the appointment at Companies House.", timeline: "Now", category: "Company formation", value: null,
    }, s)
  );

  if (c.pscCount != null) {
    out.push(
      check("ch_psc", "governance", "People with significant control", c.pscCount > 0 ? "green" : "amber", c.pscCount > 0 ? `${c.pscCount} listed.` : "None listed at Companies House.", "public", {
        title: "No people with significant control listed", detail: "Companies must keep a register of people with significant control and tell Companies House, or file a statement saying there are none.",
        severity: "medium", type: "compliance", action: "Check the PSC register is up to date and filed.", timeline: "30 days", category: "Legal assistance & contracts", value: null,
      }, s)
    );
  }

  if (c.outstandingCharges != null) {
    out.push(
      check("ch_charges", "governance", "Registered charges", c.outstandingCharges ? "amber" : "green", c.outstandingCharges ? `${c.outstandingCharges} outstanding charge${c.outstandingCharges > 1 ? "s" : ""} (secured lending) registered.` : "No outstanding charges.", "public", {
        title: `${c.outstandingCharges} outstanding charge${c.outstandingCharges === 1 ? "" : "s"} registered`,
        detail: "A charge is security given to a lender. Make sure satisfied charges have been removed at Companies House, as buyers and lenders will ask.",
        severity: "low", type: "risk", action: "Check each charge is still current and file a satisfaction for any that are paid off.", timeline: "90 days", category: "Bookkeeping & accounting", value: null,
      }, s)
    );
  }

  if (c.insolvencyHistory) {
    out.push(
      check("ch_insolvency", "governance", "Insolvency history", "red", "Companies House shows insolvency history for this company.", "public", {
        title: "Insolvency history on record", detail: "Companies House shows insolvency history. Lenders and larger customers will see this in credit checks.",
        severity: "high", type: "risk", action: "Talk to an accountant about the company’s position and how to explain it to lenders.", timeline: "30 days", category: "Bookkeeping & accounting", value: null,
      }, s)
    );
  }

  if (c.incorporated) {
    const years = daysBetween(c.incorporated, today) / 365.25;
    // SEIS: the company's trade must be under 3 years old (HMRC). Shown as a signal only.
    const young = years < 3;
    out.push(
      check("ch_seis", "financial", "SEIS/EIS signal", young ? "amber" : "green",
        young ? `Incorporated ${formatDate(c.incorporated)}: young enough that SEIS may apply.` : `Incorporated ${formatDate(c.incorporated)}.`, "public", {
          title: "SEIS may be open to you", detail: "Companies trading for under 3 years may qualify for SEIS, which gives investors tax relief. HMRC decides; an advance assurance application tells you before you raise.",
          severity: "low", type: "growth", action: "Check eligibility and apply for SEIS/EIS advance assurance if you plan to raise investment.", timeline: "90 days", category: "SEIS & EIS", value: null,
        }, s)
    );
  }
  return out;
}

// ---------- the company's website ----------
export type HtmlFacts = {
  title: string | null;
  metaDescription: boolean;
  viewport: boolean;
  structuredData: boolean;
  privacyLink: boolean;
  /** The consent tool found, e.g. "Cookiebot", or "banner" for a generic one. */
  cookieBanner: string | null;
  trackers: string[];
  companyNumberShown: boolean;
  registeredOfficeShown: boolean;
  form: boolean;
  chatOrBooking: string | null;
};

export type WebsiteResult = {
  url: string;
  /** Why the site couldn't be checked (unreachable, refused address, not HTML…). */
  error: string | null;
  https: boolean;
  certDaysLeft: number | null;
  hsts: boolean;
  html: HtmlFacts | null;
  dns: { mx: boolean; spf: string | null; dmarc: string | null } | null;
  /** The SEO crawl (older audits don't have one). */
  seo?: SeoReport | null;
};

export function websiteChecks(w: WebsiteResult, company: Pick<CompanyRecord, "number" | "source">): Check[] {
  const out: Check[] = [];
  const host = (() => { try { return new URL(w.url).hostname; } catch { return w.url; } })();

  if (w.dns) {
    out.push(
      check("web_spf", "techops", "SPF email record", w.dns.spf ? "green" : "red", w.dns.spf ? `Found: ${w.dns.spf.slice(0, 80)}` : `No SPF record for ${host}.`, "public", {
        title: "No SPF email record", detail: `${host} has no SPF record, so other people can send email that looks like it comes from you. It also hurts whether your emails reach inboxes.`,
        severity: "high", type: "risk", action: "Add an SPF record (and DMARC) to your domain’s DNS.", timeline: "Now", category: "IT & cyber", value: null,
      })
    );
    const dm = w.dns.dmarc;
    const policy = dm?.match(/\bp\s*=\s*(\w+)/i)?.[1]?.toLowerCase() ?? null;
    const dst: CheckStatus = !dm ? "red" : policy === "none" ? "amber" : "green";
    out.push(
      check("web_dmarc", "techops", "DMARC email security", dst, !dm ? `No DMARC record for ${host}.` : `Found, policy “${policy ?? "not set"}”.`, "public", {
        title: dm ? "DMARC set to monitor only" : "No DMARC email security record",
        detail: dm ? "Your DMARC policy is “none”, so spoofed emails are reported but still delivered." : `${host} has no DMARC record. Anyone can send emails that appear to come from your domain, which enables phishing against your customers.`,
        severity: dm ? "medium" : "high", type: "risk", action: dm ? "Move DMARC to “quarantine” once reports show your own email passes." : "Add DMARC and SPF records to your DNS.", timeline: "Now", category: "IT & cyber", value: null,
      })
    );
    out.push(check("web_mx", "techops", "Email on your domain", w.dns.mx ? "green" : "amber", w.dns.mx ? `${host} receives email.` : `${host} has no mail server (MX) records.`, "public"));
  }

  if (w.error) {
    out.push(
      check("web_reachable", "digital", "Website", "red", w.error, "public", {
        title: "Website didn’t load", detail: `We couldn’t load ${w.url}: ${w.error}`,
        severity: "high", type: "growth", action: "Check the website is online and the address is right.", timeline: "Now", category: "Website design & creation", value: null,
      })
    );
    return out;
  }

  out.push(
    check("web_https", "techops", "HTTPS / SSL certificate",
      !w.https ? "red" : w.certDaysLeft != null && w.certDaysLeft < 0 ? "red" : w.certDaysLeft != null && w.certDaysLeft <= 30 ? "amber" : "green",
      !w.https ? "The site doesn’t load over HTTPS." : w.certDaysLeft == null ? "Loads over HTTPS." : w.certDaysLeft < 0 ? "The certificate has expired." : `Valid certificate, expires in ${w.certDaysLeft} days.`,
      "public", {
        title: !w.https ? "Website isn’t secure (no HTTPS)" : "SSL certificate expires soon",
        detail: !w.https ? "Browsers mark the site “Not secure” and search engines rank it lower." : `The certificate expires in ${w.certDaysLeft} days. When it does, visitors see a security warning.`,
        severity: !w.https ? "high" : "medium", type: "risk", action: !w.https ? "Turn on HTTPS with a free certificate from your host." : "Renew the certificate, or turn on automatic renewal.", timeline: "Now", category: "Website design & creation", value: null,
      })
  );
  if (w.https) {
    out.push(
      check("web_hsts", "techops", "HTTPS enforced (HSTS)", w.hsts ? "green" : "amber", w.hsts ? "Browsers are told to always use HTTPS." : "Browsers aren’t told to always use HTTPS.", "public", {
        title: "HTTPS not enforced", detail: "Without an HSTS header, a visitor’s first request can go over plain HTTP.",
        severity: "low", type: "risk", action: "Ask your web host to add a Strict-Transport-Security header.", timeline: "90 days", category: "IT & cyber", value: null,
      })
    );
  }

  const h = w.html;
  if (!h) return out;
  const limited = company.source !== "manual" && company.number;
  if (limited) {
    out.push(
      check("web_disclosures", "governance", "Website legal disclosures", h.companyNumberShown ? (h.registeredOfficeShown ? "green" : "amber") : "red",
        h.companyNumberShown ? (h.registeredOfficeShown ? "Company number and registered office shown on the home page." : "Company number shown; registered office not found on the home page.") : "Company number not found on the home page.",
        "public", {
          title: "Company details missing from website",
          detail: "UK companies must show their registered name, number, registered office and country of registration on their website (Companies Act 2006). We couldn’t find them on your home page.",
          severity: "medium", type: "compliance", action: "Add your company name, number and registered office to the website footer.", timeline: "Now", category: "Legal assistance & contracts", value: null,
        })
    );
  }

  const tracking = h.trackers.length > 0;
  const cst: CheckStatus = h.cookieBanner ? "green" : tracking ? "red" : "green";
  out.push(
    check("web_cookies", "compliance", "Cookie consent (GDPR)", cst,
      h.cookieBanner ? `Consent tool found (${h.cookieBanner}).` : tracking ? `Tracking scripts (${h.trackers.join(", ")}) but no consent banner found.` : "No tracking scripts found on the home page.",
      "public", {
        title: "Tracking without cookie consent",
        detail: `The home page loads ${h.trackers.join(", ")} but we found no cookie consent banner. UK GDPR and PECR need consent before non-essential cookies are set.`,
        severity: "high", type: "compliance", action: "Add a cookie consent tool that blocks tracking until visitors agree.", timeline: "Now", category: "Legal assistance & contracts", value: null,
      })
  );
  out.push(
    check("web_privacy", "compliance", "Privacy policy", h.privacyLink ? "green" : "red", h.privacyLink ? "Privacy policy linked from the home page." : "No privacy policy link found on the home page.", "public", {
      title: "No privacy policy on the website", detail: "If you collect any personal data (even a contact form), UK GDPR requires a privacy notice that’s easy to find.",
      severity: "medium", type: "compliance", action: "Publish a privacy policy and link it from every page.", timeline: "30 days", category: "Legal assistance & contracts", value: null,
    })
  );

  out.push(
    check("web_mobile", "digital", "Mobile-friendly page set-up", h.viewport ? "green" : "red", h.viewport ? "The page is set up for phones." : "The page isn’t set up for phones (no viewport tag).", "public", {
      title: "Website isn’t set up for phones", detail: "Most visitors arrive on a phone. Without a viewport tag the page shows zoomed out and search engines rank it lower.",
      severity: "medium", type: "growth", action: "Update the site to a mobile-friendly design.", timeline: "30 days", category: "Website design & creation", value: null,
    })
  );
  if (w.seo) out.push(...seoChecks(w.seo));
  else out.push(
    check("web_seo_basics", "digital", "Search basics (title and description)", h.title && h.metaDescription ? "green" : "amber",
      h.title && h.metaDescription ? `Title: “${h.title.slice(0, 70)}”.` : `${h.title ? "Has a title" : "No page title"}${h.metaDescription ? "" : ", no meta description"}.`, "public", {
        title: "Missing search title or description", detail: "Search engines use the page title and description in results. Without them they guess, usually badly.",
        severity: "low", type: "growth", action: "Write a clear page title and description for each main page.", timeline: "30 days", category: "SEO", value: null,
      })
  );
  out.push(
    check("web_structured", "digital", "Structured data (for search and AI tools)", h.structuredData ? "green" : "amber", h.structuredData ? "Structured data found." : "No structured data found.", "public", {
      title: "No structured data", detail: "Structured data tells search engines and AI assistants who you are and what you do, which helps them recommend you.",
      severity: "low", type: "growth", action: "Add Organisation and LocalBusiness structured data to the site.", timeline: "60 days", category: "SEO", value: null,
    })
  );
  out.push(
    check("web_leads", "techops", "Lead capture and booking", h.chatOrBooking ? "green" : h.form ? "amber" : "red",
      h.chatOrBooking ? `Found ${h.chatOrBooking}.` : h.form ? "Contact form only. No live chat or online booking." : "No contact form, chat or booking found on the home page.", "public", {
        title: h.form ? "Lead capture relies on a form only" : "No way to get in touch on the home page",
        detail: "Visitors who can’t book or ask a quick question often leave. Online booking or live chat reduces that friction.",
        severity: h.form ? "low" : "medium", type: "growth", action: "Add online booking or live chat to the website.", timeline: "30 days", category: "Small business software tools", value: null,
      })
  );
  return out;
}

// ---------- SEO (from crawling the site) ----------
const SEO_GROUPS: { id: string; label: string; kinds: SeoKind[]; title: string; why: string; action: string; category: string }[] = [
  { id: "web_seo_titles", label: "Page titles", kinds: ["title_missing", "title_length", "title_duplicate"], title: "Page titles need work", why: "The page title is the link people click in search results. Missing, repeated or cut-off titles cost clicks.", action: "Write a unique title of 15 to 65 characters for each page.", category: "SEO" },
  { id: "web_seo_descriptions", label: "Meta descriptions", kinds: ["description_missing", "description_length", "description_duplicate"], title: "Meta descriptions need work", why: "Search engines show the meta description under the link. Without a good one they pick a random bit of text.", action: "Write a unique description of 50 to 165 characters for each page.", category: "SEO" },
  { id: "web_seo_headings", label: "Main headings", kinds: ["h1_missing", "h1_multiple"], title: "Main headings (H1) need work", why: "One clear main heading tells search engines and screen readers what the page is about.", action: "Give each page one main heading (H1).", category: "SEO" },
  { id: "web_seo_images", label: "Image alt text", kinds: ["alt_missing"], title: "Images without alt text", why: "Alt text describes an image for screen readers and image search. It’s also an accessibility requirement.", action: "Add a short description (alt text) to each image.", category: "SEO" },
  { id: "web_seo_indexing", label: "Search engine access", kinds: ["noindex", "robots_blocks_all", "robots_missing", "sitemap_missing", "canonical_missing"], title: "Search engines can’t find everything", why: "robots.txt, a sitemap and canonical links help search engines find and list the right pages.", action: "Add a sitemap and robots.txt, set canonical links and remove noindex from pages you want found.", category: "SEO" },
  { id: "web_seo_links", label: "Broken links", kinds: ["broken_link"], title: "Broken links on the site", why: "Links to missing pages frustrate visitors and waste search engines’ time on your site.", action: "Fix or remove each broken link.", category: "Website design & creation" },
  { id: "web_seo_content", label: "Content and sharing", kinds: ["thin_content", "lang_missing", "social_missing"], title: "Content and sharing previews need work", why: "Pages with little text rank poorly, and links shared without a preview get fewer clicks.", action: "Add useful text to thin pages, set the page language and add Open Graph tags.", category: "SEO" },
];
const RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 };

/** One check per area of SEO, from every issue the crawl found. */
export function seoChecks(seo: SeoReport): Check[] {
  const n = seo.pages.length;
  return SEO_GROUPS.map((g) => {
    const got = seo.issues.filter((i) => g.kinds.includes(i.kind));
    const worst = got.reduce<Severity | null>((w, i) => (!w || RANK[i.severity] > RANK[w] ? i.severity : w), null);
    const status: CheckStatus = !worst ? "green" : worst === "high" ? "red" : "amber";
    const counts = g.kinds.map((k) => [k, got.filter((i) => i.kind === k).length] as const).filter(([, c]) => c);
    const detail = !got.length
      ? `No problems found on ${n} page${n === 1 ? "" : "s"} checked.`
      : counts.map(([k, c]) => `${SEO_LABEL[k]}: ${c}`).join(". ") + ".";
    return check(g.id, "digital", g.label, status, detail, "public", {
      title: g.title, detail: `${g.why} ${got[0]?.detail ?? ""}`.trim(),
      severity: worst ?? "low", type: "growth", action: g.action, timeline: worst === "high" ? "Now" : "30 days", category: g.category, value: null,
    });
  });
}

/** Placeholder share of SEO issues an AI connector may fix (docs/DECISIONS.md, P3-20). Staff can change it. */
export const AI_FIX_SHARE = 0.1;

/** How many issues an AI connector may fix: up to the share, at least one if there's any issue. */
export const fixBudget = (issues: number, share = AI_FIX_SHARE) => (issues > 0 && share > 0 ? Math.max(1, Math.floor(issues * Math.min(share, 1))) : 0);

/** The issues safe to fix automatically, safest first (home page first), within the budget. */
export function fixableIssues(seo: SeoReport, share = AI_FIX_SHARE): SeoIssue[] {
  return seo.issues.filter((i) => i.fix).slice(0, fixBudget(seo.issues.length, share));
}

// ---------- accounts (filed figures the owner has confirmed) ----------
export type Figures = {
  periodEnd: string;
  turnover: number | null;
  netProfit: number | null;
  cash: number | null;
  debtors: number | null;
  /** Creditors due within one year. */
  creditors: number | null;
  netAssets: number | null;
  source: "typed" | "document" | "connection" | "sample";
};

export function financialChecks(all: Figures[]): Check[] {
  const [cur, prev] = [...all].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
  if (!cur) return [];
  const s = cur.source === "sample";
  const out: Check[] = [];
  const period = `year to ${formatDate(cur.periodEnd)}`;

  if (cur.netAssets != null) {
    const falling = prev?.netAssets != null && cur.netAssets < prev.netAssets;
    const st: CheckStatus = cur.netAssets < 0 ? "red" : falling ? "amber" : "green";
    out.push(
      check("fin_net_assets", "financial", "Net assets", st, `${gbp(cur.netAssets)} (${period})${prev?.netAssets != null ? `, ${falling ? "down" : "up"} from ${gbp(prev.netAssets)}` : ""}.`, "accounts", {
        title: cur.netAssets < 0 ? "Net liabilities on the balance sheet" : "Net assets fell year on year",
        detail: cur.netAssets < 0 ? `The company owes more than it owns (${gbp(cur.netAssets)}). Directors must take extra care not to trade while insolvent.` : `Net assets fell from ${gbp(prev?.netAssets ?? 0)} to ${gbp(cur.netAssets)}.`,
        severity: cur.netAssets < 0 ? "high" : "medium", type: "risk", action: "Review the balance sheet with an accountant and agree a plan.", timeline: cur.netAssets < 0 ? "Now" : "60 days", category: "Bookkeeping & accounting", value: null,
      }, s)
    );
  }
  if (cur.netProfit != null) {
    const st: CheckStatus = cur.netProfit < 0 ? (prev?.netProfit != null && prev.netProfit < 0 ? "red" : "amber") : "green";
    out.push(
      check("fin_profit", "financial", "Profit", st, `${gbp(cur.netProfit)} (${period}).`, "accounts", {
        title: st === "red" ? "Loss-making two years running" : "Made a loss last year", detail: `The company made a loss of ${gbp(-cur.netProfit)} in the ${period}.`,
        severity: st === "red" ? "high" : "medium", type: "risk", action: "Get a cash flow forecast and a plan to return to profit.", timeline: "30 days", category: "Bookkeeping & accounting", value: null,
      }, s)
    );
  }
  if (cur.creditors != null && cur.creditors > 0 && (cur.cash != null || cur.debtors != null)) {
    const ratio = ((cur.cash ?? 0) + (cur.debtors ?? 0)) / cur.creditors;
    const st: CheckStatus = ratio < 1 ? "red" : ratio < 1.2 ? "amber" : "green";
    out.push(
      check("fin_liquidity", "financial", "Short-term cover", st, `Cash and debtors cover ${ratio.toFixed(2)}× what’s due within a year.`, "accounts", {
        title: ratio < 1 ? "Not enough to cover bills due this year" : "Thin cover for bills due this year",
        detail: `Cash and money owed to you (${gbp((cur.cash ?? 0) + (cur.debtors ?? 0))}) ${ratio < 1 ? "is less than" : "only just covers"} what you owe within a year (${gbp(cur.creditors)}).`,
        severity: ratio < 1 ? "high" : "medium", type: "risk", action: "Agree a cash flow plan: chase debtors, review payment terms, consider a facility.", timeline: "Now", category: "Bookkeeping & accounting", value: null,
      }, s)
    );
  }
  if (cur.debtors != null && cur.turnover) {
    const days = Math.round((cur.debtors / cur.turnover) * 365);
    const st: CheckStatus = days > 60 ? "amber" : "green";
    out.push(
      check("fin_debtor_days", "spend", "Debtor days", st, `Customers take about ${days} days to pay.`, "accounts", {
        title: `Customers take ${days} days to pay`, detail: `Money owed to you is ${gbp(cur.debtors)}, about ${days} days of sales. Bringing that down to 30 days would free up about ${gbp(cur.debtors - (cur.turnover * 30) / 365)} of cash.`,
        severity: "medium", type: "savings", action: "Tighten credit control: invoice promptly, chase on day one, offer card or direct debit.", timeline: "30 days", category: "Bookkeeping & accounting",
        value: `About ${gbp(cur.debtors - (cur.turnover * 30) / 365)} of cash freed up`,
      }, s)
    );
  }
  if (prev?.turnover && cur.turnover != null) {
    const change = (cur.turnover - prev.turnover) / prev.turnover;
    const st: CheckStatus = change < -0.1 ? "amber" : "green";
    out.push(
      check("fin_turnover", "exit", "Turnover trend", st, `${gbp(cur.turnover)}, ${change >= 0 ? "up" : "down"} ${Math.abs(Math.round(change * 100))}% on the year before.`, "accounts", {
        title: `Turnover down ${Math.abs(Math.round(change * 100))}%`, detail: `Turnover fell from ${gbp(prev.turnover)} to ${gbp(cur.turnover)}. Buyers and investors look closely at the trend.`,
        severity: "medium", type: "growth", action: "Review where sales were lost and plan how to win them back.", timeline: "60 days", category: "Startup mentoring", value: null,
      }, s)
    );
  }
  if (cur.netProfit != null && prev?.netProfit != null) {
    const both = cur.netProfit > 0 && prev.netProfit > 0;
    out.push(check("fin_track_record", "exit", "Profit track record", both ? "green" : "amber", both ? "Profitable in both of the last two years." : "Not profitable in both of the last two years.", "accounts", undefined, s));
  }
  return out;
}

// ---------- contracts (the owner's review of each one) ----------
export type ContractReview = {
  id: string;
  title: string;
  counterparty: string | null;
  renewalDate: string | null;
  autoRenews: boolean | null;
  noticeDays: number | null;
  changeOfControl: boolean | null;
  confidentiality: boolean | null;
  ipAssignment: boolean | null;
};

/** The last day to give notice before an auto-renewal, if known. */
export const noticeDeadline = (c: Pick<ContractReview, "renewalDate" | "noticeDays">) =>
  c.renewalDate ? new Date(Date.parse(c.renewalDate) - (c.noticeDays ?? 0) * 864e5).toISOString().slice(0, 10) : null;

export function contractChecks(reviews: ContractReview[], today: string): Check[] {
  const out: Check[] = [];
  for (const c of reviews) {
    const name = c.counterparty ? `${c.title} (${c.counterparty})` : c.title;
    if (c.autoRenews && c.renewalDate) {
      const deadline = noticeDeadline(c)!;
      const d = daysBetween(today, deadline);
      const st: CheckStatus = d < 0 ? "amber" : d <= 60 ? "red" : "green";
      out.push(
        check(`ct_renewal_${c.id}`, "contracts", `Renewal: ${name}`, st,
          d < 0 ? `Renews ${formatDate(c.renewalDate)}; the notice date (${formatDate(deadline)}) has passed.` : `Renews automatically on ${formatDate(c.renewalDate)}. Give notice by ${formatDate(deadline)}.`,
          "contracts", {
            title: d < 0 ? `${c.title} will auto-renew` : `${c.title} auto-renews soon`,
            detail: d < 0 ? `The last date to give notice was ${formatDate(deadline)}. Check whether it can still be renegotiated.` : `This contract renews automatically on ${formatDate(c.renewalDate)}. If you want to change or leave it, give notice by ${formatDate(deadline)}.`,
            severity: d < 0 ? "medium" : "high", type: "savings", action: "Decide whether to renew, renegotiate or cancel, and give notice in time.", timeline: d <= 30 ? "Now" : "30 days", category: "Legal assistance & contracts", value: null,
          })
      );
    }
    if (c.confidentiality === false) {
      out.push(
        check(`ct_conf_${c.id}`, "contracts", `Confidentiality: ${name}`, "amber", "No confidentiality clause.", "contracts", {
          title: `No confidentiality clause with ${c.counterparty ?? c.title}`, detail: "Without a confidentiality clause or NDA, your business information has little protection if the relationship ends badly.",
          severity: "medium", type: "risk", action: "Put an NDA or confidentiality clause in place.", timeline: "30 days", category: "Legal assistance & contracts", value: null,
        })
      );
    }
    if (c.ipAssignment === false) {
      out.push(
        check(`ct_ip_${c.id}`, "exit", `IP ownership: ${name}`, "red", "Work created under this contract isn’t assigned to you.", "contracts", {
          title: `IP not assigned in ${c.title}`, detail: "If a contractor or agency created work for you without assigning the IP, they may still own it. Buyers check this in due diligence.",
          severity: "high", type: "risk", action: "Get a written IP assignment for work already delivered.", timeline: "60 days", category: "Legal assistance & contracts", value: null,
        })
      );
    }
    if (c.changeOfControl === true) {
      out.push(
        check(`ct_coc_${c.id}`, "exit", `Change of control: ${name}`, "amber", "The other side can end or change it if the company is sold.", "contracts", {
          title: `Change-of-control clause in ${c.title}`, detail: "This contract can be ended or changed if ownership changes, which can lower the value of the business in a sale.",
          severity: "low", type: "risk", action: "Note it for any future sale; try to remove it at renewal.", timeline: "6 months", category: "Legal assistance & contracts", value: null,
        })
      );
    }
    const clean = [c.confidentiality !== false, c.ipAssignment !== false, c.changeOfControl !== true].every(Boolean);
    if (clean && !(c.autoRenews && c.renewalDate)) out.push(check(`ct_ok_${c.id}`, "contracts", name, "green", "No issues found in the review.", "contracts"));
  }
  return out;
}

// ---------- spend (from a connected accounting system) ----------
export type Subscription = { name: string; kind: string; monthly: number };

export function spendChecks(subs: Subscription[], sample: boolean): Check[] {
  if (!subs.length) return [];
  const byKind = new Map<string, Subscription[]>();
  for (const s of subs) byKind.set(s.kind, [...(byKind.get(s.kind) ?? []), s]);
  const dupes = [...byKind.values()].filter((v) => v.length > 1);
  const saving = dupes.reduce((a, v) => a + v.slice().sort((x, y) => y.monthly - x.monthly).slice(1).reduce((b, s) => b + s.monthly * 12, 0), 0);
  const total = subs.reduce((a, s) => a + s.monthly * 12, 0);
  return [
    check("sp_duplicates", "spend", "Overlapping subscriptions", dupes.length ? "amber" : "green",
      dupes.length ? `${dupes.map((v) => v.map((s) => s.name).join(" and ")).join("; ")} do the same job.` : `${subs.length} subscriptions, ${gbp(total)} a year, no overlaps found.`,
      "connection", {
        title: "Paying twice for the same kind of tool", detail: `${dupes.map((v) => `${v.map((s) => s.name).join(" and ")} (${v[0].kind})`).join("; ")}. Keeping one of each would save about ${gbp(saving)} a year.`,
        severity: "medium", type: "savings", action: "Pick one tool for each job and cancel the others at renewal.", timeline: "30 days", category: "Small business software tools", value: `About ${gbp(saving)} a year`,
      }, sample),
  ];
}

// ---------- scoring ----------
const POINTS: Record<CheckStatus, number> = { green: 100, amber: 50, red: 0 };

export type PillarScore = { id: PillarId; score: number | null; checks: number };
export type Scores = { overall: number | null; coverage: number; pillars: PillarScore[] };

/** Each pillar is the average of its checks (green 100, amber 50, red 0). Pillars with no checks aren't scored. */
export function scorePillars(checks: Check[]): Scores {
  const pillars = PILLARS.map(({ id }) => {
    const mine = checks.filter((c) => c.pillar === id);
    return { id, checks: mine.length, score: mine.length ? Math.round(mine.reduce((a, c) => a + POINTS[c.status], 0) / mine.length) : null };
  });
  const scored = pillars.filter((p) => p.score != null);
  return {
    pillars,
    coverage: scored.length,
    overall: scored.length ? Math.round(scored.reduce((a, p) => a + p.score!, 0) / scored.length) : null,
  };
}

export function healthStatus(score: number | null): { label: string; tone: "good" | "warn" | "bad" | "neutral" } {
  if (score == null) return { label: "Not scored yet", tone: "neutral" };
  if (score >= 75) return { label: "Good Health", tone: "good" };
  if (score >= 50) return { label: "Needs Attention", tone: "warn" };
  return { label: "At Risk", tone: "bad" };
}

// ---------- findings, quick wins and the 90-day plan ----------
export type FindingStatus = "open" | "in_progress" | "done" | "dismissed";
export type Finding = FindingDraft & { id: string; status: FindingStatus; requestId: string | null };

export const findingsFrom = (checks: Check[]): FindingDraft[] => checks.flatMap((c) => (c.finding ? [c.finding] : []));

const SEV: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
// "Ranked by savings, risk and opportunity" (BUILD_SPEC section 3).
const TYPE: Record<FindingType, number> = { savings: 0, risk: 1, compliance: 2, growth: 3 };
const WHEN = (t: Timeline) => TIMELINES.indexOf(t);

export const rankFindings = <T extends FindingDraft>(fs: T[]): T[] =>
  [...fs].sort((a, b) => SEV[a.severity] - SEV[b.severity] || WHEN(a.timeline) - WHEN(b.timeline) || TYPE[a.type] - TYPE[b.type] || a.title.localeCompare(b.title));

/** The top open findings: high severity first, soonest first, then savings, risk, opportunity. */
export const quickWins = <T extends FindingDraft & { status?: FindingStatus }>(fs: T[], n = 5): T[] =>
  rankFindings(fs.filter((f) => !f.status || f.status === "open")).slice(0, n);

export function planBuckets<T extends FindingDraft>(fs: T[]): { bucket: Timeline; items: T[] }[] {
  return TIMELINES.map((bucket) => ({ bucket, items: rankFindings(fs.filter((f) => f.timeline === bucket)) })).filter((b) => b.items.length);
}

/**
 * Carry each finding's progress over to a new run of the audit: the same rule keeps its status
 * and linked request, so re-running doesn't lose what's already being dealt with.
 */
export function carryOver<T extends FindingDraft>(drafts: T[], previous: Pick<Finding, "ruleId" | "status" | "requestId">[]): (T & { status: FindingStatus; requestId: string | null })[] {
  const prev = new Map(previous.map((p) => [p.ruleId, p]));
  return drafts.map((d) => {
    const p = prev.get(d.ruleId);
    return { ...d, status: p && p.status !== "done" ? p.status : "open", requestId: p && p.status !== "done" ? p.requestId : null };
  });
}

/** The template summary, used when Claude isn't connected (and as Claude's fallback). */
export function templateHeadline(name: string, scores: Scores, findings: FindingDraft[]): string {
  const high = findings.filter((f) => f.severity === "high").length;
  const first = rankFindings(findings)[0];
  if (scores.overall == null) return `We couldn’t score ${name} yet. Add your website address or upload your accounts to start.`;
  const lead = `${name} scores ${scores.overall}/100 across the ${scores.coverage} area${scores.coverage === 1 ? "" : "s"} we could check.`;
  if (!first) return `${lead} We found nothing that needs action right now.`;
  return `${lead} ${high ? `${high} issue${high === 1 ? " needs" : "s need"} attention first, starting with: ${first.title.toLowerCase()}.` : `The first thing to look at: ${first.title.toLowerCase()}.`}`;
}

// ---------- public audits (no account) ----------
/** How long a visitor's data is kept after their last visit. PLACEHOLDER (docs/DECISIONS.md P3-27). */
export const VISITOR_AUDIT_DAYS = 365;
/** Abuse limits per visitor IP, per hour. PLACEHOLDERS (docs/DECISIONS.md P3-12). */
export const RATE_LIMITS = { lookup: 10, audit: 3, wpConnect: 5 } as const;
