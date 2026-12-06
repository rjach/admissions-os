# Security and SOC 2

The founder handles infrastructure and the audit. This document covers what the code and the repository must do so that the audit is a formality. Agent rules derived from it are in `.claude/rules/security.md`.

SOC 2 is an attestation by an auditor against the Trust Services Criteria. Code cannot be "SOC 2 compliant" alone. What code can do is implement the controls and produce the evidence. Scope from day one: **Security, Confidentiality, Availability**. Add **Privacy** when selling to Australian networks.

## What we hold

Passports, citizenship certificates, bank statements, loan and property papers, family details, visa refusals, health examination references, for people aged 17 to 26 and their parents. A leak harms real families and ends the company. Treat every design choice with that in mind.

## Threat model

| Threat | Example | Primary controls |
|---|---|---|
| Cross-tenant access | Consultancy A reads consultancy B's student | Guarded tenant client (MongoDB has no row-level security), result check on every read, schema rules test, isolation tests, org-prefixed storage keys |
| Insider at a customer | Departing counsellor exports the student list | Role and record scoping, export permission, bulk-export alerts, immediate session revocation |
| Account takeover | Staff password reused and phished | Mandatory two-factor for staff, session binding, new-device alerts |
| Portal link abuse | Invite link forwarded | Single-use, short-lived tokens bound to a verified phone or email; one-time code on each new device |
| Insecure direct object reference | Changing an ID in a URL | Authorisation on every record fetch; unguessable IDs |
| Malicious upload | Malware PDF, HTML disguised as an image | Quarantine, scan, type sniffing, never served from our origin, download-only disposition |
| Prompt injection | Text in a document instructs the model | Untrusted-input wrapping, no side-effect tools, schema validation |
| Webhook forgery and replay | Fake "subscription active" | Signature verification, timestamp tolerance, idempotency store |
| Secret leakage | Key committed or logged | Secret scanning hook and CI, redacting logger, no secrets in client bundles |
| Data in logs and third parties | Passport number in an error report | Classification-aware logger, scrubbing, no request bodies in error tracker |
| Support misuse | Our own staff browsing student files | No standing access; time-boxed, customer-approved, audited impersonation |
| Supply chain | Compromised dependency | Lockfile, pinned versions, automated dependency alerts, minimal dependencies |
| Data loss | Bad migration deletes records | Expand-and-contract migrations, point-in-time recovery, restore drills |
| Fraud use of the product | A customer uses the product to fabricate files | No document editing features, audit trail, acceptable use policy, offboarding |

## Controls the code must implement

Mapped to the SOC 2 common criteria so evidence is easy to find.

### Access control (CC6)
- Authentication: staff two-factor mandatory (authenticator app or passkey); owners can enforce it but cannot disable it. Portal: one-time code to verified phone or email.
- Passwords, where used: checked against breach lists; hashed with a memory-hard algorithm by the auth library.
- Sessions: HttpOnly, Secure, SameSite cookies (named `__Host-aos_session` when Secure: in production and whenever the web app is served over https); idle timeout 30 minutes for the portal, 12 hours for staff; absolute timeout 7 days; revoked on role change, deactivation and password change.
- Authorisation: deny by default. One function, `can(actor, action, resource)`, used by every service. Permission matrix is a tested table.
- Record scoping: counsellors see their students; managers their branch; finance sees money views with identity masked where not needed.
- Rate limiting and lockout on login, one-time codes, invite acceptance and search. The rate-limit key is the client address read a set number of proxy hops from the right of `X-Forwarded-For`; production must state that number (`TRUST_PROXY_HOPS`) and has no default.
- Two-factor setup: a setup code is confirmed only from the pending session that created the secret. A secret replaced by another pending session cannot be confirmed from the first.
- Known gap (6 December 2026): a staff invite is not bound to a verified email until an email vendor is chosen. The link holder can accept it. Mitigations now: the token is single-use, hashed, expires, travels only in the URL fragment, accepting starts a session that can only set up two-factor (once, within 10 minutes; starting over needs the password again), a person who already has an account accepts only from their own signed-in session, and failed tries never stop the correct secret working. The secret is 32 random bytes and tries are rate limited per address, so a try limit would protect nothing and would let anyone holding the two IDs block the invite. A wrong secret, or the right link brought by the wrong signed-in person, is refused and audited in the inviting organisation, with the signed-in person's ID when there is one. Only the first five such failures on one secret are audited; later ones are refused with no event, so nobody can fill the log. Sending the invite again issues a new secret, the old link stops working, and the count starts at zero. One person's invite can be sent again at most five times in 24 hours, which limits invite spam. A failed try on an invite never touches the invited person's sign-in lockout. A person invited by one organisation cannot have their first password set through another organisation's invite while the first is pending. Tracked as T9 in `11-open-questions.md`.
- Internal access: the admin portal (`12-platform-admin.md`) has its own login, mandatory two-factor and its own database role, which can read account, billing and usage tables but no student tables. Reading student data requires a customer-approved request, a reason, a time limit, and writes audit events visible to the customer. Plan changes and suspensions are audited and shown to the tenant.

