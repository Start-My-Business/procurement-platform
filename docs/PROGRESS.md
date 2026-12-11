# Progress

Where the build is up to. Each phase ends with: `npm run check` and `npm run build` pass, new
rules have unit tests, new tables have RLS tests, the flow has been clicked through, and this
file is updated. Then the phase stops for review. Open questions are in `docs/DECISIONS.md`.

**Current status:** Supplier database and quotations update (`docs/UPDATE_SUPPLIERS.md`): stage U2
approved and committed; its migration is on the live database. Photo import still to check with
Claude once there's credit. The live database has every migration up to U2. Nothing is **verified with real sign-in** yet. (11 Dec 2026)

## Before Phase 0 (already in the repo)
- [x] Next.js 16 app with Supabase sign-in by emailed link, and demo mode
- [x] Procurement module, first version: brief → AI-drafted scope → invite suppliers, record
      quotes, award, milestones, completion and rating
- [x] First migration with RLS (organisations, memberships, profiles, suppliers, procurement)
- [x] Code pushed to GitHub (`Start-My-Business/procurement-platform`)

## Phase 0: Front door and foundations
Status: **approved and committed (`56c9f73`). Not verified with real sign-in.**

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
Status: **approved and committed (`700577b`). Not verified with real sign-in.** Decisions P1-1 to P1-16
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
Status: **approved and committed (`e1ef377`). Not verified with real sign-in.** Decisions
P2-1 to P2-14 and conflicts C7, C14 to C18 are in `docs/DECISIONS.md`. Migration:
`supabase/migrations/20261210000000_supplier_compliance.sql` (not yet applied anywhere).

- [x] Supplier onboarding: four steps on the supplier overview (services, documents, Code, SMB
      review); services can be changed while applying
- [x] Document upload per service type (`/supplier/compliance`): insurance with cover and expiry,
      registration numbers, GDPR and other policies; rules per service from `supplier-compliance.html`,
      merged across services; PDF, JPG or PNG up to 10 MB, checked from the file's contents
- [x] Staff verification (`/staff/suppliers/[id]`): verify (confirming expiry and cover from the
      certificate) or reject with a reason, which the supplier sees and is emailed; re-upload; a
      newer upload replaces one still waiting; every upload kept for the audit trail
- [x] Tiers (critical, high, standard): suggested from the services, set by staff at approval;
      approval refused until every required document is verified and the Code accepted
- [x] Expiry: reminders 60, 30 and 14 days before, and on expiry (to the supplier, and to SMB
      staff if `SMB_STAFF_EMAIL` is set), each sent once; daily run at `/api/cron/compliance`;
      from the day after expiry the supplier gets no new work for the services that need it
- [x] Staff suspend (with a reason the supplier sees) and reinstate; work underway carries on
- [x] Supplier Code of Conduct v1.0 (`/supplier/code`): full text, signed acceptance recorded with
      the wording, version and date
- [x] Matching enforced in the database for RFQ invites, quotes, award and package orders
      (`supplier_eligible`), and in demo mode the same way; customers see only services a
      supplier can be matched for today
- [x] Supplier KPI dashboard (`/supplier/performance`): KPI cards and targets against actuals from
      the Code (10.7), with the action when below target
- [x] Staff supplier dashboard (`/staff/suppliers`): panel compliant %, non-compliant, documents to
      check, expiring within 30 and 60 days (each filters the list), search, tier and status
      filters, score, tier, next expiry, last reviewed; add and invite a supplier; send reminders
- [x] Staff supplier record: checklist with review forms, all documents, KPIs, audit log and
      staff-only notes, services, contact and invitation
- [x] Customer monitoring (`/staff/customers`): customer spend, SMB revenue, at-risk count and
      alert, status, jobs, satisfaction, last active; a page per customer with spend by service
- [x] Staff overview: documents to check, expired or expiring
- [ ] **Verified with real sign-in** on a Supabase project (supplier, staff and customer separately)

**Done when:** an unverified or expired supplier can't receive RFQs, and staff can take a new
supplier from sign-up to matching pool.

### Verification (8 Dec 2026)
- `npm run check`: type-check, lint and 178 tests pass: 101 database tests (34 security, 40
  procurement, 27 compliance) and 77 unit tests (compliance rules, scoring, matching, expiry
  reminders, KPI targets, customer monitoring, the staff dashboard filters, procurement).
- `npm run build`: passes.
- Database tests (PGlite, all migrations + seed): the rules in the database match the TypeScript
  copy; suppliers upload only for themselves, only as pending, and can't edit, verify or delete;
  customers and other suppliers can't read documents, files, notes or private fields; reject
  with a reason and re-upload; insurance can't be verified without expiry and cover; a newer
  upload replaces a pending one; the Code only in its current version; approval refused without
  documents, the Code and a tier; **an unapproved supplier can't be invited; an expired
  certificate stops RFQs, quotes, award and package orders from the day after expiry; a pending
  renewal doesn't count, a verified one does; low cover doesn't count**; suspension blocks award
  and its reason stays private; work underway carries on; suppliers can't approve, suspend or
  reinstate themselves; reminders recorded once; invited emails join the staff-added entry.
- Browser walk-through against the production build in demo mode (19 steps, all pass, no console
  or server errors), each persona in its own browser profile: a new supplier signs up and sees
  the onboarding steps; customers don't see them; a fake PDF is refused; PI, GDPR policy and ICO
  number uploaded; a signature that doesn't match is refused, then the Code is accepted; staff
  can't approve yet; staff reject the PI certificate (supplier emailed, sees the reason, uploads
  again); staff verify all three, set the tier and approve; the supplier is in the matching pool
  and customers see them; the supplier with expired insurance isn't offered; a suspended supplier
  can't quote, and can once reinstated; staff add and invite a supplier, who joins the entry by
  signing up from the link (email filled in); reminders sent once; staff can open a compliance
  file, a customer can't; the KPI dashboard, staff record tabs and notes, customer monitoring
  and the staff overview.
- The Phase 1 walk-through (34 steps) still passes.
- `/api/cron/compliance`: refused without the secret or with a wrong one; with it, sends the two
  due reminders, then none on a second run.
