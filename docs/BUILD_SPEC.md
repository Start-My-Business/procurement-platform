# SMB platform: build specification

What to build, in what order, and how to know each part is done. It's distilled from the
reference prototypes in `docs/reference/` (see the README there). When this spec is less
detailed than a reference, follow the reference.

## 1. The product in one paragraph

Start My Business (startmybusiness.com) runs **one platform** for UK small businesses. Customers
arrive by **three routes**: startup founders, existing business owners and, from build Phase 7,
clients of accountancy practices SMB acquires. Each route works out which services the
business needs, and **all routes converge on one procurement engine**. SMB sits between
customer and supplier on every job: it standardises scopes, matches **approved suppliers
only**, collects fixed-price quotes, adds its markup, manages delivery, and scores every job on
**Time, Cost, Quality and Satisfaction (TCQS)**. Those scores feed back into supplier rankings.

## 2. Users and portals

| Role | Portal | What they do |
|---|---|---|
| Customer (business owner or team member) | Customer portal | Roadmap or audit, requests, quotes, awards, milestones, sign-off, ratings, dashboard |
| Supplier (firm with one or more users) | Supplier portal | Compliance documents, standard packages, RFQs, quotes, T&Cs and engagement letters, milestones, change requests, KPIs |
| SMB staff | Staff console | Verify supplier documents, assign tiers, manage the panel and markup, monitor customers and suppliers |
| Accountant (build Phase 7) | Accountant portal | Import clients, batch audits for consenting clients, invites, referral tracking |

One login system with a role on each membership. A person can belong to more than one
organisation. Each organisation has a type: `customer`, `supplier`, `practice` or `smb`.

## 3. Master flow (from `platform-workflows.html`)

### Front door
Every visitor first answers **"Is your business new, or already trading?"**. New → Route 1;
already trading → Route 2. Suppliers and accountants have their own sign-up links beside the
question.

### Route 1: Startup
Founder visits the site → **Startup Toolkit** (13-stage AI-guided journey) → onboarding profile
(idea, sector, stage, employees, VAT). The toolkit's own five phases (not the build phases):
 toolkit Phase 1 Foundation (idea, validate, structure choice) →
**Business structure?** (Ltd/LLP → Phase 2 Formation: jurisdiction → incorporation → banking →
HMRC & tax, insurance, governance templates; sole trader → skips to Phase 3) → Phase 3 Establish
(brand and trade mark, website, business plan) → Phase 4 Growth (go to market, build team, raise
funding, SEIS/EIS) → Phase 5 Maturity (scale, optimise, exit readiness). Claude gives advice at each
stage, with a call-to-action to the AI call agent. Each **service need → "Order" or "Get a quote"** →
procurement.

### Route 2: Existing business
Owner visits the site → **Business Health Audit** landing → **Audit, or go straight to procurement?**
(skip → procurement module) → **GDPR consent gate** (declined = audit blocked) → enter company name
and registration number (any jurisdiction) → company lookup (Companies House or equivalent) →
**Confirm company?** → **18-source public audit** (Companies House, IPO, AI search visibility, SEO,
reviews, finance and so on) → **8-pillar health score** (take the pillars from `health-audit.html`) →
**quick wins + 90-day plan** ranked by savings, risk and opportunity → **Deepen audit?** (yes → connect
Xero, QuickBooks or open banking, or upload documents → full financial and contract audit → tailored
recommendations) → **service need** → pre-scoped package (fixed price, one-click accept, or customise)
or procurement entry.

### Route 3: Accountant client (the map's "Phase 2"; build Phase 7)
Accountant partner → **Accountant Portal** → import client list from practice software →
**Client consents?** → batch AI health audit (consenting clients only) → client joins SMB as an
existing-business customer → service need → procurement.

### Procurement (shared by all routes)
1. New request: choose a service category.
2. **Standard scope available?**
   - **Path A, pre-scoped package:** scope and price shown → one-click accept → confirm order →
     **direct award** at the standard price (no RFQ).
   - **Path B, customise scope:** edit deliverables and acceptance criteria. **Unchanged** →
     direct award as Path A. **Changed** → AI matching.
   - **Path C, custom scope:** describe the need in free text → **Claude drafts the scope and
     suggests TCQS weights** → AI matching.
3. **AI matches approved suppliers** on scope, tier, availability and TCQS history.
4. **RFQ sent** with the scope attached and a quote deadline. Suppliers are notified.
5. **Supplier submits a quote** with a **snapshot of their T&Cs** taken at quote time. Claude
   compares the T&Cs across quotes and points out the most favourable terms.
6. **Compare quotes** on the TCQS scorecard. **SMB markup is applied automatically: customers
   only ever see the customer price, never the supplier price or the markup.**
