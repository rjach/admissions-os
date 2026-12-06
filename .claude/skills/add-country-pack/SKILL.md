---
name: add-country-pack
description: Add a new source country, destination country or corridor to Admissions OS, or make a major revision to an existing pack. Covers research, pack files, fixtures, practitioner review and release.
---

# Add a country pack

Read `docs/06-country-packs.md` and the two existing pack docs in `docs/country-packs/` first. They are the pattern.

## 1. Confirm it is wanted

New countries are "not now" in scope unless the founder has moved them. Check `docs/10-roadmap.md`.

## 2. Research

Use the `regulation-researcher` agent, one question at a time. For a **destination**:

- Visa type, stages, fees, processing priorities.
- Financial requirements and accepted evidence.
- Language requirements and accepted tests.
- Statements or interviews required from the applicant, and any stated position on AI-written text.
- Health, insurance, biometrics, character.
- Who may give visa advice; rules on agents, commissions and inducements.
- Provider registration (how to check an institution is real and authorised).
- How commission is typically structured and claimed.
- Privacy law reach for data about applicants.

For a **source** country:

- Who regulates consultancies; licence, deposit, staffing, reporting, record-keeping, fee and contract rules.
- Exit or permission documents for students (such as Nepal's NOC).
- Foreign exchange rules for paying tuition.
- The real document set: identity, academics, financial, local-government letters; languages and calendars.
- Privacy and e-signature law.
- How businesses there pay for software.

Write the findings to `research/<country>-regulation.md` with confidence tags and add sources to `research/sources.md`.

## 3. Write the pack doc

`docs/country-packs/<code>-<name>.md`, following the existing structure: basics, figures with confidence, stages, document types, checklist rules, consistency parameters, agent rules, templates, "to confirm before release".

## 4. Write the pack files

JSON files under `packs/<code>/`, and the corridor overlay under `packs/corridors/<source>-<destination>/`, as laid out in `docs/06-country-packs.md`. Every figure and rule has source IDs, a retrieved date and a confidence. Set `next_review`. The pack loader test in `apps/api/src/platform/packs/load-packs.test.ts` loads every pack in `packs/`; run `pnpm check` and fix every issue it names.

## 5. Fixtures

At least three synthetic student files with the expected checklist and expected findings, under `apps/api/src/test/synthetic/`: a simple case, a complex funding case, and an awkward case (dependants, previous refusal, name variation).

## 6. Review

- `compliance-reviewer` on the pack.
- A practitioner in that country reads the document list and stages. Record who and when in `pack.json` (`reviewed_by`, `reviewed_on`). A persona agent does not count as a practitioner.
- A lawyer for regulator duties if the pack will drive compliance features.

## 7. Release

Behind a flag, to one design partner in that corridor. Add the pack's monitored sources to the monitoring job. Add a learning-log entry for anything that surprised us.

## Do not

- Copy rules from another country by analogy.
- Ship a figure tagged `[L]` without the "check the official site" notice.
- Add tips or strategy.
