# Lessons

The mode reads this file at the start of every task and cites a lesson by id when it changes a decision. Append-only. Retire by status, never by deletion.

| id | date | scope | trigger | rule | enforced by | status |
|---|---|---|---|---|---|---|
| L-001 | 2026-12-06 | eng | "Root cause: the query ran with no organisation because Prisma queries are lazy and the helper returned the query unawaited from runWithContext" | Tenant work awaits inside the context; `runWithContext` takes async work and awaits it itself | `apps/api/src/platform/context.ts` (signature), `platform/db/tenant-isolation.int.test.ts` | active |
| L-002 | 2026-12-06 | eng | "Root cause: a passport number reached the log because the request serializer logged the raw path the client sent" | Log the matched route pattern, never the raw path or query | `apps/api/src/platform/logger.ts`, `platform/http/personal-data-leak.int.test.ts` | active |
| L-003 | 2026-12-06 | eng | "Root cause: the upload check returned unreadable for an EICAR file because the test string followed a PDF header, and clamd only matches EICAR at the start of a file" | A malware test file is the bare EICAR string, never wrapped in another format | `apps/api/src/platform/storage/clamav.int.test.ts` | active |
| L-004 | 2026-12-06 | eng | "Root cause: clamd answered OK to a synthetic encrypted PDF because the file had no startxref line, and clamd reads the trailer, and so /Encrypt, only after startxref" | A synthetic PDF built to test clamd carries a `startxref` line; prove each heuristic sample against a stock clamd first | `apps/api/src/platform/storage/clamav.int.test.ts` | active |

Columns:

- **scope** is `eng`, `product`, or `both`. The mode reads only the rows whose scope matches the track in `.rstack/profile.md`, plus `both`.
- **trigger** is a quote: the human's words, the root cause line, or the verdict. Never a paraphrase.
- **enforced by** is a path to the type, check, hook, script, or test. The word `rule` means nothing enforces it except the mode reading this file. Three `rule` rows on one theme are a class for `/correct`.
- **status** is `active`, `retired`, or `promoted` (moved into a skill edit by `/reflect`).
