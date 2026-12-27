# QA report: Release 1 release candidate

date: 2026-12-13   under test: staff app, admin portal, student portal, website @ e15e7cf plus the uncommitted fixes on `qa/release-1-fixes`   environment: local e2e stack (`e2e/local/stack.sh`), database `admissions_os_e2e_20261213b`, Cloudinary test account, local clamd, WhatsApp fake gateway, no AI key
change: Release 1 (`.rstack/plans/release-1.md`, R1 rows of `docs/02-product-map.md`)   oracles: the 101 functionalities in `e2e/catalogue/functionalities.json`, `docs/03-workflows.md`, the permission matrix in `packages/shared/src/permissions.ts`, the rules in `.claude/rules/`, WCAG 2.2 AA, the founder's comments on 13 December
call: GO WITH KNOWN ISSUES (AI features off, as Release 1 ships them)

## Risk map

Written before the scripted runs. Likelihood: new code, branching rules, past bugs, many paths in. Impact: money, personal data, a regulator, the core job.

| area | likelihood | impact | score | depth | why |
|---|---|---|---|---|---|
| Documents: upload, scan, checklist, review, file approval (DOC-01..06, STU-05) | 3 | 3 | 9 | deep | Passports and bank statements; three vendors (Cloudinary, clamd, Mongo); the core job of the north-star metric |
| Visa board, lodge gate, refusal (DOC-07..09) | 3 | 3 | 9 | deep | State machine with gates; a refusal is sensitive data; pack figures must carry sources |
| Money: fees, invoices, receipts, refunds, remittance (FIN-01..07, BM-06) | 3 | 3 | 9 | deep | Minor units, VAT, two currencies, refunds after refusal |
| Student portal: consent, agreement, uploads, status (STU-01..12) | 3 | 3 | 9 | deep | Students and parents on phones; consent is a legal record |
| AI findings (DOC-04) | 3 | 3 | 9 | deep | A wrong finding about a student; never-build boundaries |
| Tenant isolation and role matrix (BND-01..05) | 2 | 3 | 6 | deep | No row-level security in MongoDB; one leak ends the business |
| Audit log and compliance (OWN-09..15) | 2 | 3 | 6 | deep | What an owner hands an inspector |
| Platform admin: tenants, billing, support access, data requests (PA-01..11) | 2 | 3 | 6 | deep | Invoices with VAT; time-boxed support access to tenant data |
| WhatsApp inbox (OWN-16, COU-08) | 3 | 2 | 6 | deep | Webhook signatures; outbound messages need a named person |
| Every screen: responsive, named controls, titles, loading (ALL-01..07, BND-06..09) | 3 | 2 | 6 | deep | Mid-range phones at 360 px; screen readers; founder's comments on titles and placeholders |
| Counsellor: leads, students, scope, reveal (COU-01..11) | 2 | 2 | 4 | partitions | Branch and assignment scoping; passport reveal is audited |
| Branch manager (BM-01..05) | 2 | 2 | 4 | partitions | Branch scope; providers; grievances |
| Website (VIS-01..09) | 2 | 2 | 4 | partitions | Public claims are regulated; free tools must not send what is typed |
| Front desk (FD-01..03) | 1 | 2 | 2 | smoke | Few screens, narrow role |

## Approach

- One Playwright suite in `e2e/` (git-ignored), organised by persona and functionality. Every test carries a catalogue tag; a test without one fails. 157 tests in four projects: api, desktop (1440 px), phone (360 px), website.
- Run headed, as the founder asked. One run at a time.
- Every UI test watches the browser console and fails on any error not accepted by name in that test. Server 500s are watched by the sweeps.
- Sweeps: every staff screen as each of the six roles at 360, 768 and 1440 px (errors, sideways scroll, unnamed controls, target size, placeholders, title, browser storage); every record screen with real records per role and width; the portal and admin screens; loading state of every staff screen with the API slowed to 1.5 s.
- Fix loop: each finding reproduced, filed in `e2e/evidence/findings.md`, fixed with a test that fails first, retested in the browser, then the suite rerun. Nine rounds before the final run.

## Bugs

Full repro steps, cause and evidence for each are in `e2e/evidence/findings.md`. Severity here uses the S1-S4 scale; the ledger's High/Medium/Low maps to S2/S3/S4.

