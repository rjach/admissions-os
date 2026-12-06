# Admissions OS

The office system for study-abroad consultancies. First corridor: Nepal to Australia.

**Status: foundation set up, no screens yet.** The research, product definition, agent setup and go-to-market plan were written on 5 December 2026. The code foundation (API, web app, database schema, Docker, checks) was set up on 6 December 2026. No screen or business feature is built.

To run it: `pnpm install`, `pnpm db:up`, `pnpm db:generate`, `pnpm db:push`, `pnpm dev`. The stack and the reasons are in `docs/05-architecture-and-stack.md`.

## Start here

| If you want | Read |
|---|---|
| The pitch and a look at the product, to give to a consultancy owner for feedback | `review/admissions-os-review.pdf` |
| What we are building and what we will never build | `docs/00-vision-and-scope.md` |
| What the research found, and how sure we are | `research/README.md` |
| What changed from the original brief, and why | `docs/learning-log.md`, `docs/decisions/README.md` |
| What we still do not know | `docs/11-open-questions.md` |
| What to do next | `docs/10-roadmap.md` (Phase 0) |

## Layout

```
CLAUDE.md          instructions every AI agent reads first
.claude/           rules, skills, reviewer agents and guard hooks for AI-assisted development
research/          sourced findings on law, market and integrations, with confidence tags
docs/              product, workflows, data model, architecture, AI, security, compliance, country packs
marketing/         strategy, positioning, pricing, sales playbook, SEO, free tools, landing page, launch
review/            the PDF for practitioner feedback, and its HTML source
```

## The five findings that shaped the plan

1. **Nepal rewrote its consultancy rules in July 2026:** a Rs 2.5 million deposit per office, written student agreements, no cash, quarterly reports. Compliance is now the most urgent thing an owner will pay for.
2. **Australia moved Nepal to its highest evidence level in January 2026** and refused most applications. File quality decides which consultancies keep their university agreements.
3. **An AI statement writer would harm customers.** Universities reject AI-written Genuine Student answers. The product interviews and checks instead.
4. **Nepali firms cannot pay USD subscriptions by card,** and the chosen payment provider prohibits visa services. Nepal is billed in rupees; the product is sold strictly as software for consultancies.
5. **Bots on university portals are not safe to build.** The first release prepares everything for a person to submit.

## Before any code

Phase 0 in `docs/10-roadmap.md`: ten owner interviews with the PDF, the ministry's report form, three letters of intent, written acceptance from the payment provider, and a lawyer's read of the 2083 regulations.

## Licence and contributing

The code is source-available under the [Functional Source License 1.1, Apache 2.0 future licence](LICENSE.md). You may read, run and change it for any purpose except offering a competing product or service. Two years after each version is published, that version is also available under Apache 2.0.

Read `CONTRIBUTING.md` before opening a pull request. Report security problems privately, as described in `SECURITY.md`.
