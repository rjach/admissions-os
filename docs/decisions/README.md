# Decision records

Short records of decisions that are expensive to reverse. Status is `proposed` until the founder accepts it. New decisions get the next number and a section here; split into separate files when this one gets long.

---

## ADR-0001: Modular monolith on Vercel with Postgres row-level security
- **Status:** superseded by ADR-0013
- **Context:** small team, AI agents writing most code, highly sensitive multi-tenant data.
- **Decision:** one Next.js application, one Postgres database, module boundaries enforced by lint, tenant isolation enforced by RLS plus a scoped client.
- **Consequences:** simple to run and audit. A noisy tenant shares resources with others; revisit at scale.
- **Rejected:** database per tenant (operational cost too high for 50 customers at this price); microservices (no need).

## ADR-0002: Student documents in private S3, not Cloudinary
- **Status:** not adopted; the founder chose Cloudinary (ADR-0013). Kept as the recorded alternative
- **Context:** the brief suggested Cloudinary. Documents are passports and bank statements.
- **Decision:** S3 private bucket with SSE-KMS, versioning, quarantine prefix, presigned URLs of 5 to 10 minutes. Cloudinary only for public marketing media.
- **Consequences:** more setup; full control of access, keys and logs; one fewer vendor holding identity documents.

## ADR-0003: Self-hosted auth in our own database
- **Status:** proposed
- **Context:** staff accounts are few; portal accounts are many and low value each. Per-user auth pricing would grow with student volume. Identity data is personal data we would rather keep in one place.
- **Decision:** an auth library running in our application and database, with organisations, mandatory two-factor for staff, one-time codes for the portal.
- **Consequences:** we own more security surface. Mitigate with a spike (T8), an external review of the auth paths, and no custom cryptography.
- **Revisit if:** enterprise customers ask for SSO, at which point a hosted identity provider for staff is reasonable.

## ADR-0004: Country rules as versioned data packs
- **Status:** proposed
- **Context:** rules changed at least five times in 2026 across the two countries.
- **Decision:** packs as described in `06-country-packs.md`. Module code never contains a country rule.
- **Consequences:** a rule engine to build and test; new corridors without code changes.

## ADR-0005: Two billing rails
- **Status:** superseded on 10 December 2026. The founder dropped the Dodo rail: "Skip the Dodo payments, remove it. I don't want to approach. Things should be manual only; we can do it from the admin panel." Billing is now one rail, by hand: NPR invoices from the admin portal, bank transfers recorded by finance, credit notes and plan changes. The Dodo integration, built against a fake and never switched on, was removed from the code. The record below is kept as it was decided.
- **Original status:** accepted by the founder, 5 December 2026 (NPR pricing for Nepal)
- **Context:** Nepali customers cannot reliably pay USD by card; Dodo is a merchant of record for international sales and lists Nepal as an eligible merchant country.
- **Decision:** Dodo Payments for customers outside Nepal. For Nepal, NPR invoices from a local entity, paid by bank transfer or local digital channels, confirmed manually at first.
- **Consequences:** two reconciliation paths; entitlements come from our own subscription table regardless of rail.
- **Blocked by:** C1 (Dodo acceptance), F6 (entity).

## ADR-0006: AI findings are observations for human review
- **Status:** proposed
- **Context:** we cannot verify authenticity; accusations harm students; automated decisions trigger disclosure duties in Australia.
- **Decision:** no automated decisions about a student. Findings use neutral wording. A named human approves each file.
- **Consequences:** slower than full automation; defensible and trusted.

## ADR-0007: No server-side automation of third-party portals
- **Status:** proposed (changes the brief)
- **Decision:** application pack in Release 1; browser-extension assisted fill in Release 3 per provider with permission; never stored portal credentials.

## ADR-0008: WhatsApp through Meta directly as a Tech Provider, with coexistence
- **Status:** proposed
- **Context:** counsellors work in the WhatsApp Business phone app. Resellers add cost and a subprocessor.
- **Decision:** direct Cloud API, Embedded Signup, coexistence. Customers pay Meta for messages.
- **Consequences:** App Review lead time; start in Phase 0. Fallback: a reseller for the pilot if review is slow.

## ADR-0009: Singapore as the single data region
- **Status:** proposed
- **Context:** no confirmed data localisation rule in Nepal; latency to Nepal; Australian customers may later want Sydney.
- **Decision:** one region now. Keep `organisation.data_region` in the schema so a second region is possible.

## ADR-0010: Price per branch, never per outcome
- **Status:** proposed
- **Decision:** subscription per branch with seat and AI allowances. No commission share, no per-visa fee.
- **Reason:** per-office is how the regulator now charges consultancies, so owners already budget that way; outcome pricing would make us an interested party in recruitment.