- Fixed during verification: a supplier who uploaded a document saw no confirmation, because the
  upload form disappeared once the document was pending. The form now stays (as "Replace this
  upload"). The demo sample supplier Stackforge Dev had a quote on a website request without
  offering websites, so the new award check refused it; it now lists that service. The invited
  supplier's sign-up page briefly showed a second, empty form; it now shows a placeholder until
  the form with their email is ready.
- Fixed after review: uploading a file over 10 MB crashed the page with "Unexpected end of form".
  The proxy (`src/proxy.ts`) buffers request bodies only up to 10 MB by default and cut the
  upload off. Its limit now matches the Server Action limit (11 MB, `next.config.ts`), so the
  action refuses large files with its own message. File fields also refuse a file over 10 MB in
  the browser, before it's sent (`FileInput` in `src/components/action-form.tsx`, also used for
  terms PDFs). Checked with a 10.5 MB PDF: the browser stops it, and a forced submit gets the
  "must be 10 MB or smaller" message.
- Not yet checked: the migration on a hosted Supabase project, real sign-ins, file storage
  there, real emails, and the scheduled reminder run.

### Known behaviour
- Approved suppliers on an existing database drop out of matching when this migration is applied,
  until their documents are verified and they accept the Code (DECISIONS P2-3).
- Compliance scores follow the prototype's weights. They're for display; matching uses the rule
  in P2-1.

## Phase 3: Existing-business route
Status: **approved and committed (`59c5e61`). Not verified with real sign-in.** Decisions
P3-1 to P3-24 and conflicts C19 to C21 are in `docs/DECISIONS.md`. Migrations:
`supabase/migrations/20261211000000_health_audit.sql` and `20261212000000_website_fixes.sql`
(not yet applied anywhere).