| id | severity | title | label | frequency | status |
|---|---|---|---|---|---|
| B-005 | S2 | A document never uploaded cannot be marked not applicable (409), so the file cannot be approved | pre-existing | 3/3 | fixed, verified |
| B-016 | S2 | The audit log's person filter, and its CSV export, find nothing for any colleague | pre-existing | 2/2 | fixed, verified |
| B-003 | S3 | The checklist dialog takes every fact before saying the destination is missing; the facts are lost | pre-existing | 1/1 | fixed, verified |
| B-004 | S3 | The browser tab never names the screen (founder) | pre-existing | every screen | fixed, verified |
| B-006 | S3 | An unreadable file is answered with "try again", which cannot help | pre-existing | 2/2 | fixed, verified |
| B-008 | S3 | Licence renewals has no designed loading, empty or error state | pre-existing | 1/1 | fixed, verified |
| B-012 | S3 | 117 text fields have no placeholder (founder) | pre-existing | every form | fixed, verified |
| B-015 | S3 | Finance may record a remittance but no screen lets them; the form is on a page finance cannot open | pre-existing | 2/2 | open: founder's decision |
| B-017 | S3 | Segmented controls inside a labelled field have no accessible name (15 forms); the fee schedule filter has none | pre-existing | every time | fixed, verified |
| B-018 | S3 | Text below WCAG 1.4.3 contrast in all four apps: placeholders, hints and sidebar labels 3.1-3.4:1, status badges 3.5-3.9:1, five dark-mode accent buttons 3.9-4.5:1, website footer and dark buttons 4.3:1 | pre-existing | every time | fixed, verified |
| B-001 | S4 | A long value in a details list pushes the page sideways | pre-existing | 4/4 | fixed, verified |
| B-002 | S4 | Whole-page refusal and not-found screens have no level-one heading | pre-existing | 3/3 | fixed, verified |
| B-007 | S4 | The admin audit log scrolls sideways at 360 px | pre-existing | 1/1 | fixed, verified |
| B-009 | S4 | "1 active members" | pre-existing | 1/1 | fixed, verified |
| B-010 | S4 | The plan screen shows a plan code where its name belongs | pre-existing | 1/1 | fixed, verified |
| B-011 | S4 | Website card links are 23 px tall at 360 px | pre-existing | 6 links | fixed, verified |
| B-013 | S4 | Three tool screens use raw HTML inputs | pre-existing | 6/6 | fixed, verified |
| B-019 | S4 | `pnpm check` fails at random: three compliance report unit tests fail about one run in three (test fault, not product) | pre-existing, intermittent | 9 of 33 runs | fixed, verified |
| B-020 | S4 | With the API slowed, /students/new once showed its form with no loading state | intermittent | 1 of 3 full runs, 0/2 alone | open, not reproduced |
| B-014 | S4 | A portal page's loading screen logs a React `use()` error when it first mounts on a slow connection (production build too) | pre-existing | 4/4 with every request slowed; 1 in 3 full sweeps | fixed, verified |

B-005 and B-016 are S2 because each blocks a core job for every user with no workaround in the product: approving a file, and finding who changed what.

### Classes seen twice, now enforced

- **An equality match on an optional MongoDB field** (B-005, B-016). `backend.md` already warned about this. Both passed their unit tests because the fake database behaves differently from MongoDB. Each fix has an integration test against a real database. Logged in `docs/learning-log.md`.
- **A design-system rule that a lint rule cannot see** (B-012, B-013). The placeholder rule only looked at `Input` and `Textarea`, so raw `<input>` passed. A second ESLint rule now bans raw inputs in the apps.
- **A sweep oracle that is too weak** (B-004, B-017, B-018, B-014). The sweep let a generic title pass, never checked radio groups or tab views in the address, never measured contrast, ran in light mode only, and its loading test kept the session fast and ignored the console. Each check is now in `e2e/support/sweep.ts` or the specs; contrast runs in light and dark.
- **A belief from too small a sample** (B-014). I called the portal's React error "dev server only" after 0 of 24 production-build tests showed it. The full run showed it on the production build. Corrected in the ledger and the learning log; the rule is in `frontend.md`.

## Coverage

Final run (one full headed run, 13 December 2026, 30.6 minutes): 157 tests, 151 passed, 2 skipped with reasons, 4 failed. Functionalities by persona, from `e2e/evidence/out/results.json`:

