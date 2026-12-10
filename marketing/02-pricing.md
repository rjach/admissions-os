# Pricing

Status: **proposal**. No customer has seen a price. The first job of the interviews is to test these numbers. Exchange rates used are rough (about NPR 140 per USD, about NPR 90 per AUD) and must be checked on the day.

## What research changed from the brief

The brief said USD 199 to 499 per branch. That holds for international customers. For Nepal:

1. **Nepali firms cannot reliably pay in USD by card.** Dollar cards have low annual limits and Stripe and PayPal do not serve Nepali merchants. Nepal needs NPR invoices paid by bank transfer or local digital channels.
2. **Local price anchors are low.** Agentcis Premium is about A$30 per user per month; a Nepali business suite tops out near NPR 10,000 a month; one overseas-consultancy CRM lists USD 192 for four users.
3. **But the stakes are high.** The deposit is Rs 25 lakh per office. First-year commission on one Australian university student is, as an illustration, 15% of AUD 30,000, which is AUD 4,500 or roughly NPR 4 lakh.

So: per-branch pricing stays (it matches how the regulator now charges them), Nepal gets an NPR price list below the international one, and the value story is one recovered commission or one saved licence problem pays for the year.

## Price lists

### Nepal (NPR per branch per month, before 13% VAT)

| Plan | Price | For | Includes |
|---|---|---|---|
| **Office** | NPR 12,000 | One office getting compliant and organised | 6 staff seats; student portal; document checks for 40 new student files a month; checklists; application and visa boards; fees and receipts; compliance hub and quarterly report; shared WhatsApp inbox on one number |
| **Growth** | NPR 24,000 | Offices that live on commission | Everything in Office; 15 seats; 120 new files a month; commission claims and reconciliation; sub-agent portal and statements; Genuine Student workspace; owner dashboards; lead routing |
| **Network** | NPR 45,000 | Head offices running branches and sub-agents | Everything in Growth; unlimited seats; 300 new files a month; cross-branch reporting; approval chains; priority support; onboarding visit |

NPR pricing was accepted by the founder on 5 December 2026. Plans and custom prices can be changed per consultancy by hand in the admin portal (`docs/12-platform-admin.md`); every change needs a reason and is visible to the customer.

- Annual payment: two months free.
- Extra files: NPR 150 each beyond the plan.
- Extra WhatsApp numbers: NPR 2,000 each.
- WhatsApp message charges are paid by the consultancy to Meta directly.

### International (USD per branch per month)

Not billable today. Card payment through Dodo Payments was dropped by the founder on 10 December 2026: we bill only by NPR invoice, by hand. Customers outside Nepal are also outside the first corridor. Kept as a proposal.

| Plan | Price |
|---|---|
| Office | USD 199 |
| Growth | USD 349 |
| Network | USD 499, plus USD 49 per connected sub-agent office |

### Founding partners (first 10 consultancies in Nepal)

50% off for 12 months, locked list price after that for another 12. In return: a weekly 30-minute session, permission to measure before and after, and a named case study if the measures are met.

## Why these units

- **Per branch:** owners already count cost per office because of the deposit and licence. It is easy to say and easy to budget.
- **Seats bundled, not charged:** per-seat pricing makes owners ration logins, and unshared logins break the audit trail.
- **Files as the usage limit:** the cost that grows with use is document processing. A "new student file" is a unit everyone understands.
- **Commission features in Growth:** the upgrade path follows the money. An owner moves up when they want to recover commission.

## Never

- A share of commission recovered, a fee per visa, or any outcome-based price. It would make us an interested party in recruitment.
- Charging students.
- A free plan for the product. Free tools on the website do that job without holding student documents for non-customers.

## Trial and pilot

No self-serve free trial at first: the product holds sensitive documents and needs onboarding. Instead a 30-day paid pilot at the monthly price for one branch, refunded in full if the agreed measure is not met. The measure is written down at the start, for example "documentation officer confirms the checks caught at least five real issues" or "quarterly report produced from the system".

## The value conversation

Use the owner's own numbers, never ours:

1. "How many students did you enrol in Australia last year?" × "What is your average commission?" = commission at stake.
2. "When did you last find a commission you had not claimed?" If they have one example, it likely exceeds a year of the Office plan.
3. "How many hours did the last ministry request take?" × staff cost.
4. "What does a file returned by a university cost you?" in delay and reputation.
5. "What is the deposit on this office?" against the monthly price.

## Unit economics to check

| Item | Estimate | Status |
|---|---|---|
| AI cost per complete file | Unknown; target under NPR 100 | Measure on 20 synthetic files |
| Local payment collection | Bank transfer; manual matching at first | Founder time |
| Support and onboarding | One visit and weekly check-ins for partners | Founder time |
| Hosting and storage per tenant | Small | Measure |

Target gross margin above 80% at typical use. If AI cost per file is higher than expected, reduce the files included before raising prices.

## Questions the interviews must answer

1. Does an owner flinch at NPR 12,000? At NPR 24,000?
2. Per branch or per head office?
3. Monthly or annual, given cash flow follows intakes (February, July, November)?
4. Is there a seasonal option worth offering: lower price in quiet months?
5. Who signs off: the owner alone?
6. What do they pay today for all their tools together?

## Changing prices

Record every change and the reason in `docs/learning-log.md`. Existing customers keep their price for the term they signed.
