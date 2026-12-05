# .claude

How AI agents are set up to work on Admissions OS. This folder is strict on purpose: the product holds passports and bank statements, and MongoDB will not stop one tenant's query from reading another tenant's rows.

| Folder | What it holds | When it applies |
|---|---|---|
| `rules/` | Binding project rules | Loaded automatically. Rules with a `paths` header load when matching files are touched |
| `skills/` | Step-by-step workflows | When invoked with `/name`, or when the task matches the description |
| `commands/` | Short slash commands that start a skill with the right agent | When typed |
| `agents/` | Engineers, reviewers and specialists | When a skill, a command or the main agent delegates to them |
| `hooks/` | Scripts the harness runs around tool calls | Always. They cannot be talked out of a decision |
| `allowed-deps.json` | The only packages the repository may depend on | Read by the install guard and by `pnpm check` |
| `settings.json` | Permissions and hook wiring | Always |

## Rules

| Rule | Covers |
|---|---|
| `product-scope.md` | The never-build list and what is not built yet |
| `multi-tenancy.md` | How tenant isolation works here and what must never be done |
| `security.md` | The request pipeline, authorisation, secrets, files, sessions |
| `personal-data.md` | Classification, logging, test data, retention |
| `backend.md` | API structure, database use, logging, errors, performance |
| `frontend.md` | Libraries, data loading, states, icons and illustrations, performance budget |
| `dependencies.md` | The allowlist and how a package gets approved |
| `code-standards.md` | TypeScript, naming, domain rules |
| `testing.md` | Unit tests required for each kind of change |
| `ai-guardrails.md` | Limits on anything that calls a model |
| `country-rules-and-research.md` | Country rules as data; facts need sources |
| `claims-and-wording.md` | Words we never ship |

## Hooks

| Script | Event | Does |
|---|---|---|
| `session-context.py` | Session start | Prints the phase, recent learning-log titles, country packs past review |
| `guard-bash.py` | Before a shell command | Blocks force pushes, pushes to main, skipping git hooks, env file reads, destructive database commands, data-losing schema pushes, removing the local database volume, production deploys, and installing any package not on the allowlist |
| `guard-write.py` | Before a file write | Blocks env files, secrets and database URLs with passwords in content, non-synthetic document fixtures |
| `check-edit.py` | After a file write in `apps/`, `packages/` or `packs/` | Reports forbidden wording, `any`, console use, browser storage, raw colours, pasted SVG, banned packages, imports that cross a boundary (Prisma, Cloudinary, Pino, `process.env`), routes declared outside the pipeline, `orgId` taken from input, skipped tests, disabled lint rules, and unsafe or oversized SVG files |
| `test-hooks.py` | Run by hand | Self-test for the two guards and the edit check |

Each hook command checks that its script exists and exits cleanly if it does not. This matters: a missing script makes Python exit with code 2, which the harness reads as "block", and that locks every write and shell tool in the session (see the learning log, 2026-12-05).

After changing a hook, run:

```
python3 .claude/hooks/test-hooks.py
```

Add a case to it for every pattern you add. Two false positives were found this way on the first day.

## Agents

| Agent | Role |
|---|---|
| `backend-engineer` | Builds API routes, services and models, with their tests |
| `frontend-engineer` | Builds screens and components, with every state and within the bundle budget |
| `test-engineer` | Writes and reviews unit tests; reports bugs as failing tests |
| `security-reviewer` | Tenant isolation, authorisation, data handling, uploads, secrets |
| `compliance-reviewer` | Never-build list, claims, country rules, privacy duties |
| `documentation-officer` | A Nepali documentation and visa officer reviewing a workflow or screen |
| `consultancy-owner` | A sceptical consultancy owner reviewing a feature, price or pitch |
| `regulation-researcher` | Finds and grades sources for legal and market facts |
| `ai-evaluator` | Designs and reviews evaluations for AI features |

Engineers write; reviewers only read. An engineer never reviews its own work.

## Skills

| Skill | Use it to |
|---|---|
| `build-feature` | Take a feature from the docs to reviewed code, end to end |
| `api-endpoint` | Add or change an API route |
| `frontend-screen` | Build or change a screen |
| `db-schema-change` | Change the Prisma schema |
| `write-unit-tests` | Write or extend unit tests |
| `add-icon` | Add a custom icon SVG |
| `add-illustration` | Add an illustration for an empty or error state |
| `scope-check` | Decide whether a request is in scope |
| `threat-model` | Work through what can go wrong before touching data, auth or uploads |
| `ai-feature` | Add or change anything that calls a model |
| `add-country-pack` | Add a country or corridor |
| `research-update` | Change a researched fact and carry it through packs and docs |
| `log-learning` | Record a correction in the learning log |
| `marketing-copy` | Write public copy that follows the claims rules |
| `release-check` | Go through the list before shipping |

## Commands

| Command | Does |
|---|---|
| `/check` | Runs every check and reports plainly |
| `/new-endpoint <what>` | `api-endpoint` skill with the backend engineer, then a security review |
| `/new-screen <what>` | `frontend-screen` skill with the frontend engineer |
| `/write-tests <what>` | `write-unit-tests` skill with the test engineer |
| `/review-change` | Runs the relevant reviewers over the current change |

## Changing this folder

Rules and hooks are part of the security posture. Change them on purpose, with a reason, as their own change. Never weaken a hook, a lint rule, a test or a budget to get a task through. If one is wrong, fix it and add a case to the self-test.
