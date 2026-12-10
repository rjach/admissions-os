# Lessons

The mode reads this file at the start of every task and cites a lesson by id when it changes a decision. Append-only. Retire by status, never by deletion.

| id | date | scope | trigger | rule | enforced by | status |
|---|---|---|---|---|---|---|
| L-001 | 2026-12-06 | eng | "Root cause: the query ran with no organisation because Prisma queries are lazy and the helper returned the query unawaited from runWithContext" | Tenant work awaits inside the context; `runWithContext` takes async work and awaits it itself | `apps/api/src/platform/context.ts` (signature), `platform/db/tenant-isolation.int.test.ts` | active |
| L-002 | 2026-12-06 | eng | "Root cause: a passport number reached the log because the request serializer logged the raw path the client sent" | Log the matched route pattern, never the raw path or query | `apps/api/src/platform/logger.ts`, `platform/http/personal-data-leak.int.test.ts` | active |
| L-003 | 2026-12-06 | eng | "Root cause: deactivation and role change revoked no sessions because Prisma on MongoDB matches { revokedAt: null } only against a stored null, and new sessions never write the field" | Match an unset optional field with `isSet: false` or null, and prove the filter against the real database | `apps/api/src/modules/auth/auth-flow.int.test.ts` (deactivation), `.claude/rules/backend.md` | active |
| L-004 | 2026-12-06 | eng | "Root cause: pack code reached the web bundle because the shared index re-exported modules whose top-level schema construction is a side effect the bundler keeps" | Code only the API needs is a subpath export of `@aos/shared`, never re-exported from its index; run `pnpm build && pnpm size` after any shared change | `packages/shared/package.json` (exports), `pnpm size` budget (backstop only: 119.1 kB passed the 120 kB budget) | active |
| L-005 | 2026-12-06 | eng | "Root cause: the upload check returned unreadable for an EICAR file because the test string followed a PDF header, and clamd only matches EICAR at the start of a file" | A malware test file is the bare EICAR string, never wrapped in another format | `apps/api/src/platform/storage/clamav.int.test.ts` | active |
| L-006 | 2026-12-06 | eng | "Root cause: clamd answered OK to a synthetic encrypted PDF because the file had no startxref line, and clamd reads the trailer, and so /Encrypt, only after startxref" | A synthetic PDF built to test clamd carries a `startxref` line; prove each heuristic sample against a stock clamd first | `apps/api/src/platform/storage/clamav.int.test.ts` | active |
| L-007 | 2026-12-06 | both | "Why do I need to type the staff ID? Why can I not get it on the dropdown?" and "I don't want native" controls (founder) | Never ask a person to type an ID; pick records by name. No native select, date, checkbox or radio. Log UI feedback and add the rule to `ui-craft` before fixing code | `eslint.config.js` (no-restricted-syntax on native controls), `.claude/skills/ui-craft/SKILL.md` | active |
| L-008 | 2026-12-06 | eng | "Root cause: a student search for `.*(` answered 500 because Prisma sends `contains` to MongoDB as an unescaped regular expression" | Escape person-typed text with `literalPattern` before any `contains`, `startsWith` or `endsWith`; prove text filters against the real database | `apps/api/src/modules/students/students.service.test.ts`, `students.int.test.ts` | active |
| L-009 | 2026-12-07 | eng | "Root cause: the board widened the page to 2930px at 360px because sr-only text in each column header is absolutely positioned and its containing block sat outside the scroll strip" | A horizontal scroll strip is `relative`; check 360px with records on screen, never only the empty state | `.claude/skills/ui-craft/SKILL.md`, `docs/learning-log.md` (rule only; jsdom cannot measure layout) | active |

Columns:

- **scope** is `eng`, `product`, or `both`. The mode reads only the rows whose scope matches the track in `.rstack/profile.md`, plus `both`.
- **trigger** is a quote: the human's words, the root cause line, or the verdict. Never a paraphrase.
- **enforced by** is a path to the type, check, hook, script, or test. The word `rule` means nothing enforces it except the mode reading this file. Three `rule` rows on one theme are a class for `/correct`.
- **status** is `active`, `retired`, or `promoted` (moved into a skill edit by `/reflect`).
