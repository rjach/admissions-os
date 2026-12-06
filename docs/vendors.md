# Vendor register

Every outside service the product sends data to: what it gets, where it runs, and what is still missing before a customer's data goes there. Required by `08-security-soc2.md` (risk and vendor management) and `.claude/rules/personal-data.md` (third parties). The published subprocessor list (`09-compliance-and-legal.md`) is drawn from this table.

A vendor that receives personal data needs, before launch: a row here, a data processing agreement, the processing country, and the founder's approval.

Last updated 6 December 2026 (area 3).

| Vendor | Used for | Data it receives | Region | Status | Missing before launch |
|---|---|---|---|---|---|
| Cloudinary | Student document files | Document files (`sensitive`) under keys that contain only IDs | To confirm on the account | In code, not tested with real credentials | DPA, region, backup setting, access logs |
| PostHog | Error tracking, server side only | Scrubbed error reports: error class, a recognised error code, stack frames, a fingerprint, the route pattern. No message, no personal data, no person profile | EU cloud (`eu.i.posthog.com`) by default | In code (`platform/posthog-errors.ts`), off until `POSTHOG_API_KEY` is set | Project key, DPA, attestation checked |
| Resend | Email: staff invites, later sign-in alerts; demo requests from the public website (`docs/14-website.md`) | Staff email addresses and invite links, once built; the name, email, organisation, optional phone and message a prospect enters in the demo form | To confirm | Chosen 6 December 2026; not built | Integration, sending domain, DPA, region |
| Have I Been Pwned | Breached-password check on new passwords | The first 5 characters of the password's SHA-1 hash (k-anonymity range API) | Not stated by the service | In code; on by default | Nothing personal is sent; no DPA needed |
| Anthropic | AI features through `modules/ai` | Only what a registered purpose needs. `document.extract`: one released document file of one student (`sensitive`: passports, citizenship certificates, birth, relationship and education documents) and its type code. `document.consistency`: one student's names as written, in pairs | To confirm | Two production purposes since 6 December 2026. Nothing is sent: no key is set, the run route is not served, and no student's consent is recorded yet | DPA, region, zero-retention terms, founder approval; the consent notice must name the provider and the country of processing |
| MongoDB host | The database | Everything | To choose | Docker locally; host not chosen | Host, region, encryption at rest, point-in-time recovery |

Never add a vendor to the web app. It loads no third-party scripts, fonts or analytics (`.claude/rules/security.md`).
