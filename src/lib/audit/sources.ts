// The 18 public sources from health-audit.html (AUDIT_STEPS), each with what this build really
// does with it. BUILD_SPEC section 6: "list each of the 18 sources with its status (live, mocked,
// planned)". Nothing marked "planned" is shown as a result.
import type { CompanyRecord } from "./domain";

export type SourceStatus = "checked" | "sample" | "skipped" | "planned";
export type SourceResult = { id: string; label: string; status: SourceStatus; note: string };

type Ctx = { company: Pick<CompanyRecord, "source">; website: string | null; websiteChecked: boolean };

const ch = (c: Ctx): [SourceStatus, string] =>
  c.company.source === "companies_house" ? ["checked", "Live from Companies House."]
  : c.company.source === "sample" ? ["sample", "Sample data: no Companies House key is set."]
  : ["skipped", "No live registry for this country yet. Details as you entered them."];
const web = (c: Ctx): [SourceStatus, string] =>
  !c.website ? ["skipped", "Add your website address to check this."] : c.websiteChecked ? ["checked", "Checked on your live website."] : ["skipped", "Your website couldn’t be loaded."];
const dns = (c: Ctx): [SourceStatus, string] => (!c.website ? ["skipped", "Add your website address to check this."] : ["checked", "Checked in your domain’s DNS."]);
const planned = (note: string) => (): [SourceStatus, string] => ["planned", note];

const SOURCES: { id: string; label: string; status: (c: Ctx) => [SourceStatus, string] }[] = [
  { id: "ch_profile", label: "Companies House company profile", status: ch },
  { id: "ch_filings", label: "Filing history and upcoming deadlines", status: ch },
  { id: "ch_officers", label: "Director and PSC registers", status: ch },
  { id: "ch_office", label: "Registered office (residential or commercial)", status: planned("Not available yet: needs an address data source.") },
  { id: "ipo", label: "UK IPO and EUIPO trade mark databases", status: planned("Not available yet: there’s no free search service to connect to.") },
  { id: "web_legal", label: "Website legal disclosures (company number, cookie consent, privacy)", status: web },
  { id: "ai_visibility", label: "AI search visibility (ChatGPT, Gemini, Perplexity)", status: planned("Not available yet.") },
  { id: "seo", label: "SEO performance and Core Web Vitals", status: (c) => (c.website && c.websiteChecked ? ["checked", "Up to 10 pages checked: titles, descriptions, headings, image alt text, broken links, robots.txt and sitemap. Speed tests not available yet."] : web(c)) },
  { id: "reviews", label: "Google Business Profile and reviews", status: planned("Not available yet.") },
  { id: "email_security", label: "DMARC, SPF and email security records", status: dns },
  { id: "lead_capture", label: "Lead capture and booking tools", status: web },
  { id: "ads", label: "Meta Ad Library and Google Ads Transparency Center", status: planned("Not available yet.") },
  { id: "brand", label: "Brand visual consistency across platforms", status: planned("Not available yet.") },
  { id: "ch_accounts", label: "Financial signals from filed accounts", status: (c) => (c.company.source === "manual" ? ch(c) : [ch(c)[0], "Filing dates and company age. Upload your accounts for the figures."]) },
  { id: "ch_capital", label: "SEIS/EIS eligibility and share allotments", status: (c) => (c.company.source === "manual" ? ch(c) : [ch(c)[0], "Company age, from Companies House."]) },
  { id: "news", label: "News, press and open hiring roles", status: planned("Not available yet.") },
  { id: "benchmarks", label: "Sector benchmarks", status: planned("Not available yet.") },
  { id: "recommendations", label: "Personalised recommendations", status: () => ["checked", "Worked out from the checks above."] },
];

export const SOURCE_COUNT = SOURCES.length;

export function sourceResults(ctx: Ctx): SourceResult[] {
  return SOURCES.map((s) => {
    const [status, note] = s.status(ctx);
    return { id: s.id, label: s.label, status, note };
  });
}

/** The progress steps shown while the audit runs (prototype AUDIT_STEPS wording). */
export const AUDIT_STEPS = [
  "Connecting to Companies House…",
  "Reviewing filing history and upcoming deadlines…",
  "Checking director and PSC register…",
  "Checking website legal disclosures (reg number, cookie consent)…",
  "Checking DMARC, SPF and email security records…",
  "Checking HTTPS and your SSL certificate…",
  "Crawling your site for SEO issues…",
  "Scanning for lead capture and booking tools…",
  "Generating personalised recommendations…",
];
