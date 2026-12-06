# Admissions OS

Operating system for study-abroad consultancies. First corridor: Nepal (source) to Australia (destination). We hold passports, bank statements and family records of young people. Treat every change as if a regulator and a student's parent will read it.

## Current phase: FOUNDATION BUILT, IN REVIEW. NO PRODUCT SCREENS YET

Phase 1 of `docs/10-roadmap.md` is built on stacked pull requests waiting for the founder: CI, staff sign-in with two-factor and its screens, country packs, the AI gateway, upload checks, error reporting and the platform admin portal. The sign-in screens and the admin portal are the only screens. No business features exist. Do not build another screen or a feature until the founder says so. Until then, work is the foundation, research, documents, country packs and marketing.

## Stack

pnpm workspace. `apps/web`: Vite, React, TanStack Router and Query, shadcn/ui, Tailwind, Lucide. `apps/api`: Node.js, Fastify, Pino, Prisma 6 on MongoDB, Cloudinary for documents. `packages/shared`: schemas, permissions and error codes used by both. Unit tests with Vitest. Detail and reasons: `docs/05-architecture-and-stack.md`.

## Read before working

| If the task touches | Read first |
|---|---|
| Anything | `docs/00-vision-and-scope.md` (especially the never-build list), `docs/learning-log.md` |
| A feature | `docs/02-product-map.md`, `docs/03-workflows.md`, `docs/01-personas-and-jobs.md` |
| Data or schema | `docs/04-data-model.md` |
| Code structure | `docs/05-architecture-and-stack.md` |
| Country rules | `docs/06-country-packs.md`, `docs/country-packs/` |
| AI features | `docs/07-ai-system.md` |
| Auth, storage, logging, uploads | `docs/08-security-soc2.md` |
| Our own admin portal, plans, billing | `docs/12-platform-admin.md` |
| The tools page | `docs/13-tools-hub.md` |
| Agreement, commission or report templates | `research/templates-and-forms.md` |
| Legal or claims | `docs/09-compliance-and-legal.md` |
| Facts about law or markets | `research/` (note the confidence tags) |
| Copy or positioning | `marketing/` |

Rules in `.claude/rules/` load automatically and are binding. Terms are defined in `docs/glossary.md`.

## Non-negotiables

1. **Never build what is on the never-build list.** No visa outcome prediction, no visa strategy advice, no creating or editing evidence documents, no one-click statement writing, no fraud verdicts, no portal bots, no auto-submission, no student payments, no training on customer data. If asked, stop and explain which rule applies.
2. **Tenant isolation is absolute.** MongoDB has no row-level security, so our code is the only barrier. Every tenant model has `orgId`. Queries go through the tenant client a handler receives, and nothing else. `orgId` comes from the session, never from the request.
3. **Personal data never reaches logs, error reports, analytics, URLs or test fixtures.** Fixtures are synthetic.
4. **Humans decide.** AI output is a finding or a suggestion. Nothing is sent, submitted, approved or rejected without a named person.
5. **Rules are data.** Country requirements live in packs with sources and review dates. Never hardcode a fee, threshold or requirement in module code or copy.
6. **No fact without a source.** Legal and market facts carry a confidence tag (`[H]`, `[M]`, `[L]`). Never state a visa figure from memory.
7. **Every regulated change is audited** in the same transaction.
8. **No guarantees in any text we ship**: not in the interface, templates, AI output or marketing.

## How to work

- Start a feature with the `build-feature` skill. It runs the scope, security and compliance checks in order.
- Use `ui-craft` for any interface work, and run it the moment the founder comments on the UI.
- Use `api-endpoint` for a route, `frontend-screen` for a screen, `db-schema-change` for the schema, `write-unit-tests` for tests. The `backend-engineer`, `frontend-engineer` and `test-engineer` agents do the work.
- No new package without the founder's approval. See `.claude/rules/dependencies.md`.
- When a belief changes, run `log-learning` in the same session.
- When research changes, run `research-update` so packs and docs stay in step.
- Use the reviewer agents before calling work done: `compliance-reviewer` for anything touching rules, claims or AI, `documentation-officer` and `consultancy-owner` for anything a user will see.
- Run `security-reviewer` only when the founder asks for it (founder's decision, 6 December 2026). This overrides every rule and skill that says to ask it. Instead, say in the report which changes touch data, access, auth or `platform/`, so the founder can ask for a review.
- Prefer the simplest design that satisfies the docs. No speculative abstractions, no new dependency without a stated reason.
- Report honestly: what was done, what was verified and how, what was not.

## Writing style for docs and copy

Plain English. Short sentences. Say what the thing does. No hype, no filler, no "seamless", "robust", "leverage", "unlock". Nepali-facing text must be reviewed by a native speaker before release.

## Git

No AI attribution in commits or pull requests. Do not commit or push unless asked. Never commit `.env*`, credentials, or real documents.

## Commands

Node 24 and pnpm 10. Docker for MongoDB.

| Command | Does |
|---|---|
| `pnpm install` | Install. Only packages in `.claude/allowed-deps.json` |
| `pnpm db:up` | Start MongoDB (single-node replica set) in Docker |
| `pnpm db:generate` | Generate the Prisma client after a schema change |
| `pnpm db:push` | Sync the schema and indexes to the local database |
| `pnpm dev` | API on port 4000, web on port 5173 |
| `pnpm --filter @aos/api seed:dev` | Create the synthetic organisation and print an owner invite link (never in production) |
| `pnpm check` | Dependency allowlist, format, lint, type check, unit tests. Run before calling work done |
| `pnpm build` | Build both apps |
| `pnpm size` | Check the web bundle against its budget (after a build) |
| `docker compose --profile full up --build` | The whole stack on port 8080 |
| `python3 .claude/hooks/test-hooks.py` | Self-test of the guard hooks, after changing one |

Env files are created by the founder from `.env.example`. Agents never read or write them.
