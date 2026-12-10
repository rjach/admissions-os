# Research

Desk research for Admissions OS, done 5 December 2026. Scope: Nepal (source market) and Australia (destination) first.

## How to read this folder

| File | What it answers |
|---|---|
| `nepal-regulation.md` | What a Nepali consultancy is legally required to do, and what students need (NOC, bank rules) |
| `australia-regulation.md` | Subclass 500 rules, agent law (ESOS, National Code), who may give visa advice, privacy law |
| `market-and-competitors.md` | Market size, what is happening in the corridor right now, who else sells software here |
| `integrations-research.md` | WhatsApp, Dodo Payments (dropped 10 December 2026), storage, AI, university portals: what is allowed and what it costs |
| `sources.md` | Every URL used, grouped by topic |
| `field-validation/interview-guide.md` | Questions to put to real consultancy owners, counsellors and students |

## Confidence tags

Every factual claim carries one of these. Do not build on an `[L]` claim without checking it.

- `[H]` Read from a primary source (regulator, vendor docs, legislation).
- `[M]` Several independent secondary sources agree.
- `[L]` One secondary source, sources disagree, or it is common industry practice that nobody has confirmed with us.

## What desk research could not do

1. **Read the gazetted Nepali regulation.** Everything on the 2083 rules comes from two newspapers and two law-firm guides, and they disagree on fees. Get the Nepali gazette text and have a lawyer read it.
2. **Read the Home Affairs site.** `immi.homeaffairs.gov.au` blocks automated fetches. Visa figures come from agencies and universities. Check each number against the live site before it goes into a calculator.
3. **Talk to anyone.** No consultancy owner, counsellor or student has seen this yet. The PDF in `/review` exists to fix that.
4. **Measure search demand.** No keyword tool was connected. The SEO plan in `/marketing` is reasoned, not measured.

## Rule for updating

When a fact changes or turns out wrong, fix the research file, then add a row to `docs/learning-log.md`. If the fact feeds a country pack, update `docs/country-packs/` in the same change. The `research-update` skill walks through this.