| area | functionalities | pass | fail in the final run | gated | not run (reason) |
|---|---|---|---|---|---|
| Everyone (ALL) | 7 | 6 | 1: ALL-04, the loading sweep (B-020) | 0 | |
| Platform admin (PA) | 11 | 8 | 3: PA-03, PA-04, PA-11. Browser closed at first navigation; 2/2 on rerun | 0 | |
| Owner (OWN) | 17 | 17 | 0 | 0 | |
| Branch manager (BM) | 6 | 5 | 1: BM-03, a test race; spec fixed, 2/2 after | 0 | |
| Counsellor (COU) | 11 | 11 | 0 | 0 | |
| Documentation officer (DOC) | 9 | 8 | 0 | 1 | DOC-04: no model key |
| Finance (FIN) | 7 | 6 | 0 | 0 | FIN-06 is the known bug B-015: its test is marked expected to fail, and it did |
| Front desk (FD) | 3 | 3 | 0 | 0 | |
| Student (STU) | 12 | 12 | 0 | 0 | |
| Visitor, website (VIS) | 9 | 9 | 0 | 0 | |
| Boundaries (BND) | 9 | 7 | 2: BND-04 (the PA-03 browser loss), BND-09 (the loading sweep) | 0 | |
| total | 101 | 92, plus 1 known bug | 7 (none reproduced on rerun) | 1 | |

Unit and integration: `pnpm check` passed at the end (6,319 unit tests: website 113, shared 1,095, ui 42, admin 215, api 3,736, portal 178, web 940; lint, format, types, dependency allowlist). `pnpm build && pnpm size` passed: web 242.2 of 250 kB, admin 219.0 of 230, portal 135.1 of 150. Audit integration test 3/3; documents integration cases pass.

## Regression ring

| consumer or neighbour | check | result | evidence |
|---|---|---|---|
| Every form using `Field` (B-017 changed how it names its control) | web 940, admin 215, portal 178, ui 42 unit tests; desktop screen sweep, six roles | pass | `pnpm check`; `.run/final3.log` |
| Every screen (B-018 changed colour tokens) | contrast spec light and dark; desktop sweep six roles; portal, admin and website sweeps | pass | `specs/10-everyone/contrast.spec.ts` |
| Portal and admin routing (B-014 changed code splitting) | every portal and admin spec; slow-connection tests; bundle size | pass | `specs/60-student/portal-loading.spec.ts`, `specs/20-platform-admin/admin-loading.spec.ts` |
| Audit log readers (B-016) | OWN-09 in the browser; audit unit and integration tests | pass | `apps/api/src/modules/audit/audit.int.test.ts` |
| Checklist and file approval (B-005) | DOC-01 to DOC-06 and the journey API spec | pass | `specs/95-journey/journey.api.spec.ts` |
| Tenant isolation after all changes | tenant-isolation and role-matrix API specs | pass | `specs/70-boundaries/*.api.spec.ts` |

## Not tested, and why

| what | why | what covers it instead |
|---|---|---|
| AI findings on documents (DOC-04) | No model key in this environment; the test is written and gated on `ai` | Nothing end to end. Unit tests and the eval sets under `apps/api/src/modules/ai/evals/` |
| Website contact email | Website email is off locally (`websiteEmail: false`) | Website form validation is tested; delivery is not |
| Email delivery through Mailpit | The API sends through Resend's HTTP API only; there is no SMTP path for Mailpit to catch | Portal sign-in codes are read from the development sender's file |
| Malware verdict through the browser | Cloudinary refuses a bare EICAR file before our scan runs, and clamd flags EICAR only as a bare file | `apps/api` `clamav.int.test.ts` against the real clamd |
| Support access expiring after its time box | The shortest time box is 15 minutes; not waited out | Owner ending access early is tested (PA-08); expiry is unit-tested |
| Real WhatsApp (Meta) | Fake gateway only | Signature checks (401 forged, 200 signed) run against the real webhook route |
| Dark mode beyond eight staff screens and the website; accents other than indigo; fonts; text sizes; density | Time | Dark mode: `contrast.spec.ts` (eight staff screens, 360 and 1440 px) and every website page. Other accents: contrast computed from the tokens, not measured in a browser. Fonts, text sizes and density: not tested |
| Safari and Firefox | Chromium only | Nothing |
| Load and concurrency beyond one office | Out of scope for this pass | `office-load.spec.ts` checks one busy office |
| Nepali text | No Nepali copy shipped in Release 1 screens tested here | Needs a native speaker before release |

