# Decisions

Open questions for the SMB team, and decisions made while building. Each open item has a
recommended default; the app is built so the default is easy to change. Business answers
(markup, prices, payments, launch services) are never invented: until decided, the app uses a
clearly marked placeholder.

Status: **open** (needs an SMB answer), **default in use** (built on the recommendation, still
needs confirming), **decided** (confirmed by the SMB team).

## Business questions (from section 8 of the build spec)

| # | Question | Recommended default | Status |
|---|---|---|---|
| B1 | **Markup model.** Percentage or fixed fee? Per service category or per supplier tier? | A percentage, set per service category, with one platform-wide fallback. Stored in a staff-editable table, never in code. Until SMB sets real figures the fallback is a **placeholder of 15%**, labelled "placeholder" in the staff console. | open (needed for Phase 1) |
| B2 | **Launch services, standard packages and prices.** | Launch with the categories already in the app (`SERVICE_GROUPS` in `src/lib/procurement/domain.ts`). Take standard packages from `procurement.html`, each shown with a "sample price" label until SMB confirms the price. | open (needed for Phase 1) |
| B3 | **Payments.** Does SMB take payment and pay suppliers, or do customers pay suppliers directly? | SMB takes payment. Customers must never see the supplier price, and paying suppliers directly would show it. For the pilot, record the agreed price in the platform and invoice outside it; add Stripe Connect (or similar) once the flow is proven. | open |
| B4 | **Jurisdictions.** UK only at launch, or wider? | UK only at launch. Keep a jurisdiction field on organisations and company lookups so others can be added later (the workflow map says "any jurisdiction"). | open |
| B5 | **Open-banking provider, and how deep the first audit goes.** | Choose the provider in Phase 3 (candidates: TrueLayer, Yapily, Plaid). The first audit uses Companies House plus website checks; each of the 18 sources is listed as live, mocked or planned. | open (needed for Phase 3) |
| B6 | **Legal sign-off.** GDPR basis for using accountant-practice client data; referral-fee disclosure to clients; liability terms for AI-drafted scopes. | No default: these need a lawyer. Until signed off, no batch audit runs (Phase 7), and every AI-drafted scope is shown to a person to edit before it's sent. | open |

## Phase 0 decisions

| # | Question | Recommended default | Status |
|---|---|---|---|
| P0-1 | Is the "new or already trading" answer stored per person or per business? | Per business, on the customer profile, so everyone in the business starts in the same place. It can be changed later. | default in use |
| P0-2 | Can a visitor answer the question before signing up? | Yes. The answer is held in a short-lived cookie, then saved to the new business when they finish signing in. Signed-in customers who haven't answered are asked once. | default in use |
| P0-3 | Supplier sign-up. The spec has a self-service "I'm a supplier" link, but `supplier-compliance.html` has SMB staff adding suppliers and sending them a portal link. | Support both. In Phase 0, self sign-up creates a supplier account whose panel entry is **pending**: not in the matching pool and not visible to customers. Staff-added suppliers and the portal link come in Phase 2. Either way, only staff can approve. | default in use |
| P0-4 | How are SMB staff identified? (Today: an `is_staff` flag on each person's profile.) | Staff are members of the one organisation of type `smb`, as the spec's organisation types suggest. The `is_staff` flag is removed. Only existing staff, or a database admin, can add someone to the SMB organisation. | default in use |
| P0-5 | "I'm an accountant" before Phase 7. | A "coming soon" page with SMB's contact details and no form, so no personal data is collected before the GDPR basis is agreed (B6). | default in use |
| P0-6 | Can suppliers see the rest of the supplier panel? | No. A supplier sees only their own panel entry. Customers see approved suppliers; staff see everyone. | default in use |
| P0-7 | Email provider and sender address. | Resend, sending from a placeholder address set in `.env.local` (`EMAIL_FROM`). Without a key, emails are written to the server log and to a demo "outbox" that staff can view. Sign-in links still come from Supabase Auth (Resend can also be set as Supabase's mail server). | open (needs a verified sending domain) |
| P0-8 | The front door and the AI concierge (Phase 6). The concierge is also described as a "conversational front door" and asks the same question. | The Phase 0 question stays the first screen. In Phase 6, decide whether the concierge replaces it or sits behind it. | open (needed for Phase 6) |
| P0-9 | One email address, one kind of account at sign-up. Someone who already has a customer account and then applies as a supplier with the same email just signs in to their customer account; the supplier details are ignored. | Ask them to use a different email for the supplier account (the sign-up page says so). Later, staff could add a supplier organisation to an existing person, since memberships already allow several organisations. | default in use |

## Conflicts between the references, the spec and the code

`platform-workflows.html` wins on the flow; each module's own prototype wins on detail.

| # | Conflict | How it's handled | Phase |
|---|---|---|---|
| C1 | The workflow map has **no front-door question**. Each route starts at its own box ("Startup founder visits startmybusiness.com", "Business owner visits startmybusiness.com", "Accountant partner discovers SMB Platform"). The spec adds "Is your business new, or already trading?" in front. | Follow the spec: the question routes visitors into the map's routes. The answer labels reuse the concierge's wording (`concierge.html`): "I'm starting a business" (or thinking about it) and "My business is already up and running" (trading today). | 0 |
| C2 | Supplier onboarding: self sign-up (spec) vs staff-added with a portal link (`supplier-compliance.html`). | See P0-3. | 0, 2 |
| C3 | Staff: `profiles.is_staff` flag (current code) vs an `smb` organisation type (spec). | See P0-4. | 0 |
| C4 | Every new sign-up currently gets an untyped business called "My business". | Organisations get a type. Sign-up creates a `customer` or `supplier` organisation only; `smb` and `practice` can never be chosen at sign-up. | 0 |
| C5 | **Customers can currently read `quotes.price`.** Once markup exists (Phase 1) that column is the supplier price, which customers must never see. | Fix in Phase 1: move supplier prices and markup to a table customers can't read, show customers only the customer price, and add an RLS test for it. Phase 0 adds a test that suppliers can't read quotes at all yet. | 1 |
| C6 | Ratings: the map's sign-off box rates Time, Cost and Quality, but its KPI box also lists Satisfaction. The current code rates quality, satisfaction and on time. | Follow the spec: Time, Cost and Quality from the rating step, Satisfaction from the sign-off form in `procurement.html`. | 1 |
| C7 | Supplier tiers: staff assign a tier (map and spec) vs the tier derived from the supplier's service categories (`supplier-compliance.html`). | Decide in Phase 2; likely default: suggest the tier from the categories, and let staff confirm or change it. | 2 |
| C8 | Health score: the map says "8-pillar" but lists seven names (Governance, Spend, Legal, Digital, Tech, ESG, M&A); the proposal has four pillars. | Use the pillars in `health-audit.html`, as the spec says. | 3 |
| C9 | Startup stages: the proposal says formation, launch, growth, maturity, exit readiness; the map and spec say Foundation, Formation, Establish, Growth, Maturity. | Follow the map and `ai-toolkit.html`. | 4 |
| C10 | The accountant route is labelled "Phase 2" on the map; it is build Phase 7 in the spec. | Build Phase 7 numbering is used in this repo. | 7 |
