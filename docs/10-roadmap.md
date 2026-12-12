# Roadmap

Sequenced by what must be true before the next step is worth doing. No dates until Phase 0 is finished, because Phase 0 decides scope.

## Phase 0: validate (before any code)

| Step | Done when | Kind |
|---|---|---|
| Show the review PDF to 10 consultancy owners in Kathmandu | 10 interview snapshots filed | Validation |
| Get the ministry's quarterly report form and the gazette text | Both in `research/`. Not a blocker: the founder decided to build on the default designs in `research/templates-and-forms.md` and replace them when the real ones are seen | Reference |
| Read three agent agreements and three provider portal terms | Commission terms and automation position confirmed. Not a blocker for commission fields: three published agreements were read | Reference |
| Verify every Australian figure on the official site | `au` pack figures at `[H]` | Reference |
| Pre-sell | 3 signed letters of intent with a price | Validation |
| Dodo pre-check | Dropped 10 December 2026: the founder chose billing by hand only, by NPR invoice | None |
| Meta | Business verification submitted; Tech Provider application started | Gate for the WhatsApp inbox |
| Company and tax | Entity that will invoice in NPR confirmed with an accountant; VAT position known | Gate for charging anyone |
| Legal | Counsel engaged in Nepal; questions in `11-open-questions.md` sent | Risk reduction |
| Collect evaluation documents | 30 consented or synthetic examples per core document type | Gate for AI features |

**What "Kind" means.** *Reference:* a document we read so the product matches reality. Nobody approves us; we only need a copy. *Validation:* evidence that owners will pay. *Gate:* a third party must say yes before that part of the product can work. *Risk reduction:* not a permit, but skipping it is how we get a rule wrong.

As far as the research shows, no ministry approval, licence or deposit applies to us as a software company: the 2083 regulations license consultancies, and we are not one `[L]`. Confirm with counsel (L11).

**Kill or change criteria:** fewer than 3 of 10 owners name a price at or above NPR 10,000 per branch; or the compliance report is trivial and owners do not value document checks. Then revisit positioning before building.

## Phase 1: foundation

Nothing a customer sees. Everything later depends on it.

Status on 6 December 2026: built and verified on stacked pull requests #1 and #3 to #9. Nothing is merged to `main` until the founder says so. Each line says how it was checked, or what blocks it.

- **Repository, linting with the security rules, hooks, Docker, CI.** Done. GitHub Actions runs `pnpm check`, the build, the bundle budget, CodeQL, dependency review and the integration tests against MongoDB on every pull request (#1). All open pull requests are green.
- **Roles, permission function, request wrapper, staff sign-in with two-factor.** Done (#3, #7). scrypt passwords, TOTP with a replay guard, hashed session tokens, lockout, invites with a resend limit, revocation on role change and deactivation. Checked by integration tests on a real MongoDB and by a browser walk on the Docker stack: a new person accepts an invite, sets up two-factor and signs in; an existing person signs in with two-factor and joins a second organisation.
- **Tenant guard on the database client.** Done (#1). Integration tests on a real MongoDB: organisation A cannot read, list, change or delete B's records through any tenant route.
- **Audit log.** Done. The event is written in the same transaction as the change. Admin changes are copied into the tenant's log as "Admissions OS support".
- **Storage wrapper and upload checks.** Done (#5). Real file type, size, page count and a ClamAV scan before a file leaves quarantine; a real clamd flagged the EICAR test file. Blocked on the founder for one part: release and delete were not run against a real Cloudinary account (no credentials).
- **Redacting logger and error tracking.** Done (#8). Errors are reduced to class, known code and stack frames; the leak test proves a synthetic passport number reaches no log line and no error report. PostHog, chosen by the founder on 6 December 2026, receives only these scrubbed reports. A synthetic capture returned HTTP 200 on 12 December 2026; dashboard ingestion, production wiring and the data processing agreement remain open.
- **Country pack loader and rule engine with the `np` and `au` drafts.** Done (#4). Three synthetic students produce their expected checklists. The pack figures still need a practitioner review before any customer sees them.
- **AI gateway with purpose registry, metering and the evaluation harness.** Done (#6). Budget, kill switch, untrusted-data wrapping and the wording filter are tested against a fake provider. Not run against the real model: no API key, so no baseline.
- **Platform admin portal, first cut.** Done (#9). Separate app, login, cookie and allow-listed database client; tenants, plans, flags, admin staff, admin audit. Checked by 97 integration tests, a 34-check walk on the Docker stack, and an admin sign-in with two-factor in a browser.
- **Email and product analytics.** Area 12 is in progress (`docs/area12-status.md`). Production API routes use Resend for invitations, portal one-time codes, admin sign-in alerts and compliance renewal notices when the sender is configured; production code delivery also needs `PORTAL_CODE_DELIVERY=resend`. Product events use the same PostHog project as error reports. A synthetic Resend message arrived and synthetic PostHog captures returned HTTP 200. A durable notification outbox, delivery reconciliation and production API verification remain open.

**Exit:** isolation and permission tests pass; a seeded passport number cannot be found in any log or error report.

## Release 1: "Clean files, compliant office"

The smallest product an owner would pay for.

- Student records, tasks, timeline.
- Student portal: invite, consent, profile, documents, agreement, receipts, status.
- Document vault, checklists, extraction and consistency findings, review queue, file approval.
- Providers with the registration gate; applications board; application pack.
- Visa board with checklist, funds worksheet, NOC.
- Fees: schedule, invoices, receipts.
- Compliance hub: licences, staff register, agreements coverage, grievances, quarterly report, audit viewer.
- WhatsApp inbox with coexistence, templates, suggested replies, upload-link button.
- Tools hub with the first set of tools and Coming soon cards (`13-tools-hub.md`).
- Billing: NPR invoicing by hand from the admin portal (card payment through Dodo dropped, 10 December 2026).
- Platform admin portal: NPR payments, manual plan changes, suspension, support sessions.

**Design partners:** 3 to 5 consultancies in Kathmandu, visited weekly.

**Exit:** each partner has run 20 real files end to end; documentation officers report time saved; one quarterly report produced from the system.

## Release 2: "Get paid, scale the team"

- Commission terms, lines, claims, reconciliation, the unclaimed-students list.
- Sub-agent portal, splits, statements.
- Genuine Student workspace.
- Course records and shortlisting.
- Lead routing, Facebook lead ads, imports.
- After-arrival tracking; onshore transfer rule.
- Owner dashboards: file quality by counsellor, outcomes, commission position.
- Conflict register and per-sub-agent exports for Australian networks.

**Exit:** 20 paying branches; first Australian network in pilot; first measured commission recovery written up as a case study.

## Release 3: "Less typing, more corridors"

- Browser extension for assisted form filling, per provider, with permission.
- Aggregator and provider integrations where APIs exist.
- Ask-the-rules assistant.
- Second destination pack (decide from customer data: Japan, UK, USA or Canada).
- Second source pack (India or Bangladesh).
- SOC 2 Type I audit window, then Type II.

## Running alongside from Phase 0

- Public site, free tools and content (`marketing/`).
- Pack monitoring and monthly reviews.
- Learning log.

## Order of risk

Build the riskiest unknowns first within each release:

1. Extraction accuracy on Nepali documents.
2. WhatsApp onboarding approval and coexistence in real offices.
3. Whether documentation officers trust and act on findings.
4. Commission terms being regular enough to model.