## Questions for the founder

1. **B-015.** Should finance open application pages, which show the student's course and stages? Or should the remittance form also sit on a finance screen, such as the student's fees page?
2. The API rate limit is 300 requests a minute per IP. A consultancy office behind one NAT address, with ten staff, can reach it. Raise it, or key it by session?
3. A lead outside a counsellor's scope says "not available". A counsellor at the front desk may think the lead does not exist and create a duplicate. Is that the intended wording?
4. The office picker defaults to nothing even when the consultancy has one office. Pick it by default?
5. A student shows "Destination: Not set" although Australia is the only destination. Default it?
6. The agreement tab lays out its sections differently from the other student tabs. Intended?
7. The invoice page offers only Print. Should staff be able to download a PDF or send it?
8. Audit rows show 86 action codes raw (`student.reveal_passport_number`), the `user` record type has no label, and record IDs appear in rows. Owners will hand this to an inspector. Label them?
9. Some date pickers have no presets: grievance "Resolved on", saved reports "Submitted on", visa record start dates. Add presets?
10. The upload code is duplicated in `apps/web` and `apps/portal` (`lib/storage-upload.ts`); B-006 had to be fixed twice. Move it to one place?
11. Designed not-found pages log React's "An error occurred in MatchInnerImpl" to the console. It is noise, but it hides real errors. Quiet it?
12. The website's dev server floods the console with CSP reports. Dev only, but it hides real errors during development.
13. The development seed resends the owner invite on each start and hits the limit of five resends a day, so the e2e stack needs a fresh database after five restarts. Make the seed reuse a pending invite?
14. The web app's initial script is 242.2 kB of its 250 kB budget. The next large dependency will need a decision.
15. **B-018 trade-off.** To pass 4.5:1, faint text in light mode is now nearly as dark as muted text (L 0.54 against 0.51), so the third text level almost disappears. Keep three levels with a different approach, or accept two?
16. **B-018.** Warning is now a darker amber-brown so its badge text is readable. Check it reads as "warning" to you.
17. **B-014.** The portal's first script grew from 125.5 to 135.1 kB (budget 150). `tailwind-merge` moved into it from a chunk the sign-in screen already loaded, so a first visit downloads the same bytes. Fine by you?

## Changes that touch data, access, auth or `platform/`

For the founder to decide on a `security-reviewer` pass.

- B-005: a write guard in `apps/api/src/modules/documents/checklist.service.ts` (data).
- B-016: a tenant read query in `apps/api/src/modules/audit/audit.service.ts` (data). Still scoped by the tenant client. `platform/` unchanged.
- No access changes. B-015 is left for the founder.

## Tests changed, not only added

- `apps/api/src/modules/audit/audit.routes.test.ts`: the expected `where` clause changed. The old test asserted the wrong clause against a fake database, which is how B-016 shipped. The integration test now proves the behaviour.
- `e2e/specs/70-boundaries/audit-named.spec.ts`: I removed my own assertion that no 24-character record ID appears on screen. Record IDs are shown by design; whether they should be is question 8.

## Call

**GO WITH KNOWN ISSUES**, for Release 1 as it ships: AI features off by default (founder decision, 6 December 2026). No S1 or S2 is open. Every area scored 6 or higher ran, except AI findings, which is off in this release. Turning AI on for any tenant is **NO-GO** until DOC-04 runs with a model key and passes.

Known issues to accept by id: **B-015** (S3, finance cannot reach the remittance form; needs your access decision) and **B-020** (S4, intermittent, not reproduced). Accepted by: not yet. The founder decides.

The final run's four failures are explained above. None reproduced on rerun, and none was a product fault except possibly B-020.

Test data left behind: databases `admissions_os_e2e_20261213`, `admissions_os_e2e_20261213b` and `aos_deploycheck` in the local MongoDB container; synthetic uploads under `org/<id>/` in the Cloudinary test account. All synthetic.

Evidence: `e2e/evidence/out/admissions-os-qa-evidence.pdf` (screenshots by persona with captions), `e2e/evidence/out/results.json`, `e2e/evidence/findings.md`, run logs under `e2e/.run/`. All git-ignored.
