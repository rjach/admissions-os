---
name: release-check
description: Go through the pre-release list for Admissions OS before shipping a release or a significant feature to customers. Verifies security controls, compliance, country pack freshness, AI evaluations, rollback and customer-facing documents, and reports what is and is not ready.
---

# Release check

Run each check. Do not mark an item done from memory or from reading code; run the command or open the evidence. Report honestly, including what could not be checked.

## Code and tests

- [ ] `pnpm check` passes on the release commit (dependency allowlist, format, lint, type check, unit tests)
- [ ] `pnpm build && pnpm size` passes: the web bundle is inside its budget
- [ ] Isolation suite passes
- [ ] Permission matrix tests pass
- [ ] The main journey has been walked by hand for staff and portal at 360px (there are no end-to-end tests yet; say who did it and when)
- [ ] No skipped or deleted tests in the release range without a stated reason
- [ ] Dependency audit has no unaddressed high or critical issues
- [ ] Secret scan is clean

## Data and migrations

- [ ] Schema changes followed `db-schema-change`: add first, backfill, remove later; no data-losing push
- [ ] Every new model has `orgId` (or is an approved global model), indexes that start with `orgId`, a classification and a retention rule; `schema-rules.test.ts` is unchanged and passing
- [ ] `tenant-scope.ts` and `database.ts` are unchanged in the release range, or changed in their own reviewed change
- [ ] Backfills are idempotent and have been run on staging
- [ ] A rollback path is written down for each migration

## Security

- [ ] `security-reviewer` has passed the release range, with no open critical or high findings
- [ ] New endpoints use the request wrapper
- [ ] New sensitive reads write audit events
- [ ] Seeded-value test: a synthetic passport number put through the new flows does not appear in logs or the error tracker
- [ ] New secrets are in the environment store only and listed by name in `.env.example`
- [ ] New vendors are on the subprocessor list with a signed agreement

## Compliance and wording

- [ ] `compliance-reviewer` has passed the release range
- [ ] Nothing from the never-build list has slipped in under another name
- [ ] User-facing strings pass the wording rules, in English and Nepali
- [ ] Nepali text was reviewed by a native speaker
- [ ] Consent notice, privacy policy, AI use statement and terms still describe what the product does

## Country packs

- [ ] No pack is past its review date
- [ ] Changed figures were checked against their sources by a second person
- [ ] Fixture students produce the expected checklists

## AI

- [ ] Evaluations were run for every changed prompt or model, and results recorded
- [ ] Refusal and injection cases pass
- [ ] Kill switches work
- [ ] Cost per file is within budget

## Operations

- [ ] Backups are current and the last restore drill is within the quarter
- [ ] Alerts exist for the new failure modes
- [ ] Feature is behind a flag or has a tested way to turn it off
- [ ] Changelog entry written in plain language
- [ ] Design partners know what is changing

## Report

```
Release: <name or range>
Ready: yes | no
Blocking items: ...
Not verified, and why: ...
Evidence: commands run and results
```

Deployment to production is done by the founder.
