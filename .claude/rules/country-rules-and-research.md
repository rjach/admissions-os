# Country rules and research integrity

Source: `docs/06-country-packs.md`, `research/README.md`.

## Country rules are data

- Fees, thresholds, document requirements, deadlines, stage names and regulator duties live in `packs/`. Never in module code, tests of module logic, interface strings or marketing copy.
- Every figure in a pack has a source ID, a retrieved date and a confidence tag.
- A record that used a pack stores the pack version.
- Packs state requirements. They never contain tips for getting approved.
- A pack change needs a second reviewer who checks each changed figure against its source.
- A pack past its review date must not be presented as current. Show the review date to the user.

## Facts need sources

When writing research, docs, packs or copy:

1. **Never state a legal or immigration fact from memory.** Models are out of date on fees and rules, and this corridor changed five times in 2026. Look it up.
2. **Prefer primary sources:** legislation, regulator pages, gazettes, vendor documentation. A consultancy blog is a lead to follow, not a source to cite alone.
3. **Tag confidence:** `[H]` read from a primary source; `[M]` several independent secondary sources agree; `[L]` single secondary source, conflict, or unconfirmed practice.
4. **Record conflicts.** When sources disagree, write both values and say so. Do not pick the convenient one.
5. **Say when you could not read something.** "The official page blocked automated access" is a finding.
6. **Date everything.** "As of 5 December 2026", not "currently".
7. **No invented numbers.** No made-up statistics, testimonials, customer names, or search volumes. If a number is an estimate, label it and show the arithmetic.
8. **Add the URL to `research/sources.md`.**

## When a fact changes

Run the `research-update` skill. In one change: fix the research file, update the pack and bump its version, update any doc that quotes the fact, and add a learning-log entry.

## Things that are easy to get wrong here

- BS and AD dates. Nepal's fiscal year starts mid-July.
- The Nepali ministry's name changed in 2026.
- Offshore agents are outside Australian migration agent law, but Australian tenants are inside it.
- "Education agent" (Australian law) and "consultancy" (Nepal) are the same business under different rules.
- Amounts in NPR use lakh and crore in conversation (Rs 25 lakh is 2,500,000). Store integers; format per locale.
