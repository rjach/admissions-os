---
name: research-update
description: Change a researched fact (a fee, rule, date, price, vendor term or market number) and carry the change through every place that depends on it. Use when a source changes, an interview contradicts the research, the founder corrects something, or a pack is due for review.
---

# Research update

One fact, changed everywhere, in one pass.

## 1. Pin down the change

- What we had, where it is written, and its confidence tag.
- What is now believed, from which source, read on which date.
- Is the new source primary? If not, try to reach one with the `regulation-researcher` agent.

If the old and new values are both plausible and unconfirmed, record both as a conflict. Do not replace one guess with another.

## 2. Find every dependent

Search the repository for the old value and for the names of the thing:

```
research/        the research file and sources.md
docs/            country-packs/, compliance, workflows, AI system, open questions
packs/           figures, rules, templates (when the app exists)
marketing/       pricing, tools, landing page, sales material
.claude/         rules and hooks that mention the value
```

List the hits before editing.

## 3. Update in this order

1. `research/<file>.md`: the fact, tag and source. Add the URL to `research/sources.md`.
2. Country pack doc and pack files. Bump the pack version and set `reviewed_on`.
3. Docs that quote or depend on the fact.
4. Marketing and tools.
5. Rules or hooks, if they hardcode it.
6. Close or update the matching row in `docs/11-open-questions.md`.

## 4. Check what the change means

Does it alter a checklist rule, a gate, a calculation, a price, a claim on the site, or the scope? Say so explicitly. A changed fee is small; a changed rule about agents can remove a feature.

## 5. Log it

Run `log-learning`. If the founder supplied the correction, also add it under "Founder corrections".

## 6. Report

What changed from what to what, the source and confidence, every file touched, and any consequence that needs a decision.
