# Lessons

The mode reads this file at the start of every task and cites a lesson by id when it changes a decision. Append-only. Retire by status, never by deletion.

| id | date | scope | trigger | rule | enforced by | status |
|---|---|---|---|---|---|---|

Columns:

- **scope** is `eng`, `product`, or `both`. The mode reads only the rows whose scope matches the track in `.rstack/profile.md`, plus `both`.
- **trigger** is a quote: the human's words, the root cause line, or the verdict. Never a paraphrase.
- **enforced by** is a path to the type, check, hook, script, or test. The word `rule` means nothing enforces it except the mode reading this file. Three `rule` rows on one theme are a class for `/correct`.
- **status** is `active`, `retired`, or `promoted` (moved into a skill edit by `/reflect`).
