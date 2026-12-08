# Compliance and legal

Two kinds of compliance: what **our customers** must do (and the product helps with), and what **we** must do as the software vendor. This is a build guide, not legal advice. Items marked **Counsel** need a lawyer before launch.

Sources and confidence are in `research/nepal-regulation.md` and `research/australia-regulation.md`.

## Part 1: obligations the product helps customers meet

### Nepal: 2083 consultancy regulations

| Obligation | Product control | Evidence the owner can show |
|---|---|---|
| Hold a valid licence per office; renew yearly | Licence register with reminders from 90 days | Licence record and renewal history |
| Security deposit per office | Deposit record and documents | Bank guarantee or deposit slip |
| Qualified counsellor | Staff qualification register; warning when a counsellor without records is assigned students | Certificates |
| Written agreement before service | Agreement gate: no application stage before signature | Signed agreement per student with timestamp |
| Fees by bank or digital channel only; receipts; VAT invoices; published fee schedule | No cash channel; receipt and invoice numbering; public fee page generator | Receipt and invoice ledger |
| Same fee for the same service | Fee schedule drives invoices; overrides need a reason and manager approval | Override log |
| Send students only to accredited, authorised institutions | Provider gate: registration code and accreditation evidence required | Provider register |
| Pay foreign institutions only after NOC, by bank | Tuition payment task locked until NOC recorded | NOC and remittance records |
| Quarterly and annual reports | Report builder | Report snapshots with submission dates |
| Records retained | Retention schedule | Retention settings and logs |
| Grievance mechanism | Grievance register; complaint button in the portal | Register export |
| No misleading information | Advice notes are timestamped and immutable; message templates reviewed; guarantee wording blocked in templates | Advice trail |
| Tax compliance | Exports for the accountant | Ledgers |

**Counsel:** confirm each row against the gazetted text. Confirm that electronic signature satisfies "written agreement". Confirm the report format.

### Australia: ESOS framework and National Code

| Obligation on agents (through provider agreements) | Product control |
|---|---|
| Act honestly, in the student's interest; no false or misleading information | Advice trail; blocked wording; course and fee data from provider records |
| Declare conflicts of interest | Conflict register |
| No commission on onshore transfers accepted after 31 March 2026 | Commission line set to `not_payable` with reason; shown at claim time |
| No inducements to enrol or transfer | Template review; blocked terms |
| Do not give immigration assistance unless registered | Visa stage requires a responsible registered agent for Australian tenants; no advice features anywhere |
| No guarantees of visa or migration outcomes | Blocked wording in templates, AI output and marketing material generated in the product |
| Providers report on agent performance | Per-agent and per-sub-agent outcome export |

### Document integrity

- The product has no feature that edits an evidence document.
- Uploaded files are hashed on arrival; the hash is stored and shown, so a file approved on Monday is provably the file sent on Tuesday.
- Findings are observations for human review. The terms say so.
- **Acceptable use policy:** using the service to create or submit false documents ends the account. **Counsel** to draft, including our rights and duties when we suspect it.

## Part 2: our own obligations

### Roles

For student data we are a **processor** (service provider) acting on the consultancy's instructions. The consultancy is the controller. For staff accounts, billing and website visitors we are the controller.

### Privacy law matrix

| Topic | Nepal (Privacy Act 2075, Regulation 2077) | Australia (Privacy Act 1988, APPs) | What we build |
|---|---|---|---|
| Lawful basis | Consent before collection and processing | Collection must be reasonably necessary; consent for sensitive information | Consent notice in the portal, versioned, recorded |
| Notice content | Purpose, scope, recipients, retention | APP 5 notice matters | One notice covering both, in Nepali and English |
| Sending data abroad | Unsettled; treat as needing explicit consent | APP 8: reasonable steps; remain accountable | Separate cross-border consent; subprocessor list with countries; DPAs with each vendor |
| Security | Duty to protect | APP 11: reasonable steps | `08-security-soc2.md` |
| Access and correction | Rights exist | APP 12, 13 | Portal privacy page; data request workflow |
| Deletion | When purpose ends | APP 11.2: destroy or de-identify when no longer needed | Retention job |
| Breach notification | No general scheme confirmed | Notifiable Data Breaches scheme | Incident runbook with both paths |
| Automated decisions | Not addressed | Disclosure in privacy policy from 10 December 2026 | No automated decisions; stated in the policy |
| Children | Guardians act for minors | Capacity-based | Guardian consent under 18 |
| Regulator | None dedicated; courts | OAIC | Named privacy contact |

Design to the stricter rule in each row. That also prepares for GDPR and UK GDPR when sub-agent networks in the UK become customers.

### Documents to publish before launch (**Counsel** to review all)

1. Terms of service: scope of service, findings are aids not verification, no immigration advice, acceptable use, liability cap, termination, data return.
2. Privacy policy: includes AI processing and the statement on automated decisions.
3. Data processing agreement: instructions, confidentiality, security measures, subprocessors, cross-border terms, breach notice period, deletion and return, audit rights.
4. Subprocessor list: name, purpose, data categories, country.
5. Student consent notice template (the consultancy is the controller; we provide the text and record acceptance).
6. Service agreement template for consultancies to use with students, mapped to the 2083 requirements. Marked as a template they must have reviewed.
7. Acceptable use policy.
8. AI use statement.
9. Security page with a vulnerability disclosure contact.
10. Cookie notice for the public site.

### Platform terms we must follow

| Platform | Rule | Our control |
|---|---|---|
| WhatsApp Business | Opt-in required; templates outside the 24-hour window; AI must be ancillary; no training on platform data; no legally protected data sent to Meta | Opt-in recorded by staff (source and time); outside the 24-hour window only an approved template, and only with opt-in; a named person presses send. Wording: text staff type is not filtered (it is their own); message templates are scanned for banned claims when the owner syncs them, and a hit is shown as a warning, not a block (Meta approved the text); AI drafts and summaries pass the wording filter and are discarded on a hit. Upload links replace document sharing in chat |
| Dodo Payments | Visa and immigration services, advisory and document preparation are prohibited categories | We sell software to businesses only; written pre-approval before launch; no student payments |
| University and government portals | Terms commonly forbid credential sharing and automation | No server-side bots; human submits |
| AI provider | Usage policies | Purpose registry; refusal tests |

### Our company

- **Entity and tax (Counsel and accountant):** where the company is registered, VAT registration in Nepal, how export income is received and reported to Nepal Rastra Bank, invoicing Nepali customers in NPR.
- **Foreign investment ban** applies to consultancies, not to us. We never take equity in, or share revenue with, a consultancy in a way that could be read as ownership.
- **No revenue tied to student outcomes.** Pricing is per branch. We do not take a share of commission, because that would make us an interested party in recruitment and could bring us within the definition of an education agent.
- **Marketing claims:** no "increase your visa success rate" promises. Say what the product does: checks documents, tracks deadlines, reconciles commission.
- **Insurance:** professional indemnity and cyber cover before the first paying customer.

### Open legal questions

Tracked in `11-open-questions.md` under "Legal".
