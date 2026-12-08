# Progress

Where the build is up to. Each phase ends with: `npm run check` and `npm run build` pass, new
rules have unit tests, new tables have RLS tests, the flow has been clicked through, and this
file is updated. Then the phase stops for review. Open questions are in `docs/DECISIONS.md`.

**Current status:** Phase 0 planned, waiting for go-ahead. (8 Dec 2026)

## Before Phase 0 (already in the repo)
- [x] Next.js 16 app with Supabase sign-in by emailed link, and demo mode
- [x] Procurement module, first version: brief → AI-drafted scope → invite suppliers, record
      quotes, award, milestones, completion and rating
- [x] First migration with RLS (organisations, memberships, profiles, suppliers, procurement)
- [x] Code pushed to GitHub (`Start-My-Business/procurement-platform`)

## Phase 0: Front door and foundations
Status: **planned, waiting for go-ahead**

- [ ] First screen asks "Is your business new, or already trading?"; the answer is saved on the
      customer profile
- [ ] New → Startup Toolkit, already trading → Health Audit landing; until those exist, both
      continue to procurement
- [ ] "I'm a supplier" (supplier sign-up) and "I'm an accountant" (coming soon) beside the question
- [ ] Organisation types (`customer`, `supplier`, `practice`, `smb`) and membership roles
- [ ] Role-based routing to the right portal
- [ ] Staff console shell
- [ ] Append-only event log
- [ ] Consent records
- [ ] Supabase Storage buckets (private)
- [ ] Email abstraction (Resend, with a log-only fallback)
- [ ] Seed data for every role
- [ ] Demo mode still works, with a role switcher
- [ ] RLS tests for the new tables, run with `npm test`

**Done when:** a visitor answers the question and lands at the right start, and a customer, a
supplier and staff each land in their own portal and see only their own data.

## Phase 1: Procurement, complete
Status: not started

- [ ] Paths A (pre-scoped package), B (customise scope) and C (custom scope)
- [ ] Standard packages managed by suppliers, with SMB-confirmed prices and a "sample price" label
- [ ] RFQs with quote deadline and scope attached; suppliers notified
- [ ] Supplier quotes with T&Cs snapshots; AI T&C comparison
- [ ] TCQS scorecard; markup applied automatically; customers never see supplier price or markup
- [ ] Award; T&C and engagement-letter acceptance before work starts
- [ ] Supplier-marked milestones with customer review; returns (supplier error vs client change)
- [ ] Change control in both directions
- [ ] Sign-off; Time, Cost and Quality ratings; satisfaction from the sign-off form; KPI update

**Done when:** every box and branch in the procurement band of `platform-workflows.html` can be
walked through end to end, with the customer and the supplier each logged in separately.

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
