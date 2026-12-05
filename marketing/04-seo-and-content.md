# SEO, answer engines and content

How Admissions OS gets found. **No keyword tool was connected during planning, so nothing here has measured search volume.** Topics are chosen from what the research shows people need to know. Validate with a keyword tool and Search Console before investing in any cluster.

## Two audiences, one site

| Audience | Why they search | What we want |
|---|---|---|
| **Owners and staff** (buyers) | New rules, licence renewal, report formats, commission claims, software | Demo requests |
| **Students and parents** | NOC, documents, funds, visa steps | Trust, links, and counsellors who discover our tools while helping students |

Students are not buyers. Their traffic matters because counsellors use the same tools at their desks, consultancies link to them, and a student who arrives at a consultancy with our checklist printed out is an advertisement.

## Why we can rank

1. **Rules changed in 2026 and most pages are stale.** A page that is correct and dated wins.
2. **Nepali-language answers are scarce and poor.**
3. **We cite sources.** Every figure has a source and a "checked on" date. Search engines and answer engines favour pages that are specific and current.
4. **Tools earn links** that articles do not.

## Content rules

- Every regulatory page shows "Checked on" with a date, and sources at the bottom. Figures come from the country packs, so a pack update changes the page.
- Lead with the answer in the first two sentences. Then detail.
- English and Nepali versions of student-facing pages, each written properly, with `hreflang`.
- No visa strategy, no "tips to get approved", no predictions. Requirements and process only.
- No invented statistics or testimonials.
- Name the author and their role. Have a practitioner review pages about practice.

## Clusters

### 1. The 2083 regulations (owners; highest priority)

The pillar: **"Nepal's 2083 education consultancy regulations: what your office must have ready"**, mapped requirement by requirement.

Supporting pages:
- Licence renewal: documents, deposit, timeline
- The Rs 25 lakh deposit: who pays, per branch, how it can be forfeited
- What the student agreement must contain (with the free template)
- Fees: bank-only payments, receipts, VAT invoices, publishing your fee schedule
- Counsellor qualification requirements
- The quarterly and annual reports
- Grievance handling for students abroad
- Grading (A, B, C): what is known about the criteria
- Provincial registration to federal licence: the transition

Each page ends with the matching free tool and one line on how the product handles it.

### 2. Running a consultancy (owners and managers)

- Commission claims for Australian providers: census dates, invoices, what delays payment
- The onshore transfer commission ban explained for offshore agents
- What Evidence Level 3 means for your files
- How universities judge agents: completeness, honesty, outcomes
- Sub-agent agreements and splits
- Handling a counsellor's departure
- Record keeping and retention
- WhatsApp Business for consultancies: what is allowed

### 3. Nepal to Australia, for students (English and Nepali)

- NOC: who needs it, documents, fee, steps
- Document list for an Australian student application from Nepal, by funding route
- How to get a relationship certificate, income verification and tax clearance from the ward office
- Education loan documents: what the bank gives you
- How much money you need to show (with the calculator)
- BS and AD dates on your documents: why mismatches matter
- The Genuine Student questions: what they ask and why it must be your own words
- What a consultancy must give you: agreement, receipt, licence number
- How to check a consultancy is licensed

### 4. Comparisons (buyers close to a decision)

- Admissions OS and Agentcis
- CRM or office system: what a consultancy actually needs
- Aggregator portals and your own records
- Spreadsheets: where they stop working

Fair, specific, with the other product's strengths stated.

### 5. Glossary

One short page per term from `docs/glossary.md`: CoE, CRICOS, GS, NOC, census date, OSHC, Evidence Level, PRISMS. These get quoted by answer engines.

## Programmatic pages (later, only with real data)

- One page per ward-office or bank document: who issues it, what it contains, common problems.
- One page per Australian provider *only* for public facts we can source: CRICOS code, intakes, where agents find the commission claim process. No scraped or guessed data.

Thin generated pages hurt. Do not publish a programmatic page that a counsellor would not find useful.

## Answer engines

People now ask assistants "what documents do I need for an Australian student visa from Nepal". To be the cited source:

- Put a direct, quotable answer at the top of each page.
- Use question headings that match how people ask.
- Give figures with units, dates and sources in the text, not only in images.
- Keep a visible "checked on" date and a change note when a figure changes.
- Add structured data: `Article`, `FAQPage` where questions are real, `HowTo` for steps, `SoftwareApplication` for the product, `Organization`.
- Provide an `llms.txt` pointing to the guides and tools.
- Keep pages fast and readable without scripts.

## Technical

- Marketing site statically rendered; staff app and portal on separate subdomains, not indexed.
- Clean URLs: `/guides/nepal/noc`, `/tools/australia-funds-calculator`, `/compliance/nepal-2083`.
- `hreflang` for `en` and `ne`.
- Sitemap, canonical tags, sensible titles (under 60 characters) and descriptions.
- Social preview image per page.
- Core Web Vitals in the green on a mid-range Android phone.
- No student-facing page loads a third-party tracker.

## Links and distribution

- Ask design partners to link the student tools from their own sites.
- Offer consultancies an embeddable checklist and funds calculator with their logo and a small "by Admissions OS".
- Write for Nepali business and education media when rules change.
- Share guides in owner groups as answers to questions people actually asked, never as drops.
- LinkedIn posts aimed at Australian provider and network staff about agent compliance.

## Calendar for the first 12 weeks

| Weeks | Publish |
|---|---|
| 1 to 2 | 2083 pillar page; compliance self-check tool; student agreement template |
| 3 to 4 | Licence renewal, deposit and fees pages; NOC guide in English and Nepali |
| 5 to 6 | Funds calculator; document list by funding route; ward-office guides |
| 7 to 8 | Commission claims guide; onshore transfer ban; commission leak calculator |
| 9 to 10 | Evidence Level 3 for consultancies; Genuine Student questions guide; BS and AD converter |
| 11 to 12 | First comparison page; glossary; first case study when a partner agrees |

## Measures

Impressions and clicks by cluster, tool completions, demo requests by landing page, links earned, citations seen in answer engines, and how many customers say they first found us through a tool.

## Maintenance

Each regulatory page has an owner and a review date tied to its country pack. When a pack changes, the pages that read from it are rebuilt and their change note is updated. A stale figure on our site is worse than no page.
