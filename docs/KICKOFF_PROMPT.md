# Prompts for Claude Code

## 1. First prompt (paste this in a new Claude Code session)

```
We're building the Start My Business platform in this repo. The goal is a real product that
matches the prototypes the SMB team made as Claude artifacts, and the master flow in "SMB
Platform Workflows".

Before writing any code:
1. Read CLAUDE.md, README.md, docs/BUILD_SPEC.md and docs/reference/README.md.
2. Open docs/reference/platform-workflows.html and docs/reference/platform-proposal.html and
   make sure you understand the three customer routes, the shared procurement flow (paths A, B
   and C through to KPI update) and the supplier column.
3. Look at the existing code, especially src/lib/procurement/, src/app/(app)/procurement/ and
   supabase/migrations/, so you extend it rather than start again.

Then write a plan for Phase 0 (Front door and foundations) from docs/BUILD_SPEC.md, starting
with the welcome question "Is your business new, or already trading?":
- the database changes (tables, RLS policies, and how you'll test them)
- the routes and screens for each role
- the files you'll create or change
- anything in the references that conflicts with the spec or the current code

Also create docs/PROGRESS.md (a checklist of every phase and its acceptance criteria) and
docs/DECISIONS.md (the open business questions from section 8 of the spec, each with your
recommended default).

Show me the plan and wait for my go-ahead before building. Once Phase 0 is built, run
npm run check and npm run build, test the new RLS policies against a local Postgres, click
through the flow in the browser, update docs/PROGRESS.md, and stop for my review.
```

## 2. Starting each later phase

```
Phase <N> is approved. Read docs/PROGRESS.md and docs/DECISIONS.md, then open the reference
prototype(s) for Phase <N+1> in docs/reference/ and plan it the same way: database changes and
RLS, screens per role, files, and any conflicts with the references. Wait for my go-ahead, then
build it, verify it against the acceptance criteria in docs/BUILD_SPEC.md, update
docs/PROGRESS.md and stop for review.
```

## 3. Checking a screen against the prototype

```
Open docs/reference/<file>.html and the matching page in our app side by side. List every
difference in fields, steps, states, wording and validation. Fix the ones that are gaps, and
add any deliberate differences to docs/DECISIONS.md.
```

## Tips
- Use Plan mode (Shift+Tab) for the planning step of each phase.
- Keep each phase in its own session or run `/clear` between phases. CLAUDE.md and the docs
  carry the context over.
- Commit after each approved phase so you can roll back.
