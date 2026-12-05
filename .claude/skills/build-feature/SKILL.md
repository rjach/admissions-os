---
name: build-feature
description: Take a feature from the product docs to reviewed, tested code. Use for any new feature or meaningful change to behaviour in Admissions OS. Runs scope, security and compliance checks in a fixed order before and after writing code.
---

# Build a feature

Follow the steps in order. Do not skip a gate because the feature looks small.

## 0. Phase check

Read the "Current phase" line in `CLAUDE.md`. If it says the founder has not approved building screens or features yet, stop. Offer to write or refine the spec instead.

## 1. Locate the feature

- Find it in `docs/02-product-map.md` and note its release tag.
- Read the matching part of `docs/03-workflows.md` and the persona in `docs/01-personas-and-jobs.md`.
- Read `docs/learning-log.md` for anything related.
- If the feature is not in the docs, run `scope-check` and ask the founder before going further.

## 2. Scope gate

Check the request against `.claude/rules/product-scope.md`. If any part is on the never-build list, stop and say which line, and propose the allowed alternative.

## 3. Write a short spec in the reply (not a file)

- Who uses it and the job it does.
- The behaviour, including each state: loading, empty, error, success.
- Data touched, with classification.
- Permissions: which roles, which records.
- Gates and audit events.
- Country pack entries it reads.
- What it deliberately does not do.

## 4. Risk gate

If the feature touches data access, auth, files, webhooks, exports, jobs or a new vendor, run `threat-model`. If it calls a model, run `ai-feature`. If it changes the schema, use `db-schema-change`.

## 5. Plan

List the files to add or change, by module. Confirm the plan respects module boundaries in `docs/05-architecture-and-stack.md`. Prefer extending what exists.

## 6. Tests first where it matters

Write the isolation, permission and state-machine tests named in `.claude/rules/testing.md` before the implementation. Watch them fail.

## 7. Implement

Smallest change that satisfies the spec. Use `api-endpoint` for each route (with the `backend-engineer` agent) and `frontend-screen` for each screen (with the `frontend-engineer` agent). The `test-engineer` agent writes or reviews the tests. Follow `.claude/rules/code-standards.md`. Fix anything the edit hook reports immediately.

## 8. Verify

Run `pnpm check`, then `pnpm build && pnpm size` if the web app changed, and exercise the feature. State exactly what was run and what happened.

## 9. Review

Launch in parallel, giving each the spec and the changed files:
- `security-reviewer` if step 4 applied.
- `compliance-reviewer` if the feature touches workflows, AI, templates, consent, commission or copy.
- `documentation-officer` or `consultancy-owner` if a user will see it.

Fix every `must fix` and every critical or high finding. Re-run the affected reviewer.

## 10. Close

- Update docs that the change made stale.
- If a belief changed along the way, run `log-learning`.
- Report: what was built, what was verified and how, what reviewers found and what was done about it, what remains open.
