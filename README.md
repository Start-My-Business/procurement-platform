# Start My Business platform

The Start My Business platform, built from the SMB Boards prototypes. Visitors start at one
question, **"Is your business new, or already trading?"**, and land in one of three portals:
**customers** (procurement is the first module), **suppliers** and **SMB staff**. Modules not
built yet show in the sidebar as "Soon". Progress is tracked in `docs/PROGRESS.md`.

| Part | Choice |
|---|---|
| App | [Next.js 16](https://nextjs.org) (App Router, Server Components, Server Actions) + TypeScript |
| Styling | Tailwind CSS 4, with the SMB colours defined once in `src/app/globals.css` |
| Database & login | [Supabase](https://supabase.com): Postgres with row-level security, emailed sign-in links |
| AI | Claude API, called only from the server (`src/lib/ai.ts`) |
| Tests | Vitest for business rules (`npm test`) |
| Hosting | Vercel recommended (see "Deploying") |

## Building the rest with Claude Code

The full product spec is in `docs/BUILD_SPEC.md`, the original prototypes are in
`docs/reference/`, and `CLAUDE.md` holds the project rules Claude Code follows. The prompts to
use are in `docs/KICKOFF_PROMPT.md`.

## Quick start (demo mode, 2 minutes)

You need Node.js 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no settings, the app runs in **demo mode**: there's no
login, and sample data is kept in memory (it resets when you restart). A **"Viewing as"** bar at
the top switches between two customers, two suppliers (a web studio and a company formation
agent), an accountant at a sample practice, SMB staff and a signed-out visitor, so you can
try every portal. This is the quickest way to see the screens and work on the UI.

In VS Code, install the recommended extensions when prompted. Then press **F5** to run the
app with breakpoints in both server and browser code.

## Connecting the real services

1. **Create a Supabase project** at https://supabase.com, then:
   - Run every file in `supabase/migrations/` in the SQL editor, oldest first (or
     `npx supabase db push` with the Supabase CLI).
   - Run `supabase/seed.sql` to add the sample (placeholder) supplier panel.
   - Under **Authentication → URL Configuration**, add `http://localhost:3000/auth/callback`
     (plus your production URL later) to the redirect URLs.
2. **Get a Claude API key** at https://console.anthropic.com.
   For the business health audit, also get a free **Companies House API key** ("REST" key) at
   https://developer.company-information.service.gov.uk. Without it, company lookups return one
   clearly labelled sample company; the website and email checks are real either way.
   To let owners connect WordPress for SEO fixes, set **CONNECTOR_SECRET_KEY** to a long random
   string (it encrypts their application passwords). Without it, connecting is turned off.
3. `cp .env.example .env.local` and fill in the values.
4. Restart `npm run dev`. You'll now sign in with an emailed link. The first sign-in creates
   your business automatically: a customer business from the home page, or a supplier account
(pending SMB review) from "I'm a supplier".

**SMB staff** are the members of the "Start My Business" organisation (type `smb`). Nobody can
make themselves staff from the app. To try every role with your own sign-ins, follow the steps in
`supabase/dev-roles.sql`: it makes one account staff, approves a supplier (with sample
compliance documents) and adds a sample request for a customer.

**Supplier compliance reminders** run once a day from `GET /api/cron/compliance`. Set
`CRON_SECRET` and `SUPABASE_SECRET_KEY`, and have your scheduler send
`Authorization: Bearer <CRON_SECRET>` (Vercel Cron does this for you). Staff can also send due
reminders from the Suppliers page. The same run deletes signed-out health audits older than 30
days.

## Project layout

```
src/
  app/
    page.tsx                  Front door: "Is your business new, or already trading?"
    health-audit/             Business health audit, open without an account: consent, find the
                              company, confirm, results (overview and quick wins, detailed
                              findings, SEO, 90-day plan, deepen), a page per finding ("Let SMB
                              handle this"), results/[id]/fixes (SEO fixes: approve, apply,
                              undo), deepen/ (accounts, contracts, connections, website)
    toolkit/                  Startup toolkit, open without an account: onboarding, the 13-stage
                              roadmap (decisions, checklist, services to order or quote, advice),
                              obligations/ (recurring obligations for the founder's answers)
    welcome/                  The same question for signed-in customers who haven't answered
    join/supplier/            Supplier sign-up (pending until staff approve); ?email= from an
                              invitation fills in the address
    join/accountant/          An accountant accepting SMB's invitation to their practice
                              (?invite=); without one, what the portal is
    practice/                 Accountant portal: overview, client book (ask for consent, run
                              health checks, send results), clients/[id]/, import/ (CSV with a
                              preview), referrals/
    invite/[token]/           A client's own link from their accountant, no account needed:
                              consent, results, join free; withdraw
    home/route.ts             Sends each signed-in person to their own portal
    supplier/                 Supplier portal: overview (with onboarding steps), quotes, jobs,
                              packages, fee and terms, compliance documents, Code of Conduct,
                              performance (KPI targets)
    staff/                    Staff console: supplier compliance (list, and [id]/ to verify,
                              approve, suspend), the supplier database (one row per supplier
                              service, edited in place, with each row's history; import/ reads
                              a file and previews it before anything is saved), customer
                              monitoring, health audits, practices (add, invite accountants,
                              referred revenue), requests, packages, markup, event log, outbox
    files/terms/[id]/         Serves a supplier's terms PDF to people allowed to read it
    files/compliance/[id]/    Serves a compliance document to its supplier and to staff
    api/cron/compliance/      Daily expiry reminders and audit clean-up (needs CRON_SECRET)
    concierge/                AI concierge, free without an account: one question at a time →
                              a free report and tasks; plan/ (the task checklist), reports/
    (app)/                    Customer portal: sidebar layout + modules
      dashboard/              The customer's home: health score, next task, six tiles, quick
                              wins; [section]/ has four KPIs, a breakdown chart, actions and the
                              procurements behind them; ?kpi= lists the records behind a figure
      procurement/
        page.tsx              Overview: on-time %, budget, quality, to-dos, pipeline
        new/                  Wizard: standard package (order, or customise) or a custom
                              brief → AI-drafted scope → invite suppliers; new/order/ confirms
                              a package order
        requests/             List, and [id]/ for quotes, terms, scoring, award (with terms
                              acceptance), delivery, change requests, sign-off, and the job's
                              Time, Cost, Quality and Satisfaction (the dashboard's record level)
        suppliers/            Approved supplier panel
        actions.ts            Server Actions: every change goes through here
    login/, auth/callback/    Emailed-link sign-in
    globals.css               SMB design tokens
  components/ui.tsx           Shared buttons, cards, badges, form fields, tables
  components/action-form.tsx  Form that calls a Server Action and shows its error or result
  components/procurement.tsx  Procurement pieces shared by the customer and supplier portals
  components/compliance.tsx   Compliance checklist rows, documents table, KPI targets
  content/supplier-code-v1.ts The Supplier Code of Conduct text (version 1.0)
  content/audit-consent-v1.ts The health audit's data notice ("Your data, your choice")
  components/app-shell.tsx    Portal frame (sidebar, account box); menus in portal-nav.ts
  lib/
    procurement/domain.ts     Business rules (scoring, markup, statuses, metrics), unit tested
    procurement/kpi.ts        Supplier KPIs from the Supplier Code (Time, Quality, Satisfaction)
    procurement/supplier.ts   What the supplier portal shows (to-dos, badges), unit tested
    procurement/repo.ts       Data access for customers, suppliers and staff: Supabase version
    procurement/demo-store.ts Data access: in-memory demo version, same rules
    procurement/notify.ts     Emails to the other side when a request changes
    ai.ts                     Claude: scope drafting, supplier matching, which quote to pick,
                              terms comparison; each has a fallback without Claude
    compliance/requirements.ts What each service needs (documents, minimum cover, tier)
    compliance/domain.ts      Checklist, score, who can be matched, expiry reminders, KPI
                              targets, customer monitoring; unit tested
    compliance/repo.ts        Data access for supplier compliance: Supabase and demo versions
    compliance/reminders.ts   Sends due expiry reminders (staff button and the daily run)
    audit/domain.ts           Health audit rules: every check, pillar scores, findings, quick
                              wins, the 90-day plan; unit tested
    audit/sources.ts          The 18 sources and what was really checked for each
    audit/companies-house.ts  Companies House lookups (live with a key, labelled sample without)
    audit/website.ts          Reads the owner's website and DNS, and crawls up to 10 pages for
                              SEO, with a guard against private addresses; unit tested
    audit/seo.ts              Every SEO issue on the crawled pages (18 kinds); unit tested
    audit/wordpress.ts        The WordPress connector: finds an image, adds missing alt text,
                              undoes it; unit tested against a fake WordPress
    audit/fixes.ts, crypto.ts Suggest, apply and undo SEO fixes; encrypting the saved password
    audit/run.ts, ai.ts       Runs an audit; Claude summary and document reading, with fallbacks
    audit/repo.ts             Data access for audits: Supabase (business or visitor) and demo
    audit/visitor.ts          The signed-out visitor's key (cookie, 12 months) and claim on first order
    toolkit/domain.ts         Startup toolkit rules: stages, structure decision, status, ticks
                              from signed-off jobs, obligations; unit tested
    toolkit/repo.ts           A business's roadmap: Supabase and demo
    toolkit/visitor.ts        A visitor's roadmap (cookie) and saving it on first order
    toolkit/ai.ts, link.ts    Claude's advice per stage (checklist fallback); linking requests
    dashboard/domain.ts       Dashboard figures with the records behind each one, actions,
                              next task, record scores; unit tested
    dashboard/load.ts, repo.ts Gathers the inputs and keeps the metric snapshot up to date
    concierge/domain.ts       The concierge's question tree (rebuilt from the answers), fallback
                              reports, tasks, "Let's fix this" services, upside range; unit tested
    concierge/repo.ts, run.ts One plan per business or visitor key; writing reports, claiming
    concierge/ai.ts           Claude's report and goal matching (template fallback)
    practice/domain.ts        Accountant portal rules: reading the CSV, de-duplication, where a
                              client is up to, who may be checked, ranking, referral totals
    practice/repo.ts, run.ts  Practices, clients, consent links, health checks, referrals:
                              Supabase and demo; the batch run and the Companies House match
    supplier-db/domain.ts     The staff supplier table: customer price, currencies, checking an
                              edited cell, guessing the service type, filters, history wording
    supplier-db/repo.ts       The supplier table and its history: Supabase and demo (staff only)
    supplier-db/import.ts     File import rules: which files, finding a spreadsheet's columns,
                              reading prices, matching to the table, the preview's groups
    supplier-db/read-file.ts  Turns CSV, Excel, Word, PDF, photos and saved emails into a table,
                              text or an image; supplier-db/ai.ts has Claude's part
    supplier-db/layout-table.ts  Rebuilds the price table in a PDF from its text positions, so
                              it imports without Claude
    supplier-db/samples/      Made-up supplier files for the import's tests
    platform/domain.ts        Organisation types, the front-door answer, where each person lands
    platform/repo.ts          Customer profile, supplier entry, events, consents, staff lists
    email/                    Sending email: Resend, or a log-only outbox without a key
    session.ts                Who's signed in, which organisation they're acting as, role guards
  proxy.ts                    Keeps the login session fresh, sends signed-out users to /login
supabase/
  migrations/                 Database schema and security rules
  tests/rls.test.ts           Security tests: what each role can see and change
  tests/procurement.test.ts   Procurement rules in the database: prices, terms, every path
  tests/compliance.test.ts    Supplier compliance in the database: documents, approval, and
                              who can be matched
  tests/health-audit.test.ts  Health audit in the database: consent gate, visitor keys, claim
                              on first order, who sees what, findings closed on sign-off, limits
  tests/website-fixes.test.ts The WordPress connection and SEO fixes: who connects, who reads
                              the password, the fix share, undo, withdrawal
  tests/free-without-account.test.ts Visitors without an account: evidence, WordPress, fixes
                              by key only, 12-month expiry, withdrawal, claim on first order
  tests/customer-dashboard.test.ts The dashboard's figures: who reads and saves them, source ids
  tests/concierge.test.ts     The concierge plan: members and staff only, visitors by key,
                              claim on first order, 12-month clean-up
  tests/accountant-portal.test.ts The accountant portal: the B6 switch, invitations, one practice
                              per company, no health check without the client's own consent,
                              withdrawal, joining, referred revenue
  tests/startup-toolkit.test.ts The startup roadmap: who starts, reads and changes it, and
                              linking only the business's own requests
  tests/supplier-database.test.ts The supplier table: staff only, every change timestamped and
                              kept in a history nobody can edit, rows kept in step with
                              suppliers' own packages, the 30% default markup
  tests/supplier-imports.test.ts File import: staff only, rows labelled with the file name, old
                              prices kept, rows changed since the preview skipped, all or nothing
  seed.sql                    Sample (placeholder) suppliers
  dev-roles.sql               Make your own sign-ins staff, supplier and customer
```

## How it's put together

- **Pages are Server Components.** They read data on the server and send HTML, so the
  browser never talks to the database directly. Interactive parts (the wizard, forms,
  milestone ticks) are small Client Components marked `"use client"`.
- **Every change is a Server Action** in `actions.ts`. Each one checks the session and
  validates input with Zod before saving, because Server Actions can be called directly.
- **Security lives in the database.** Row-level security means a business can only ever read
  or change its own rows, even if there's a bug in the app code. Suppliers see only their own
  panel entry; staff see everything. `supabase/tests/rls.test.ts` checks this against a real
  Postgres engine (PGlite, in memory) on every `npm run check`.
- **Customers never see supplier prices or the markup.** Supplier prices and markup rules live
  in separate tables customers can't read. The supplier database (`supplier_services` and its
  history) is staff-only: no customer, supplier, practice or visitor can read any of it. Customers can only read procurement tables; every
  change (quote, award, milestone, change request, sign-off) goes through a database function
  that checks who is acting and what state the request is in. Suppliers read their requests
  through `supplier_work()`, which returns their own prices only.
- **No health check for a practice's client without the client's own consent.** The client
  answers through their own link; `practice_save_audit` refuses unless their latest answer is
  yes, and withdrawing deletes the check. Practices see referred revenue as totals only
  (`practice_referrals`). On the live site, practices stay switched off until a database admin
  sets `practice_settings.signed_off` after legal sign-off (`docs/DECISIONS.md` B6, P7-5).
- **Only compliant suppliers get new work.** A database function (`supplier_eligible`) checks
  approval, tier, suspension, the Code of Conduct and every required document before a supplier
  can be invited, quote, be awarded or have a package ordered. Demo mode applies the same rule.
- **Every organisation has a type** (customer, supplier, practice, smb), and the type decides
  the portal. Pages and actions check it with `requireCustomer()`, `requireSupplier()` or
  `requireStaff()`.
- **Every change is logged.** Database triggers write who changed what, and the before and after
  values, to `event_log`, which can't be edited or deleted. Staff read it in the console.
- **Business rules are plain functions** in `domain.ts`, separate from the UI and database,
  so they're easy to test and reuse in other modules.
- **This is Next.js 16 with Cache Components.** Pages that show per-customer data read it
  inside `<Suspense>`, and the static parts load instantly. If the build complains about a
  "blocking route", wrap the component that reads data in `<Suspense>`. The Next.js docs
  for this version are in `node_modules/next/dist/docs/`.

## Everyday commands

```bash
npm run dev        # local development
npm run check      # type-check + lint + all tests, including the security tests
npm run test:rls   # just the security tests
npm run build      # production build
```

## Porting the next board

The original prototypes are in `docs/reference/`. For each one:

1. Move its rules (calculations, statuses) into `src/lib/<module>/domain.ts` with tests.
2. Add its tables to a new migration in `supabase/migrations/`, with row-level security.
3. Build pages under `src/app/(app)/<module>/` using the components in `components/ui.tsx`.
4. Give it an `href` in `src/components/portal-nav.ts`.

The build order is in `docs/BUILD_SPEC.md`; where it's up to is in `docs/PROGRESS.md`.

## Deploying

1. Push this folder to a GitHub repository.
2. Import it at https://vercel.com/new and add the same environment variables as `.env.local`.
   Add a daily cron job for `/api/cron/compliance` (see above).
3. Add `https://<your-domain>/auth/callback` to Supabase's redirect URLs.

## Not built yet

- **Emails to the other side** need `SUPABASE_SECRET_KEY` with a real Supabase project
  (`docs/DECISIONS.md`, P1-13). In demo mode they go to the staff outbox.
- **Payments** (Stripe) for fixed-price services and memberships.
- **Referral fees** for accountancy practices: referred revenue is tracked, but no fee is
  worked out until it's agreed (`docs/DECISIONS.md` P7-4, B6).
