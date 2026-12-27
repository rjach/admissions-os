# Open questions

Things we do not know yet. Each has an owner and a way to close it. When one closes, move the answer into the relevant doc and add a line to `learning-log.md`.

## Decisions for the founder

| # | Question | Recommendation |
|---|---|---|
| F1 | Price for Nepal: USD list price or NPR local price? | **Decided 5 Dec 2026: NPR pricing.** Plans are also adjustable by hand in the admin portal (`12-platform-admin.md`) |
| F2 | Student documents on Cloudinary or S3? | S3. Cloudinary for marketing images only (ADR-0002) |
| F3 | Ship "agents pre-fill university portals" as stated? | No. Ship the application pack first; assisted fill later, per provider, with permission |
| F4 | Sell an AI SOP or GS writer? | **Decided 5 Dec 2026: no AI writer.** Sell the GS workspace (interview and checks) |
| F9 | Add skilled-migration tools (points, invitations, state nomination, skills assessment) for Australian tenants? | Show as Coming soon now; decide after the first corridor works. They need a registered migration agent on the tenant (`13-tools-hub.md`) |
| F10 | Three tools in the reference product cross the never-build list (visa pathway finder, nomination "strategy", statement-of-service generator). Accept the allowed versions? | Yes: visa guide, state requirements reference, résumé builder only |
| F8 | Credits in the admin portal? | **Decided 6 Dec 2026: not now.** Plans already cover it |
| F5 | Take a share of recovered commission as pricing? | No. It could make us an interested party in recruitment |
| F6 | Which company entity sells to Nepal and to the world? | Ask the accountant; likely a Nepali company for NPR sales |
| F7 | Second destination | Decide from interview data; Japan is the largest by NOC count but is a different workflow (language schools, COE) |

## Product

| # | Question | How to close |
|---|---|---|
| P1 | What does the ministry's report form contain, and how is it submitted? | Not found online. Building on a default worksheet (`research/templates-and-forms.md`); replace when seen |
| P2 | Will counsellors accept an inbox if coexistence keeps their phone app? | Pilot in one office |
| P3 | Will students use the portal on their phones? | Test with 5 students |
| P4 | How regular are commission terms across providers? | Read 3 agreements |
| P5 | How much commission actually leaks? | Reconcile one past intake by hand with a design partner |
| P6 | Do consultancies charge students fees, and how much? | Interviews |
| P7 | Who writes GS statements today and will they accept an interview tool? | Interviews |
| P8 | What do providers' GS forms look like and how much do they vary? | Collect 5 |
| P9 | How do sub-agent splits work in practice? | Interview one master agent |

## Technical

| # | Question | How to close |
|---|---|---|
| T1 | Extraction accuracy on Devanagari and handwritten ward letters | Evaluation set |
| T2 | AI cost per complete file | Measure on 20 synthetic files |
| T3 | Meta App Review timeline and coexistence behaviour for Nepali numbers | Apply; test |
| T4 | Malware scanning approach on the chosen infrastructure | Spike |
| T5 | A reliable BS to AD conversion library with test vectors | Evaluate and test against known dates |
| T6 | Vercel limits for upload and long jobs on the chosen plan | Check current limits |
| T7 | Per-tenant data region for Australian customers | Decide when the first Australian customer asks |
| T8 | Auth library fit for portal one-time codes at scale | Spike |
| T9 | Production invitation routes send the token link only to the invited address and omit it from the API response; accepting the link proves mailbox possession before the first password is set. Development's manual-link mode still exposes the link to its operator. Production sender setup and a live acceptance check remain open | Verify the deployed email-only flow, then keep the development-only exception documented |
| T10 | The implementation queues admin sign-in alerts with the successful two-factor transaction. Alerts go only to active platform owners and include the bounded client address and user-agent context. Delivery status is reconciled from signed Resend webhooks; production configuration and live verification remain open | Complete vendor setup and live verification; never send the code or password |

## Legal (for counsel)

| # | Question |
|---|---|
| L1 | Exact fees, renewal lead time and deposit form under the 2083 regulations |
| L2 | Does electronic signature satisfy the written agreement duty? |
| L3 | Cross-border transfer of student data under Nepali law: what consent wording is enough? |
| L4 | Our liability when a finding is missed or wrong; wording for the terms |
| L5 | Our duties when we suspect a customer is submitting false documents |
| L6 | Does the Australian Privacy Act apply to us when only Nepali consultancies are customers? When Australian networks are? |
| L7 | Do any product features amount to immigration assistance when used by Australian tenants? |
| L8 | VAT and invoicing for NPR subscriptions; receiving export income |
| L9 | Retention periods we should default to |
| L10 | Breach notification duties in Nepal |
| L11 | Does a software company serving consultancies need any licence, registration or approval of its own under the 2083 regulations or other Nepali law, beyond company and tax registration? |
| L12 | Does matching a student to the 2 October 2026 exemptions count as immigration assistance for Australian tenants? Ask an Australian migration lawyer before building the checker. |

## Commercial

| # | Question | How to close |
|---|---|---|
| C1 | Will Dodo accept the product? | Closed 10 December 2026: Dodo dropped, billing is by hand (ADR-0005, superseded) |
| C2 | Can Nepali consultancies pay in USD at all? | Ask 10 owners |
| C3 | Will an owner pay NPR 15,000 or more per branch? | Pre-sell |
| C4 | How many branches survive the deposit rule? | Interviews; ministry list |
