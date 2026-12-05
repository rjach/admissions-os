---
description: Review the current change against the project's security, tenancy and product rules
---

Review the work done in this session (or the uncommitted changes, if this is a git repository).

Run these reviewers in parallel and give each the list of changed files:

- `security-reviewer`: always.
- `compliance-reviewer`: if the change touches workflows, AI output, templates, consent, commission or any text a user reads.
- `documentation-officer` or `consultancy-owner`: if a user will see the result.

Then report one list of findings, most severe first, with file and line. Say which reviewers ran and which did not. Fix nothing until I have seen the list, unless a finding is critical.
