# Start My Business platform

The customer-facing SMB platform, built from the SMB Boards prototypes.
**Procurement** is the first module ported. The others are listed in the sidebar as "Soon".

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
login, and sample data is kept in memory (it resets when you restart). This is the quickest
way to see the screens and work on the UI.

In VS Code, install the recommended extensions when prompted. Then press **F5** to run the
app with breakpoints in both server and browser code.

## Connecting the real services

1. **Create a Supabase project** at https://supabase.com, then:
   - Run `supabase/migrations/20261207000000_init.sql` in the SQL editor (or `npx supabase db push`
     with the Supabase CLI).
   - Optionally run `supabase/seed.sql` to add sample suppliers.
   - Under **Authentication → URL Configuration**, add `http://localhost:3000/auth/callback`
     (plus your production URL later) to the redirect URLs.
2. **Get a Claude API key** at https://console.anthropic.com.
3. `cp .env.example .env.local` and fill in the values.
4. Restart `npm run dev`. You'll now sign in with an emailed link. The first sign-in creates
   your business automatically.

To make someone SMB staff (they can manage the supplier panel), set `is_staff = true` on
their row in the `profiles` table.

## Project layout

```
src/
  app/
    (app)/                    Signed-in area: sidebar layout + modules
      procurement/
        page.tsx              Overview: on-time %, budget, quality, to-dos, pipeline
        new/                  3-step wizard: brief → AI-drafted scope → invite suppliers
        requests/             List, and [id]/ for quotes, scoring, award, delivery, rating
        suppliers/            Approved supplier panel
        actions.ts            Server Actions: every change goes through here
    login/, auth/callback/    Emailed-link sign-in
    globals.css               SMB design tokens
  components/ui.tsx           Shared buttons, cards, badges, form fields, tables
  lib/
    procurement/domain.ts     Business rules (scoring, statuses, metrics), no I/O, unit tested
    procurement/repo.ts       Data access: Supabase version
    procurement/demo-store.ts Data access: in-memory demo version
    ai.ts                     Claude: scope drafting and supplier matching, with fallbacks
    session.ts                Who's signed in and which business they belong to
  proxy.ts                    Keeps the login session fresh, sends signed-out users to /login
supabase/
  migrations/                 Database schema and security rules
  seed.sql                    Sample suppliers
```

## How it's put together

- **Pages are Server Components.** They read data on the server and send HTML, so the
  browser never talks to the database directly. Interactive parts (the wizard, forms,
  milestone ticks) are small Client Components marked `"use client"`.
- **Every change is a Server Action** in `actions.ts`. Each one checks the session and
  validates input with Zod before saving, because Server Actions can be called directly.
- **Security lives in the database.** Row-level security in the migration means a business
  can only ever read or change its own rows, even if there's a bug in the app code.
- **Business rules are plain functions** in `domain.ts`, separate from the UI and database,
  so they're easy to test and reuse in other modules.
- **This is Next.js 16 with Cache Components.** Pages that show per-customer data read it
  inside `<Suspense>`, and the static parts load instantly. If the build complains about a
  "blocking route", wrap the component that reads data in `<Suspense>`. The Next.js docs
  for this version are in `node_modules/next/dist/docs/`.

## Everyday commands

```bash
npm run dev        # local development
npm run check      # type-check + lint + tests: run before every commit
npm run build      # production build
```

## Porting the next board

The original prototypes are in `docs/reference/`. For each one:

1. Move its rules (calculations, statuses) into `src/lib/<module>/domain.ts` with tests.
2. Add its tables to a new migration in `supabase/migrations/`, with row-level security.
3. Build pages under `src/app/(app)/<module>/` using the components in `components/ui.tsx`.
4. Give it an `href` in `src/components/sidebar-nav.tsx`.

Suggested order: **Customer dashboard** (the home page; pulls from Procurement) →
**Supplier compliance** (adds the supplier portal, so suppliers submit their own quotes) →
**Business health audit** → **AI concierge** → **Startup toolkit**.

## Deploying

1. Push this folder to a GitHub repository.
2. Import it at https://vercel.com/new and add the same environment variables as `.env.local`.
3. Add `https://<your-domain>/auth/callback` to Supabase's redirect URLs.

## Not built yet

- **Supplier portal:** quotes are recorded by the customer for now (the "Record a quote"
  form). Next step: supplier logins, with suppliers submitting quotes themselves.
- **Emails:** inviting suppliers doesn't send email yet (see the TODO in `actions.ts`).
  [Resend](https://resend.com) is a good fit.
- **Standard scopes, change requests and returned milestones** from the original Procurement
  board.
- **Payments** (Stripe) for fixed-price services and memberships.
