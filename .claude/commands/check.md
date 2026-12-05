---
description: Run every check and report the result plainly
---

Run `pnpm check` from the repository root. If the change touched `apps/web`, also run `pnpm build` and `pnpm size`.

Report, in this order:

1. Pass or fail, in one line.
2. For a failure: the first failing check, the file and line, and the cause. Fix it and run again.
3. The bundle sizes against budget, if measured.

Never report a pass that you did not see in this session. Never fix a failure by weakening a rule, a test, a budget or a hook.