7. **Award** (all paths meet here).
8. **T&Cs or engagement letter in the quote?** If yes, the customer must review and accept them
   before work starts. Services that normally need an engagement letter warn when one is missing
   (see `procurement.html`).
9. **Job underway:** milestones set from the deliverables, and the supplier starts.
10. **Supplier marks milestones complete** → customer reviews each one → **Accepted?**
    - **Issues → return:** tagged as **supplier error** (logs a rework event against the
      supplier's quality KPI) or **client change** (no penalty).
    - **Change control** if needed: either side proposes a scope, price or date change; the
      other side accepts or rejects; agreed changes update the job. Then back to milestones.
11. **All milestones done → sign-off.**
12. **Customer rates Time, Cost and Quality (1–5)**: three independent scores per sign-off.
    Satisfaction comes from the sign-off form in `procurement.html`; match it. (The starter app
    currently rates quality, satisfaction and on-time; change it to match.)
13. **Platform KPI update:** TCQS feeds the supplier's profile and future ranking.

### Supplier column
**Supplier Compliance Portal** → upload insurance, registrations, GDPR policy, T&Cs and an
engagement letter template (the required documents depend on the services offered; see
`supplier-compliance.html`) → **SMB staff verify the documents → assign a tier (critical, high,
standard)** → approved → in the matching pool → receives RFQs (scope + TCQS weights) → submits a
quote (T&Cs snapshot) → awarded job appears in the portal → marks milestones, raises changes → KPI
scores feed future ranking. Expired documents (such as PI insurance) **suspend the supplier from
new matching** until renewed, with reminders sent first. Suppliers must accept the **Supplier
Code of Conduct**.

## 4. Customer dashboard (from `customer-dashboard.html` and the proposal)

Three levels. Every number traces back to the records behind it.

1. **Overview:** health score with pillars; six tiles (**Cost, Time, Quality, Satisfaction,
   Pipeline, Risk & compliance**), each one number plus one flag; the next critical-path task;
   quick wins. A tile opens its section.
2. **Section:** four KPIs, a breakdown chart, recommended actions linked to SMB services, the
   procurements behind the numbers, and tabs to the other sections.
3. **Record:** stage tracker (recommended → planned → quotes requested → underway → completed),
   TCQS scores, agreed scope, milestones, documents, one primary action.

Roll-up: ratings and milestones → procurement scores → section KPIs → tile headline → health
score. Pre-calculate tile and section figures (metric snapshots) and **store the source record
ids with each figure**, so a click opens exactly the items behind it. Audit-driven
recommendations enter the pipeline at the "recommended" stage.

## 5. Core data model

Shared by all portals: **Organisation, Membership, Customer profile, Health check (audit run,
pillar scores, findings), Roadmap item, Procurement (request/job), Scope, Standard package,
Quote (supplier price, customer price, T&Cs snapshot), Engagement letter, Milestone, Return
event, Change request, Rating, Supplier profile, Compliance document, Supplier tier, KPI
snapshot, Metric snapshot, Consent record, Event log.**

Rules:
- Row-level security on every table. Customers see only their organisation's data. Suppliers
  see only RFQs sent to them and their own jobs. **The supplier price and SMB markup must never
  be readable by a customer** (keep them in a staff/supplier-only table or column-secured view,
  and test this).
- Every state change writes to an append-only **event log** (who, what, when, before/after).
  Audit trails matter for disputes and KPIs.
- Consent (GDPR audit consent, accountant data sharing) is stored as its own record with a
  timestamp and the wording that was agreed to.
- Money stays as `numeric(12,2)` in pounds, as in the existing migration. Dates as `date`;
  timestamps as `timestamptz`.

## 6. Integrations (build behind interfaces, with mocks until keys exist)

| Need | Service | Notes |
|---|---|---|
| Company lookup | Companies House public data API | Free API key. Mock in dev |
| Accounting data | Xero, QuickBooks (OAuth) | Build Phase 3, "deepen audit" |
| Bank data | Open banking provider | Build Phase 3; pick the provider later |
| Email | Resend (or similar) | RFQ notifications, reminders, sign-in links |
| File storage | Supabase Storage | Compliance documents, T&Cs, engagement letters, deliverables; private buckets |
| AI | Claude API, server-side only | Scope drafting, supplier matching, T&C comparison, audit findings, toolkit advice, concierge |
| Public audit sources | Various | Start with Companies House plus website checks; list each of the 18 sources with its status (live, mocked, planned) |

Every AI feature needs a non-AI fallback, a human-review step where the proposal asks for one
(AI-written scopes), and Zod-validated structured output.

## 7. Build phases and acceptance criteria

This order matches the roadmap doc "SMB platform roadmap". Work one phase at a time. At the end
of each phase: `npm run check` and `npm run build` pass, new rules have unit tests, new tables
have RLS tests (as in the existing migration), the flow has been clicked through in the
browser, and `docs/PROGRESS.md` is updated. Then **stop for review**.

**Phase 0: Front door and foundations.** The first screen asks **"Is your business new, or
already trading?"**. The answer is saved on the customer's profile and decides where they
start: new → Startup Toolkit (Phase 4), already trading → Health Audit landing (Phase 3). Until
those phases exist, both answers continue to procurement. Beside the question: "I'm a
supplier" (supplier sign-up) and "I'm an accountant" ("coming soon" until Phase 7). Also:
organisation types and roles; role-based routing to the right portal; staff console shell;
event log; consent records; Supabase Storage buckets; email abstraction; seed data for every
role. Demo mode keeps working, with a role switcher.
*Done when:* a visitor answers the question and lands at the right start, and a customer, a
supplier and staff each land in their own portal and see only their own data.

**Phase 1: Procurement, complete.** Extend the existing module to the full flow in section 3:
paths A, B and C; standard packages (managed by suppliers, with SMB-confirmed prices and a
"sample price" label until confirmed); RFQs; supplier quotes with T&Cs snapshots; AI T&C
comparison; TCQS scorecard; markup; award; T&C and engagement-letter acceptance;
supplier-marked milestones with customer review; returns (supplier error vs client change);
change control in both directions; sign-off; Time, Cost and Quality ratings; KPI update.
*Done when:* every box and branch in the procurement band of `platform-workflows.html` can be
walked through end to end, with the customer and the supplier each logged in separately.

**Phase 2: Supplier portal and compliance.** Onboarding; document upload per service type;
staff verification (approve, reject with a reason, re-upload); tiers; expiry reminders and
automatic suspension; Code of Conduct acceptance; supplier KPI dashboard (targets vs actuals);
staff monitoring dashboards; customer monitoring tab (spend, CSAT, at-risk alerts).
*Done when:* an unverified or expired supplier can't receive RFQs, and staff can take a new
supplier from sign-up to matching pool.

**Phase 3: Existing-business route.** Health audit landing (audit or skip to procurement),
GDPR consent gate, company lookup and confirmation, 18-source public audit, 8-pillar score,
findings, quick wins and 90-day plan, deepen-audit connections (Xero, QuickBooks, open banking,
document upload) and the full financial and contract audit, and service needs feeding
procurement (pre-scoped package or request). Reference: `health-audit.html`.
*Done when:* an owner can go from "already trading" to an awarded job, and declining consent
blocks the audit but still allows procurement.

**Phase 4: Startup route.** Onboarding profile (idea, sector, stage, employees, VAT), the
13-stage toolkit in five phases (Foundation, Formation, Establish, Growth, Maturity), the
structure decision (sole trader skips Formation), status pills and impact tags, Claude advice
per stage, the AI call agent call-to-action, "Order" or "Get a quote" into procurement.
Reference: `ai-toolkit.html`.
*Done when:* a founder can go from "new business" to ordering company formation, and the
roadmap reflects it.

**Phase 5: Customer dashboard.** The three levels in section 4, built on metric snapshots with
source ids. Reference: `customer-dashboard.html`.
*Done when:* every tile number can be clicked through to exactly the records behind it, and
finishing a job updates the numbers. **This is the gate for a pilot launch.**

**Phase 6: AI concierge.** The conversational front door from `concierge.html` and
`concierge-map.html`: asks only what matters, produces a free report, quick fixes and a task
checklist, and hands off into the startup or existing-business route.
*Done when:* a visitor can go from their first answer to a report and their first task, and
every branch in the concierge journey map works.

**Phase 7 (the map's "Phase 2"): Accountant portal.** Client import, de-duplication against
Companies House, consent collection, batch audits for consenting clients only, client invites
with findings filled in, referral attribution.
*Done when:* no audit runs for a client without a consent record, and referred revenue is
attributed to the accountant.

## 8. Decisions for the SMB team (don't invent answers)

Record each in `docs/DECISIONS.md` as "open" with your recommended default, build so it's
easy to change, and ask:
- Markup model: % or fixed, per category or per supplier tier?
- Which services launch first, and which standard packages and prices?
- Payments: does SMB take payment and pay suppliers (needs Stripe Connect or similar), or do
  customers pay suppliers directly?
- UK only at launch, or other jurisdictions?
- Which open-banking provider; how deep the first audit goes.
- Legal sign-off needed: GDPR basis for accountant-practice data, referral-fee disclosure,
  liability terms for AI-drafted scopes (see the proposal's risks section).
