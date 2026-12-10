# Admissions OS

track: both

## Product

north star: student files checked per week, where a documentation officer completed the document checklist and review in the product (all paying and pilot branches, Monday to Sunday)
game: productivity
stage: pre-revenue (Phase 0 validation; foundation code set up, no screens)
best-fit customer: the owner of a licensed Kathmandu education consultancy sending students to Australia, with 1 to 5 branches and a documentation officer who checks files by hand
competitive alternatives: Excel and Google Sheets, WhatsApp groups and phone galleries, paper files, Agentcis or other overseas-consultancy CRMs, a local developer's custom system, doing nothing
value metric: branch (subscription per branch in NPR, never per visa or enrolment outcome; ADR-0010)
constraints: student identity and financial data (tenant isolation, synthetic fixtures, no personal data in logs); never-build list in docs/00-vision-and-scope.md; no guarantee or outcome claims; Nepal 2083 consultancy rules and Australian education agent rules; NPR invoicing by bank transfer in Nepal; new packages need founder approval
surfaces: staff web app and API (local: http://localhost:8080 via Docker), student portal and admin portal planned
analytics: none yet (no third-party analytics in the staff app; any product metrics must come from our own server-side events)
payments: by hand only: NPR invoices paid by bank transfer, recorded in the admin portal (Dodo dropped, 10 December 2026)
content skills: launch-content-pack, linkedin-create, tweet-create, reddit-content-pack, video-content-pack, marketing-copy (project)
weekly review day: Monday
interview cadence: one consultancy owner or documentation officer per week; 10 owner interviews first (Phase 0)

## Engineering

test command: `pnpm check` (dependency allowlist, format, lint, type check, unit tests); web changes also `pnpm build && pnpm size`
verify surface: `docker compose --profile full up --build` then http://localhost:8080 (API under /api); or `pnpm db:up` and `pnpm dev` (web :5173, API :4000) once the founder has created the env file
ci: none yet (GitHub repo rjach/admissions-os, private)
deploy gate: production deploys, any database change against production, changes to apps/api/src/platform/db/tenant-scope.ts or database.ts, new packages, anything touching real student documents
lessons review day: Friday
plan before build: yes; any change over one file gets a /plan

## Autonomy defaults
Reversible work proceeds. Always pause for: production deploys, data deletion, customer messages, payments, merges, force-push. Add your own gates below.
- Building a screen or business feature before the founder approves it (see "Current phase" in CLAUDE.md)
- Reading or writing env files
- Adding a package to `.claude/allowed-deps.json`
- Any change to the never-build list or to country pack figures without a source

## Model roles (optional)
Leave a role out to use the session model.
code delegates: inherit
judgment and prose: inherit
reviewers: inherit, and a second family when available
cold readers (litmus, debate judge, artifact slop test): a different family than the author
