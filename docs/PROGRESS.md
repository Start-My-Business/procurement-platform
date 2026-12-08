# Progress

Where the build is up to. Each phase ends with: `npm run check` and `npm run build` pass, new
rules have unit tests, new tables have RLS tests, the flow has been clicked through, and this
file is updated. Then the phase stops for review. Open questions are in `docs/DECISIONS.md`.

**Current status:** Phase 1 built and verified in demo mode; stopped for review. Phases 0 and 1
are **not verified with real sign-in** (waiting for the Supabase project). (8 Dec 2026)

## Before Phase 0 (already in the repo)
- [x] Next.js 16 app with Supabase sign-in by emailed link, and demo mode
- [x] Procurement module, first version: brief → AI-drafted scope → invite suppliers, record
      quotes, award, milestones, completion and rating
- [x] First migration with RLS (organisations, memberships, profiles, suppliers, procurement)
- [x] Code pushed to GitHub (`Start-My-Business/procurement-platform`)

## Phase 0: Front door and foundations
Status: **built, waiting for review. Not verified with real sign-in.**

- [x] First screen asks "Is your business new, or already trading?"; the answer is saved on the
      customer profile (`customer_profiles.business_stage`)
- [x] New → Startup Toolkit, already trading → Health Audit landing; until those exist, both
      continue to procurement with a "coming soon" note (`LIVE_ROUTES` in `src/lib/platform/domain.ts`)
- [x] "I'm a supplier" (supplier sign-up) and "I'm an accountant" (coming soon) beside the question
- [x] Organisation types (`customer`, `supplier`, `practice`, `smb`) and membership roles;
      staff are members of the `smb` organisation
- [x] Role-based routing to the right portal (`/home`, and `requireCustomer/Supplier/Staff`)
- [x] Staff console shell: overview, suppliers, customers, event log, email outbox
- [x] Append-only event log, written by database triggers
- [x] Consent records (table, RLS and repo method; first used by the GDPR gate in Phase 3)
- [x] Supabase Storage buckets (private): compliance-docs, contracts, deliverables
- [x] Email abstraction (Resend, with a log-only fallback and staff outbox)
- [x] Seed data for every role: demo personas; `seed.sql` panel; `dev-roles.sql` for real sign-ins
- [x] Demo mode still works, with a role switcher ("Viewing as" bar)
- [x] RLS tests for the new tables, run by `npm run check` (and `npm run test:rls`)
- [ ] **Verified with real sign-in** on a Supabase project (customer, supplier, staff)

**Done when:** a visitor answers the question and lands at the right start, and a customer, a
supplier and staff each land in their own portal and see only their own data.

### Verification (8 Dec 2026)
- `npm run check`: type-check, lint and 56 tests pass (34 security tests, 22 unit tests).
- `npm run build`: passes.
- Security tests (PGlite, both migrations + seed): customers see only their own organisation,
  profile, procurement, events, consents and files; suppliers see only their own panel entry
  (even while pending) and nothing from procurement; staff see everything and can approve;
  nobody can make themselves staff, change an organisation's type or forge staff at sign-up;
  the event log can't be written to directly, edited or deleted; consent can't be recorded for
  someone else; signed-out visitors see nothing.
- Demo-mode click-through against the production build (31 checks, all pass, no server errors):
  both answers land at the right start and are saved; the second customer can't see the first
  customer's requests, even by address; customer, supplier and staff each land in their own
  portal and are sent away from the others; supplier sign-up creates a pending entry, a
  confirmation email in the outbox and event log entries; staff see the application, each
  customer's answer and the event log; awarding a quote still works and is logged.
- Browser check in headless Edge (JavaScript on, 13 steps, no console or server errors): the
  front door, "Viewing as" switching between every persona in a row, changing the answer on
  /welcome, supplier sign-up, and the staff pages.