### Tenant isolation (CC6)
As in `05-architecture-and-stack.md`: one guarded database client that adds the organisation to every call and checks every result, storage prefix checks, and isolation tests on every change. MongoDB does not enforce any of this itself, so that code and its tests are the control. Route handlers reach global models only through the directory client: named fields, no sessions or credentials, and writes limited to the organisation in the request context (create a person for it, or add it to a person's list; never change an email or remove an organisation).

### Encryption (CC6)
- TLS everywhere; HSTS.
- Database and object storage encrypted at rest.
- Field-level encryption for `sensitive` identifiers with keys from a key management service; key rotation supported from the first schema.
  - As built (6 December 2026): student date of birth and passport number are sealed with AES-256-GCM under a key derived from `AUTH_ENCRYPTION_KEY` by HKDF with its own label (`platform/field-encryption.ts`), and bound to organisation, model and field. Records show only whether a field is set; reading it in clear is an audited POST. Gap: the key is not yet from a key management service, and rotating `AUTH_ENCRYPTION_KEY` would make sealed fields unreadable until a re-seal script exists.
- Personal search text (names, phones, emails) is sent in a request body, never in a URL, because the proxy's access log records URLs. It is escaped before it reaches MongoDB. Search has no per-route rate limit yet: `tenantRoute` does not take one, so only the server-wide limit applies.
- Tokens for WhatsApp and other integrations are encrypted with a separate key.
- Hash portal invite tokens, API keys and one-time codes; never store them in clear.

### Change management (CC8)
- All changes through pull requests with review; no direct pushes to the main branch.
- CI must pass: type check, lint (including the custom security rules), unit and integration tests, isolation tests, secret scan, dependency audit.
- Migrations reviewed separately; expand-and-contract; never edit an applied migration.
- Each pull request states: data touched, classification, authorisation change, audit events added.
- Deployments are traceable from commit to release.

### Logging and monitoring (CC7)
- Audit log: append-only, per tenant, covering sign-ins, permission changes, record views of sensitive data, exports, deletions, approvals, AI findings resolved, impersonation. Customers can view and export it.
- Application logs: structured, with request ID and tenant ID; **no personal or sensitive values**. The logger rejects objects containing classified fields.
- Alerts: repeated authorisation failures, bulk exports, isolation test failure in production probes, webhook signature failures, unusual AI spend.

### Secure development (CC8, CC7)
- Validate all input with schemas at the boundary; validate output shapes on the way out.
- Parameterised queries only.
- Output encoding by default; no raw HTML rendering of user or model content.
- Content Security Policy without `unsafe-inline` for scripts; frame-ancestors none; strict referrer policy.
- CSRF protection on state-changing requests; server actions accept only same-origin.
- SSRF: no fetching of user-supplied URLs, except through an allowlisted fetcher (Meta media).
- File handling as in the document pipeline.
- Dependencies: minimal, pinned, reviewed when added.

### Availability (A1)
- Point-in-time recovery on the database; backups of stored documents (Cloudinary backup setting, to be confirmed by the founder); a restore drill each quarter with the result recorded.
- Idempotent jobs with retries and dead-letter handling.
- Graceful degradation: if the AI provider is down, uploads still work and documents queue for processing.
- Status page.

### Confidentiality and privacy (C1, P)
- Data classification in the schema.
- Retention job and deletion workflow (`04-data-model.md`).
- Export for data subject requests and for customer offboarding.
- Subprocessor list published and versioned; data processing agreement template.
- Consent records with notice versions.

### Risk and vendor management (CC3, CC9)
- A vendor register in `docs/` listing each subprocessor, data shared, region, and their security attestation.
- This threat model reviewed each quarter and when a new module ships.

## Evidence produced automatically

| Evidence the auditor asks for | Where it comes from |
|---|---|
| Access reviews | Membership and role export per tenant; back-office access list |
| Change approvals | Pull request history with required checks |
| Vulnerability management | Dependency audit and secret scan results in CI |
| Logical access controls | Permission matrix tests; isolation test results |
| Incident handling | Incident runbook and records |
| Backup and recovery | Restore drill records |
| Data deletion | Retention job logs and data request records |

## Secrets

- Only in the hosting platform's encrypted environment settings, scoped per environment.
- Never in the repository, in client-side code, in logs or in error reports.
- `.env.example` lists names only.
- Rotation procedure documented per secret. Rotate on staff departure and on any suspicion.

## Incident response

A runbook will live at `docs/runbooks/incident.md` before launch, covering: detect, contain, assess data affected by tenant and classification, notify (customers; the OAIC and individuals where Australian law requires; Nepali authorities as counsel advises), fix, review. The audit log and storage access logs must be good enough to answer "whose data, which documents, when" within hours.

## Before the first customer

- [ ] Two-factor mandatory for staff
- [ ] Tenant guard on every database call, with scoping, schema-rule and isolation tests passing
- [ ] Documents stored as `authenticated`, download links expire within 300 seconds, uploads checked before use
- [ ] Audit log visible to the customer
- [ ] Redacting logger; error tracker scrubbing verified with a seeded passport number
- [ ] Backups and a completed restore drill
- [ ] Terms, privacy policy, DPA, subprocessor list, acceptable use policy reviewed by counsel
- [ ] External penetration test, or at minimum an independent review of authentication, authorisation and upload paths
- [ ] Vulnerability disclosure address on `/security`