## ADR-0011: A platform admin portal that controls accounts, not student data
- **Status:** accepted by the founder, 5 December 2026
- **Context:** the NPR rail is manual (invoice, bank transfer, confirm), founding partners get custom terms, and the founder wants to control every tenant and change plans by hand.
- **Decision:** an internal portal on its own subdomain with its own login and database role. It manages tenants, plans, prices, payments, flags, packs and evaluations. Its role cannot read student tables. Student data is reachable only through a customer-approved, time-limited, audited support session.
- **Consequences:** entitlements come from our own subscription table, so manual changes work on both rails; some support requests take longer because we must ask for access. Detail in `12-platform-admin.md`.

## ADR-0012: No AI writer for Genuine Student statements
- **Status:** accepted by the founder, 5 December 2026
- **Decision:** the product never generates a GS statement, SOP or sponsor letter. It offers guided questions, the student's own answers and coach findings.
- **Reason:** providers reject AI-written statements and the corridor is at the highest evidence level. Already on the never-build list; this records the founder's confirmation.

## ADR-0013: Vite web app, Fastify API, MongoDB with Prisma, Cloudinary, Docker
- **Status:** accepted by the founder, 6 December 2026. Supersedes ADR-0001; overrides ADR-0002
- **Context:** the founder set the stack: Vite, TanStack, shadcn/ui, Tailwind and Lucide on the web; Node.js with Pino on the server; MongoDB through Prisma; Cloudinary for files; Docker. The founder handles infrastructure.
- **Decision:** a pnpm workspace with `apps/web` (static single-page app), `apps/api` (Fastify) and `packages/shared`. Prisma is pinned to 6.x because Prisma 7 has no MongoDB support. TypeScript is pinned to 6.0 because the linter does not support 7 yet. Documents go to Cloudinary behind a `DocumentStorage` interface, as `authenticated` assets with download links that expire within 300 seconds.
- **Consequences:**
  - MongoDB has no row-level security. Tenant isolation rests on one guarded database client and its tests, with no second layer in the database. That code is treated as the most sensitive in the repository.
  - MongoDB transactions need a replica set, in development as well as production.
  - A third party holds identity documents. Region, data processing agreement, access logs and backups on the Cloudinary account are open infrastructure points.
  - The API is a long-running container, so it does not deploy to Vercel functions as it stands. The web app deploys anywhere static files do.
  - Unit tests only for now; nothing yet runs against a real database or browser.
- **Rejected:** Next.js on Vercel with Postgres (ADR-0001); private S3 for documents (ADR-0002). Both remain possible later: storage is one file to replace; the database is not.

## ADR-0014: PostHog for error tracking, Resend for email
- **Status:** accepted by the founder, 6 December 2026
- **Context:** Phase 1 needed an error-tracking service and T9 needs email to bind staff invites to an address. The founder chose PostHog and Resend. The founder wrote "render"; this is read as Resend (resend.com), since Render is a hosting platform with no email API.
- **Decision:** PostHog receives only the scrubbed error report from `platform/error-report.ts`. It is called with `fetch` from the API, so there is no SDK and nothing in the web app. The EU cloud is the default host and no person profiles are created. The redacting logger always receives the same report. Resend will send invite emails once that work is scheduled.
- **Consequences:** an error report says which code failed and where, never what data was involved. A bug that needs the data is reproduced with synthetic data. Both vendors are rows in `docs/vendors.md` and need a DPA before launch.
- **Rejected:** Sentry and other SDK-based trackers. An SDK collects request data and breadcrumbs by default, and every default would have to be turned off and kept off.

## ADR-0015: Founder approvals for global models and the directory client
- **Status:** approved by the founder, 6 December 2026
- **Context:** `.claude/rules/multi-tenancy.md` requires the founder's approval to list a model in `GLOBAL_MODELS` (it then holds no tenant data and skips the tenant guard), and for any change to `platform/db/database.ts`.
- **Decision:** approved:
  - `Session` in `GLOBAL_MODELS`. A session belongs to a person who can work in several organisations, and it is reached only through `platform/auth`.
  - The `db.directory` client. It gives route handlers a narrow view of `Organisation` and `User`: required `select`, readable fields on an allow-list, and writes limited to the organisation in the request context.
  - The platform admin models `PlatformStaff`, `PlatformSession`, `PlatformAuditEvent`, `Plan` and `FeatureFlag` in `GLOBAL_MODELS`. They are reached through the admin client only.
- **Consequences:** these exceptions are recorded here so a reviewer can find them. Any further model in `GLOBAL_MODELS` needs its own approval.
