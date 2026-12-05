# Sales playbook

How to pitch Admissions OS to each kind of person, technical or not. Scripts are starting points; replace phrases with the customer's own words as interviews come in. Every pitch follows `.claude/rules/claims-and-wording.md`.

## Rules of the meeting

1. Ask before you show. Three questions, then the product.
2. Use their numbers, their licence date, their universities.
3. Show one thing that works rather than ten slides.
4. Never promise visa results. If asked, say: "No software can do that, and anyone who says so is lying to you. What this does is make sure no file leaves your office with a mistake you could have caught."
5. Leave with a next step and a date.

## Pitch matrix

| | Not technical | Technical |
|---|---|---|
| **Owner, Nepal** | A | B |
| **Branch manager** | C | C |
| **Counsellor** | D | D |
| **Documentation officer** | E | E |
| **Finance** | F | F |
| **Owner, single small office** | G | G |
| **Australian network operator** | H | I |
| **Reseller (accountant, law firm, IT vendor)** | J | J |

---

### A. Owner in Nepal, not technical

**Setting:** their office, tea, 20 minutes. Speak Nepali.

**Open with questions**
- "How many offices are you renewing this year? Have you put down the deposit?"
- "When the ministry asks for your students sent and fees received this quarter, who prepares it?"
- "How were your Australia results this year?"

**Pitch (60 seconds)**
"You have Rs 25 lakh sitting with the ministry for each office, and universities watching your refusals. This is one system for the office that does three things. First, when a student gives documents, it reads them and tells your staff what is missing and what does not match, before the university sees it. Second, it keeps what the ministry wants ready: the signed agreement, every receipt, your counsellors' certificates, and the quarterly report. Third, it tracks what every university owes you and tells you what has not been paid. Your staff keep using WhatsApp."

**Show:** the compliance board with their licence date typed in. Then one document mismatch.

**Do not say:** AI, cloud, platform, dashboard, automation.

**Close:** "Let me come back Thursday with your documentation officer in the room. Bring one old file. If it finds nothing useful, I will not bother you again."

---

### B. Owner or IT lead, technical

**Open with:** "Where does a student's passport scan live today, and who can open it?"

**Pitch**
"It is a multi-tenant system built for education agents. Documents go to private encrypted storage with short-lived links, every view is logged, and tenant isolation is enforced in the database, not only in code. Documents are read by a model to extract fields; the comparisons are deterministic rules you can inspect; a person signs off every file. Country requirements are versioned data with sources, so when Australia changes a figure, the checklist changes and old files keep the version they used. WhatsApp runs on the official Cloud API on your office number, alongside the phone app. You can export everything."

**Show:** the audit log, role permissions, a finding with its evidence, the export.

**Expect:** Where is data hosted? Who are the subprocessors? Does the AI provider train on our data? Can we get our data out? What happens to WhatsApp history? Have the answers from `docs/08-security-soc2.md` and `/security`.

**Do not say:** "SOC 2 certified". Say "built to SOC 2 controls; audit planned" until a report exists.

---

### C. Branch manager

**Open with:** "Right now, how many files in this branch are waiting on something, and on what?"

**Pitch:** "One board shows every student, the stage, how long they have been there and who is holding it. You approve a file before it goes out. You see which counsellor's files come back from universities and why."

**Show:** the applications board filtered by "stuck more than 7 days".

**Watch for:** fear of being monitored themselves. Frame it as seeing problems before a parent does.

---

### D. Counsellor

**Open with:** "How many chats are you in today? What happens to them if you change your phone?"

**Pitch:** "WhatsApp stays on your phone. The same chats also appear here with the student's details and documents beside them. It reminds you who is waiting. When a student sends a document it files it and tells you if something is missing, so you ask once. When you apply to a university, the details are laid out to copy, not retype."

**Show:** the inbox with a student panel; the application pack copy buttons.

**Do not say:** anything about tracking their performance.

---

### E. Documentation officer (the champion)

**Open with:** "Tell me about the last file where you found the problem late."