- [x] Health audit landing (`/health-audit`): run the free audit, or skip to procurement. Open
      **without an account** (product owner's decision, P3-2); "already trading" on the front door
      goes straight there
- [x] GDPR consent gate: the prototype's "Your data, your choice" notice, stored with its wording
      and version; declining blocks the audit (in the database too) and offers procurement;
      withdrawing deletes the audit data
- [x] Company lookup and confirmation: search by name or number, Companies House details,
      heads-up flags; other countries typed by hand (P3-5); a labelled sample company without a key
- [x] 18 sources, each marked checked, sample data, not checked or not available yet (P3-1). Real
      checks: Companies House (status, accounts and confirmation deadlines, directors, PSCs,
      charges, insolvency, SEIS age signal), website (reachable, HTTPS and certificate expiry,
      HSTS, legal disclosures, cookie consent against trackers, privacy policy, mobile, search
      basics, structured data, lead capture), DNS (SPF, DMARC, MX)
- [x] Pillar health score (8 pillars from the prototype; unscored without data, P3-3), Claude or
      template summary, quick wins, detailed findings by pillar, 90-day plan
- [x] Deepen the audit (signed in): accounts and contracts read by Claude and checked by the owner,
      or typed without Claude (files not kept); Xero, QuickBooks and open banking as labelled
      sample data in demo mode and "Request access" otherwise (P3-8); re-run keeps earlier audits
      and each finding's progress
- [x] Service needs feed procurement: "Let SMB handle this" on each finding orders the service's
      standard package or opens the request wizard filled in from the finding; the request is
      linked, the finding shows "SMB is on it" and is marked done when the job is signed off
- [x] Signing up keeps a signed-out audit (moved into the new business with its consent)
- [x] **SEO crawl** (added 9 Dec 2026 at the product owner's request, P3-18): up to 10 pages,
      robots.txt, sitemap and link checks; every issue listed on a new SEO tab; one check per area
      in Digital Presence
- [x] **SEO fixes through WordPress** (P3-19 to P3-25): the owner connects WordPress in one click
      (WordPress's own approval screen, in a popup) or with an application password (encrypted,
      revocable); the "Let SMB fix some of your SEO issues" card shows on the Overview and SEO tabs; Claude suggests alt text for images that have
      none (file name or blank without Claude); the owner edits, ticks and applies up to 10% of the
      issues (staff setting, placeholder); every fix can be undone; demo mode simulates it
- [x] Staff "Health audits" page; audit runs and claims in the event log; daily clean-up of
      expired signed-out audits
- [ ] **Verified with real sign-in** on a Supabase project, and with a real Companies House key
- [ ] Open banking / Xero / QuickBooks connections (needs a provider, B5)
- [ ] **SEO fixes against a real WordPress site** with a real application password (tested only
      against a fake WordPress in unit tests, and API discovery against wordpress.org/news)

**Done when:** an owner can go from "already trading" to an awarded job, and declining consent
blocks the audit but still allows procurement.

### Verification (9 Dec 2026)
- `npm run check`: type-check, lint and 267 tests pass: 126 database tests (25 new for the audit)
  and 141 unit tests (64 new: every audit check, scoring, quick wins, plan, carry-over, the 18
  sources, and the website reader and its address guard).
- `npm run build`: passes.
- Database tests (PGlite, all migrations + seed): no audit saved and no evidence added without
  consent; **declining blocks the audit while an RFQ can still be sent**; only the business itself
  (a customer) can save its audit; nobody writes audits or findings directly; another business,
  a supplier or a visitor can't read it, staff can; a finding links only to the business's own
  request (not even through a re-run) and is closed when that job is signed off; a visitor's audit
  is reachable only with their key, which is never stored, always starts with open findings,
  expires after 30 days and is limited to 5 an hour; withdrawing deletes audits (and evidence) but
  not requests; claiming on sign-up moves the audit and consent, only into the claimant's own
  business, once; rate limits; clean-up only by the scheduled run; customers still can't read
  supplier prices or markup.
- Website reader against real sites: gov.uk and example.com read correctly (redirects, certificate
  days, HSTS, SPF, DMARC, MX); `localhost`, `127.0.0.1`, `169.254.169.254`, a non-standard
  port, and public names that resolve to loopback (`localtest.me`, `127.0.0.1.nip.io`) are all
  refused; a missing domain gets a plain message.
- Browser walk-through against the production build in demo mode (21 steps, all pass, no console
  or server errors), each persona in its own browser: "already trading" goes to the audit with no
  login; the consent notice; **a visitor and a signed-in customer each decline, can't reach the
  search or confirm pages, and still raise a request**; a visitor agrees, finds the (sample)
  company with heads-up flags, is refused private website addresses, runs the audit with real
  checks of example.com, and sees the score, honest source list, findings, plan and the sign-up
  prompts; another browser can't open it; signing up keeps it in the new portal; typed accounts,
  a contract and a sample bank feed add net liabilities, debtor days (with cash freed worked out
  from their figures), an auto-renewal alert and overlapping subscriptions on a re-run; **"Let SMB
  handle this" orders the website package from a finding, the job is awarded to Pixel & Post,
  delivered, signed off, and the finding shows Done**; "customise" opens the wizard filled in and
  sends an RFQ linked to the finding; staff see the audit and the events; withdrawing deletes the
  audit and keeps the request; an Irish business is entered by hand and isn't scored without data;
  the lookup limit kicks in.
- The Phase 1 (34 steps) and Phase 2 (19 steps) walk-throughs still pass.
- Fixed during verification: negative amounts showed as "£-2,000" (now "-£2,000", everywhere);
  refused audit attempts counted towards the hourly limit; company lookups from the confirm page
  weren't limited; someone who had declined and came back didn't see that, or the way to
  procurement.
- Not yet checked: the migration on a hosted Supabase project, real sign-ins, a real Companies
  House key, Claude reading real accounts and contracts, and the scheduled clean-up.

### Verification of the SEO crawl and WordPress fixes (9 Dec 2026)
- `npm run check`: type-check, lint and 310 tests pass: 139 database tests (13 new) and 171 unit
  tests (30 new).
- `npm run build`: passes.
- Unit tests: every SEO issue kind, robots.txt and sitemap reading, entity decoding, the 10%
  allowance (at least 1, safe fixes only, home page first), alt text from file names; encryption
  (wrong key and tampering refused); the WordPress connector against a fake WordPress: API
  discovery (never on another site), login and Editor check, finding an image by any of its
  sizes, adding alt without touching anything else, **all-or-nothing apply, exact undo, and
  refusing to overwrite or undo anything edited in WordPress since**.
- Database tests: only staff change the fix share (0 to 100%); connecting needs consent, a
  customer business of your own and HTTPS, one per business; the encrypted password is readable by
  the business's members only (not staff, not other businesses) and never reaches the event log;
  fixes only for your own audits, start as suggestions, can't be rewritten or deleted; withdrawing
  consent disconnects and drops pending fixes but keeps the record of changes made.
- Live crawls: gov.uk, wordpress.org, bbc.co.uk, python.org, apache.org, paulgraham.com and
  example.com, each within about 20 seconds; sitemaps and robots.txt found where they exist.
- Browser walk-through in demo mode (16 steps, passing 3 runs in a row) on paulgraham.com: the
  crawl runs; findings show one SEO check per area; the SEO tab lists every issue; visitors are
  asked to sign up; after sign-up the allowance is 10% of the issues; connecting refuses another
  site and plain HTTP; suggestions appear unticked; nothing ticked means nothing applied; an
  edited and a suggested fix are applied and shown with before and after, labelled simulated;
  undo; the SEO tab marks fixed issues; another business can't see them; staff lower the share to
  1% and the owner is stopped at the new limit; disconnecting keeps the record of fixes made.
- The Phase 3 walk-through (21 steps) still passes.
- Fixed during verification: confirmation messages vanished when the form was replaced (connect,
  disconnect, undo now show them on the page); a stray control character broke sitemap detection;
  numeric HTML entities (`&#124;`) showed in titles; a brief DNS failure failed the whole audit
  (now retried once); redirects could have carried a password to another site (now stripped).

### Known behaviour
- Without `COMPANIES_HOUSE_API_KEY` every search returns the same labelled sample company.
- Visitors share limits per address, so several people behind one office connection share them.
- Claude's summary is used only if it adds no £ amounts beyond the findings; otherwise the template.
- The SEO crawl adds up to about 20 seconds to an audit of a slow site.
- Images from a theme or page builder (Elementor, Divi) aren't in WordPress's media library or page
  content, so the connector reports them as "needs fixing by hand".
- Caching plugins can hide a fix on the live page for a while; the fixed list says so.
- One-click WordPress connection needs SMB on HTTPS; on `http://localhost` use the application
  password option (demo mode simulates the approval).

### One-click connection and the Overview card (9 Dec 2026)
- `npm run check`: 312 tests pass (2 new: finding WordPress's approval screen on the same site
  only, and the approval link). `npm run build` passes.
- Against real sites (read-only): wordpress.org/news and make.wordpress.org/core advertise their
  approval screens, and the connector finds them.
- Browser walk-through (18 steps, all pass): the fix card shows on the Overview for visitors
  (sign up) and customers (Connect WordPress); **a real click opens the WordPress popup, the
  (simulated) approval comes back, the popup closes and the page shows the connection**; with
  popups blocked the same window goes and comes back; a forged answer is refused; the application
  password option still connects.
- Not yet checked: approving on a real WordPress site, which needs SMB served over HTTPS.

## Phase 4: Startup route
Status: **committed (`d5bcd1f`). Not verified with real sign-in.** Decisions
P4-1 to P4-10 and conflicts C22 and C23 are in `docs/DECISIONS.md`. Migration:
`supabase/migrations/20261213000000_startup_toolkit.sql` (not yet applied anywhere).

- [x] Startup toolkit (`/toolkit`), open **without an account** (product owner's decision, P4-2);
      "I'm starting a business" on the front door goes straight there. A visitor's roadmap is kept
      on their browser and saved to the business when they sign up
- [x] Onboarding profile with the prototype's questions: idea, sector, where you are now,
      employees, VAT
- [x] 13 stages in five phases (Foundation, Formation, Establish, Growth, Maturity) with the
      prototype's checklists, a timeline, "Stage N of M", Previous / Next, "Mark stage complete"
      and "Reset journey"
- [x] Structure decision (Sole Trader, Limited Company, LLP, Partnership, with "good for" and
      "watch out"): **sole traders skip the whole Formation phase** (C22); only limited companies
      and LLPs choose where to register; "You chose: X · Change"
- [x] Status pills per stage (Not started, In progress, Done), "Exit-ready" for the journey, and
      impact tags (placeholder mapping, P4-4)
- [x] "Get AI advice for this stage": Claude's 4 next steps, or the open checklist without Claude
      (P4-6); "Talk to an SMB Advisor" / "Ask an advisor" link (placeholder, P4-5)
- [x] Services on each stage: signed-in customers **Order** a standard package or **Get a quote**
      (the wizard filled in from the stage); the request is linked to the stage, shown with its
      status, and **signing the job off ticks the checks it covers** ("Done through SMB", P4-7)
- [x] Recurring obligations page, filtered by structure, staff and VAT (P4-9)
- [x] Placeholder formation supplier (Kestrel Formations) with sample packages in the seed and
      demo data, and a demo persona for it (P4-3)
- [x] "Startup toolkit" in the customer menu (My journey, Recurring obligations); roadmap changes
      in the event log
- [ ] **Verified with real sign-in** on a Supabase project

**Done when:** a founder can go from "new business" to ordering company formation, and the
roadmap reflects it.

### Verification (9 Dec 2026)
- `npm run check`: type-check, lint and 346 tests pass, including 22 new unit tests (stages,
  visibility for each structure, start points, navigation, ticks from signed-off jobs, status,
  Exit-ready, obligations, the advice fallback, and that every service is a real procurement
  category) and 12 new database tests.
- `npm run build`: passes.
- Database tests (PGlite, all migrations + seed): a customer starts and changes only their own
  roadmap; another business, a supplier, staff or a visitor can't start, change or delete it;
  staff can read it, other businesses and suppliers see nothing; only valid answers, and a
  jurisdiction only for a limited company or LLP; checks stay in range; **a request can be linked
  only by the business that raised it**, links can't be rewritten; changes are in the event log;
  resetting clears ticks but keeps request links.
- Browser walk-through against the production build in demo mode (20 steps, all pass, no console
  or server errors): **"I'm starting a business" opens the toolkit with no login**; onboarding
  refuses an empty idea with the prototype's message and builds a 12-stage roadmap; ticks are
  kept; advice is shown (checklist fallback, Claude not connected); **choosing Sole Trader removes
  Where to Register, Formation & Banking and HMRC & Tax**, and obligations show only bookkeeping
  and self-assessment; changing to Limited Company brings them back, UK is chosen, and
  Corporation Tax and the confirmation statement appear; a visitor sees the services but must
  sign up to order; **signing up keeps the roadmap** and opens it in the customer portal; **the
  founder orders "Company formation: essentials" from the Formation stage** (terms and letter of
  engagement), and the stage shows the request as Underway and In progress; **Kestrel Formations
  delivers, the founder signs off, and three formation checks are ticked "Done through SMB"**;
  ticking the other two marks the stage Done in the timeline; "Get a quote" for the bank account
  opens the wizard filled in from the roadmap with its standard package; marking a stage complete
  moves on; suppliers and staff are told the toolkit is for businesses; staff see the roadmap
  changes in the event log; "Reset journey" starts again.
- The Phase 1, 2 and 3 walk-throughs and the SEO walk-through still pass.

### Known behaviour
- A visitor's roadmap lives in one browser; clearing cookies or switching device loses it until
  they order something.
- Signing in through an emailed link that goes straight to another page saves the roadmap the
  next time the toolkit is opened.
- Advice falls back to the checklist after 20 requests an hour from one business or address.

## Free without an account (after Phase 4)
Status: **committed (`257be91`).** Product owner, 9 Dec 2026: "No need to signup
keep everything free… Main thing for earning is Let SMB fix this part". Decisions P3-26 to P3-28;
P3-2, P3-11, P3-12 and P4-2 updated.

- [x] No sign-up prompts anywhere: the audit, findings (done, dismiss, reopen), deepening (accounts,
      contracts, sample connections), connecting WordPress (one click or password), the free SEO
      fixes and the toolkit all work signed out
- [x] Kept on our server against the browser's random key (httpOnly cookie, only its hash stored),
      12 months after the last visit (placeholder); each visit renews it; the daily run deletes the
      rest
- [x] "Let SMB handle this", Order and Get a quote ask only for an email and business name ("Where
      should we send updates about this job?") and come back to the same page
- [x] Ordering moves the visitor's audit, evidence, website connection (unless the business has one),
      encrypted password, fixes and roadmap into the business
- [x] Consent notice v2 (`audit-2.0`) says how long it's kept and that the website login is stored
      encrypted
- [x] Migration `20261214000000_free_without_account.sql` with RLS, tested in PGlite
      (`supabase/tests/free-without-account.test.ts`)

### Verified
- `npm run check` (362 tests) and `npm run build` pass.
- Database tests: visitors reach evidence, connections, passwords and fixes only with their own key;
  nothing before consent; no files kept for visitors; only status and outcome of a fix can change;
  the table of visitor keys is readable by nobody; opening an audit renews it to 365 days;
  withdrawing deletes it all; ordering moves it all and keeps a business's own connection; the
  clean-up deletes only visitors not seen for 12 months.
- Walk-throughs in demo mode: SEO 19/19 (a visitor connects WordPress, makes and undoes fixes,
  then "Let SMB handle this" asks only for an email and business name and the fixes and connection
  come across); Phase 3 22/22 (a visitor dismisses and reopens a finding, types their accounts,
  then orders and lands back on the finding with its packages); Phase 4 20/20; Phase 1 34/34;
  Phase 2 19/19. No page a visitor sees says "Sign up".

## Phase 5: Customer dashboard
Status: **approved and committed. Not verified with real sign-in.** Decisions
P5-1 to P5-12. Migration `20261215000000_customer_dashboard.sql` applied to the live database
(10 Dec 2026).

- [x] Overview (`/dashboard`, now the customer's home and in the menu): business health score with
      pillars (or the free audit offered), next on your critical path, six tiles (Cost, Time,
      Quality, Satisfaction, Procurement pipeline, Risk & compliance), each one number and one flag,
      quick wins with "Let SMB handle this"
- [x] Section (`/dashboard/[section]`): four KPIs, a breakdown chart, recommended actions linked to
      the finding or job, the procurements behind the numbers, tabs to the other sections. Every KPI
      and every bar opens the exact records behind it (`?kpi=`)
- [x] Record: the request page gains a Time, Cost, Quality and Satisfaction card and its pipeline
      stage (Recommended → Planned → Quotes requested → Underway → Completed), alongside its scope,
      milestones, documents and main action
- [x] Metric snapshots that store their source record ids (`metric_snapshots`), replaced whenever
      the figures behind them change, so a finished job or a supplier's update shows straight away
- [x] Only real figures: nothing invented where we hold no data (P5-1 to P5-3)

### Verified
- `npm run check` (391 tests, including 19 new rules tests in `src/lib/dashboard/domain.test.ts`)
  and `npm run build` pass. Database tests: 176 across 8 files, including
  `supabase/tests/customer-dashboard.test.ts` (members and staff read the figures; other
  businesses, suppliers and visitors don't; only members of a customer business save them, only
  through the function; source ids checked; customers still can't read pricing tables or markup).
- Phase 5 walk-through 13/13 in demo mode: the dashboard is in the menu; the overview shows six
  tiles with no invented numbers; a tile opens its section; **every KPI and every bar in all six
  sections lists exactly the records behind it** (counts equal the records listed, £ figures equal
  the sum of the records' prices), before and after the changes below; a procurement opens as a
  record with its stage and scores; **a supplier completing milestones, the customer accepting
  and signing off updates the numbers** (sign-off flag, then Satisfaction 4.7 / 5, Quality
  5.0 / 5, Time 100%, pipeline 1 completed, the job's record "Completed"); running the audit fills
  in the health score, risk alerts (each opening its finding) and recommendations; another business
  sees only its own records; suppliers are sent to their portal; no browser errors.
- The Phase 1 (34/34), 2 (19/19), 3 (22/22), 4 (20/20) and SEO (19/19) walk-throughs still pass.
- Checked by eye in light and dark mode.

### Known behaviour
- A customer who hasn't answered the front-door question is still asked it first; the dashboard
  is their home after that.
- Only the latest snapshot is kept, not a history of figures over time.

## Phase 6: AI concierge
Status: **approved and committed (`baa538e`). Not verified with real sign-in or Claude.** Decisions P6-1 to P6-11. Migration `20261216000000_concierge.sql` applied to
the live database (10 Dec 2026).

- [x] Conversational intake (`/concierge`), free with no account: one question at a time, with the
      prototype's wording. Starting a business: idea or name, website ("Not yet"), then idea,
      launch, raise or set-up. Up and running: company, website ("We don't have one"), then grow,
      profit, expand, risk, invest or team. Each goal has its follow-ups; any answer can be typed
- [x] Branches: profit, "all handled" never asks to connect Xero or QuickBooks, "I'd like help"
      offers them; expand says whether SMB forms companies in that country and adds its formation,
      trademark and accounts tasks; a goal in their own words; "do you provide services to other
      businesses?" only when it fits, leading to supplier sign-up
- [x] Free report per goal: headline, findings, the Companies House name check (new businesses),
      the health audit's real findings (established), the upside range with its working (grow),
      kinds of competitor, quick fixes. Claude with checks, or the prototype's report without it
- [x] Task plan (`/concierge/plan`) by the seven categories: all, quick wins, important, completed;
      tick, star, add and remove your own; free tools; "Let's fix this" opens the request with the
      service filled in (visitors give only an email and business name) and shows "In hand with SMB"
- [x] Hand-offs: new → the toolkit with the idea filled in; established → the health audit with
      name and website filled in (through consent); supplier → panel sign-up with the name filled in
- [x] Everything comes across on the first order (before the audit claim, which forgets the key)

### Verified (10 Dec 2026)
- `npm run check` passes: 449 tests, including 44 new rules tests in
  `src/lib/concierge/domain.test.ts` (every goal on both routes reaches a report, both profit
  branches, expand, the supplier question, typed answers, stale answers, fallbacks, tasks, the
  upside working) and 14 database tests in `supabase/tests/concierge.test.ts` (members and staff
  read a plan, only members change it, suppliers and others can't, visitors only by key, claim on
  first order keeping a business's own, 12-month clean-up). `npm run build` passes.
- Phase 6 walk-through 24/24 in demo mode, without Claude: front door → concierge → first answer →
  report → first task on the plan; all four startup goals; grow with three follow-ups, then the
  audit run from the report and the upside range appearing (£7,200 to £16,550 a year, with the
  working); the supplier question asked once and only for an accountancy; both profit branches;
  Germany and an unknown country; risk, invest, team (typed), a goal in their own words; plan
  filters, tick, star, add, remove; toolkit, audit and supplier hand-offs with details filled in;
  "Let's fix this" as a visitor → contact details → request filled in → package ordered → "In hand
  with SMB", with the whole conversation now saved to the business; another visitor sees nothing;
  start over; a signed-in customer; suppliers kept out; no browser errors. Checked by eye in light
  and dark mode.
- The Phase 1 (34/34), 2 (19/19), 3 (22/22), 4 (20/20), 5 (13/13) and SEO (19/19) walk-throughs still pass.

### Known behaviour
- Reports are written when the goal's last question is answered; audit findings and the upside
  range are read live, so running the audit later updates earlier reports.
- The concierge doesn't look anyone up by itself (P6-8).
- Fixed on the way: the audit's consent step now keeps the company name and website it was given.

## Phase 7: Accountant portal
Status: **built, verified in demo mode and committed; stopped for review. Not verified with
real sign-in or Companies House.** Decisions P7-1 to P7-11 and C24. Migration
`20261217000000_accountant_portal.sql` applied to the live database (10 Dec 2026), with practices
switched off (`signed_off` false). On the live
site, practices stay switched off until B6 is signed off (P7-5).

**Done when:** no audit runs for a client without a consent record, and referred revenue is
attributed to the accountant. **Both met** (see Verified).

- [x] Practices and accountants: staff add a practice and invite its first accountant by email
      (Staff console → Practices); more accountants by further invitations. The accountant accepts
      at `/join/accountant?invite=…`, once, with that email only. No self sign-up (P7-10)
- [x] Client import (`/practice/import`): a CSV file or pasted list from practice software, up to
      500 rows. A preview before anything is saved: each number matched with Companies House
      (labelled sample without a key), a number found from an exact name, duplicates in the file
      and on the list skipped, bad numbers and emails flagged
- [x] De-duplication across practices: one practice holds each company, the first to bring it in.
      Others can list it, marked "With another practice" without saying which, and can't ask, check
      or be credited (P7-2)
- [x] Consent collection: "Ask for consent" emails each client a private link
      (`/invite/[token]`, no account). The client reads exactly what they agree to, and says yes or
      no; the wording is stored with their answer. Withdrawing from the same link deletes the check
- [x] Batch health checks for consenting clients only: ten at a time, with each skipped client
      counted and the reason given. The client book is ranked by health score, weakest first
- [x] Client invites with findings filled in: "Send results" emails the score and the most serious
      findings; the link shows the results and "Join Start My Business, free" (email and business
      name). Joining moves the health check into their new business
- [x] Referral attribution: what referred clients pay (customer price) for jobs awarded after
      joining, in progress and completed, per client and in total (`/practice/referrals`) and per
      practice for staff. No supplier prices, markup or individual jobs; no referral fees (P7-4)
- [x] The B6 switch: `practice_settings.signed_off`, off; set only by a database admin (P7-5)

### Verified (10 Dec 2026)
- `npm run check` passes: 498 tests, including 19 new rules tests in
  `src/lib/practice/domain.test.ts` (reading CSVs from practice software, de-duplication, each
  step of a client, who may be checked, the batch split, ranking, referral totals) and 30
  database tests in `supabase/tests/accountant-portal.test.ts`. `npm run build` passes.
- **No health check without consent**, in the database: refused before the client answers, for an
  accountant who tries to record consent themselves (directly or as their practice), for a client
  with no company number, for another practice's client, and after withdrawal (which also deletes
  the saved check). A final test confirms every check saved had a "yes" consent record at the time.
- **Referred revenue**, in the database: the customer price of jobs after joining, in progress
  (£1,650) and completed (£345.50) only, not cancelled, still quoting, before joining or another
  business's jobs; only that practice and staff see it; a practice stops seeing a client's figures
  if they withdraw; practices can't read jobs, quotes, prices or markup; customers still can't
  read supplier prices or the markup.
- Also in the database: nothing before the B6 switch; only staff add practices; invitations work
  once, for their own email; one practice holds each company; a practice never sees another's
  clients; a client reaches only their own record through their link; the link changes when
  results are sent; the daily clean-up keeps client consents.
- Phase 7 walk-through 25/25 in demo mode, without Companies House or Claude: staff add a practice
  → the accountant accepts (wrong email refused, link works once) → other roles kept out → a CSV
  with a duplicate, a company another practice holds, one already listed, a bad number and a bad
  email → 5 imported, re-import adds nobody → **checks refused before consent** → consent asked →
  one client agrees, one says no → **the batch checks only the one who agreed** and says why the
  rest were skipped → results sent (old link stops working) → the client joins with just an email
  and lands on their health audit → orders a £460 package → **£460 credited to the practice**,
  and staff see £2,455 for the practice (with the sample client's £1,995) → another practice sees
  none of it → the client withdraws: check deleted, no new one runs, figures hidden from the
  practice → a client removed; no browser errors. Checked by eye in light and dark mode.
- The Phase 1 (34/34), 2 (19/19), 3 (22/22), 4 (20/20), 5 (13/13), 6 (24/24) and SEO (19/19)
  walk-throughs still pass.

### Known behaviour
- Joining from the results link finishes in the same browser (the link is remembered in a cookie
  for a day), as with the free health audit.
- Someone already signed in to SMB isn't credited through a client link (P7-9).
- The staff Practices page lists accountants from their accepted invitations, because staff
  can't read other people's profiles. Not yet tried against the live database.

## Supplier database and quotations update (U1 to U6)
The update described in `docs/UPDATE_SUPPLIERS.md` (11 Dec 2026). SMB becomes the only name a
customer sees. Suppliers sit behind it in a staff-only supplier database, and customers get
ready-priced quotations. It's built one stage at a time, like the phases. Each stage ends with
`npm run check`, `npm run build`, its done-when test and this file updated, then stops for
review. The product owner's answers are S1 to S7 in `docs/DECISIONS.md`.

| Stage | What gets built | Done when | Status |
|---|---|---|---|
| **U1** Supplier table | One row per supplier service; source labels; service types; 30% markup and customer price; inline editing with history; filters | Staff can edit any cell, the change is saved with a new timestamp, and customers can't read any of it (database test) | approved and committed (`ad5ccd0`) |
| **U2** File import | Upload any file type, Claude extraction, preview with new and changed rows, confirm | A CSV, an Excel file, a PDF and a photo of a price list each import correctly after review | approved and committed; CSV, Excel and PDF verified without Claude; photo waiting for Claude credit |
| **U3** Mailbox sync | Connect the three uci-ltd.com mailboxes (Microsoft 365), scheduled checks, supplier-email filter, updates, price history and change alerts | A test email with a new price updates the row, keeps the old price in history, and alerts staff | not started |
| **U4** Customer quotations | Split requests into services, match, one quotation per service, customer price, SMB service page fallback, supplier identity hidden on every customer screen, email and database rule | A request for "SEO and a logo" shows two quotations with only those services, and no customer screen or email contains a supplier's details | not started |
| **U5** Supplier emails and Pending | Emails from sarah.knight@startmybusiness.com with Accept and Decline, Pending and Approved, approval email to the customer, 48-hour response deadline | A supplier clicks Accept, the customer's quotation becomes Approved and they get an email | not started |
| **U6** Job board | Drag-and-drop board, priority order, supplier capacity, round robin by hand and automatic | A full or silent supplier's job passes to the next supplier, and the new supplier receives the email | not started |

U1 comes first because everything else reads from the supplier table. U4 to U6 can't be fully
tested until the table has real data, from imports (U2) or email (U3).

### Where customers can see supplier details today (all change in U4)
Found on 11 Dec 2026 by reading the code and the live database's rules. No customer can read a
supplier's own price or the markup as a field anywhere. What leaks is names, the panel directory
and free text the supplier writes.

**Database rules and functions**
- `suppliers`, policy "customers read approved suppliers": name, services, location, regulator,
  notes, price band, typical days, ratings, KPIs, tier and job count.
- `supplier_terms`, policy "customers read approved suppliers' terms", and the storage policy
  "customers read supplier terms files" (`contracts` bucket): terms and engagement letters. These
  name the supplier and usually give their address and contact details.
- `quotes` ("customers read quotes on their requests"): `supplier_id` and the supplier's
  free-text `notes`.
- `request_invites` ("customers read invites on their requests"): `supplier_id`, fit and the AI's
  reason, which can repeat the supplier's details.
- `procurement_requests.awarded_to`, `milestones.supplier_note` and
  `change_requests.description`: the awarded supplier's id and their free text.
- `event_log` ("members and staff read events"): request, invite and milestone history is
  logged against the customer's business, so customers can read `supplier_id`, fit, reason and
  supplier notes there.
- `package_offers(cat)`: returns `supplier_id` and `supplier_name` with each package.
- `matchable_suppliers()`, `supplier_org()` and `supplier_eligible()`: anyone can call them,
  including signed-out visitors. They return supplier ids and services, not names.

**Screens**
- Approved suppliers (`/procurement/suppliers`): the whole panel, with names, services, location,
  regulator, price band and named ratings.
- New request wizard: "Delivered by …" on packages; matched suppliers with name, fit and reason,
  regulator, ratings, jobs and price band.
- Package order page (`/procurement/new/order/[packageId]`): supplier name, ratings and terms.
- Request page (`/procurement/requests/[id]`): the awarded supplier's name; the quotes table
  with names, named track records and quote notes; the terms comparison; which suppliers were
  asked, which declined and why; the supplier's milestone notes; change requests in the
  supplier's own words.
- Award page (`/procurement/requests/[id]/award/[supplierId]`): name and terms.
- Requests tables (`/procurement`, `/procurement/requests`) and the dashboard's procurements
  table: supplier name per job.
- Dashboard Quality section: "Quality score by supplier" bars with supplier names, also saved in
  `metric_snapshots`.
- "Let SMB handle this" on an audit finding, and the toolkit's services: "Delivered by …" and
  "By …".
- The terms file route (`/files/terms/[id]`): any signed-in customer can download them.
- Demo mode only: the demo bar lists the sample supplier personas.

**Emails to customers**
- `quoteReceived` names the supplier.
- `changeRaised` (from a supplier) gives the supplier's change description, word for word.

**Server actions and AI**
- `matchSuppliersAction` sends every approved supplier's full record to the browser, not just
  what's shown.
- `listPackagesAction` returns supplier names for any service.
- `explainQuotesAction`, `compareTermsAction` and the AI matching reason name suppliers and
  summarise their terms and notes.

**Free text that can carry a supplier price.** The supplier's change-request form suggests
"e.g. Scope expanded. Proposing +£200.". That figure is in supplier prices, and the customer reads
the text beside the marked-up price. Quote notes, milestone notes and terms documents can also
contain anything the supplier types. U4 needs to stop passing supplier free text to customers
unchecked, or have staff pass it on.

### U1: Supplier table
Status: **approved and committed (`ad5ccd0`), deployed.** Migration
`20261218000000_supplier_database.sql` applied to the live database on 11 Dec 2026: 26 rows
copied in (6 with a package price, 20 services with no price yet). Decisions U1-1 to U1-9.

- [x] `supplier_services`: one row per supplier service, with the service name and type,
      description, price, currency, timeline, markup (30% by default) and customer price. The
      database works out the customer price (price × (1 + markup), rounded to whole units), so
      nobody can edit it. Each row also stores its source (Self-registered, File import, Email or
      Added by staff) with the file name or email address, and when it was last updated, by whom
      and how.
- [x] Supplier name, email and phone stay on the supplier, so editing them on one row changes
      every row for that supplier. Phone is new (`supplier_private.phone`).
- [x] Self-registered suppliers' standard packages fill the table themselves. A new package adds a
      row, and a supplier's price change updates the row and is logged as "by the supplier". A
      service a supplier offers without a package gets a row with no price.
- [x] History: one line per changed field (old value, new value, when, who and how), including
      name, email and phone changes, row creation and removal. Nobody can edit or delete it,
      staff included.
- [x] Existing suppliers and packages were copied in when the table was added. Each row is
      logged as "Copied in when the supplier table was added".
- [x] Rules: SMB staff only. Customers, suppliers, accountants and signed-out visitors can't
      read or change the table or its history. Customers still can't read any supplier price,
      markup or contact details.
- [x] The platform-wide default markup is now 30% (B1), no longer a 15% placeholder. Every demo
      customer price has moved with it (for example £400 → £520).
- [x] Staff page `/staff/supplier-database` ("Supplier database" in the staff menu):
      - search, filters (service type, source, supplier, currency) and sortable columns;
      - inline editing of every cell: Enter or leaving the field saves, Escape cancels;
      - hover or focus on a row shows its source and last update;
      - "Add a supplier service", which works out the service type from the name;
      - a page per row with its details, full history and Remove.
- [x] Demo mode: two labelled sample suppliers show the File import and Email sources beside the
      existing sample panel.

**Tests.**
- `supabase/tests/supplier-database.test.ts`: 27 database tests. They cover the copy-in, who can
  read and write what, the timestamp and per-field history on every kind of cell, the customer
  price, package sync, contact history, removal and history that can't be changed.
- `src/lib/supplier-db/domain.test.ts`: 25 unit tests. They cover parsing each cell, service-type
  detection, filters, sorting and describing history lines.
- The Phase 1 database tests' expected prices moved from 15% to 30%.
- `npm run check`: 27 files, 550 tests pass. `npm run build` passes.

**Walk-throughs (demo build, port 3100, every key blanked):** U1 17/17, Phase 1 34/34, Phase 2 19/19,
Phase 3 22/22, Phase 4 20/20, Phase 5 13/13, Phase 6 24/24, Phase 7 25/25, SEO 19/19. The U1 walk
covers filters, search and sorting; editing each kind of cell, including a refused value and
Escape; supplier-wide name, email and phone changes; history; adding and removing a row; a
supplier's own price change; light and dark screens; and that customers, suppliers, accountants
and visitors can't open the page.

**Known behaviour to review.**
- If staff change the service type of a self-registered supplier's row, the row stays. It isn't
  recreated under the old type.
- A supplier's later package price change overwrites a staff edit to that row's price. Both are in
  the history.
- The 30% change affects every customer price shown in the procurement flow, not only the new
  table.
- The walks earlier today ran once with the live Claude and Resend keys. A few real Claude calls
  were made, and Resend will have refused the emails, which went to example addresses from an
  unverified domain. The walk runner now blanks every key.

### U2: File import
Status: **approved and committed (`8de5fab`), pushed. Migration
`20261219000000_supplier_imports.sql` applied to the live database (11 Dec 2026).** Decisions U2-1 to U2-10.

- [x] "Import a file" on the supplier database opens `/staff/supplier-database/import`.
- [x] Files: Excel, CSV, PDF, Word, photos and scans, and saved emails (.eml and .msg), up to
      20 MB. Files that can't be read (old .xls and .doc, .heic and others) get a message saying
      what to save them as.
- [x] Outside demo mode the browser uploads the file straight to a private, staff-only store,
      because Vercel refuses requests over 4.5 MB. The original is kept and linked from the rows
      it added.
- [x] CSV and Excel files are read by their column headings, with no Claude needed:
      - the heading row is found under a title;
      - "Rate (GBP)" gives the currency;
      - a supplier's name carries down a grouped list.
      If the headings aren't ones the rules know, Claude is shown just the headings and a few rows
      and works out the columns. If Claude isn't connected or can't be reached, the rules work
      them out from what's in each column (money, emails, phones, timescales, short and long
      text), and the preview says which column was taken as what. Columns can be missing or in
      any order, and the heading row can be missing.
- [x] Fix after release (11 Dec 2026): a CSV saved as UTF-16 (Excel's "Unicode text", some
      reporting tools) is now read, a tab-separated file keeps commas in its cells, and a file with
      no prices at all says "it doesn't look like a supplier price list" instead of asking for
      the columns to be renamed. Found by importing an SEO tool's links report on the live site.
- [x] A PDF whose prices are laid out as a table with headings is read by the same rules, with
      no Claude needed: the table is rebuilt from where each piece of text sits, text wrapped
      onto a second line joins its cell, and a one-supplier list takes the supplier's name, email
      and phone from the top of the page (the preview says so). The same goes for a table typed
      into an email (tabs, pipes or wide gaps).
- [x] Anything else (photos, scans, prices written in sentences) is read by Claude, one row per
      service per supplier. Claude copies each price as written; the rules then read it. "from £500",
      "per month", ranges and POA are flagged for a closer look.
- [x] Preview, grouped as Needs fixing, New supplier, New service, Changes (old value beside new),
      Supplier manages this price, and Same as now. Rows that need a closer look start unticked.
      Staff tick, untick and edit any row, then check their changes against the table again.
- [x] Import saves the ticked rows in one transaction:
      - new rows are labelled File import with the file name;
      - changes go into each row's history as "from a file import: <file name>", old value kept;
      - new suppliers are added unapproved (S7).
      A row someone changed after the preview is skipped, not overwritten, and the confirmation
      says so. Nothing is saved before Import.
- [x] Without Claude, CSV, Excel and PDFs or emails with a clear table still import. Photos,
      scans and prices in sentences get a message saying to save them as Excel or CSV, or add the
      rows by hand. If Claude can't be
      reached (no credit, a bad key, too busy), the page says so, instead of blaming the file.
- [x] Recent files: the last 20 uploads with who, when, how they were read and what was added and
      changed.
- [x] Sample files for made-up suppliers in `src/lib/supplier-db/samples/`: a CSV, an Excel
      file, a PDF, a photo, a Word document and a saved email.

**Tests.**
- `supabase/tests/supplier-imports.test.ts`: 20 database tests:
  - only staff can record imports, use the file store or save rows (customers, suppliers,
    accountants and visitors can't);
  - rows are labelled with the file name;
  - a second file's price keeps the first in the history;
  - new suppliers are unapproved and get no jobs;
  - rows changed or removed since the preview, and supplier-managed rows, are skipped;
  - one bad row saves nothing.
- `src/lib/supplier-db/import.test.ts` (34), `layout-table.test.ts` (7) and `read-file.test.ts` (12): file types, prices and
  currencies, finding columns, tidying and checking rows, matching, the preview groups, what gets
  saved, rebuilding a PDF's table from text positions, and reading every sample file.
- `npm run check`: 31 files, 627 tests pass. `npm run build` passes.

**Done-when check.**
- **CSV:** passed. The click-through imported `price-list-sample.csv` after review: 4 rows
  added and 2 changed. The supplier-managed row was refused, a "from" price and a POA row needed
  ticking, and staff corrected a service type and a price first.
- **Excel:** passed. `supplier-rates-sample.xlsx` imported 4 rows for 2 new suppliers.
- **PDF:** passed, without Claude. The click-through read `price-list-sample.pdf` by its
  headings: 4 services for "Meridian Web Studio (sample)", the name, email and phone taken from the
  top of the page, wrapped cells joined. The "from" price and the monthly price started unticked;
  staff ticked one and imported 3 rows.
- **Photo:** not verified yet. A photo can only be read by Claude, and the Claude account behind
  the key in `.env.local` has no credit: Anthropic refused the call with "Your credit balance is
  too low". The check is ready to run (photo, Word, email, a spreadsheet with unusual headings,
  and a PDF through Claude, about 5 calls) as soon as there's credit. Without Claude, a photo gets
  a message saying to save the list as Excel or CSV.

**Walk-throughs (demo build, port 3100, every key blanked):** U2 15/15 (after the PDF and column fixes; 13/13 before, with the rest), U1 17/17, Phase 1 34/34, Phase 2 19/19, Phase 3 22/22, Phase 4 20/20, Phase 5 13/13, Phase 6 24/24, Phase 7 25/25, SEO 19/19. All pass.

**Known behaviour to review.**
- The rules guess the service type from keywords. "Website translation" comes out as Website
  design; staff can change it in the preview, and their choice sticks. Claude chooses better
  when it reads the file.
- A saved email's attachments aren't read; import the attachment itself. U3 (mailbox sync) will
  read attachments.
- The browser uploads straight to Supabase Storage with a one-time link. That can only be tried
  for real once the migration is on the live database.
- Supplier compliance and terms uploads still go through the server, so on Vercel they'll fail
  over 4.5 MB, although the form allows 10 MB. That's from Phases 2 and 3; worth a separate fix.
