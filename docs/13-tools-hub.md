# Tools hub

A page of small tools inside the staff app (`/tools`), requested by the founder on 5 December 2026 after seeing the tools grid in an Australian migration-agent product. The R1 tools are available; the R2 tools appear as "Coming soon".

Reference figures and rules come from country packs, with sources and review dates. Record-based tools read the consultancy's own data. No tool predicts an outcome or recommends a strategy.

## Implementation status (11 December 2026)

The hub links to all ten first-set tools and the existing quarterly report worksheet. Available cards carry the Office plan badge; Growth and Network include Office features. The document checklist and funds worksheet remain on their student and visa records, respectively. The other tools have their own routes. The student visa checker filters published rules by location and family topic and calculates living costs from the Australia pack; it does not determine whether an exemption applies. English scores, visa charges, and the NOC list are pack-backed. Provider-specific English minimums are optional and require a source URL and checked date. The quote builder prints a draft PDF through the browser and uses the active fee schedule, VAT terms, and selected third-party estimates. The five R2 items appear as Coming soon.

Verification on 11 December: all workspace lint and typechecks passed; all 6,276 workspace unit and UI tests passed; all 534 MongoDB integration tests passed; production builds and all three app bundle-size gates passed. The authenticated staff browser walk covered the dedicated tool routes and narrow mobile layouts. The quote's live print flow needs a student and published fee schedule in a real organisation; its calculation, VAT, permissions and print guard were checked with UI tests. Country-pack reference data still needs its scheduled source review before each pack's next-review date.

## How the reference product differs from ours

Most of its tools serve **registered migration agents doing skilled migration** (points test, expressions of interest, state nomination, skills assessment, employer sponsorship, tribunal review). Our customers are **education consultancies doing student visas**. So the list splits three ways: tools that fit students now, tools that fit only an Australian tenant with a registered migration agent, and tools we should not build as named.

## Build first (easy, in scope)

| Tool | What it does | Why easy | Release |
|---|---|---|---|
| Quick links | Official pages in one place. Australia: VEVO, ImmiAccount, CRICOS search, Home Affairs forms, visa pricing, processing times. Nepal: NOC portal, ministry list of licensed consultancies, Nepal Gazette, bank forex pages | Links only | R1 |
| Document checklist | Checklist for one student from their situation and the two packs | Already the core of the product | R1 |
| Student visa checker | For subclass 500: can this student apply from inside Australia or only outside; can family be included; what funds must be shown. States the rule and its source, not advice | Rules are a short decision table (the 2 October 2026 rules, see `country-packs/au-australia.md`) | R1 |
| Funds worksheet (NPR and AUD) | Tuition, living costs, travel, family members; compares with evidence on file | Already planned on the visa page | R1 |
| Visa charge calculator | Application charge for the student and any included family | A lookup, once figures are verified | R1 |
| English requirement | Test scores accepted for the visa, and each provider's own minimum where the consultancy has entered it | A lookup table | R1 |
| Quote builder | A fee quote for a student from the consultancy's published fee schedule plus third-party costs (visa charge, health cover, medical, NOC), with VAT, as a PDF | Reuses the fee schedule and pack figures. Also supports the 2083 duty to publish fees | R1 |
| BS and AD date converter | Converts and shows both, as documents need | Small, well-known calculation | R1 |
| NOC checklist | What the ministry asks for and the fee, with a link to the portal | A list from the Nepal pack | R1 |
| Licence renewal countdown | Days to each office's renewal and deposit dates | Reads the licence register | R1 |

## Coming soon (in scope, more work)

| Tool | What is needed first | Release |
|---|---|---|
| Visa processing times | Home Affairs publishes these, but its site blocks automated reading. Needs a monthly manual update or a permitted data source | R2 |
| Visa guide (reference library) | Written, sourced pages for the student-related visas: 500, 590 (guardian), 485 (graduate). Each needs a reviewer and a review date | R2 |
| Course and provider search (CRICOS) | Import of the public CRICOS register and a refresh job | R2 |
| Regional areas lookup | Postcode table from the official list. Low value for offshore students; useful for Australian tenants | R2 |
| Résumé builder | Lays out the student's own entered history as a CV. Formatting only; it writes no content and never produces an employer letter | R2, after compliance review |
| Nepal quarterly report worksheet | In the compliance hub already; shown here as a shortcut | R1 (in hub) |

## Coming soon, for Australian tenants with a registered migration agent only

These are skilled-migration tools. They are reference calculators and data views, but using them with a client is migration work, which in Australia only a registered migration agent may do. They are switched on per tenant after the tenant records an agent registration number. They are not offered to Nepali consultancies and are not used in our marketing to them (the rule against "PR pathway" claims).

| Tool | Note | Release |
|---|---|---|
| Points calculator | Arithmetic on the published points table | R3 |
| Invitation round updates | Summaries of published invitation data | R3 |
| Points audit | The same data in more depth | R3 |
| Skills assessment checklist | Requirements by assessing authority | R3 |
| State nomination requirements | See below for the name | R3 |
| Labour agreement guide | Reference pages | R3 |
| Tribunal review reference | Deadlines and eligibility, with a "get legal advice" notice | R3 |

Adding these means adding skilled migration to the product. That is outside the current scope (`00-vision-and-scope.md`) and needs its own decision after the first corridor works. The cards can be shown as "Coming soon" without that decision; nothing behind them is built.

## Not as named

Three items in the reference product cross our never-build list. Each has an allowed version.

| Their tool | Problem | What we show instead |
|---|---|---|
| Visa Finder ("guided visa pathway finder") | Recommending a visa to a person is immigration advice | **Visa guide**: a reference library the counsellor reads; and the student visa checker, which states rules for one visa |
| State Adviser ("nomination strategy") | "Strategy" is advice on how to get a visa | **State nomination requirements**: each state's published criteria, with sources, for migration-agent tenants |
| Document Generator: Statement of Service and employer documents | A statement of service is an employer's evidence letter. A tool that produces one is a tool for making evidence, and fabricated work letters are a known fraud in this corridor | **Résumé builder** from the student's own data. No employer letters, sponsor letters or bank documents, ever |

## Card states

- **Available**: opens the tool.
- **Coming soon**: greyed card with one line on what it will do. No date promised.
- **Plan badge**: which plan includes it (Office, Growth, Network), as in the reference product.
- **Not available in your country**: hidden, not greyed, for migration-agent tools in Nepali tenants.

## Rules for every tool

1. Figures come from a pack. A tool whose pack is past its review date shows a warning and the date.
2. Each result shows its source and a link to the official page.
3. Results say what the rule is. They never say "you should" or "your chances".
4. A tool that takes a student's details runs inside the tenant and is audited like any other read.
5. Public versions of some tools live on the website (`marketing/05-free-tools.md`). They take no documents and store nothing.
