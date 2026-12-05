---
name: log-learning
description: Record a correction or lesson in docs/learning-log.md. Use whenever the founder corrects research or a decision, an interview contradicts a document, a source proves wrong, a mistake reveals a missing rule, or an assumption fails. Also use when asked to "remember this" about the project.
---

# Log a learning

The learning log is how the project stops repeating mistakes. Write the entry in the same session the correction happens.

## 1. Write the entry

Add it at the top of the "Entries" section in `docs/learning-log.md`, newest first:

```
### YYYY-MM-DD: short title
- **We believed:** what was assumed, and where it was written
- **We learned:** what is true, with the source (person, document, URL)
- **Source of correction:** founder | interview | research | incident | review
- **Changed:** files updated
- **Rule going forward:** the behaviour that prevents a repeat
```

Rules for the entry:

- Use the actual date.
- "We believed" names the file or the conversation where the wrong belief lived.
- "We learned" has a source. If the source is a person, give their role, not personal details.
- "Rule going forward" is something a future agent can act on. "Be more careful" is not a rule. "Bill Nepali customers in NPR by bank transfer" is.
- No personal data about students or named individuals.

## 2. If the founder made the correction

Add a one-line pointer under "Founder corrections" as well. The founder's research overrides ours; note what they found that we missed and why we missed it.

## 3. Make the rule real

Ask: could a check have caught this?

| If the lesson is about | Then also |
|---|---|
| A fact | Run `research-update` so every dependent file changes |
| Something code must never do | Add it to the right file in `.claude/rules/`, and to `check-edit.py` if a pattern can detect it |
| A step that was skipped | Add it to the relevant skill |
| Scope | Update `docs/00-vision-and-scope.md` and `.claude/rules/product-scope.md` |
| A decision reversed | Update the record in `docs/decisions/README.md` |

Prefer an enforced check over a sentence in a document.

## 4. Confirm

Tell the founder what was logged and what else was changed because of it.
