# Plan: finish the Phase 1 foundation

Serves no product bet. It is the engineering base every Release 1 bet needs (`docs/10-roadmap.md`, Phase 1). Started 6 December 2026.

## Exit predicate

All true at the same time, on `main` plus open stacked PRs:

1. Every Phase 1 bullet in `docs/10-roadmap.md` is marked done with how it was verified, or marked blocked with the named third-party or founder decision that blocks it.
2. `pnpm check` passes. `pnpm build && pnpm size` passes.
3. `pnpm test:integration` passes against a real MongoDB: two organisations, every tenant route, A cannot read, list, change or delete B's records.
4. The leak test passes: a seeded synthetic passport number is sent through sign-in, routes, validation errors and a thrown error, and is absent from every captured log line and error report.
5. GitHub Actions runs (2) and (3) on every pull request and is green.
6. Sign-in with two-factor works on the real surface (Docker stack, browser), for a staff user and for a platform admin.

## Decisions taken without asking (reversible)

| Decision | Why | What the founder can say instead |
|---|---|---|
| Sign-in is self-hosted with `node:crypto` only: scrypt for passwords, TOTP (RFC 6238) for two-factor, random session tokens stored hashed | ADR-0003; no package needed (dependency rule 3); standard algorithms, no new scheme | Use a hosted service (Clerk, Auth0); the session resolver is one interface |
| Invite links are shown once to the person who created them, not emailed | No email vendor is chosen; adding one needs approval | Choose an email vendor; sending becomes one adapter |
| Breach-list password check uses the Have I Been Pwned range API (sends 5 characters of a SHA-1 hash, never the password) | `08-security-soc2.md` requires a breach check | Turn it off in config |
| Country packs are JSON, not YAML | No YAML parser on the allowlist | Approve a YAML parser |
| The AI gateway calls the provider with `fetch`, no SDK | No SDK on the allowlist; one endpoint is all we need | Approve the SDK |
| Malware scanning uses ClamAV in its own container, streamed from storage by a check job | Cloudinary's add-ons are banned on documents; ClamAV needs no vendor | Choose a scanning vendor |
| Error reports go through a scrubbing reporter whose sink is the redacting logger | An error-tracking vendor is a new subprocessor and needs approval | Choose a vendor; it becomes the reporter's sink |
| The admin portal is a separate app, `apps/admin`, with its own login and cookie | `12-platform-admin.md`, security controls 1 to 3 | None expected |
| "No screens yet" is lifted for sign-in and the admin portal first cut only | The goal is to finish Phase 1, which names both | Stop after the backend |

## Units, in order. Each ends in a check.

| # | Unit | Verify |
|---|---|---|
| 1 | CI workflow; integration test harness against MongoDB in Docker; leak test harness | `pnpm test:integration` green locally; Actions green on the PR |
| 2 | Staff sign-in backend: users, password, TOTP enrolment, sessions, invites, lockout, sign-out, revocation; replaces `noSessionsYet` | Unit tests; integration tests for isolation and lockout; curl on the Docker stack |
| 3 | Staff sign-in screens: sign-in, two-factor, enrol two-factor, accept invite, team list with invite | Component tests; walk it in the browser on the Docker stack |
| 4 | Country pack loader and rule engine; `np` and `au` drafts as JSON with sources | Unit tests on the engine; three synthetic student fixtures with expected checklists |
| 5 | AI gateway: purpose registry, minimisation boundary, untrusted wrapping, schema validation, wording filter, metering, budget, kill switch, `ai_run`; evaluation harness | Unit tests with a fake transport; the harness runs a refusal and injection set against the fake |
| 6 | Upload checks: real type, size, page count, ClamAV scan, release from quarantine | Unit tests; ClamAV container flags the EICAR test string |
| 7 | Error reporter with scrubbing | Leak test covers thrown errors |
| 8 | Admin portal first cut: admin users with two-factor, tenants list and detail, create tenant with owner invite, plan change, feature flags, admin audit | Integration tests (admin cannot read student models); browser walk on the Docker stack |
| 9 | Close: roadmap marked, docs updated, final predicate run | The predicate above |