- Fixed after review: with JavaScript on, the "Viewing as" bar and the welcome question failed
  with "An unexpected response was received from the server". Actions redirected to the
  `/home` router, which left the address bar on `/home`, so the next form posted there. Actions
  now redirect straight to the right page (`src/lib/platform/landing.ts`).
- Not yet checked: real emailed sign-in, the sign-up trigger and storage on a hosted Supabase
  project.

### Known behaviour
- Opening another portal's address (for example a supplier opening `/procurement`) shows that
  portal's empty frame for a moment, then the browser is redirected. No data is sent: the
  role check runs before any data is read. This is how Next.js 16 handles redirects inside
  `<Suspense>`.

## Phase 1: Procurement, complete
Status: **built, waiting for review. Not verified with real sign-in.** Decisions P1-1 to P1-16
and conflicts C11 to C13 are in `docs/DECISIONS.md`.

- [x] Path A (pre-scoped package): order at the pre-agreed price, supplier assigned straight away
- [x] Path B (customise scope): the unchanged scope offers "Order at £X" or "Get quotes anyway";
      a changed scope goes to suppliers with "Changes from the standard scope"
- [x] Path C (custom scope): brief → scope drafted by Claude (or a template without it) → matched
      suppliers → RFQ
- [x] Standard packages managed by suppliers; staff confirm the price; "Sample price" until then;
      a price change needs confirming again
- [x] RFQs with quote deadline, scope and message; suppliers emailed and see them in their portal;
      late quotes allowed but marked late
- [x] Supplier quotes in their own prices, with a live "customer sees £X" preview; quotes carry
      the supplier's current terms (and engagement letter for regulated services) as a snapshot
- [x] Terms of business and engagement letters as typed text or PDF, versioned, never edited;
      side-by-side comparison, plus Claude's comparison when connected
- [x] TCQS scorecard in customer prices; "Ask Claude which to pick" with a fallback from the scores
- [x] Markup applied automatically (supplier rule, then service rule, then the 15% placeholder);
      staff manage rules; customers never see supplier prices or the markup
- [x] Award and package orders need the terms (and engagement letter) accepted; the exact wording
      and versions are recorded
- [x] Supplier marks milestones complete; customer accepts or returns them as supplier error
      (counts against Quality) or new client requirement (no penalty)
- [x] Change control both ways, each side in its own prices; agreed changes update the price and
      finish date and keep the originals
- [x] Sign-off once every milestone is accepted; Time, Cost and Quality rated 1–5; satisfaction is
      their mean; on time is measured; supplier KPIs update (Supplier Code section 10)
- [x] Supplier portal: overview with alerts and KPI snapshot, quotes, jobs, packages, fee and terms
- [x] Staff console: requests with both prices and the fee, package confirmation, markup rules
- [x] Emails to the other side at each step (staff outbox in demo mode)
- [ ] **Verified with real sign-in** on a Supabase project (customer and supplier separately)

**Done when:** every box and branch in the procurement band of `platform-workflows.html` can be
walked through end to end, with the customer and the supplier each logged in separately.

### Verification (8 Dec 2026)
- `npm run check`: type-check, lint and 120 tests pass: 74 database tests (34 security, 40
  procurement) and 46 unit tests (procurement rules, KPIs, supplier portal).
- `npm run build`: passes.
- Database tests (PGlite, all migrations + seed): customers can't read supplier prices, quote
  pricing, job pricing or markup rules, and can't write to any procurement table directly; each
  path end to end (package order, customised and unchanged scopes, custom RFQ); terms and
  engagement-letter acceptance enforced and recorded; late quotes; milestone submit, accept and
  both kinds of return; change requests both ways with price conversion; sign-off only when every
  milestone is accepted; KPI recalculation; staff-only package confirmation and markup rules;
  suppliers see only their own RFQs and jobs; signed-out visitors see nothing.
