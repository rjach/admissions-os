---
name: scope-check
description: Decide whether a requested feature, change or idea is in scope for Admissions OS. Use when a request is not clearly in the product map, when it sounds like it might be on the never-build list, or when the founder asks "should we build X".
---

# Scope check

Answer in this order and stop at the first "no".

## 1. Is it on the never-build list?

Read `docs/00-vision-and-scope.md` and `.claude/rules/product-scope.md`. Check the idea itself and what it would be used for. Renamed versions count: a "readiness score" is a visa prediction; "polish my answer" is statement writing; "tidy this scan" is document editing.

If yes: say so, quote the line, explain the harm in one sentence, and offer the allowed alternative from the rule's table.

## 2. Does a real person need it?

Name the persona and the job from `docs/01-personas-and-jobs.md`. Check `research/field-validation/` for an interview that supports it. If the only evidence is our own guess, say so.

## 3. Is it legal and safe for our customers?

Would using it put a consultancy at odds with the 2083 regulations, an Australian provider agreement, Meta's terms, or privacy law? If unsure, ask the `compliance-reviewer` agent.

## 4. Does it fit the current release?

Check `docs/10-roadmap.md`. Work for a later release waits unless the founder moves it.

## 5. What is the smallest version?

Describe the least that would do the job. Often it is a field, a filter or a checklist item, not a module.

## Output

```
Verdict: IN SCOPE NOW | LATER (release) | NEEDS FOUNDER DECISION | OUT OF SCOPE
Why: one or two sentences
Evidence: persona, interview or research reference; or "none yet"
Smallest version: ...
If out of scope, the allowed alternative: ...
```

If the verdict adds or removes something from scope, update `docs/00-vision-and-scope.md` or `docs/02-product-map.md` only after the founder agrees.
