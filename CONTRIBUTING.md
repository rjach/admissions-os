# Contributing

Thank you for looking. Admissions OS is in its foundation phase: no screens and no business features yet. Small fixes to the foundation, the docs and the research are welcome. Before you start anything larger, open an issue so we can check it against the scope.

## Ground rules

- **No real personal data, anywhere.** Not in code, tests, fixtures, issues, screenshots or commit messages. Use invented names and obviously invalid identity numbers.
- **Never build what is on the never-build list** in `docs/00-vision-and-scope.md`. That includes visa outcome prediction, writing statements for students, editing evidence documents and portal bots.
- **No fact without a source.** Legal and market facts carry a source and a confidence tag. See `research/README.md`.
- **No new dependency without approval.** Every package must be on `.claude/allowed-deps.json`. See `.claude/rules/dependencies.md`.
- **No guarantees in any text.** See `.claude/rules/claims-and-wording.md`.

## Working on the code

Node 24 and pnpm 10. Docker for MongoDB.

```sh
pnpm install
pnpm db:up
pnpm db:generate
pnpm check
```

`pnpm check` must pass before you open a pull request. It runs the dependency allowlist, formatting, lint, type check and unit tests.

## Pull requests

- Branch from `main`. One change per pull request.
- Fill in the template, including what data the change touches.
- `main` is protected: changes land by squash merge after the checks pass and every review thread is resolved.

## Licence

The code is under the Functional Source License 1.1 with an Apache 2.0 future licence (`LICENSE.md`). By contributing you agree your contribution is released under the same terms.

## Conduct

Follow `CODE_OF_CONDUCT.md`. Report security problems privately, as described in `SECURITY.md`.
