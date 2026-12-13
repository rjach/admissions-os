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
| T9 | Staff invites are not bound to a verified email. Whoever holds the invite link can accept it; the email on the invite is not proven to belong to that person. Known gap since 6 December 2026. Consequences until it closes: (1) a consultancy can invite any email that has no account yet, accept its own link and set that person's password; the person's real employer then gets "sign in to accept" for an account the person cannot open. (2) A consultancy can learn whether an email has an account elsewhere: it invites the email and opens its own link with the right secret; `sign_in_to_accept` means an account exists, `not_found` means another consultancy has an invite open for that person. (3) Anyone who knows an organisation ID and a pending membership ID can make wrong tries on that invite. They never stop the real link working: the secret is 32 random bytes, tries are rate limited per address, and there is no try limit to use up. Each secret audits at most five failures (wrong secrets and the right link from the wrong signed-in person together); later failures are refused without an event, so the log cannot be flooded. The resend limit (five in 24 hours per person) only limits invite spam and blocks no one | Choose an email vendor, then send the invite by email and confirm the address before the first password is set. Then give the same answer to every invite outcome a link holder can see |
| T10 | Resend now submits an alert to active platform owners after a completed admin two-factor sign-in and audit write. The message includes time and staff ID, but address and device are not yet captured; a process crash after commit can lose the send. Production API delivery remains unverified | Add safe address and device context, durable delivery and production verification; never send the code or password |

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
