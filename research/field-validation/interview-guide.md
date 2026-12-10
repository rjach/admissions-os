# Field validation: interview guide

Desk research cannot tell us what people will pay for. These interviews can. Aim for 10 owners, 10 counsellors or documentation officers, 5 students, 2 accountants, before any code.

## Rules for the interviewer

- Ask about the last time something happened, not about what they would do.
- Ask to see the spreadsheet, the WhatsApp group, the folder. Photograph them with permission.
- Do not pitch until the last five minutes.
- Write down exact words. Record the cost in rupees or hours whenever one is mentioned.
- After each interview, add a snapshot to `research/field-validation/` named `YYYY-MM-DD-role-initials.md`, and log anything that contradicts our research in `docs/learning-log.md`.

## Owner or director

**Business shape**
1. How many offices, counsellors and documentation staff? How many students did you send in 2025 and so far in 2026, by country?
2. What share of your income is commission from institutions and what share is fees from students?
3. Do you work direct with institutions, through aggregators, or as a sub-agent? Which ones?

**The 2083 rules**
4. Have you paid the Rs 2.5 million deposit? For how many offices? Will you close any branch because of it?
5. What does the ministry ask you to report, how often, and in what format? Can I see the form?
6. How do you produce the student agreement today? Who signs, on paper or screen?
7. How do you take fees now that cash is banned? How do you issue receipts and VAT invoices?
8. Has anyone from the ministry inspected you? What did they ask for?

**Australia after January 2026**
9. What happened to your Australian visa results this year? What reasons do refusals give?
10. Has any university paused you, warned you, or asked for your refusal numbers?
11. What do you check before you let a file go to a university? Who checks it?
12. Tell me about the last time a document turned out to be false or inconsistent. Who caught it, and when?

**Commission**
13. Walk me through claiming commission for your last intake. Which file do you open first?
14. When did you last discover a commission you were owed and had not claimed? How much?
15. How do you pay sub-agents or referrers? How do you work out the split?

**Tools and money**
16. What software do you pay for today? How much, and how do you pay (card, bank transfer)?
17. Could your company pay a monthly USD subscription by card? What would stop you?
18. If one tool did the ministry report, the document checks and the commission tracking, what would it be worth per office per month? What would make you say no?

## Counsellor or documentation officer

1. Show me how a new enquiry arrives and what you do in the first hour.
2. How many WhatsApp chats are you in right now for work? Personal number or office number?
3. What do you ask a student for first? How do they send it? Where do you put it?
4. Which document causes the most back-and-forth? Why?
5. How do you know a file is complete? Is there a checklist? Who made it?
6. How do you handle names spelled differently across documents, and BS and AD dates?
7. How is the GS statement written here? Who writes the first draft? How long does it take? Have you used ChatGPT for it? What happened?
8. How do you fill the university's application portal? How long does one application take?
9. What happens when a colleague leaves? Where are their students' chats and files?
10. Which reminder do you most often forget?

## Student or parent

1. How did you choose your consultancy? What made you trust or distrust it?
2. What documents were you asked for, and how did you send them?
3. Did you sign an agreement? Did you understand what you paid for and what is refundable?
4. At any point did you not know what was happening with your application? What did you do?
5. Would you use a website or app to upload documents and see your status, or do you prefer WhatsApp? Which phone do you use? How is your data connection?
6. Who in your family handles the bank and ward-office documents?
7. After you arrive abroad, what would you still want from your consultancy?

## Accountant

1. How are consultancy student fees and foreign commissions booked and taxed?
2. What does a compliant VAT invoice for a consultancy fee look like?
   Our own subscription invoices stay off in production (`PLATFORM_INVOICING_APPROVED`) until an accountant confirms each of these against our draft invoice and credit note:
   - Our VAT registration: that we must register, from when, and the PAN or VAT number printed as seller.
   - The VAT rate applied, and that it is applied to the whole subscription amount.
   - The date: whether the Bikram Sambat date is required, alongside or instead of the AD date.
   - The heading: "Tax Invoice" or another title the rules require.
   - The total in words: required or not, and in which language and number system.
   - Billing software and e-billing rules: whether our software needs registration or approval, and whether invoices must be reported to the tax office's system.
   - The credit note: its required form, heading and the reference to the original invoice.
   - Whether the bank details and the due date we print are acceptable as shown.
3. What records would an auditor want for the annual audited accounts the new rules require?

## What would change the plan

| If we hear | Then |
|---|---|
| The ministry report is a simple web form | Compliance is a supporting feature; lead with document quality and commission |
| Owners cannot name a missed commission | Drop reconciliation from the first release |
| Counsellors refuse to leave the WhatsApp phone app | Coexistence is mandatory from day one |
| Students will not use a portal | WhatsApp-first collection with secure upload links |
| Nobody will pay more than NPR 10,000 | Rework pricing or sell to multi-branch firms and Australian sub-agent networks first |
| Australia volume has collapsed | Bring the second destination pack forward |