- Browser walk-through against the production build in demo mode (34 steps, all pass, no console
  or server errors), with the customer, the supplier and staff each in a separate browser
  profile: every path above; ordering without accepting terms is refused by the server; packages
  from a supplier with no terms and with an engagement letter; decline, cancel and "not
  selected"; both Claude fallbacks; accept, return as supplier error, return an accepted
  milestone as a client change; a customer change rejected and a supplier change approved, each
  shown in the right prices; sign-off and the KPI update; staff confirming a package, adding a
  markup rule (customer price changes, supplier is told); supplier adding and repricing a
  package; typed and PDF terms (a fake PDF is refused; the customer can open the real one).
- Fixed during verification: after a failed submit, React cleared the form, so a customer who
  forgot to tick the terms had to tick everything again, and a supplier lost their chosen PDF.
  `ActionForm` now keeps what was entered and clears the form only after a success.
- Not yet checked: the same walk-through on a hosted Supabase project with real sign-ins, PDF
  storage there, real emails, and Claude's terms comparison and quote advice with an API key.

### Known behaviour
- Supplier KPIs keep their seeded (placeholder) figures until the supplier has a real completed
  job; then they're recalculated from real jobs over the last 12 months.
- The Cost KPI shows "Not measured yet" until invoicing exists (B3).

## Phase 2: Supplier portal and compliance
Status: not started

- [ ] Supplier onboarding; document upload per service type
- [ ] Staff verification: approve, reject with a reason, re-upload
- [ ] Tiers (critical, high, standard)
- [ ] Expiry reminders and automatic suspension from matching
- [ ] Supplier Code of Conduct acceptance
- [ ] Supplier KPI dashboard (targets vs actuals)
- [ ] Staff monitoring dashboards; customer monitoring tab (spend, CSAT, at-risk alerts)

**Done when:** an unverified or expired supplier can't receive RFQs, and staff can take a new
supplier from sign-up to matching pool.

## Phase 3: Existing-business route
Status: not started

- [ ] Health audit landing (audit, or skip to procurement)
- [ ] GDPR consent gate (declining blocks the audit, not procurement)
- [ ] Company lookup and confirmation
- [ ] 18-source public audit, each source marked live, mocked or planned
- [ ] Pillar health score, findings, quick wins and 90-day plan
- [ ] Deepen audit: Xero, QuickBooks, open banking, document upload; full financial and contract audit
- [ ] Service needs feed procurement (pre-scoped package or request)

**Done when:** an owner can go from "already trading" to an awarded job, and declining consent
blocks the audit but still allows procurement.

## Phase 4: Startup route
Status: not started

- [ ] Onboarding profile (idea, sector, stage, employees, VAT)
- [ ] 13-stage toolkit in five phases (Foundation, Formation, Establish, Growth, Maturity)
- [ ] Structure decision (sole trader skips Formation)
- [ ] Status pills and impact tags; Claude advice per stage; AI call agent call-to-action
- [ ] "Order" or "Get a quote" into procurement

**Done when:** a founder can go from "new business" to ordering company formation, and the
roadmap reflects it.

## Phase 5: Customer dashboard
Status: not started

- [ ] Overview: health score, six tiles, next critical-path task, quick wins
- [ ] Section: four KPIs, breakdown chart, recommended actions, procurements behind the numbers
- [ ] Record: stage tracker, TCQS scores, scope, milestones, documents, primary action
- [ ] Metric snapshots that store their source record ids

**Done when:** every tile number can be clicked through to exactly the records behind it, and
finishing a job updates the numbers. **This is the gate for a pilot launch.**

## Phase 6: AI concierge
Status: not started

- [ ] Conversational intake that asks only what matters
- [ ] Free report, quick fixes and task checklist
- [ ] Hand-off into the startup or existing-business route

**Done when:** a visitor can go from their first answer to a report and their first task, and
every branch in the concierge journey map works.

## Phase 7: Accountant portal
Status: not started

- [ ] Client import; de-duplication against Companies House
- [ ] Consent collection; batch audits for consenting clients only
- [ ] Client invites with findings filled in
- [ ] Referral attribution

**Done when:** no audit runs for a client without a consent record, and referred revenue is
attributed to the accountant.