**Pitch:** "You upload the documents, or the student does from their phone. It builds the checklist for that student: loan or savings, which sponsors, married or not. It reads each document and puts the details side by side. It tells you the name is spelled differently on the +2 transcript, the date of birth is four days off, the funds are short by AUD 7,000, the English test will be out of date by lodgement. You decide what to do about each one."

**Show:** the review screen with a real-looking mismatch. Let them try to catch what it catches.

**Honesty:** "It will miss things and sometimes flag things that are fine. It does not replace you. It gets the routine checking done so you can think about the hard cases."

---

### F. Finance

**Open with:** "How do you know a student actually enrolled before you invoice the university?"

**Pitch:** "Every payment from a student gets a numbered receipt and VAT invoice with the bank reference. For commission, each accepted offer creates a line with the university's rate and dates. After census date it tells you what you can claim, builds the claim in that university's format, and when money arrives you match it. Anything short or missing stays on a list."

**Show:** the reconciliation screen; the "CoE but no claim" list.

---

### G. Owner of a single small office

**Open with:** "Is it just you and a few staff? How do you keep up with the new rules?"

**Pitch:** "For one office, this is the cheapest way to have your agreement, receipts and report in order, and to stop losing track of students. NPR 12,000 a month. Less than a junior staff member, and it does not leave."

**Show:** the student agreement template and the free compliance check on the website.

**Often right to say:** "Start with the free tools. Come back when renewal is close."

---

### H. Australian network operator, not technical

**Open with:** "How do you check a file from a sub-agent before it goes to the provider? How many do you send back?"

**Pitch:** "Your sub-agents collect documents in one place. Before a file reaches you it has been checked for completeness and consistency, and you see what was flagged and who resolved it. You get a record of what each sub-agent submitted and how those applications went, which is what providers now ask you for. Commission lines know the onshore transfer rule, so nobody claims what cannot be paid. It does not give visa advice; that stays with your registered migration agent."

**Show:** the sub-agent performance view; a commission line marked not payable with the reason.

---

### I. Australian network, technical or compliance lead

**Add to H:** data location and APP 8 position, the subprocessor list, the audit trail per file, per-sub-agent exports, role separation, the statement that no automated decision is made about a student, the conflict-of-interest register.

---

### J. Reseller

**Who:** accountants and law firms handling licence renewals, IT vendors serving consultancies.

**Pitch:** "Your clients need agreements, receipts and reports for renewal. Put them on this and your renewal work gets easier. You earn 20% of the first year for each office you bring, and we do the onboarding."

**Terms to settle:** referral, not resale, so the contract and data relationship stay with us.

---

## Objections

| Objection | Answer |
|---|---|
| "Too expensive" | "What is the commission on one student? If this finds one unclaimed commission this year it has paid for itself. If it does not help in 30 days, you get the pilot fee back." |
| "My staff will not change" | "They keep WhatsApp. Start with the documentation officer only. If she likes it the others will follow." |
| "Is our data safe? Can your people see it?" | "Each consultancy's data is separated in the database. Our staff cannot open your files unless you approve a support request, and you see it in your log. You can export or delete everything." |
| "Can it get my students visas?" | "No, and nobody honest can promise that. It makes sure the file is complete and consistent." |
| "Can it write the SOP?" | "No. Universities reject AI-written statements, and it would get your student refused. It asks the student the right questions and checks their answers against the documents." |
| "We tried software before" | "What went wrong? … That is why the pilot is one branch for 30 days with one measure we agree today." |
| "I will wait and see what others do" | "When is your renewal? The agreements and receipts need to exist before then." |
| "We work through an aggregator" | "Then you still need your own records for the ministry and your own check before you submit." |
| "Can we pay in dollars from here?" | "You pay in rupees to our Nepali account, with a VAT invoice." |
| "What if you shut down?" | "You can export everything at any time, and the contract says so." |
| "Does the ministry approve this?" | "No software is approved by the ministry. It is built around what the 2083 regulations ask you to keep." |

## Leave-behinds

- The review PDF (`review/`).
- A one-page "2083 regulations: what to have ready" checklist, with the free compliance check link.
- A printed sample: one student's finding list.

## After the meeting

Within a day, send by WhatsApp: a thank-you, the one thing they said mattered most in their words, the next step and date. Log the conversation as an interview snapshot.
